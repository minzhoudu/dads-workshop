"use client";

import { tr } from "@/lib/i18n";
import { useEffect, useRef, useState, type KeyboardEvent, type MouseEvent } from "react";
import { pathTitle } from "@/lib/assembly";
import { cutSummary, resolveCuts } from "@/lib/joints";
import { exampleLength, number, pieces, toUnit } from "@/lib/format";
import { MAX_COORD, MAX_LABEL } from "@/lib/limits";
import type { MemberDraft, ProfileLite, Vec3 } from "@/lib/types";
import { InfoTip } from "@/components/InfoTip";
import { NumberField } from "./NumberField";
import { ProfileSelect } from "./ProfileSelect";

/** The three position columns of each end, in words a welder reads at a glance (X, Y, Z in the model). */
const AXES = [
  {
    short: "↔ desno",
    get title() {
      return tr("X – koliko je tačka desno od nulte tačke, mm");
    },
  },
  {
    short: "↕ gore",
    get title() {
      return tr("Y – koliko je tačka iznad nulte tačke (poda), mm");
    },
  },
  {
    short: "⤢ dubina",
    get title() {
      return tr("Z – koliko je tačka napred ili nazad od nulte tačke, mm");
    },
  },
] as const;

/** Which way the piece runs, e.g. "uspravno" or "koso, nagib 30°". */
function direction(m: MemberDraft): string {
  const d = [m.b[0] - m.a[0], m.b[1] - m.a[1], m.b[2] - m.a[2]];
  const len = Math.hypot(d[0], d[1], d[2]);
  if (len < 1e-6) return "—";
  const [x, y, z] = d.map((v) => Math.abs(v) / len);
  if (y > 0.9995) return tr("uspravno");
  if (x > 0.9995) return "vodoravno, levo–desno";
  if (z > 0.9995) return "vodoravno, napred–nazad";
  if (y < 0.0005) return "vodoravno, ukoso";
  return tr("koso, nagib {0}°", number(Math.round((Math.asin(y) * 180) / Math.PI)));
}

export function MembersEditor({
  members,
  profiles,
  onChange,
  onDelete,
  readOnly,
  selected,
  onSelect,
}: {
  members: MemberDraft[];
  profiles: ProfileLite[];
  onChange: (members: MemberDraft[], mergeKey?: string) => void;
  /** Takes pieces away, with the plates of an assembly that goes whole. */
  onDelete: (indices: number[]) => void;
  readOnly: boolean;
  selected: number[];
  onSelect: (sel: number[]) => void;
}) {
  const defaultCode = profiles.find((p) => p.code === "KV-40x40x1.8")?.code ?? profiles[0]?.code ?? "";
  const byCode = new Map(profiles.map((p) => [p.code, p]));
  const selSet = new Set(selected);
  const [showPos, setShowPos] = useState(false);
  const withPos = !readOnly || showPos;
  const scrollRef = useRef<HTMLDivElement>(null);

  // A piece picked on the drawing or in the cut list scrolls into view here, inside the table's own scroll area.
  const first = selected.length ? Math.min(...selected) : null;
  useEffect(() => {
    const box = scrollRef.current;
    if (first === null || !box) return;
    const row = box.querySelector<HTMLElement>(`tr[data-row="${first}"]`);
    if (!row) return;
    const head = box.querySelector("thead")?.getBoundingClientRect().height ?? 0;
    const top = row.offsetTop - head;
    if (top < box.scrollTop || row.offsetTop + row.offsetHeight > box.scrollTop + box.clientHeight) {
      box.scrollTo({ top: Math.max(0, top - 8), behavior: "smooth" });
    }
  }, [first]);

  /** Click picks one row; Ctrl/Shift + click adds or removes it, as on the drawing. */
  function pick(i: number, e: MouseEvent) {
    if (e.ctrlKey || e.metaKey || e.shiftKey) onSelect(selSet.has(i) ? selected.filter((j) => j !== i) : [...selected, i]);
    else onSelect([i]);
  }

  function deleteSelected() {
    onDelete(selected);
    onSelect([]);
  }

  function onKeyDown(e: KeyboardEvent<HTMLElement>) {
    const tag = (e.target as HTMLElement).tagName;
    if (tag === "INPUT" || tag === "SELECT" || tag === "TEXTAREA") return;
    if (e.key === "Escape") onSelect([]);
    else if ((e.key === "Backspace" || e.key === "Delete") && !readOnly && selected.length) {
      e.preventDefault();
      deleteSelected();
    }
  }

  const update = (i: number, patch: Partial<MemberDraft>, key?: string) =>
    onChange(
      members.map((m, j) => (j === i ? { ...m, ...patch } : m)),
      key,
    );
  const setCoord = (i: number, end: "a" | "b", axis: number, v: number) => {
    const p = [...members[i][end]] as Vec3;
    p[axis] = v;
    update(i, { [end]: p }, `row${i}:${end}${axis}`);
  };

  function addBar() {
    const last = members[members.length - 1];
    onChange([
      ...members,
      last
        ? { ...last, label: tr("Nova šipka"), a: [...last.a] as Vec3, b: [...last.b] as Vec3 }
        : { group: "", label: tr("Nova šipka"), profileCode: defaultCode, a: [0, 0, 0], b: [1000, 0, 0] },
    ]);
    onSelect([members.length]);
  }

  /** The assembly the piece is in, for reading; a dash when it stands alone. */
  const sklop = (m: MemberDraft) => (m.assembly ? pathTitle(m.assembly) : "—");

  const rowClass = (i: number) => `${selSet.has(i) ? "bg-spark-500/20" : "hover:bg-steel-850"} cursor-pointer select-none`;
  /** Row number; clicking it selects the row (also in edit mode, where the other cells are inputs). */
  const rowNo = (i: number) => (
    <td
      className={`w-10 cursor-pointer text-center text-xs tabular-nums select-none ${selSet.has(i) ? "text-spark-300 shadow-[inset_3px_0_0_#ff8a3d]" : "text-steel-500 hover:text-steel-200"}`}
      title={tr("Klik bira deo, Ctrl + klik dodaje još")}
      onClick={(e) => {
        e.stopPropagation();
        pick(i, e);
      }}
    >
      {i + 1}
    </td>
  );
  const coord = (v: number) => toUnit(v);
  const cuts = resolveCuts(members, byCode);
  /** Length to cut; a mitered piece is measured at its long edge and says how its ends are cut. */
  const lengthCell = (i: number) => {
    const summary = cutSummary(cuts[i]);
    return (
      <td className="text-right whitespace-nowrap">
        <div className="font-mono font-semibold tabular-nums">{toUnit(cuts[i].longMm)}</div>
        {summary && <div className="text-xs text-spark-300">{summary}</div>}
      </td>
    );
  };

  return (
    <section className="card outline-none" tabIndex={-1} onKeyDown={onKeyDown}>
      <h2 className="card-title">
        {tr("Tabela delova")}
        <span className="font-normal normal-case tracking-normal text-steel-400">
          · {pieces(members.length)}
          {selected.length > 0 && ` ${tr("· izabrano {0}", selected.length)}`}
        </span>
      </h2>
      <div className="mb-4 flex flex-wrap items-start gap-x-4 gap-y-2 text-xs text-steel-400">
        <p className="min-w-0 flex-1">
          {tr(
            "Svaka šipka u predmetu, sa dužinom za sečenje.{0}",
            readOnly
              ? ` ${tr("Klik na red je označava na modelu (Ctrl + klik dodaje još). Za izmene klikni „✎ Uredi“ iznad.")}`
              : ` ${tr("Klik na broj reda bira šipku (Ctrl + klik dodaje još), Backspace ili Delete briše izabrane. Izmene se odmah vide na modelu.")}`,
          )}
        </p>
        <span className="inline-flex items-center gap-2">
          {readOnly && (
            <button
              className="rounded-md border border-steel-600 bg-steel-800 px-2 py-1 font-semibold text-steel-300 hover:border-steel-400"
              onClick={() => setShowPos((v) => !v)}
            >
              {showPos ? tr("Sakrij položaj") : tr("Prikaži položaj")}
            </button>
          )}
          <span className="text-steel-400">{tr("Šta je položaj?")}</span>
          <InfoTip align="right" label={tr("Šta je položaj šipke")}>
            <p>
              {tr("Za sečenje ti treba samo")} <b>{tr("dužina")}</b>
              {tr(". Položaj služi programu da zna gde koja šipka stoji, pa da nacrta crtež, 3D i spojeve.")}
            </p>
            <p className="mt-2">
              {tr("Za svaku šipku pišu dve tačke:")} <b>{tr("početak")}</b> {tr("i")} <b>{tr("kraj")}</b>
              {tr(", na sredini profila. Svaka tačka je data sa tri mere u mm, od iste nulte tačke predmeta (obično donji levi ugao):")}
            </p>
            <p className="mt-1">
              <b>{tr("↔ desno")}</b> {tr("– koliko je udesno,")} <b>{tr("↕ gore")}</b> {tr("– koliko je iznad poda,")} <b>{tr("⤢ dubina")}</b>{" "}
              {tr("– koliko je napred ili nazad.")}
            </p>
            <p className="mt-2">{tr("Primer: stub visok 1 m u levom uglu ide od (0, 0, 0) do (0, {0}, 0).", exampleLength(1000))}</p>
          </InfoTip>
        </span>
      </div>

      <div ref={scrollRef} className="relative max-h-[min(60vh,520px)] overflow-auto rounded-md border border-steel-800">
        <table className={`table-base ${!readOnly ? "min-w-[1290px]" : showPos ? "min-w-[1100px]" : "min-w-[720px]"}`}>
          <thead className="sticky top-0 z-10 bg-steel-900">
            <tr>
              <th rowSpan={withPos ? 2 : 1} className="w-10 text-center">
                #
              </th>
              <th rowSpan={withPos ? 2 : 1} className="w-36">
                {tr("Sklop")}
              </th>
              <th rowSpan={withPos ? 2 : 1} className="w-40">
                {tr("Naziv")}
              </th>
              <th rowSpan={withPos ? 2 : 1} className="w-56">
                {tr("Profil")}
              </th>
              <th rowSpan={withPos ? 2 : 1} className="text-right">
                {tr("Dužina")}
              </th>
              {readOnly && <th rowSpan={withPos ? 2 : 1}>{tr("Pravac")}</th>}
              {withPos && (
                <>
                  <th colSpan={3} className="border-l border-steel-800 text-center">
                    {tr("Početak šipke, mm")}
                  </th>
                  <th colSpan={3} className="border-l border-steel-800 text-center">
                    {tr("Kraj šipke, mm")}
                  </th>
                </>
              )}
              {!readOnly && <th rowSpan={2} className="w-14" />}
            </tr>
            {withPos && (
              <tr>
                {[0, 1].flatMap((end) =>
                  AXES.map((a, k) => (
                    <th key={`${end}${k}`} title={a.title} className={`w-24 font-normal normal-case ${k === 0 ? "border-l border-steel-800" : ""}`}>
                      {a.short}
                    </th>
                  )),
                )}
              </tr>
            )}
          </thead>
          <tbody>
            {members.map((m, i) =>
              readOnly ? (
                <tr key={i} data-row={i} className={rowClass(i)} onClick={(e) => pick(i, e)}>
                  {rowNo(i)}
                  <td className="text-steel-300">{sklop(m)}</td>
                  <td>{m.label}</td>
                  <td className="text-steel-300">{byCode.get(m.profileCode)?.name ?? m.profileCode}</td>
                  {lengthCell(i)}
                  <td className="text-xs text-steel-300">{direction(m)}</td>
                  {showPos &&
                    (["a", "b"] as const).flatMap((end) =>
                      [0, 1, 2].map((axis) => (
                        <td key={`${end}${axis}`} className={`font-mono text-xs tabular-nums text-steel-300 ${axis === 0 ? "border-l border-steel-800" : ""}`}>
                          {coord(m[end][axis])}
                        </td>
                      )),
                    )}
                </tr>
              ) : (
                <tr key={i} data-row={i} className={selSet.has(i) ? "bg-spark-500/20" : ""} onFocusCapture={() => !selSet.has(i) && onSelect([i])}>
                  {rowNo(i)}
                  <td className="text-steel-300" title={tr("Sklop se pravi i menja u 3D prikazu (Ctrl+G)")}>
                    {sklop(m)}
                  </td>
                  <td>
                    <input
                      className="input"
                      aria-label={tr("Naziv")}
                      maxLength={MAX_LABEL}
                      value={m.label}
                      onChange={(e) => update(i, { label: e.target.value }, `row${i}:label`)}
                    />
                  </td>
                  <td>
                    <ProfileSelect profiles={profiles} value={m.profileCode} onChange={(profileCode) => update(i, { profileCode })} />
                  </td>
                  {lengthCell(i)}
                  {(["a", "b"] as const).flatMap((end) =>
                    [0, 1, 2].map((axis) => (
                      <td key={`${end}${axis}`} className={axis === 0 ? "border-l border-steel-800" : ""}>
                        <NumberField
                          late
                          label={`${end === "a" ? tr("Početak") : tr("Kraj")} ${"XYZ"[axis]}`}
                          value={m[end][axis]}
                          min={-MAX_COORD}
                          max={MAX_COORD}
                          onChange={(v) => setCoord(i, end, axis, v)}
                        />
                      </td>
                    )),
                  )}
                  <td className="whitespace-nowrap">
                    <button
                      className="mr-2 text-steel-400 hover:text-spark-300"
                      title={tr("Dupliraj")}
                      onClick={() => onChange([...members.slice(0, i + 1), { ...m, a: [...m.a] as Vec3, b: [...m.b] as Vec3 }, ...members.slice(i + 1)])}
                    >
                      ⧉
                    </button>
                    <button
                      className="text-steel-500 hover:text-red-400"
                      title={tr("Ukloni")}
                      onClick={() => {
                        onDelete([i]);
                        onSelect([]);
                      }}
                    >
                      ✕
                    </button>
                  </td>
                </tr>
              ),
            )}
          </tbody>
        </table>
      </div>
      {!readOnly && (
        <button className="btn btn-ghost mt-3" onClick={addBar}>
          {tr("+ Dodaj šipku")}
        </button>
      )}
    </section>
  );
}
