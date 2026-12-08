import { asc, desc, eq, ne } from "drizzle-orm";
import type { CatalogItemLite, ItemDraft, MemberDraft, ProfileLite, SettingsLite } from "@/lib/types";
import { db } from "./index";
import { catalogItems, profiles, projectItems, projectMembers, projects, settings } from "./schema";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

export async function loadCatalog(): Promise<{
  profiles: ProfileLite[];
  catalog: CatalogItemLite[];
  settings: SettingsLite;
}> {
  const [profileRows, catalogRows, settingsRows] = await Promise.all([
    db.select().from(profiles).orderBy(asc(profiles.kind), asc(profiles.widthMm), asc(profiles.heightMm), asc(profiles.thicknessMm)),
    db.select().from(catalogItems).orderBy(asc(catalogItems.category), asc(catalogItems.name)),
    db.select().from(settings).where(eq(settings.id, 1)),
  ]);
  const s = settingsRows[0];
  if (!s) throw new Error("Podešavanja nisu inicijalizovana – pokrenite `npm run db:seed`.");
  return {
    profiles: profileRows,
    catalog: catalogRows,
    settings: { currency: s.currency, laborRate: s.laborRate, overheadPct: s.overheadPct, markupPct: s.markupPct, kerfMm: s.kerfMm },
  };
}

export async function listProjects(kind: "templates" | "mine") {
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
    .where(kind === "templates" ? eq(projects.status, "template") : ne(projects.status, "template"))
    .orderBy(kind === "templates" ? asc(projects.name) : desc(projects.updatedAt));
}

export async function getProject(id: number) {
  const project = await db.query.projects.findFirst({
    where: eq(projects.id, id),
    with: {
      members: { with: { profile: true }, orderBy: [asc(projectMembers.sortOrder)] },
      items: { with: { catalogItem: true }, orderBy: [asc(projectItems.sortOrder)] },
    },
  });
  if (!project) return null;

  const members: MemberDraft[] = project.members.map((m) => ({
    group: m.groupName,
    label: m.label,
    profileCode: m.profile.code,
    a: [m.x1, m.y1, m.z1],
    b: [m.x2, m.y2, m.z2],
  }));
  const items: ItemDraft[] = project.items.map((i) => ({
    catalogCode: i.catalogItem?.code ?? null,
    name: i.name,
    quantity: i.quantity,
    unit: i.unit,
    unitPrice: i.unitPrice,
    generated: i.generated,
  }));
  return { ...project, members, items };
}

export type ProjectDetail = NonNullable<Awaited<ReturnType<typeof getProject>>>;

/** Replaces a project's members and items. */
export async function writeProjectContents(tx: Tx, projectId: number, members: MemberDraft[], items: ItemDraft[]) {
  const [profileRows, catalogRows] = await Promise.all([
    tx.select({ id: profiles.id, code: profiles.code }).from(profiles),
    tx.select({ id: catalogItems.id, code: catalogItems.code }).from(catalogItems),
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
          label: m.label,
          x1: m.a[0],
          y1: m.a[1],
          z1: m.a[2],
          x2: m.b[0],
          y2: m.b[1],
          z2: m.b[2],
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
