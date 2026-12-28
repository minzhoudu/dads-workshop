"use client";

import { tr } from "@/lib/i18n";
import { useEffect, useMemo, useState } from "react";
import { useWorkspaceServer } from "@/components/workspace/server";
import { askConfirm, showMessage } from "@/components/ui/dialogs";
import { Modal } from "@/components/ui/Modal";
import { Spinner } from "@/components/ui/Spinner";
import { fromGroups } from "@/lib/assembly";
import { mirrorPart } from "@/lib/mirror";
import { MAX_LABEL } from "@/lib/limits";
import { piecesWord, platesWord, type PartRow } from "@/lib/parts";
import { VIEWS, type ViewDef } from "@/lib/sketch/views";
import { reach } from "@/lib/reach";
import type { MemberDraft, PanelDraft, ProfileLite } from "@/lib/types";
import { PartPreview } from "./PartPreview";

const MIRRORS = [
  {
    axis: 0,
    get label() {
      return tr("levo ↔ desno");
    },
  },
  {
    axis: 1,
    get label() {
      return tr("gore ↕ dole");
    },
  },
  {
    axis: 2,
    get label() {
      return tr("spreda ↔ pozadi");
    },
  },
] as const;

/**
 * "Moji delovi": the user's saved parts, to put one into the drawing as saved or mirrored. Parts can
 * be renamed and deleted here too.
 */
export function PartsDialog({
  view,
  byCode,
  onClose,
  onInsert,
}: {
  view: ViewDef;
  byCode: Map<string, ProfileLite>;
  onClose: () => void;
  /** The pieces and plates to add, mirrored as chosen and in a group named after the part, and the part's name. */
  onInsert: (pieces: MemberDraft[], plates: PanelDraft[], name: string) => void;
}) {
  const { deletePart, listParts, renamePart } = useWorkspaceServer();
  const [rows, setRows] = useState<PartRow[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [pick, setPick] = useState<number | null>(null);
  const [mirror, setMirror] = useState<[boolean, boolean, boolean]>([false, false, false]);
  const [shown, setShown] = useState<ViewDef>(view);
  const [renaming, setRenaming] = useState<{ id: number; name: string; error?: string } | null>(null);

  useEffect(() => {
    let live = true;
    listParts()
      .then((r) => {
        if (!live) return;
        setRows(r);
        setPick(r[0]?.id ?? null);
      })
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [listParts]);

  const part = rows?.find((r) => r.id === pick) ?? null;
  const { pieces, plates } = useMemo(() => {
    if (!part) return { pieces: [] as MemberDraft[], plates: [] as PanelDraft[] };
    // A part saved before assemblies held its pieces only by a group named after it: it comes in as one assembly.
    const whole = fromGroups(
      part.members.map((m) => ({ ...m, group: part.name })),
      (part.panels ?? []).map((p) => ({ ...p, group: part.name })),
    );
    let out = { pieces: whole.members, panels: whole.panels };
    for (const { axis } of MIRRORS) if (mirror[axis]) out = mirrorPart(out.pieces, out.panels, axis);
    return { pieces: out.pieces, plates: out.panels };
  }, [part, mirror]);
  const missing = [...new Set(pieces.map((m) => m.profileCode).filter((c) => !byCode.has(c)))];

  function insert() {
    if (!part || !pieces.length || missing.length) return;
    onInsert(pieces, plates, part.name);
  }

  async function remove(r: PartRow) {
    const ok = await askConfirm({
      title: tr("Obrisati deo „{0}“?", r.name),
      message: tr("Projekti u koje je ubačen ostaju kakvi jesu."),
      confirmLabel: tr("Obriši"),
      danger: true,
    });
    if (!ok) return;
    const res = await reach(() => deletePart(r.id));
    if (res && "error" in res) {
      void showMessage({ title: tr("Deo nije obrisan"), message: res.error });
      return;
    }
    setRows((rs) => {
      const next = (rs ?? []).filter((x) => x.id !== r.id);
      if (pick === r.id) setPick(next[0]?.id ?? null);
      return next;
    });
  }

  async function saveName() {
    if (!renaming) return;
    const name = renaming.name.trim();
    const r = await reach(() => renamePart(renaming.id, name));
    if ("error" in r) setRenaming({ ...renaming, error: r.error });
    else {
      setRows((rs) => (rs ?? []).map((x) => (x.id === renaming.id ? { ...x, name } : x)));
      setRenaming(null);
    }
  }

  return (
    <Modal label={tr("Moji delovi")} className="flex max-w-3xl flex-col" onClose={onClose} onEscape={() => (renaming ? setRenaming(null) : onClose())}>
      <h2 className="card-title">{tr("Moji delovi")}</h2>

      {rows === null ? (
        <p className="flex items-center gap-2 py-6 text-sm text-steel-400">
          {failed ? (
            tr("Delovi se nisu učitali. Proveri vezu i otvori ponovo.")
          ) : (
            <>
              <Spinner /> {tr("Učitavam delove…")}
            </>
          )}
        </p>
      ) : rows.length === 0 ? (
        <p className="py-4 text-sm leading-relaxed text-steel-300">
          {tr("Još nemaš sačuvanih delova. Izaberi delove koje želiš da sačuvaš (npr. nosač sa rupama), pa desni klik →")} <b>{tr("Sačuvaj kao moj deo…")}</b>
        </p>
      ) : (
        <div className="grid min-h-0 gap-4 sm:grid-cols-[minmax(0,15rem)_1fr]">
          <ul className="max-h-[55vh] min-h-0 space-y-1 overflow-y-auto pr-1">
            {rows.map((r) => (
              <li key={r.id}>
                {renaming?.id === r.id ? (
                  <div className="rounded-md border border-spark-500/50 p-2">
                    <input
                      className="input"
                      autoFocus
                      value={renaming.name}
                      maxLength={MAX_LABEL}
                      aria-label={tr("Naziv dela")}
                      onChange={(e) => setRenaming({ id: r.id, name: e.target.value })}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") void saveName();
                      }}
                    />
                    {renaming.error && <p className="mt-1 text-xs text-red-300">{renaming.error}</p>}
                    <div className="mt-2 flex justify-end gap-1">
                      <button className="btn btn-ghost px-2 py-1 text-xs" onClick={() => setRenaming(null)}>
                        {tr("Otkaži")}
                      </button>
                      <button className="btn btn-primary px-2 py-1 text-xs" onClick={() => void saveName()} disabled={!renaming.name.trim()}>
                        {tr("Sačuvaj")}
                      </button>
                    </div>
                  </div>
                ) : (
                  <div
                    className={`group flex cursor-pointer items-center gap-2 rounded-md border px-2 py-1.5 ${
                      r.id === pick ? "border-spark-500 bg-spark-500/10" : "border-steel-700 hover:border-steel-500"
                    }`}
                    onClick={() => setPick(r.id)}
                    onDoubleClick={() => {
                      setPick(r.id);
                      if (r.id === pick) insert();
                    }}
                  >
                    <PartPreview members={r.members} panels={r.panels} view={view} byCode={byCode} className="h-10 w-12 shrink-0 rounded bg-steel-950/70" />
                    <button type="button" className="min-w-0 flex-1 text-left" aria-pressed={r.id === pick}>
                      <span className="block truncate text-sm text-steel-100">{r.name}</span>
                      <span className="block text-xs text-steel-400">
                        {r.panels?.length ? tr("{0} i {1}", piecesWord(r.members.length), platesWord(r.panels.length)) : piecesWord(r.members.length)}
                      </span>
                    </button>
                    <button
                      className="rounded px-1 text-steel-400 hover:bg-steel-800 hover:text-steel-100"
                      title={tr("Preimenuj")}
                      aria-label={tr("Preimenuj: {0}", r.name)}
                      onClick={(e) => {
                        e.stopPropagation();
                        setRenaming({ id: r.id, name: r.name });
                      }}
                    >
                      ✎
                    </button>
                    <button
                      className="rounded px-1 text-steel-400 hover:bg-steel-800 hover:text-red-300"
                      title={tr("Obriši deo")}
                      aria-label={tr("Obriši: {0}", r.name)}
                      onClick={(e) => {
                        e.stopPropagation();
                        void remove(r);
                      }}
                    >
                      ✕
                    </button>
                  </div>
                )}
              </li>
            ))}
          </ul>

          {part && (
            <div className="min-w-0">
              <div className="mb-2 flex gap-1">
                {VIEWS.map((v) => (
                  <button
                    key={v.key}
                    className={`rounded px-2 py-1 text-xs ${v.key === shown.key ? "bg-steel-700 text-steel-100" : "text-steel-400 hover:text-steel-200"}`}
                    onClick={() => setShown(v)}
                  >
                    {v.short}
                  </button>
                ))}
              </div>
              <PartPreview
                members={pieces}
                panels={plates}
                view={shown}
                byCode={byCode}
                className="h-56 w-full rounded-md bg-steel-950/70 ring-1 ring-steel-700"
              />
              <div className="mt-3">
                <div className="label">{tr("Ubaci u ogledalu")}</div>
                <div className="flex flex-wrap gap-x-4 gap-y-1">
                  {MIRRORS.map(({ axis, label }) => (
                    <label key={axis} className="flex items-center gap-1.5 text-sm text-steel-200">
                      <input
                        type="checkbox"
                        checked={mirror[axis]}
                        onChange={(e) => setMirror((m) => m.map((x, k) => (k === axis ? e.target.checked : x)) as [boolean, boolean, boolean])}
                      />
                      {label}
                    </label>
                  ))}
                </div>
                <p className="mt-1 text-xs text-steel-400">
                  {tr("Levi nosač u ogledalu postaje desni: krakovi ugaonika, rupe i kosi rezovi prelaze na suprotnu stranu.")}
                </p>
              </div>
              {missing.length > 0 && (
                <p className="mt-2 text-sm text-red-300">
                  {tr("U cenovniku više nema profila {0}, pa se ovaj deo ne može ubaciti. Vrati profil u cenovnik ili sačuvaj deo ponovo.", missing.join(", "))}
                </p>
              )}
            </div>
          )}
        </div>
      )}

      <div className="mt-4 flex justify-end gap-2">
        <button className="btn btn-ghost" onClick={onClose}>
          {tr("Zatvori")}
        </button>
        {rows && rows.length > 0 && (
          <button className="btn btn-primary" onClick={insert} disabled={!pieces.length || missing.length > 0}>
            {tr("Ubaci{0}", part ? ` ${tr("„{0}“", part.name)}` : "")}
          </button>
        )}
      </div>
    </Modal>
  );
}
