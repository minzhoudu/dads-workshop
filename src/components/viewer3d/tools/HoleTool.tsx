import { useMemo, useRef } from "react";
import { measure, plural } from "@/lib/format";
import type { Vec3 } from "@/lib/types";
import type { Drawing } from "@/lib/viewer3d/change";
import { aimDrill, drill, drillAt, type DrillAim, type DrillDepth, type DrillSpot } from "@/lib/viewer3d/drill";
import { snapScene } from "@/lib/viewer3d/infer";
import { parseMeasure } from "@/lib/viewer3d/typed";
import { add, mul } from "@/lib/viewer3d/vec";
import { BAD_MEASURE } from "./DrawTool";
import { FREE, Mark, SNAPPED, Stroke } from "./marks";
import { newRun } from "./useChange";
import { onTouch, useTool, type ToolProps } from "./useTool";

/** The rim of a hole on the surface, a hair above it. */
function rim({ p, n, e }: DrillAim, d: number): Vec3[] {
  const at = add(p, mul(n, 0.5));
  return Array.from({ length: 33 }, (_, k) => {
    const t = (k * Math.PI) / 16;
    return add(at, add(mul(e[0], (d / 2) * Math.cos(t)), mul(e[1], (d / 2) * Math.sin(t))));
  });
}

const THROUGH = { wall: "kroz jedan zid", bar: "kroz celu šipku", all: "kroz šipku i sve što je uz nju" } as const;

/** Holes drilled by clicking a side of a bar or a plate, at a measure from the end. */
export function HoleTool({
  ref,
  status,
  members,
  panels,
  byCode,
  cuts,
  bars,
  plates,
  onEdit,
  lockOf,
  d,
  depth,
}: ToolProps & {
  /** Why a bar can't be drilled, or null. */
  lockOf: (spot: DrillSpot) => string | null;
  d: number;
  depth: DrillDepth;
}) {
  const last = useRef<{ before: Drawing; after: Drawing; aim: DrillAim; key: string; clicked: string } | null>(null);
  const standing = () => (last.current && last.current.after.members === members && last.current.after.panels === panels ? last.current : null);
  const snaps = useMemo(() => snapScene(members, panels, byCode, cuts, bars, plates), [members, panels, byCode, cuts, bars, plates]);
  const watch = useMemo(() => ({ snaps, d }), [snaps, d]);

  /** Drills; says why not (`wrong`), or what else the hole went through (`also`). */
  function make(before: Drawing, aim: DrillAim, spot: DrillSpot, key: string, clicked: string): { wrong?: string; also?: string } {
    const locked = lockOf(spot);
    if (locked) return { wrong: locked };
    const r = drill(before, byCode, spot, d, depth);
    if ("error" in r) return { wrong: r.error };
    const after = { members: r.members, panels: r.panels };
    onEdit(after.members, after.panels, key);
    last.current = { before, after, aim: { ...aim, spot }, key, clicked };
    const otherBars = r.bars - (spot.kind === "bar" ? 1 : 0);
    const otherPlates = r.plates - (spot.kind === "plate" ? 1 : 0);
    const also = [
      otherBars && `${otherBars} ${plural(otherBars, "šipku", "šipke", "šipki")}`,
      otherPlates && `${otherPlates} ${plural(otherPlates, "ploču", "ploče", "ploča")}`,
    ].filter(Boolean);
    return also.length ? { also: `Probušeno i kroz ${also.join(" i ")} uz ovaj deo` } : {};
  }

  const finger = onTouch();
  const tool = useTool<DrillAim | { error: string }>({
    ref,
    status,
    step: null,
    watch,
    look: (eye, at) => aimDrill(eye, at.x, at.y, snaps, { members, panels }, d),
    click: (eye, at) => {
      const aim = aimDrill(eye, at.x, at.y, snaps, { members, panels }, d);
      if (!aim) return;
      const r = "error" in aim ? { wrong: aim.error } : make({ members, panels }, aim, aim.spot, newRun("hole3d"), JSON.stringify(aim.spot));
      tool.setNote(r.wrong ?? ("also" in r ? (r.also ?? null) : null));
    },
    enter: (text, eye, pointed) => {
      const v = parseMeasure(text);
      if (v === null || v < 0) return BAD_MEASURE;
      const aim = pointed && aimDrill(eye, pointed.x, pointed.y, snaps, { members, panels }, d);
      const fresh = aim && !("error" in aim) ? aim : null;
      const prev = standing();
      // With the pointer still where it clicked, the measure is for the hole just made; elsewhere, for a new one there.
      const redo = prev && (!fresh || JSON.stringify(fresh.spot) === prev.clicked) ? prev : null;
      const from = redo ? redo.aim : fresh;
      if (!from) return "Prvo pokaži stranu šipke, pa ukucaj koliko od kraja";
      if (from.spot.kind === "plate") return "Na ploči se rupa pomera u „Oblik i rupe…“";
      const spot = drillAt(from, v);
      if (!spot) return "Šipka je kraća od toga";
      return (redo ? make(redo.before, from, spot, redo.key, redo.clicked) : make({ members, panels }, from, spot, newRun("hole3d"), JSON.stringify(from.spot))).wrong ?? null;
    },
    cancel: () => {},
    canRetype: () => true,
    hint: () =>
      `${finger ? "Dodirni" : "Klikni"} stranu šipke ili ploču gde ide rupa Ø${d}, ${THROUGH[depth]}${finger ? "" : " · ili pokaži pa ukucaj koliko od bližeg kraja i Enter · Ctrl+Z vraća · Esc za kraj"}`,
    measure: "Od kraja",
    live: (u) => (u && !("error" in u) && u.near ? { value: measure(u.near.mm), color: null } : null),
  });
  const { under } = tool;
  if (!under || "error" in under) return null;
  const { near } = under;
  return (
    <>
      {near && <Stroke points={near.line} color={FREE} />}
      <Stroke points={rim(under, d)} color={SNAPPED} bold />
      <Mark
        p={under.p}
        value={near ? `${measure(near.mm)} mm` : null}
        label={[near && `do drugog kraja ${measure(near.rest)}`, under.label].filter(Boolean).join(" · ")}
        color={under.label && near ? SNAPPED : FREE}
      />
    </>
  );
}
