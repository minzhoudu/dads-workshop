"use server";

import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { db } from "@/db";
import { loadCatalog, writeProjectContents } from "@/db/queries";
import { projects } from "@/db/schema";
import { CUSTOM, getGenerator } from "@/lib/generators";
import { materialize } from "@/lib/materialize";
import type { ItemDraft, MemberDraft } from "@/lib/types";

const vec3 = z.tuple([z.number(), z.number(), z.number()]);

const memberSchema = z.object({
  group: z.string().max(120),
  label: z.string().max(120),
  profileCode: z.string().min(1),
  a: vec3,
  b: vec3,
});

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
  const parsed = saveSchema.safeParse(input);
  if (!parsed.success) return { error: "Neispravni podaci: " + parsed.error.issues[0]?.message };
  const data = parsed.data;

  const [existing] = await db.select().from(projects).where(eq(projects.id, data.id));
  if (!existing) return { error: "Projekat ne postoji." };
  // A project can become custom; going back to a generator only happens when "Otkaži" undoes a
  // conversion that autosave already stored, so the generator just has to exist.
  if (data.generator !== existing.generator && data.generator !== CUSTOM && !getGenerator(data.generator)) {
    return { error: "Nepoznat tip projekta." };
  }

  const { profiles, catalog } = await loadCatalog();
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
    laborHours: data.laborHours,
    laborRate: data.laborRate,
    overheadPct: data.overheadPct,
    markupPct: data.markupPct,
    extraFee: data.extraFee,
    updatedAt: new Date(),
  };

  const createCopy = data.asNew || existing.status === "template";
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
              sourceId: existing.status === "template" ? existing.id : existing.sourceId,
            })
            .returning({ id: projects.id })
        )[0].id
      : (await tx.update(projects).set({ ...values, status: data.status }).where(eq(projects.id, data.id)).returning({ id: projects.id }))[0].id;
    await writeProjectContents(tx, projectId, members, items);
    return projectId;
  });

  if (opts?.quiet && !createCopy) return { id };
  revalidatePath("/");
  revalidatePath(`/projekti/${id}`);
  return { id };
}

/** Called when leaving a project that autosaved quietly, so cached copies of its pages are dropped. */
export async function revalidateProject(id: number) {
  if (!Number.isInteger(id) || id <= 0) return;
  revalidatePath("/");
  revalidatePath(`/projekti/${id}`);
}

export async function deleteProject(id: number) {
  const [existing] = await db.select({ status: projects.status }).from(projects).where(eq(projects.id, id));
  if (!existing || existing.status === "template") return;
  await db.delete(projects).where(eq(projects.id, id));
  revalidatePath("/");
  redirect("/");
}

export async function createCustomProject() {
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
    })
    .returning({ id: projects.id });

  revalidatePath("/");
  redirect(`/projekti/${row.id}`);
}
