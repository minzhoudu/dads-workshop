"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { deleteProject, duplicateProject, renameProject, setProjectStatus, type SavePayload } from "@/app/actions";
import { ContextMenu, type MenuItem } from "@/components/sketch/ContextMenu";
import { askConfirm, showMessage } from "@/components/ui/dialogs";
import { Modal } from "@/components/ui/Modal";
import { BusyOverlay } from "@/components/ui/Spinner";
import { statusLabels } from "@/lib/format";
import { MAX_NAME } from "@/lib/limits";
import { reach } from "@/lib/reach";
import type { ProjectCard } from "./ProjectGrid";

type Status = SavePayload["status"];
const STATUSES: Status[] = ["draft", "quoted", "in_progress", "done"];

/** Where the menu of a project card is open: the project and the point on screen. */
export interface MenuAt {
  project: ProjectCard;
  x: number;
  y: number;
}

/**
 * What can be done with one of the user's projects from the list, on a right click or the "⋮"
 * button: open, rename, copy, change the status, remove.
 */
export function ProjectMenu({ at, onClose }: { at: MenuAt | null; onClose: () => void }) {
  const router = useRouter();
  const [renaming, setRenaming] = useState<ProjectCard | null>(null);
  const [busy, startBusy] = useTransition();
  const [busyLabel, setBusyLabel] = useState("");

  function run(label: string, call: () => Promise<unknown>, failed: string) {
    setBusyLabel(label);
    startBusy(async () => {
      const res = await reach(call);
      if (res && typeof res === "object" && "error" in res) await showMessage({ title: failed, message: String(res.error) });
    });
  }

  function items(p: ProjectCard): MenuItem[] {
    const status = p.status as Status;
    return [
      { label: "Otvori", onClick: () => router.push(`/projekti/${p.id}`) },
      { label: "Otvori u novoj kartici", onClick: () => window.open(`/projekti/${p.id}`, "_blank", "noopener") },
      "separator",
      { label: "Preimenuj…", onClick: () => setRenaming(p) },
      { label: "Dupliraj", onClick: () => run("Dupliram projekat…", () => duplicateProject(p.id), "Projekat nije dupliran") },
      {
        label: "Status",
        items: STATUSES.map((s) => ({
          label: `${s === status ? "✓ " : " "}${statusLabels[s]}`,
          disabled: s === status,
          onClick: () => run("Menjam status…", () => setProjectStatus(p.id, s), "Status nije promenjen"),
        })),
      },
      "separator",
      {
        label: "Ukloni…",
        danger: true,
        onClick: async () => {
          const ok = await askConfirm({
            title: "Obrisati projekat?",
            message: `„${p.name}“ se briše zajedno sa crtežom, krojnom listom i cenom. Brisanje ne može da se poništi.`,
            confirmLabel: "Obriši",
            danger: true,
          });
          if (ok) run("Brišem projekat…", () => deleteProject(p.id), "Projekat nije obrisan");
        },
      },
    ];
  }

  return (
    <>
      {at && <ContextMenu x={at.x} y={at.y} items={items(at.project)} onClose={onClose} />}
      {renaming && (
        <RenameDialog
          project={renaming}
          onClose={() => setRenaming(null)}
          onSave={(name) => {
            setRenaming(null);
            if (name !== renaming.name) run("Menjam naziv…", () => renameProject(renaming.id, name), "Naziv nije promenjen");
          }}
        />
      )}
      {busy && <BusyOverlay label={busyLabel} />}
    </>
  );
}

function RenameDialog({ project, onClose, onSave }: { project: ProjectCard; onClose: () => void; onSave: (name: string) => void }) {
  const [name, setName] = useState(project.name);
  const ok = name.trim().length > 0;
  return (
    <Modal label="Preimenuj projekat" className="max-w-md space-y-4" onClose={onClose} onSubmit={() => ok && onSave(name.trim())}>
      <h2 className="text-lg font-semibold">Preimenuj projekat</h2>
      <label className="block">
        <span className="label">Naziv</span>
        <input
          className="input w-full"
          value={name}
          maxLength={MAX_NAME}
          autoFocus
          onFocus={(e) => e.target.select()}
          onChange={(e) => setName(e.target.value)}
        />
      </label>
      <div className="flex justify-end gap-2">
        <button type="button" className="btn btn-ghost" onClick={onClose}>
          Otkaži
        </button>
        <button className="btn btn-primary" disabled={!ok}>
          Sačuvaj
        </button>
      </div>
    </Modal>
  );
}
