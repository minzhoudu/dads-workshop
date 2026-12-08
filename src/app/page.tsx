import { Suspense } from "react";
import { listProjects } from "@/db/queries";
import { ProjectsBrowser } from "@/components/ProjectsBrowser";

export default function HomePage() {
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold">Projekti</h1>
        <p className="mt-1 text-sm text-steel-300">
          Izaberite gotov projekat i prilagodite mere, ili otvorite neki od svojih projekata.
        </p>
      </div>
      <Suspense fallback={<ListSkeleton />}>
        <ProjectList />
      </Suspense>
    </div>
  );
}

async function ProjectList() {
  const rows = await listProjects();
  return (
    <ProjectsBrowser
      projects={rows.map((r) => ({
        id: r.id,
        name: r.name,
        description: r.description,
        category: r.category,
        status: r.status,
        customerName: r.customerName,
        generator: r.generator,
      }))}
    />
  );
}

function ListSkeleton() {
  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {Array.from({ length: 6 }, (_, i) => (
        <div key={i} className="card h-32 animate-pulse" />
      ))}
    </div>
  );
}
