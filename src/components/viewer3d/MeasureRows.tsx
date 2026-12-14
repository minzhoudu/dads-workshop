"use client";

import { useState } from "react";
import { ResizePopup, type ResizePlan } from "@/components/sketch/ResizePopup";
import { number, pieces as countPieces } from "@/lib/format";
import type { MemberDraft, ProfileLite } from "@/lib/types";
import { boxOf, canStretch, gapsAround, shifted, stretchPart, unitAxis, type Axis, type Gap } from "@/lib/viewer3d/arrange";
import { mul, r1 } from "@/lib/viewer3d/vec";

const SIZES = ["Širina ↔", "Visina ↕", "Dubina ⤢"] as const;
/** Where each axis points: [back along it, on along it], as words for a neighbour and for a way to grow. */
const SIDES: [string, string][] = [
  ["levo", "desno"],
  ["dole", "gore"],
  ["pozadi", "spreda"],
];
const WAYS: [string, string][] = [
  ["← ulevo", "udesno →"],
  ["↓ nadole", "nagore ↑"],
  ["nazad", "napred"],
];
const AXES = [0, 1, 2] as const;

const mm = (v: number) => number(r1(v), Math.abs(r1(v)) % 1 ? 1 : 0);

interface Open {
  x: number;
  y: number;
  title: string;
  current: number;
  sides: [string, string] | null;
  plan: ResizePlan;
  allowZero?: boolean;
}

/**
 * The size of the selection (of the whole model when nothing is selected) and its clear distances to
 * the pieces around it. While editing, a click on one asks for a new measure: a size stretches the
 * pieces so that they stay joined, a distance moves the selection.
 */
export function MeasureRows({
  members,
  selected,
  byCode,
  editing,
  scope,
  onChange,
}: {
  members: MemberDraft[];
  selected: number[];
  byCode: Map<string, ProfileLite>;
  editing: boolean;
  /** What is measured with nothing selected: the pieces of the model, or of the open assembly. */
  scope: number[];
  onChange: (members: MemberDraft[]) => void;
}) {
  const [open, setOpen] = useState<Open | null>(null);
  const [openFor, setOpenFor] = useState(members);
  // A measure opened before the drawing changed would move something else now.
  if (openFor !== members) {
    setOpenFor(members);
    setOpen(null);
  }
  const what = selected.length ? selected : scope;
  const box = boxOf(members, what, byCode);
  if (!box) return null;
  const gaps = selected.length ? gapsAround(members, selected, byCode) : [];

  const resize = (axis: Axis, current: number): ResizePlan => (list, value, side) => {
    const delta = value - current;
    const r = stretchPart(list, what, axis, side === 1 ? 1 : -1, delta);
    if ("error" in r) return r;
    return {
      members: r.members,
      note: `${delta > 0 ? "Produžava" : "Skraćuje"} se ${countPieces(r.stretched)} za ${mm(Math.abs(delta))} mm, pomera se ${countPieces(r.moved)}. Spojevi ostaju spojeni.`,
    };
  };

  const shift = (g: Gap): ResizePlan => (list, value) => {
    const by = value - g.gap;
    const behind = gaps.find((x) => x.axis === g.axis && x.sign !== g.sign);
    if (behind && by > behind.gap + 0.05) {
      return { error: `Udario bi u ${list[behind.neighbor]?.label || "drugi deo"}: na drugoj strani ima mesta za najviše ${mm(g.gap + behind.gap)} mm.` };
    }
    const d = mul(unitAxis(g.axis, g.sign === 1 ? -1 : 1), by);
    const way = WAYS[g.axis][(g.sign > 0) === (by > 0) ? 0 : 1].replace(/[←→↑↓]/g, "").trim();
    return {
      members: shifted(list, new Map(selected.map((i) => [i, d]))),
      note: `Izabrano se pomera ${mm(Math.abs(by))} mm ${way}. Ostali delovi ostaju na mestu.`,
    };
  };

  const chip = "rounded-md border px-2 py-1 text-xs";
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-steel-400">
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="font-semibold text-steel-300">{selected.length ? "Mere izabranog" : "Ukupne mere"}</span>
        {AXES.map((axis) => {
          const size = box.max[axis] - box.min[axis];
          const can = editing && what.length > 1 && canStretch(members, what, axis);
          const body = (
            <>
              {SIZES[axis]} <b className="font-mono text-steel-100">{mm(size)}</b>
            </>
          );
          return can ? (
            <button
              key={axis}
              className={`${chip} border-steel-600 bg-steel-800 hover:border-spark-500`}
              title="Klikni da upišeš novu meru: šipke se produže ili skrate, a spojevi ostaju spojeni"
              onClick={(e) => setOpen({ x: e.clientX, y: e.clientY, title: SIZES[axis], current: size, sides: WAYS[axis], plan: resize(axis, size) })}
            >
              {body}
            </button>
          ) : (
            <span key={axis} className={`${chip} border-steel-800`}>
              {body}
            </span>
          );
        })}
      </div>
      {gaps.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="font-semibold text-pink-300">Razmak do suseda</span>
          {gaps.map((g) => {
            const name = members[g.neighbor].label || "deo";
            const twin = gaps.find((x) => x.axis === g.axis && x.sign !== g.sign);
            const equal = !!twin && Math.abs(twin.gap - g.gap) < 0.5;
            const body = (
              <>
                {SIDES[g.axis][g.sign > 0 ? 1 : 0]} <b className={`font-mono ${equal ? "text-green-300" : "text-steel-100"}`}>{mm(g.gap)}</b>
              </>
            );
            return editing ? (
              <button
                key={`${g.axis}${g.sign}`}
                className={`${chip} border-steel-600 bg-steel-800 hover:border-spark-500`}
                title={`Do: ${name}${equal ? " · isti razmak kao sa druge strane" : ""}. Klikni da upišeš novi razmak`}
                onClick={(e) => setOpen({ x: e.clientX, y: e.clientY, title: `Razmak do: ${name}`, current: g.gap, sides: null, plan: shift(g), allowZero: true })}
              >
                {body}
              </button>
            ) : (
              <span key={`${g.axis}${g.sign}`} className={`${chip} border-steel-800`} title={`Do: ${name}`}>
                {body}
              </span>
            );
          })}
        </div>
      )}
      {open && (
        <ResizePopup
          key={`${open.title}${open.x},${open.y}`}
          x={open.x}
          y={open.y}
          title={open.title}
          current={open.current}
          sides={open.sides}
          initialSide={1}
          members={members}
          plan={open.plan}
          allowZero={open.allowZero}
          onApply={(next) => {
            setOpen(null);
            onChange(next);
          }}
          onClose={() => setOpen(null)}
        />
      )}
    </div>
  );
}
