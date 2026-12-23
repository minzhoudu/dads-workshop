import { notFound } from "next/navigation";
import { prefs } from "next/root-params";
import { Suspense } from "react";
import { getProject, loadCatalog } from "@/db/queries";
import { localTitle, tx } from "@/lib/i18n";
import { localCatalog, localItems, localPieces, localPlates, localProfiles } from "@/lib/i18n/project";
import { activatePrefs } from "@/lib/i18n/server";
import { MAX_ID } from "@/lib/limits";
import { getCurrentUser } from "@/lib/session";
import { ProjectWorkspace } from "@/components/workspace/ProjectWorkspace";

export default function ProjectPage({ params }: PageProps<"/[prefs]/projekti/[id]">) {
  return (
    <Suspense fallback={<WorkspaceSkeleton />}>
      <ProjectLoader params={params} />
    </Suspense>
  );
}

async function ProjectLoader({ params }: Pick<PageProps<"/[prefs]/projekti/[id]">, "params">) {
  const { id } = await params;
  const projectId = Number(id);
  if (!Number.isInteger(projectId) || projectId <= 0 || projectId > MAX_ID) notFound();

  const { id: userId } = await getCurrentUser();
  const [project, catalog] = await Promise.all([getProject(projectId, userId), loadCatalog(userId)]);
  if (!project) notFound();
  activatePrefs(await prefs());

  return (
    <ProjectWorkspace
      key={`${project.id}-${project.updatedAt.getTime()}`}
      project={{
        id: project.id,
        name: localTitle(project.name),
        description: tx(project.description),
        category: project.category,
        status: project.status,
        customerName: project.customerName,
        generator: project.generator,
        params: project.params as Record<string, string | number | boolean>,
        laborHours: project.laborHours,
        laborRate: project.laborRate,
        overheadPct: project.overheadPct,
        markupPct: project.markupPct,
        extraFee: project.extraFee,
        steelPricing: project.steelPricing,
        laborMode: project.laborMode,
        laborFixed: project.laborFixed,
        saveId: project.saveId,
        notes: project.notes,
        members: localPieces(project.members),
        panels: localPlates(project.panels ?? []),
        items: localItems(project.items),
      }}
      profiles={localProfiles(catalog.profiles)}
      catalog={localCatalog(catalog.catalog)}
      settings={catalog.settings}
    />
  );
}

function WorkspaceSkeleton() {
  return (
    <div className="space-y-4">
      <div className="h-8 w-80 animate-pulse rounded bg-steel-800" />
      <div className="grid gap-4 lg:grid-cols-[340px_1fr]">
        <div className="card h-96 animate-pulse" />
        <div className="blueprint h-96 animate-pulse rounded-lg" />
      </div>
    </div>
  );
}
