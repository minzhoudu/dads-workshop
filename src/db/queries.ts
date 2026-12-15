import { and, asc, desc, eq, isNull, ne, or, type Column } from "drizzle-orm";
import type { CatalogItemLite, ItemDraft, MemberDraft, ProfileLite, SettingsLite } from "@/lib/types";
import { groupsAsAssemblies } from "@/lib/generators";
import { db } from "./index";
import { provisionUser } from "./provision";
import { catalogItems, profiles, projectItems, projectMembers, projects, settings } from "./schema";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/**
 * Rows belonging to `owner`. A null owner means the shared rows: the defaults new users copy,
 * and the price list the shared templates were built from.
 */
const ownedBy = (col: Column, owner: string | null) => (owner ? eq(col, owner) : isNull(col));

/** A user's price list and settings, or the shared ones with a null owner. */
export async function loadCatalog(
  owner: string | null,
  retry = true,
): Promise<{
  profiles: ProfileLite[];
  catalog: CatalogItemLite[];
  settings: SettingsLite;
}> {
  const [profileRows, catalogRows, settingsRows] = await Promise.all([
    db
      .select()
      .from(profiles)
      .where(ownedBy(profiles.userId, owner))
      .orderBy(asc(profiles.kind), asc(profiles.widthMm), asc(profiles.heightMm), asc(profiles.thicknessMm)),
    db.select().from(catalogItems).where(ownedBy(catalogItems.userId, owner)).orderBy(asc(catalogItems.category), asc(catalogItems.name)),
    db.select().from(settings).where(ownedBy(settings.userId, owner)),
  ]);
  const s = settingsRows[0];
  // Provisioning runs when the account is approved; should it ever have failed, it is finished here.
  if (!s && owner && retry) {
    await provisionUser(owner);
    return loadCatalog(owner, false);
  }
  if (!s) throw new Error("Podešavanja nisu inicijalizovana – pokrenite `npm run db:seed`.");
  return {
    profiles: profileRows,
    catalog: catalogRows,
    settings: {
      currency: s.currency,
      laborRate: s.laborRate,
      overheadPct: s.overheadPct,
      markupPct: s.markupPct,
      kerfMm: s.kerfMm,
      businessName: s.businessName,
      businessDetails: s.businessDetails,
    },
  };
}

/** The shared templates, or the user's own projects. */
export async function listProjects(kind: "templates" | "mine", userId: string) {
  return db
    .select({
      id: projects.id,
      name: projects.name,
      description: projects.description,
      category: projects.category,
      status: projects.status,
      customerName: projects.customerName,
      generator: projects.generator,
      updatedAt: projects.updatedAt,
    })
    .from(projects)
    .where(kind === "templates" ? eq(projects.status, "template") : and(eq(projects.userId, userId), ne(projects.status, "template")))
    .orderBy(kind === "templates" ? asc(projects.name) : desc(projects.updatedAt));
}

/** A project the user may open: one of their own, or a shared template. */
export async function getProject(id: number, userId: string) {
  const project = await db.query.projects.findFirst({
    where: and(eq(projects.id, id), or(eq(projects.userId, userId), eq(projects.status, "template"))),
    with: {
      members: { with: { profile: true }, orderBy: [asc(projectMembers.sortOrder)] },
      items: { with: { catalogItem: true }, orderBy: [asc(projectItems.sortOrder)] },
    },
  });
  if (!project) return null;

  const members: MemberDraft[] = project.members.map((m) => ({
    group: m.groupName,
    ...(m.assembly && { assembly: m.assembly }),
    label: m.label,
    profileCode: m.profile.code,
    a: [m.x1, m.y1, m.z1],
    b: [m.x2, m.y2, m.z2],
    ...(m.miterA && { miterA: true }),
    ...(m.miterB && { miterB: true }),
    ...(m.fitA && { fitA: true }),
    ...(m.fitB && { fitB: true }),
    ...(m.turned && { turned: true }),
    ...(m.rollDeg !== 0 && { roll: m.rollDeg }),
    ...(m.holes.length > 0 && { holes: m.holes }),
    ...(m.fittings.length > 0 && { fittings: m.fittings }),
  }));
  const items: ItemDraft[] = project.items.map((i) => ({
    catalogCode: i.catalogItem?.code ?? null,
    name: i.name,
    quantity: i.quantity,
    unit: i.unit,
    unitPrice: i.unitPrice,
    generated: i.generated,
  }));
  const drawing = groupsAsAssemblies(project.generator ?? "", members, project.panels);
  return { ...project, members: drawing.members, panels: drawing.panels, items };
}

export type ProjectDetail = NonNullable<Awaited<ReturnType<typeof getProject>>>;

/** Replaces a project's members and items, linking them to the owner's profiles and catalog entries. */
export async function writeProjectContents(tx: Tx, projectId: number, owner: string | null, members: MemberDraft[], items: ItemDraft[]) {
  const [profileRows, catalogRows] = await Promise.all([
    tx.select({ id: profiles.id, code: profiles.code }).from(profiles).where(ownedBy(profiles.userId, owner)),
    tx.select({ id: catalogItems.id, code: catalogItems.code }).from(catalogItems).where(ownedBy(catalogItems.userId, owner)),
  ]);
  const profileId = new Map(profileRows.map((p) => [p.code, p.id]));
  const catalogId = new Map(catalogRows.map((c) => [c.code, c.id]));

  await tx.delete(projectMembers).where(eq(projectMembers.projectId, projectId));
  await tx.delete(projectItems).where(eq(projectItems.projectId, projectId));

  if (members.length) {
    await tx.insert(projectMembers).values(
      members.map((m, i) => {
        const pid = profileId.get(m.profileCode);
        if (!pid) throw new Error(`Nepoznat profil: ${m.profileCode}`);
        return {
          projectId,
          profileId: pid,
          groupName: m.group,
          assembly: m.assembly || null,
          label: m.label,
          x1: m.a[0],
          y1: m.a[1],
          z1: m.a[2],
          x2: m.b[0],
          y2: m.b[1],
          z2: m.b[2],
          miterA: !!m.miterA,
          miterB: !!m.miterB,
          fitA: !!m.fitA,
          fitB: !!m.fitB,
          turned: !!m.turned,
          rollDeg: m.roll ?? 0,
          holes: m.holes ?? [],
          fittings: m.fittings ?? [],
          sortOrder: i,
        };
      }),
    );
  }
  if (items.length) {
    await tx.insert(projectItems).values(
      items.map((it, i) => ({
        projectId,
        catalogItemId: it.catalogCode ? (catalogId.get(it.catalogCode) ?? null) : null,
        name: it.name,
        quantity: it.quantity,
        unit: it.unit,
        unitPrice: it.unitPrice,
        generated: it.generated,
        sortOrder: i,
      })),
    );
  }
}
