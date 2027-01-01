"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import type { SavePayload } from "@/app/actions";
import { askConfirm } from "@/components/ui/dialogs";
import { ProjectWorkspace, type WorkspaceProject } from "@/components/workspace/ProjectWorkspace";
import { WorkspaceServerContext, type WorkspaceServer } from "@/components/workspace/server";
import { catalogSeeds, profileSeeds, settingsSeed, templateSeeds } from "@/db/seed-data";
import { DINARS, EUR_RATE } from "@/lib/currency";
import { CUSTOM } from "@/lib/generators";
import { localTitle, tr, tx } from "@/lib/i18n";
import { usePrefs } from "@/lib/i18n/client";
import { localCatalog, localProfiles } from "@/lib/i18n/project";
import { materialize } from "@/lib/materialize";
import type { PartRow } from "@/lib/parts";
import type { ProfileLite } from "@/lib/types";
import { DEMO_CHOICES } from "./demoProjects";

/*
 * What the visitor changed, by project. It lives as long as the page is not loaded again, so going
 * from one project to another and back loses nothing, and nothing is ever stored.
 */
const changes = new Map<number, SavePayload>();
let parts: PartRow[] = [];
let lastPartId = 0;

/** The prices a new user starts with. */
const PROFILES: ProfileLite[] = profileSeeds.map((p, i) => ({ stockLengthMm: 6000, ...p, id: i + 1 }));
const CATALOG = catalogSeeds.map((c, i) => ({ ...c, id: i + 1 }));

/** Below zero, where no stored project can be: the views of a project are remembered by its id. */
const idOf = (choice: string) => -1 - DEMO_CHOICES.indexOf(choice as (typeof DEMO_CHOICES)[number]);

function demoProject(choice: string): WorkspaceProject {
  const template = templateSeeds.find((t) => t.name === choice);
  return {
    id: idOf(choice),
    name: template ? localTitle(template.name) : tr("Moj prvi projekat"),
    description: template ? tx(template.description) : "",
    category: template?.category ?? "Ostalo",
    status: "draft",
    customerName: "",
    generator: template?.generator ?? CUSTOM,
    params: template?.params ?? {},
    laborHours: template ? materialize(template.generator, template.params, PROFILES, CATALOG).laborHours : 2,
    laborRate: null,
    overheadPct: null,
    markupPct: null,
    extraFee: 0,
    steelPricing: "bars",
    laborMode: "hours",
    laborFixed: null,
    notes: "",
    saveId: null,
    members: [],
    panels: [],
    items: [],
  };
}

/** The real workspace on one of the demo's projects, with this page's memory in place of the server. */
export default function DemoWorkspace({ choice }: { choice: string }) {
  usePrefs();
  const [business, setBusiness] = useState({ name: "", details: "" });
  const [restarts, setRestarts] = useState(0);
  const project = useMemo(() => demoProject(choice), [choice]);
  const [profiles] = useState(() => localProfiles(PROFILES));
  const [catalog] = useState(() => localCatalog(CATALOG));

  const [server] = useState<WorkspaceServer>(() => ({
    listParts: async () => parts,
    savePart: async ({ name, members, panels = [] }) => {
      const id = parts.find((p) => p.name === name)?.id ?? ++lastPartId;
      parts = [{ id, name, members, panels, updatedAt: new Date().toISOString() } as PartRow, ...parts.filter((p) => p.id !== id)];
      return { id };
    },
    renamePart: async (id, name) => {
      if (parts.some((p) => p.id !== id && p.name === name)) return { error: tr("Već imaš deo „{0}“.", name) };
      parts = parts.map((p) => (p.id === id ? { ...p, name } : p));
      return { ok: true };
    },
    deletePart: async (id) => {
      parts = parts.filter((p) => p.id !== id);
    },
    saveBusinessInfo: async (info) => {
      setBusiness(info);
      return { ok: true };
    },
  }));

  async function restart() {
    const ok = await askConfirm({
      title: tr("Vratiti na početak?"),
      message: tr("Izmene na ovom projektu se gube."),
      confirmLabel: tr("Vrati na početak"),
    });
    if (!ok) return;
    changes.delete(project.id);
    setRestarts((n) => n + 1);
  }

  return (
    <WorkspaceServerContext value={server}>
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-spark-500/30 bg-spark-500/5 px-4 py-2.5 text-sm text-spark-200">
        <p>{tr("Ovo je proba: ništa se ne čuva i sve nestaje kad ponovo učitaš stranicu.")}</p>
        <div className="flex flex-wrap gap-2">
          <button className="btn btn-ghost" onClick={restart}>
            {tr("Vrati na početak")}
          </button>
          <Link href="/registracija" className="btn btn-primary">
            {tr("Napravi nalog")}
          </Link>
        </div>
      </div>
      <ProjectWorkspace
        key={`${project.id}-${restarts}`}
        project={project}
        profiles={profiles}
        catalog={catalog}
        settings={{ ...settingsSeed, currency: DINARS, eurRate: EUR_RATE, businessName: business.name, businessDetails: business.details }}
        demo={changes}
      />
    </WorkspaceServerContext>
  );
}
