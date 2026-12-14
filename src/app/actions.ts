"use server";

import { and, desc, eq, ne } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { db } from "@/db";
import { loadCatalog, writeProjectContents } from "@/db/queries";
import { parts, projects, settings } from "@/db/schema";
import { MAX_ASSEMBLY_PATH } from "@/lib/assembly";
import { CUSTOM, getGenerator } from "@/lib/generators";
import { logEvent } from "@/lib/events";
import { materialize } from "@/lib/materialize";
import { MAX_SHEET_PARTS, sheetPartCount } from "@/lib/panels";
import { getCurrentUser, requireUserId } from "@/lib/session";
import type { PartRow } from "@/lib/parts";
import type { ItemDraft, MemberDraft } from "@/lib/types";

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
});

const memberSchema = z.object({
  group: z.string().max(120),
  assembly: z.string().max(MAX_ASSEMBLY_PATH).optional(),
  label: z.string().max(120),
  profileCode: z.string().min(1),
  a: vec3,
  b: vec3,
  miterA: z.boolean().optional(),
  miterB: z.boolean().optional(),
  fitA: z.boolean().optional(),
  fitB: z.boolean().optional(),
  turned: z.boolean().optional(),
  roll: z.number().min(-360).max(360).optional(),
  holes: z.array(holeSchema).max(200).optional(),
  fittings: z.array(fittingSchema).max(100).optional(),
});

const panelSchema = z.object({
  group: z.string().max(120),
  assembly: z.string().max(MAX_ASSEMBLY_PATH).optional(),
  label: z.string().max(120),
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
        .array(z.object({ x: z.number().min(-1).max(30000), y: z.number().min(-1).max(30000), r: z.number().min(0).max(5000).optional(), c: z.number().min(0).max(5000).optional() }))
        .min(3)
        .max(200)
        .optional(),
      holes: z.array(z.object({ x: z.number().min(-1).max(30000), y: z.number().min(-1).max(30000), d: z.number().min(0.5).max(2000) })).max(500),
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
  name: z.string().min(1).max(200),
  quantity: z.number().min(0),
  unit: z.string().max(20),
  unitPrice: z.number().min(0),
});

const saveSchema = z.object({
  id: z.number().int().positive(),
  asNew: z.boolean(),
  name: z.string().trim().min(1).max(200),
  customerName: z.string().max(200),
  status: z.enum(["draft", "quoted", "in_progress", "done"]),
  notes: z.string().max(5000),
  generator: z.string(),
  params: z.record(z.string(), z.union([z.number(), z.string(), z.boolean()])),
  members: z.array(memberSchema).max(2000),
  panels: panelList(500),
  manualItems: z.array(itemSchema).max(500),
  laborHours: z.number().min(0),
  laborRate: z.number().min(0).nullable(),
  overheadPct: z.number().min(0).nullable(),
  markupPct: z.number().min(0).nullable(),
  extraFee: z.number().min(0),
});

export type SavePayload = z.infer<typeof saveSchema>;

/**
 * Saves a project. With `quiet`, an existing project is updated without revalidating any path:
 * revalidation re-renders the open page, which would remount the workspace and drop its
 * editing state, undo history and selection. Autosave uses this; every page reads the database
 * on request, so other pages still show the saved data.
 */
export async function saveProject(input: SavePayload, opts?: { quiet?: boolean }): Promise<{ id: number } | { error: string }> {
  const { id: userId, email } = await getCurrentUser();
  const parsed = saveSchema.safeParse(input);
  if (!parsed.success) return { error: "Neispravni podaci: " + parsed.error.issues[0]?.message };
  const data = parsed.data;

  const [existing] = await db.select().from(projects).where(eq(projects.id, data.id));
  // Someone else's project answers the same as a missing one, so ids reveal nothing.
  const isTemplate = existing?.status === "template" && existing.userId === null;
  if (!existing || (existing.userId !== userId && !isTemplate)) return { error: "Projekat ne postoji." };
  // A project can become custom; going back to a generator only happens when "Otkaži" undoes a
  // conversion that autosave already stored, so the generator just has to exist.
  if (data.generator !== existing.generator && data.generator !== CUSTOM && !getGenerator(data.generator)) {
    return { error: "Nepoznat tip projekta." };
  }

  const { profiles, catalog } = await loadCatalog(userId);
  let members: MemberDraft[];
  let items: ItemDraft[];
  if (data.generator === CUSTOM) {
    members = data.members;
    items = [];
  } else {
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
    updatedAt: new Date(),
  };

  // A template is never changed: saving it makes the user's own copy.
  const createCopy = data.asNew || isTemplate;
  const id = await db.transaction(async (tx) => {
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
            .set({ ...values, status: data.status })
            .where(and(eq(projects.id, data.id), eq(projects.userId, userId)))
            .returning({ id: projects.id })
        )[0].id;
    await writeProjectContents(tx, projectId, userId, members, items);
    return projectId;
  });

  if (createCopy) await logEvent("project_created", { userId, who: email });
  if (opts?.quiet && !createCopy) return { id };
  revalidatePath("/");
  revalidatePath(`/projekti/${id}`);
  return { id };
}

/** Called when leaving a project that autosaved quietly, so cached copies of its pages are dropped. */
export async function revalidateProject(id: number) {
  await requireUserId();
  if (!Number.isInteger(id) || id <= 0) return;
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
  await db
    .update(settings)
    .set({ businessName: parsed.data.name.trim(), businessDetails: parsed.data.details.trim() })
    .where(eq(settings.userId, userId));
  return { ok: true };
}

// ---- "Moji delovi": saved parts ----

const partName = z.string().trim().min(1, "Upiši naziv dela.").max(120, "Naziv je predugačak.");
const partSchema = z.object({ name: partName, members: z.array(memberSchema).min(1).max(500), panels: panelList(200).optional() });

/** The user's saved parts, the last changed first. */
export async function listParts(): Promise<PartRow[]> {
  const userId = await requireUserId();
  const rows = await db.select().from(parts).where(eq(parts.userId, userId)).orderBy(desc(parts.updatedAt));
  return rows.map((r) => ({ id: r.id, name: r.name, members: r.members, panels: r.panels, updatedAt: r.updatedAt.toISOString() }));
}

/** Saves pieces as a part; a part of the same name is replaced. */
export async function savePart(input: z.infer<typeof partSchema>): Promise<{ id: number } | { error: string }> {
  const userId = await requireUserId();
  const parsed = partSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Deo nije ispravan." };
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
