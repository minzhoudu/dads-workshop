import { tr } from "@/lib/i18n";
import { localCard } from "@/lib/i18n/project";
import { activatePrefs } from "@/lib/i18n/server";
import { prefs } from "next/root-params";
import Link from "next/link";
import { Suspense } from "react";
import { listProjects } from "@/db/queries";
import { getCurrentUser } from "@/lib/session";
import { GridSkeleton } from "@/components/GridSkeleton";
import { ProjectGrid } from "@/components/ProjectGrid";

export default async function HomePage() {
  activatePrefs(await prefs());
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold">{tr("Moji projekti")}</h1>
          <p className="mt-1 text-sm text-steel-300">{tr("Poslovi za kupce, ponude i projekti u izradi.")}</p>
        </div>
        <Link href="/novi" className="btn btn-primary">
          {tr("+ Novi projekat")}
        </Link>
      </div>
      <Suspense fallback={<GridSkeleton />}>
        <MyProjects />
      </Suspense>
    </div>
  );
}

async function MyProjects() {
  const rows = await listProjects("mine", (await getCurrentUser()).id);
  activatePrefs(await prefs());
  return (
    <ProjectGrid
      projects={rows.map(localCard)}
      menu
      emptyMessage={
        <>
          {tr("Još nemate projekata.")}{" "}
          <Link href="/novi" className="text-spark-400 underline">
            {tr("Napravite prvi")}
          </Link>{" "}
          {tr("– izaberite najsličniji gotov projekat i prilagodite mere.")}
        </>
      }
    />
  );
}
