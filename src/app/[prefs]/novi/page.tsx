import { tr } from "@/lib/i18n";
import { localCard } from "@/lib/i18n/project";
import { activatePrefs } from "@/lib/i18n/server";
import { prefs } from "next/root-params";
import { Suspense } from "react";
import { createCustomProject } from "@/app/actions";
import { GridSkeleton } from "@/components/GridSkeleton";
import { SubmitButton } from "@/components/ui/Spinner";
import { ProjectGrid } from "@/components/ProjectGrid";
import { listProjects } from "@/db/queries";
import { getCurrentUser } from "@/lib/session";

export default async function NewProjectPage() {
  activatePrefs(await prefs());
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold">{tr("Novi projekat")}</h1>
        <p className="mt-1 text-sm text-steel-300">
          {tr("Izaberite najsličniji gotov projekat i prilagodite mere, pa ga sačuvajte kao svoj. Za nešto sasvim drugačije počnite od praznog projekta.")}
        </p>
      </div>

      <form action={createCustomProject} className="card flex flex-wrap items-center justify-between gap-4 border-dashed">
        <div>
          <h2 className="font-semibold">{tr("Prazan ručni projekat")}</h2>
          <p className="mt-1 max-w-2xl text-sm text-steel-400">
            {tr("Sami dodajete šipke i ramove sa tačnim koordinatama. Skica, krojna lista i cena se računaju isto kao kod gotovih projekata.")}
          </p>
        </div>
        <SubmitButton className="btn btn-ghost" pendingLabel={tr("Pravim projekat…")}>
          {tr("Napravi prazan projekat")}
        </SubmitButton>
      </form>

      <div>
        <h2 className="mb-3 text-xs font-semibold uppercase tracking-[0.14em] text-spark-400">{tr("Kreni od gotovog projekta")}</h2>
        <Suspense fallback={<GridSkeleton />}>
          <Templates />
        </Suspense>
      </div>
    </div>
  );
}

async function Templates() {
  const rows = await listProjects("templates", (await getCurrentUser()).id);
  activatePrefs(await prefs());
  return <ProjectGrid projects={rows.map(localCard)} grouped emptyMessage={tr("Nema gotovih projekata – pokrenite `npm run db:seed`.")} />;
}
