import { tr } from "@/lib/i18n";
import { Html } from "@react-three/drei";
import { useMemo, useRef, useState } from "react";
import { exampleLength, measure } from "@/lib/format";
import type { ProfileLite, Vec3 } from "@/lib/types";
import { MIN_PULL, pullAt, pullTo, type PullResult, type PullSpot } from "@/lib/viewer3d/aims";
import { pulled, pulledWith, type Drawing, type Pull } from "@/lib/viewer3d/change";
import { AXES, axisOf, snapScene } from "@/lib/viewer3d/infer";
import { parseMeasure, typedSign } from "@/lib/viewer3d/typed";
import { badMeasureNote } from "./DrawTool";
import { FREE, GhostBars, GhostPlate, Mark, SNAPPED, Stroke } from "./marks";
import { newRun } from "./useChange";
import { useHidden, type Parts } from "./usePreview";
import { onTouch, useTool, type ToolProps } from "./useTool";

interface Op {
  before: Drawing;
  spot: PullSpot;
  pull: Pull;
  /** The length now as the cut list counts it, to the tips of slanted ends. */
  length: number;
}

/** The pieces a pull changes, found with a small one. */
function partsOf({ before, pull, spot }: Op): Parts {
  if (pull.edge) return { members: [], plates: [pull.edge.k] };
  const r = pulled(before, pull, spot.dir, 1);
  return { members: "error" in r ? [] : r.members.flatMap((m, i) => (m !== before.members[i] ? [i] : [])), plates: [] };
}

/** What is pulled, drawn as it would be in the place of the pieces on screen; or why it can't be. */
function Pulled({ step, delta, at, byCode }: { step: Op & { parts: Parts }; delta: number; at: Vec3; byCode: Map<string, ProfileLite> }) {
  const { before, pull, spot, parts } = step;
  const result = useMemo(() => pulled(before, pull, spot.dir, delta), [before, pull, spot, delta]);
  const shown = "error" in result ? null : result;
  const ghost = useMemo(() => (shown ? parts.members.map((i) => shown.members[i]) : []), [shown, parts]);
  useHidden(shown ? parts : null);
  if ("error" in result)
    return (
      <Html position={at} center zIndexRange={[21, 0]} style={{ pointerEvents: "none" }}>
        <div className="pointer-events-none w-max -translate-y-8 rounded bg-red-950/90 px-2 py-1 text-xs text-red-200 ring-1 ring-red-700">{result.error}</div>
      </Html>
    );
  return (
    <>
      {ghost.length > 0 && <GhostBars bars={ghost} byCode={byCode} />}
      {pull.edge && <GhostPlate plate={result.panels[pull.edge.k]} />}
    </>
  );
}

const signed = (v: number) => `${v < 0 ? "−" : "+"}${measure(Math.abs(v))}`;

/** Ends of bars and edges of plates pulled longer or shorter. */
export function PullTool({
  ref,
  status,
  members,
  panels,
  byCode,
  cuts,
  bars,
  plates,
  guides,
  selection,
  onSelect,
  onEdit,
  lockOf,
  whole,
  onWhole,
}: ToolProps & {
  /** Why a piece or plate can't be pulled, or null. */
  lockOf: (spot: PullSpot) => string | null;
  /** Everything past the pulled end goes along, so the whole model stretches. */
  whole: boolean;
  onWhole: (on: boolean) => void;
}) {
  const [begun, setBegun] = useState<(Op & { parts: Parts }) | null>(null);
  const op = begun && begun.before.members === members && begun.before.panels === panels ? begun : null;
  const last = useRef<(Op & { after: Drawing; key: string }) | null>(null);
  const standing = () => (last.current && last.current.after.members === members && last.current.after.panels === panels ? last.current : null);
  const parts = op?.parts;
  const snaps = useMemo(
    () =>
      snapScene(
        members,
        panels,
        byCode,
        cuts,
        parts ? bars.filter((i) => !parts.members.includes(i)) : bars,
        parts ? plates.filter((k) => !parts.plates.includes(k)) : plates,
        guides,
      ),
    [members, panels, byCode, cuts, bars, plates, guides, parts],
  );

  /** The length of what is pulled, to the tips of slanted ends. */
  const lengthOf = (s: PullSpot) => (s.kind === "bar" ? s.length + cuts[s.index].longMm - cuts[s.index].centreMm : s.length);

  function finish({ before, spot, pull, length }: Op, delta: number, key: string): string | null {
    const r = pulled(before, pull, spot.dir, delta);
    if ("error" in r) return r.error;
    onEdit(r.members, r.panels, key);
    last.current = { before, spot, pull, length, after: r, key };
    tool.clear();
    setBegun(null);
    return null;
  }

  function start(spot: PullSpot | null): string | null {
    if (!spot) return null;
    const locked = lockOf(spot);
    if (locked) return locked;
    const pull = pulledWith(members, selection.members, spot, whole);
    if (whole && spot.kind === "bar") onSelect({ members: [], plate: null });
    else if (spot.kind === "plate") onSelect({ members: [], plate: spot.index });
    else if (pull.ends.length === 1) onSelect({ members: [spot.index], plate: null });
    const step: Op = { before: { members, panels }, spot, pull, length: lengthOf(spot) };
    tool.clear();
    setBegun({ ...step, parts: partsOf(step) });
    return null;
  }

  const finger = onTouch();
  const tool = useTool<{ spot: PullSpot | null } | { to: PullResult | null }>({
    ref,
    status,
    step: op,
    watch: snaps,
    look: (eye, at) => (op ? { to: pullTo(eye, snaps, at.x, at.y, op.spot, op.length) } : { spot: pullAt(eye, snaps, at.x, at.y) }),
    click: (eye, at) => {
      if (!op) return tool.setNote(start(pullAt(eye, snaps, at.x, at.y)));
      const r = pullTo(eye, snaps, at.x, at.y, op.spot, op.length);
      if (!r) return;
      if (Math.abs(r.delta) >= 0.05) return tool.setNote(finish(op, r.delta, newRun("pull3d")));
      tool.clear();
      setBegun(null);
    },
    enter: (text) => {
      const v = parseMeasure(text);
      const prev = op ? null : standing();
      const step = op ?? prev;
      if (!step) return tr("Prvo klikni kraj šipke ili ivicu ploče");
      if (v === null || Math.abs(v) > 100_000) return badMeasureNote();
      // "+50" and "-50" change the length, a plain number is the new length.
      const delta = typedSign(text) ? v : v - step.length;
      if (step.length + delta < MIN_PULL) return tr("Najmanja mera je {0} mm", MIN_PULL);
      return finish(step, delta, prev?.key ?? newRun("pull3d"));
    },
    cancel: () => setBegun(null),
    onCtrl: () => {
      if (!op) onWhole(!whole);
    },
    canRetype: () => !!standing(),
    hint: () =>
      op
        ? finger
          ? tr("Dodirni dokle ide, ili upiši novu meru u polje dole")
          : tr("Klikni dokle ide, ili ukucaj novu meru pa Enter (+{0} ili -{0} menja za toliko) · Esc prekida", exampleLength(50))
        : whole
          ? tr("Ceo model: klikni kraj šipke, i sve iza njega ide zajedno{0}", finger ? "" : ` ${tr("· Ctrl isključuje")}`)
          : tr(
              "Klikni bliže kraju šipke koji povlačiš, ili ivicu ploče{0}",
              finger ? "" : ` ${tr("· izabrane paralelne šipke idu zajedno · Ctrl razvlači ceo model")}`,
            ),
    measure: tr("Mera"),
    live: (u) =>
      u && "to" in u && u.to
        ? { value: measure(u.to.length), color: null }
        : u && "spot" in u && u.spot
          ? { value: measure(lengthOf(u.spot)), color: null }
          : null,
  });
  const { under } = tool;
  const spot = !op && under && "spot" in under ? under.spot : null;
  const to = op && under && "to" in under ? under.to : null;

  const k = op ? axisOf(op.spot.dir) : null;
  const color = k !== null ? AXES[k].color : FREE;
  const together = spot?.kind === "bar" && !whole && pulledWith(members, selection.members, spot, false).ends.length > 1;
  return (
    <>
      {op && to && Math.abs(to.delta) >= 0.05 && <Pulled step={op} delta={to.delta} at={to.to} byCode={byCode} />}
      {spot?.kind === "plate" && <Stroke points={spot.line} color={SNAPPED} bold />}
      {spot && (
        <Mark
          p={spot.p}
          value={tr("{0} mm", measure(lengthOf(spot)))}
          label={together ? tr("kraj, sa izabranim") : spot.kind === "bar" ? tr("kraj šipke") : tr("ivica ploče")}
          color={SNAPPED}
        />
      )}
      {op && to && Math.abs(to.delta) >= 0.05 && <Stroke points={[op.spot.p, to.to]} color={color} />}
      {op && to && <Mark p={to.to} value={tr("{0} mm ({1})", measure(to.length), signed(to.delta))} label={to.label} color={to.label ? SNAPPED : color} />}
    </>
  );
}
