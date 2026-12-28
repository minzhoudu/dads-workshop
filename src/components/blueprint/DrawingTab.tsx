"use client";

import { tr } from "@/lib/i18n";
import { useMemo } from "react";
import type { AssemblyRow } from "@/lib/assembly";
import { twinNote, type Position } from "@/lib/cutlist";
import { number, toUnit } from "@/lib/format";
import { resolveCuts } from "@/lib/joints";
import { WHOLE, assemblyCaption, assemblyDrawing, liveScope, type DrawingScope } from "@/lib/sketch/drawingScope";
import type { CatalogItemLite, MemberDraft, PanelDraft, ProfileLite } from "@/lib/types";
import { BarDrawing } from "./BarDrawing";
import { Blueprint } from "./Blueprint";

const keyOf = (s: DrawingScope) => (s.kind === "assembly" ? `a:${s.path}` : s.kind === "position" ? `p:${s.no}` : "all");

/** The dimensioned drawing: of the whole project, of one assembly, or of one piece of the cut list. */
export function DrawingTab({
  members,
  panels,
  profiles,
  catalog,
  memberPos,
  positions,
  rows,
  scope: wanted,
  onScope,
  highlight,
  onHighlight,
  selected,
  onSelect,
}: {
  members: MemberDraft[];
  panels: PanelDraft[];
  profiles: ProfileLite[];
  catalog: CatalogItemLite[];
  memberPos: number[];
  positions: Position[];
  /** The assemblies, equal ones once. */
  rows: AssemblyRow[];
  scope: DrawingScope;
  onScope: (s: DrawingScope) => void;
  highlight: number | null;
  onHighlight: (pos: number | null) => void;
  selected: number[];
  onSelect: (indices: number[]) => void;
}) {
  const scope = useMemo(() => liveScope(wanted, rows, positions), [wanted, rows, positions]);
  const byCode = useMemo(() => new Map(profiles.map((p) => [p.code, p])), [profiles]);
  const items = useMemo(() => new Map(catalog.map((c) => [c.code, c])), [catalog]);
  const cuts = useMemo(() => resolveCuts(members, byCode), [members, byCode]);
  const part = useMemo(
    () => (scope.kind === "assembly" ? assemblyDrawing(members, panels, byCode, cuts, scope.path) : null),
    [members, panels, byCode, cuts, scope],
  );
  const path = scope.kind === "assembly" ? scope.path : null;

  // The outermost assemblies first, as they are listed in 3D.
  const choices: DrawingScope[] = [
    WHOLE,
    ...[...rows].reverse().map((r): DrawingScope => ({ kind: "assembly", path: r.paths[0] })),
    ...positions.map((p): DrawingScope => ({ kind: "position", no: p.no })),
  ];
  const at = choices.findIndex((c) => keyOf(c) === keyOf(scope));
  const go = (d: number) => onScope(choices[(at + d + choices.length) % choices.length]);

  const row = path ? rows.find((r) => r.paths[0] === path) : undefined;
  const position = scope.kind === "position" ? positions.find((p) => p.no === scope.no) : undefined;
  const sample = position ? memberPos.indexOf(position.no) : -1;
  const nav = "rounded-md border border-steel-600 bg-steel-800 px-2.5 py-1.5 text-xs font-semibold text-steel-300 hover:border-steel-400";

  return (
    <div>
      {choices.length > 1 && (
        <div className="mb-2 flex flex-wrap items-center gap-2 text-xs text-steel-400">
          <label className="flex items-center gap-2">
            {tr("Crtež")}
            <select
              className="input w-auto max-w-[min(26rem,75vw)] py-1.5 text-xs"
              value={keyOf(scope)}
              onChange={(e) => onScope(choices.find((c) => keyOf(c) === e.target.value) ?? WHOLE)}
            >
              <option value="all">{tr("Ceo projekat")}</option>
              {rows.length > 0 && (
                <optgroup label={tr("Sklopovi")}>
                  {[...rows].reverse().map((r) => (
                    <option key={r.paths[0]} value={`a:${r.paths[0]}`}>
                      {tr("{0} · {1} kom", assemblyCaption(r), r.quantity)}
                    </option>
                  ))}
                </optgroup>
              )}
              <optgroup label={tr("Delovi iz krojne liste")}>
                {positions.map((p) => (
                  <option key={p.no} value={`p:${p.no}`}>
                    {tr("{0}. {1} · {2} mm · {3} kom", p.no, p.labels.join(", ") || p.profile.name, toUnit(p.lengthMm), p.quantity)}
                  </option>
                ))}
              </optgroup>
            </select>
          </label>
          <span className="flex gap-1">
            <button className={nav} onClick={() => go(-1)} title={tr("Prethodni crtež")} aria-label={tr("Prethodni crtež")}>
              ‹
            </button>
            <button className={nav} onClick={() => go(1)} title={tr("Sledeći crtež")} aria-label={tr("Sledeći crtež")}>
              ›
            </button>
          </span>
          {row && (
            <span>
              {tr(
                "{0} kom · {1} kg komad{2}",
                row.quantity,
                number(row.weightKg, 1),
                part?.turned && ` ${tr("· u projektu stoji pod uglom, ovde je ispravljen")}`,
              )}
            </span>
          )}
          {position && (
            <span>
              {tr(
                "{0} · {1} kom{2}{3}",
                position.profile.name,
                position.quantity,
                position.twin && ` · ${twinNote(position)}`,
                position.holes && ` ${tr("· rupe: {0}", position.holes)}`,
              )}
            </span>
          )}
        </div>
      )}
      {position && sample >= 0 ? (
        <BarDrawing key={position.no} m={members[sample]} profile={position.profile} cut={cuts[sample]} catalog={items} />
      ) : part ? (
        <Blueprint
          key={path}
          members={part.members}
          panels={part.panels}
          cuts={part.cuts}
          profiles={profiles}
          memberPos={part.indices.map((i) => memberPos[i])}
          highlight={highlight}
          onHighlight={onHighlight}
          selected={selected.flatMap((i) => {
            const k = part.indices.indexOf(i);
            return k < 0 ? [] : [k];
          })}
          onSelect={(list) => onSelect(list.map((k) => part.indices[k]))}
          zoomable
        />
      ) : (
        <Blueprint
          key="all"
          members={members}
          panels={panels}
          cuts={cuts}
          profiles={profiles}
          memberPos={memberPos}
          highlight={highlight}
          onHighlight={onHighlight}
          selected={selected}
          onSelect={onSelect}
          zoomable
        />
      )}
    </div>
  );
}
