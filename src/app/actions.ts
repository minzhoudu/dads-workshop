"use server";

import { and, desc, eq, ne } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { db } from "@/db";
import { loadCatalog, writeProjectContents } from "@/db/queries";
import { parts, projectItems, projectMembers, projects, settings } from "@/db/schema";
import { MAX_ASSEMBLY_PATH } from "@/lib/assembly";
import { CUSTOM, getGenerator } from "@/lib/generators";
import { logEvent } from "@/lib/events";
import {
  MAX_FITTINGS,
  MAX_HOLES,
  MAX_ID,
  MAX_ITEMS,
  MAX_ITEM_NAME,
  MAX_LABEL,
  MAX_NAME,
  MAX_NOTES,
  MAX_PANELS,
  MAX_PIECES,
  MAX_PLATE_HOLES,
  MAX_UNIT,
} from "@/lib/limits";
import { LANG_COOKIE, UNITS_COOKIE } from "@/lib/i18n/prefs";
import { localPieces, localPlates } from "@/lib/i18n/project";
import { activatePrefs } from "@/lib/i18n/server";
import { materialize } from "@/lib/materialize";
import { MAX_SHEET_PARTS, sheetPartCount } from "@/lib/panels";
import { saveProblem } from "@/lib/saveProblem";
import { getCurrentUser, getSession, getSessionQuietly, requireUserId } from "@/lib/session";
import type { PartRow } from "@/lib/parts";
import type { ItemDraft, MemberDraft } from "@/lib/types";

/** What the number columns of the database can hold. */
const amount = z.number().min(0).max(999_999_999);
/** Coordinates within 1 km of the origin. */
const coord = z.number().min(-1_000_000).max(1_000_000);
const vec3 = z.tuple([coord, coord, coord]);

/** Longest side of a plate, mm. */
const MAX_PLATE = 30_000;
const edge = vec3.refine((v) => Math.hypot(...v) <= MAX_PLATE, `Stranica ploče može imati najviše ${MAX_PLATE / 1000} m.`);

const holeSchema = z.object({
  at: z.number().min(0).max(30000),
  d: z.number().min(1).max(100),
  axis: z.enum(["x", "y"]),
  side: z.union([z.literal(1), z.literal(-1)]),
  off: z.number().min(-500).max(500).optional(),
  through: z.boolean().optional(),
});

const fittingSchema = z.object({
  code: z.string().min(1).max(80),
  at: z.number().min(0).max(30000),
  axis: z.enum(["x", "y"]),
  side: z.union([z.literal(1), z.literal(-1)]),
  off: z.number().min(-500).max(500).optional(),
  turn: z.union([z.literal(90), z.literal(180), z.literal(270)]).optional(),
});

const memberSchema = z.object({
  group: z.string().max(MAX_LABEL),
  assembly: z.string().max(MAX_ASSEMBLY_PATH).optional(),
  label: z.string().max(MAX_LABEL),
  profileCode: z.string().min(1),
  a: vec3,
  b: vec3,
  miterA: z.boolean().optional(),
  miterB: z.boolean().optional(),
  fitA: z.boolean().optional(),
  fitB: z.boolean().optional(),
  turned: z.boolean().optional(),
  roll: z.number().min(-360).max(360).optional(),
  holes: z.array(holeSchema).max(MAX_HOLES).optional(),
  fittings: z.array(fittingSchema).max(MAX_FITTINGS).optional(),
});

const panelSchema = z.object({
  group: z.string().max(MAX_LABEL),
  assembly: z.string().max(MAX_ASSEMBLY_PATH).optional(),
  label: z.string().max(MAX_LABEL),
  material: z.string().min(1).max(60),
  origin: vec3,
  u: edge,
  v: edge,
  side: z.union([z.literal(1), z.literal(0), z.literal(-1)]),
  place: z.enum(["over+", "over-", "inside0", "inside+", "inside-"]).optional(),
  inset: z.number().min(-500).max(500).optional(),
  cut: z
    .object({
      shape: z.enum(["poly", "circle"]),
      points: z
        .array(
          z.object({
            x: z.number().min(-1).max(30000),
            y: z.number().min(-1).max(30000),
            r: z.number().min(0).max(5000).optional(),
            c: z.number().min(0).max(5000).optional(),
          }),
        )
        .min(3)
        .max(200)
        .optional(),
      holes: z.array(z.object({ x: z.number().min(-1).max(30000), y: z.number().min(-1).max(30000), d: z.number().min(0.5).max(2000) })).max(MAX_PLATE_HOLES),
    })
    .optional(),
});

/** Plates are laid out on sheets every time a project opens, so the work that takes is limited when saving. */
const panelList = (max: number) =>
  z
    .array(panelSchema)
    .max(max)
    .refine((list) => sheetPartCount(list) <= MAX_SHEET_PARTS, `Ploče su prevelike: isecale bi se iz više od ${MAX_SHEET_PARTS} tabli.`);

const itemSchema = z.object({
  catalogCode: z.string().nullable(),
  name: z.string().min(1).max(MAX_ITEM_NAME),
  quantity: amount,
  unit: z.string().max(MAX_UNIT),
  unitPrice: amount,
});

const saveSchema = z.object({
  id: z.number().int().positive(),
  asNew: z.boolean(),
  name: z.string().trim().min(1).max(MAX_NAME),
  customerName: z.string().max(MAX_NAME),
  status: z.enum(["draft", "quoted", "in_progress", "done"]),
  notes: z.string().max(MAX_NOTES),
  generator: z.string(),
  params: z.record(z.string(), z.union([z.number(), z.string(), z.boolean()])),
  members: z.array(memberSchema).max(MAX_PIECES),
  panels: panelList(MAX_PANELS),
  manualItems: z.array(itemSchema).max(MAX_ITEMS),
  laborHours: amount,
  laborRate: amount.nullable(),
  overheadPct: amount.nullable(),
  markupPct: amount.nullable(),
  extraFee: amount,
  steelPricing: z.enum(["bars", "net"]),
  // Defaults let a save left here unsent from before these fields still go through.
  laborMode: z.enum(["hours", "fixed"]).default("hours"),
  laborFixed: amount.nullable().default(null),
});

export type SavePayload = z.infer<typeof saveSchema>;

const saveOptions = z
  .object({
    quiet: z.boolean().optional(),
    /** The mark this save leaves on the project. */
    saveId: z.string().min(1).max(64).optional(),
    /** The marks the page knows of (null: never saved). A project with another one was changed elsewhere. */
    seen: z.array(z.string().max(64).nullable()).max(50).optional(),
  })
  .optional();

export type SaveOptions = z.infer<typeof saveOptions>;
export type SaveResult = { id: number } | { error: string; reason?: "signedOut" | "conflict" };

/**
 * Saves a project. With `quiet`, an existing project is updated without revalidating any path:
 * revalidation re-renders the open page, which would remount the workspace and drop its
 * editing state, undo history and selection. Autosave uses this; every page reads the database
 * on request, so other pages still show the saved data.
 *
 * Someone no longer signed in gets an error and not the sign-in page, which would take the open
 * project and its unsaved changes away. With `seen`, a project changed by another page is left alone.
 */
export async function saveProject(input: SavePayload, opts?: SaveOptions): Promise<SaveResult> {
  const options = saveOptions.safeParse(opts).data;
  const user = await (options?.quiet ? getSessionQuietly() : getSession());
  if (!user) return { error: "Prijava je istekla, pa izmene nisu sačuvane.", reason: "signedOut" };
  const { id: userId, email } = user;
  const parsed = saveSchema.safeParse(input);
  if (!parsed.success) return { error: saveProblem(parsed.error.issues[0], input) };
  const data = parsed.data;
  if (data.id > MAX_ID) return { error: "Projekat ne postoji." };

  const [existing] = await db.select().from(projects).where(eq(projects.id, data.id));
  // Someone else's project answers the same as a missing one, so ids reveal nothing.
  const isTemplate = existing?.status === "template" && existing.userId === null;
  if (!existing || (existing.userId !== userId && !isTemplate)) return { error: "Projekat ne postoji." };
  // A project can become custom; going back to a generator only happens when "Otkaži" undoes a
  // conversion that autosave already stored, so the generator just has to exist.
  if (data.generator !== existing.generator && data.generator !== CUSTOM && !getGenerator(data.generator)) {
    return { error: "Nepoznat tip projekta." };
  }

  let members: MemberDraft[];
  let items: ItemDraft[];
  if (data.generator === CUSTOM) {
    members = data.members;
    items = [];
  } else {
    // Only a generator needs the price list; a drawn project is saved as it is.
    const { profiles, catalog } = await loadCatalog(userId);
    try {
      const out = materialize(data.generator, data.params, profiles, catalog);
      members = out.members;
      items = out.items;
    } catch (e) {
      return { error: e instanceof Error ? e.message : "Greška u generisanju projekta." };
    }
  }
  items = [...items, ...data.manualItems.map((i) => ({ ...i, generated: false }))];

  const values = {
    name: data.name,
    customerName: data.customerName,
    notes: data.notes,
    generator: data.generator,
    params: data.generator === CUSTOM ? {} : data.params,
    panels: data.generator === CUSTOM ? data.panels : [],
    laborHours: data.laborHours,
    laborRate: data.laborRate,
    overheadPct: data.overheadPct,
    markupPct: data.markupPct,
    extraFee: data.extraFee,
    steelPricing: data.steelPricing,
    laborMode: data.laborMode,
    laborFixed: data.laborFixed,
    updatedAt: new Date(),
  };

  // A template is never changed: saving it makes the user's own copy.
  const createCopy = data.asNew || isTemplate;
  const id = await db.transaction(async (tx) => {
    if (!createCopy && options?.seen) {
      const [now] = await tx.select({ saveId: projects.saveId }).from(projects).where(eq(projects.id, data.id)).for("update");
      if (now && !options.seen.includes(now.saveId)) return null;
    }
    const projectId = createCopy
      ? (
          await tx
            .insert(projects)
            .values({
              ...values,
              description: existing.description,
              category: existing.category,
              status: data.status,
              userId,
              sourceId: isTemplate ? existing.id : existing.sourceId,
            })
            .returning({ id: projects.id })
        )[0].id
      : (
          await tx
            .update(projects)
            .set({ ...values, status: data.status, saveId: options?.saveId ?? crypto.randomUUID() })
            .where(and(eq(projects.id, data.id), eq(projects.userId, userId)))
            .returning({ id: projects.id })
        )[0].id;
    await writeProjectContents(tx, projectId, userId, members, items);
    return projectId;
  });
  if (id === null) return { error: "Projekat je u međuvremenu izmenjen na drugom mestu (druga kartica ili drugi uređaj).", reason: "conflict" };

  if (createCopy) await logEvent("project_created", { userId, who: email });
  if (options?.quiet && !createCopy) return { id };
  revalidatePath("/");
  revalidatePath(`/projekti/${id}`);
  return { id };
}

/** Called when leaving a project that autosaved quietly, so cached copies of its pages are dropped. */
export async function revalidateProject(id: number) {
  await requireUserId();
  if (!Number.isInteger(id) || id <= 0 || id > MAX_ID) return;
  revalidatePath("/");
  revalidatePath(`/projekti/${id}`);
}

export async function deleteProject(id: number) {
  const { id: userId, email } = await getCurrentUser();
  // Templates have no owner, so the owner check also keeps them from being deleted.
  const gone = await db
    .delete(projects)
    .where(and(eq(projects.id, id), eq(projects.userId, userId)))
    .returning({ id: projects.id });
  if (gone.length) await logEvent("project_deleted", { userId, who: email });
  revalidatePath("/");
  redirect("/");
}

const projectId = z.number().int().positive().max(MAX_ID);
const NO_PROJECT = { error: "Projekat ne postoji." } as const;

/** A row without the given columns, to insert it again as a new one. */
function without<T extends object, K extends keyof T>(row: T, ...keys: K[]): Omit<T, K> {
  return Object.fromEntries(Object.entries(row).filter(([k]) => !keys.includes(k as K))) as Omit<T, K>;
}

/** A copy of one of the user's projects, with its drawing, items and price, named "… (kopija)" and back to "U pripremi". */
export async function duplicateProject(id: number): Promise<{ id: number } | { error: string }> {
  const { id: userId, email } = await getCurrentUser();
  if (!projectId.safeParse(id).success) return NO_PROJECT;
  const copy = await db.transaction(async (tx) => {
    const [source] = await tx
      .select()
      .from(projects)
      .where(and(eq(projects.id, id), eq(projects.userId, userId), ne(projects.status, "template")));
    if (!source) return null;
    const [row] = await tx
      .insert(projects)
      .values({
        ...without(source, "id", "createdAt", "updatedAt", "saveId"),
        name: `${source.name} (kopija)`.slice(0, MAX_NAME),
        status: "draft",
      })
      .returning({ id: projects.id });
    const members = await tx.select().from(projectMembers).where(eq(projectMembers.projectId, id));
    if (members.length) await tx.insert(projectMembers).values(members.map((m) => ({ ...without(m, "id"), projectId: row.id })));
    const items = await tx.select().from(projectItems).where(eq(projectItems.projectId, id));
    if (items.length) await tx.insert(projectItems).values(items.map((i) => ({ ...without(i, "id"), projectId: row.id })));
    return row.id;
  });
  if (copy === null) return NO_PROJECT;
  await logEvent("project_created", { userId, who: email });
  revalidatePath("/");
  return { id: copy };
}

/**
 * Changes a project's name or status from the list. A new save mark tells a page open on the
 * project elsewhere that it changed, so its autosave does not quietly put the old name back.
 */
async function changeProject(id: number, change: { name: string } | { status: SavePayload["status"] }): Promise<{ ok: true } | { error: string }> {
  const userId = await requireUserId();
  if (!projectId.safeParse(id).success) return NO_PROJECT;
  const done = await db
    .update(projects)
    .set({ ...change, saveId: crypto.randomUUID(), updatedAt: new Date() })
    .where(and(eq(projects.id, id), eq(projects.userId, userId), ne(projects.status, "template")))
    .returning({ id: projects.id });
  if (!done.length) return NO_PROJECT;
  revalidatePath("/");
  revalidatePath(`/projekti/${id}`);
  return { ok: true };
}

export async function renameProject(id: number, name: string) {
  const parsed = saveSchema.shape.name.safeParse(name);
  if (!parsed.success) return { error: `Naziv mora imati od 1 do ${MAX_NAME} znakova.` };
  return changeProject(id, { name: parsed.data });
}

export async function setProjectStatus(id: number, status: SavePayload["status"]) {
  const parsed = saveSchema.shape.status.safeParse(status);
  if (!parsed.success) return { error: "Nepoznat status." };
  return changeProject(id, { status: parsed.data });
}

export async function createCustomProject() {
  const { id: userId, email } = await getCurrentUser();
  const [row] = await db
    .insert(projects)
    .values({
      name: "Novi ručni projekat",
      description: "Projekat sa ručno unetim delovima.",
      category: "Ostalo",
      status: "draft",
      generator: CUSTOM,
      params: {},
      laborHours: 2,
      userId,
    })
    .returning({ id: projects.id });

  await logEvent("project_created", { userId, who: email });
  revalidatePath("/");
  redirect(`/projekti/${row.id}`);
}

const businessSchema = z.object({ name: z.string().max(120), details: z.string().max(600) });

/** Saves the workshop name and details printed at the top of customer quotes. */
export async function saveBusinessInfo(input: z.infer<typeof businessSchema>): Promise<{ ok: true } | { error: string }> {
  const userId = await requireUserId();
  const parsed = businessSchema.safeParse(input);
  if (!parsed.success) return { error: "Tekst je predugačak." };
  await db.update(settings).set({ businessName: parsed.data.name.trim(), businessDetails: parsed.data.details.trim() }).where(eq(settings.userId, userId));
  return { ok: true };
}

// ---- "Moji delovi": saved parts ----

const partName = z.string().trim().min(1, "Upiši naziv dela.").max(120, "Naziv je predugačak.");
const partSchema = z.object({ name: partName, members: z.array(memberSchema).min(1).max(500), panels: panelList(200).optional() });

/** The user's saved parts, the last changed first. */
export async function listParts(): Promise<PartRow[]> {
  const userId = await requireUserId();
  const rows = await db.select().from(parts).where(eq(parts.userId, userId)).orderBy(desc(parts.updatedAt));
  const jar = await cookies();
  activatePrefs(`${jar.get(LANG_COOKIE)?.value}-${jar.get(UNITS_COOKIE)?.value}`);
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    members: localPieces(r.members),
    panels: r.panels && localPlates(r.panels),
    updatedAt: r.updatedAt.toISOString(),
  }));
}

/** Saves pieces as a part; a part of the same name is replaced. */
export async function savePart(input: z.infer<typeof partSchema>): Promise<{ id: number } | { error: string }> {
  const userId = await requireUserId();
  const parsed = partSchema.safeParse(input);
  if (!parsed.success) return { error: saveProblem(parsed.error.issues[0], input) };
  const { name, members } = parsed.data;
  const panels = parsed.data.panels ?? [];
  const [old] = await db
    .select({ id: parts.id })
    .from(parts)
    .where(and(eq(parts.userId, userId), eq(parts.name, name)));
  if (old) {
    await db.update(parts).set({ members, panels, updatedAt: new Date() }).where(eq(parts.id, old.id));
    return { id: old.id };
  }
  const [row] = await db.insert(parts).values({ userId, name, members, panels }).returning({ id: parts.id });
  return { id: row.id };
}

export async function renamePart(id: number, name: string): Promise<{ ok: true } | { error: string }> {
  const userId = await requireUserId();
  const parsed = partName.safeParse(name);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Naziv nije ispravan." };
  const [taken] = await db
    .select({ id: parts.id })
    .from(parts)
    .where(and(eq(parts.userId, userId), eq(parts.name, parsed.data), ne(parts.id, id)));
  if (taken) return { error: `Već imaš deo „${parsed.data}“.` };
  await db
    .update(parts)
    .set({ name: parsed.data, updatedAt: new Date() })
    .where(and(eq(parts.id, id), eq(parts.userId, userId)));
  return { ok: true };
}

export async function deletePart(id: number): Promise<void> {
  const userId = await requireUserId();
  await db.delete(parts).where(and(eq(parts.id, id), eq(parts.userId, userId)));
}
