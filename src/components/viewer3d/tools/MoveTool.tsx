import { useMemo, useState } from "react";
import { measure } from "@/lib/format";
import type { MemberDraft, PanelDraft, Vec3 } from "@/lib/types";
import { changed, platesOf, type Change, type Target } from "@/lib/viewer3d/change";
import { AXES, grabAt, moveTo, snapScene, type Grab, type MoveResult } from "@/lib/viewer3d/infer";
import { parseMeasure } from "@/lib/viewer3d/typed";
import { mul, unitVector } from "@/lib/viewer3d/vec";
import { BAD_MEASURE, badMeasure } from "./DrawTool";
import { Dot, FREE, Mark, SNAPPED, Stroke } from "./marks";
import { useChange } from "./useChange";
import { usePreview, type Parts } from "./usePreview";
import { onTouch, useTool, type ToolProps } from "./useTool";

interface Op {
  members: MemberDraft[];
  panels: PanelDraft[];
  from: Vec3;
  target: Target;
  /** What goes along when the pieces move, and what when they are copied. */
  moves: Parts;
  copies: Parts;
}

/** A trial move, to see which plates the pieces carry. */
const TRIAL: Vec3 = [137, 0, 0];

/** Whether the trial move took plate `p` along whole (as `q`), not stretched with its frame. */
const carried = (p: PanelDraft, q: PanelDraft) =>
  Math.abs(q.origin[0] - p.origin[0] - TRIAL[0]) < 0.2 && q.u.every((c, i) => Math.abs(c - p.u[i]) < 0.2) && q.v.every((c, i) => Math.abs(c - p.v[i]) < 0.2);

/** Pieces moved, or copied, from point to point. */
export function MoveTool({
  ref,
  status,
  members,
  panels,
  byCode,
  cuts,
  bars,
  plates,
  guides,
  open,
  onSelect,
  onEdit,
  targetOf,
  copy,
  onCopy,
}: ToolProps & {
  /** What a grabbed piece or plate takes along: the selection it is in, or its whole assembly. An `error` says why it can't be moved. */
  targetOf: (g: Grab) => Target | { error: string };
  copy: boolean;
  onCopy: (on: boolean) => void;
}) {
  const [begun, setBegun] = useState<Op | null>(null);
  // A step belongs to the drawing it was begun on, and ends when that changes (an undo).
  const op = begun && begun.members === members && begun.panels === panels ? begun : null;
  const change = useChange({ members, panels, byCode, open, onEdit, onSelect });

  // Pieces being moved are not to snap to; the original of a copy is.
  const gone = op && !copy ? op.moves : null;
  const snaps = useMemo(
    () =>
      snapScene(
        members,
        panels,
        byCode,
        cuts,
        gone ? bars.filter((i) => !gone.members.includes(i)) : bars,
        gone ? plates.filter((k) => !gone.plates.includes(k)) : plates,
        guides,
      ),
    [members, panels, byCode, cuts, bars, plates, guides, gone],
  );

  function commit(step: Op, d: Vec3): string | null {
    const wrong = Math.hypot(...d) < 0.05 ? null : change.commit(step.target, { kind: "shift", d }, copy, "move3d-tool");
    if (wrong) return wrong;
    tool.clear();
    setBegun(null);
    // Copying is for one step, like in SketchUp.
    if (copy) onCopy(false);
    return null;
  }

  function grab(g: Grab | null) {
    if (!g) {
      onSelect({ members: [], plate: null });
      return;
    }
    const target = targetOf(g);
    if ("error" in target) {
      tool.setNote(target.error);
      return;
    }
    onSelect(target);
    const trial = target.members.length ? changed({ members, panels }, byCode, target, { kind: "shift", d: TRIAL }).panels : panels;
    tool.clear();
    setBegun({
      members,
      panels,
      from: g.p,
      target,
      moves: { members: target.members, plates: target.plate !== null ? [target.plate] : trial.flatMap((q, k) => (q !== panels[k] && carried(panels[k], q) ? [k] : [])) },
      copies: { members: target.members, plates: platesOf({ members, panels }, target) },
    });
  }

  const finger = onTouch();
  const tool = useTool<{ grab: Grab | null } | { to: MoveResult | null }>({
    ref,
    status,
    step: op,
    watch: snaps,
    look: (eye, at, held) => (op ? { to: moveTo(eye, snaps, at.x, at.y, op.from, held) } : { grab: grabAt(eye, snaps, at.x, at.y) }),
    click: (eye, at, held) => {
      if (!op) return grab(grabAt(eye, snaps, at.x, at.y));
      const r = moveTo(eye, snaps, at.x, at.y, op.from, held);
      if (r) tool.setNote(commit(op, r.d));
    },
    enter: (text, eye, pointed, held) => {
      const many = change.copies(text);
      if (many !== undefined) return many;
      const v = parseMeasure(text);
      if (v === null || badMeasure(v)) return BAD_MEASURE;
      if (op) {
        const r = pointed && moveTo(eye, snaps, pointed.x, pointed.y, op.from, held);
        return r && r.length >= 0.05 ? commit(op, mul(unitVector(r.d), v)) : "Prvo pomeri kursor u pravcu u kom ide, pa ukucaj meru";
      }
      const f = change.standing();
      return f?.change.kind === "shift" ? change.redo({ kind: "shift", d: mul(unitVector(f.change.d), v) }) : "Prvo klikni deo koji pomeraš";
    },
    cancel: () => setBegun(null),
    direction: (u) => (u && "to" in u && u.to && u.to.length >= 0.05 ? unitVector(u.to.d) : null),
    onCtrl: () => onCopy(!copy),
    canRetype: () => !!change.standing(),
    hint: () =>
      op
        ? finger
          ? "Dodirni gde ide, ili posle toga upiši meru u polje dole"
          : `Klikni gde ta tačka ide, ili ukucaj za koliko pa Enter · ${copy ? "pravi se kopija" : "Ctrl pravi kopiju"} · strelice drže pravac (↑ visina, → širina, ← dubina), Shift trenutni · Esc prekida`
        : change.standing()?.copies
          ? "Kopija je tu: ukucaj x5 za pet u nizu, ili /5 za pet do tog mesta · ili klikni sledeći deo"
          : finger
            ? "Dodirni deo koji pomeraš · dva prsta okreću model"
            : "Klikni deo baš za onu tačku kojom treba da legne na mesto · Ctrl pravi kopiju · Esc za kraj",
    measure: "Pomeraj",
    live: (u) => {
      const r = u && "to" in u ? u.to : null;
      return r && { value: measure(r.length), color: r.axis !== null ? AXES[r.axis].color : null };
    },
  });
  const { under, held } = tool;
  const spot = !op && under && "grab" in under ? under.grab : null;
  const to = op && under && "to" in under ? under.to : null;
  const shown = useMemo<Change | null>(() => to && { kind: "shift", d: to.d }, [to]);
  usePreview(op && (copy ? op.copies : op.moves), copy, shown);
  const color = to && to.axis !== null ? AXES[to.axis].color : FREE;

  return (
    <>
      {op && to && to.length >= 0.05 && <Stroke points={[op.from, to.to]} color={color} bold={!!held} />}
      {op && <Dot p={op.from} color={FREE} />}
      {spot && <Mark p={spot.p} label={spot.label} color={SNAPPED} />}
      {to && <Mark p={to.to} value={`${copy ? "+ " : ""}${measure(to.length)} mm`} label={to.label} color={to.free ? color : SNAPPED} />}
    </>
  );
}
