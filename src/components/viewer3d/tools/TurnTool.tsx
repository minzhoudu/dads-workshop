import { tr } from "@/lib/i18n";
import { useMemo, useState } from "react";
import { short } from "@/lib/format";
import type { MemberDraft, PanelDraft, Vec3 } from "@/lib/types";
import { spotAt, turnTo, type Spot, type TurnResult } from "@/lib/viewer3d/aims";
import { platesOf, type Change, type Target } from "@/lib/viewer3d/change";
import { AXES, axisOf, snapScene, type Grab } from "@/lib/viewer3d/infer";
import { parseAngle } from "@/lib/viewer3d/typed";
import { dot } from "@/lib/viewer3d/vec";
import { FREE, Mark, Protractor, SNAPPED, Stroke } from "./marks";
import { useChange } from "./useChange";
import { usePreview, type Parts } from "./usePreview";
import { onTouch, useTool, type ToolProps } from "./useTool";

interface Op {
  members: MemberDraft[];
  panels: PanelDraft[];
  c: Vec3;
  /** The axis the turn goes about when none is chosen: across the side clicked. */
  across: Vec3;
  target: Target;
  parts: Parts;
  /** The arm the angle is counted from, once it is clicked. */
  zero: { dir: Vec3; to: Vec3 } | null;
}

/** The pieces (or stand-ins for their copies) shown turned. */
function Turned({ parts, copy, c, axis, deg }: { parts: Parts; copy: boolean; c: Vec3; axis: Vec3; deg: number }) {
  const shown = useMemo<Change>(() => ({ kind: "turn", c, axis, deg }), [c, axis, deg]);
  usePreview(parts, copy, shown);
  return null;
}

/** Pieces turned, or copied around, a point: the centre, an arm to start from, and where that arm goes. */
export function TurnTool({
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
  selection,
  onSelect,
  onEdit,
  targetOf,
  facing,
  onFacing,
  copy,
  onCopy,
}: ToolProps & {
  targetOf: (g: Grab) => Target | { error: string };
  /** The axis to turn about (0 width, 1 height, 2 depth), or null for the side pointed at. */
  facing: number | null;
  onFacing: (axis: number | null) => void;
  copy: boolean;
  onCopy: (on: boolean) => void;
}) {
  const [begun, setBegun] = useState<Op | null>(null);
  const op = begun && begun.members === members && begun.panels === panels ? begun : null;
  const change = useChange({ members, panels, byCode, open, onEdit, onSelect });
  const snaps = useMemo(() => snapScene(members, panels, byCode, cuts, bars, plates, guides), [members, panels, byCode, cuts, bars, plates, guides]);
  const axis = facing !== null ? AXES[facing].dir : (op?.across ?? null);
  // Another axis chosen on the way makes the arm clicked meaningless.
  const zero = op?.zero && axis && Math.abs(dot(op.zero.dir, axis)) < 0.01 ? op.zero : null;
  // While the pieces turn, their old places are not to snap to.
  const parts = zero && !copy ? op!.parts : null;
  const rest = useMemo(
    () =>
      parts
        ? { ...snaps, bars: snaps.bars.filter((b) => !parts.members.includes(b.index)), plates: snaps.plates.filter((p) => !parts.plates.includes(p.index)) }
        : snaps,
    [snaps, parts],
  );

  function commit(step: Op, about: Vec3, deg: number): string | null {
    const wrong = Math.abs(deg) < 0.01 ? null : change.commit(step.target, { kind: "turn", c: step.c, axis: about, deg }, copy, "turn3d");
    if (wrong) return wrong;
    tool.clear();
    setBegun(null);
    if (copy) onCopy(false);
    return null;
  }

  function start(spot: Spot | null) {
    if (!spot) return;
    // With something selected that is what turns, around any point; otherwise the piece clicked.
    let target: Target | { error: string } = selection;
    if (selection.members.length || selection.plate !== null) {
      // A plate in a frame turns only with its bars.
      if (selection.plate !== null) target = targetOf({ p: spot.p, label: "", plate: selection.plate });
    } else if (spot.bar === undefined && spot.plate === undefined) {
      tool.setNote(tr("Klikni deo koji okrećeš, ili ga prvo izaberi pa klikni centar bilo gde"));
      return;
    } else target = targetOf(spot);
    if ("error" in target) {
      tool.setNote(target.error);
      return;
    }
    onSelect(target);
    tool.clear();
    setBegun({
      members,
      panels,
      c: spot.p,
      across: spot.plane.n,
      target,
      parts: { members: target.members, plates: platesOf({ members, panels }, target) },
      zero: null,
    });
  }

  const finger = onTouch();
  const chosen = selection.members.length || (selection.plate !== null ? 1 : 0);
  const tool = useTool<{ spot: Spot | null } | { arm: TurnResult | null }>({
    ref,
    status,
    step: op,
    // The axis and the points to snap to both change what the pointer means.
    watch: facing === null ? rest : `${facing}:${copy}`,
    look: (eye, at) => (op && axis ? { arm: turnTo(eye, rest, at.x, at.y, op.c, axis, zero?.dir ?? null) } : { spot: spotAt(eye, snaps, at.x, at.y) }),
    click: (eye, at) => {
      if (!op || !axis) return start(spotAt(eye, snaps, at.x, at.y));
      const r = turnTo(eye, rest, at.x, at.y, op.c, axis, zero?.dir ?? null);
      if (!r) return;
      if (zero) return tool.setNote(commit(op, axis, r.deg));
      tool.clear();
      setBegun({ ...op, zero: { dir: r.dir, to: r.to } });
    },
    enter: (text, eye, pointed) => {
      const many = change.copies(text);
      if (many !== undefined) return many;
      const v = parseAngle(text);
      if (v === null) return tr("Upiši ugao u stepenima, na primer 45 ili -30");
      if (op && axis) {
        // With an arm being turned, the angle goes the way it is turned; before that, counter-clockwise.
        const r = zero && pointed && turnTo(eye, rest, pointed.x, pointed.y, op.c, axis, zero.dir);
        return commit(op, axis, r && r.deg < 0 ? -v : v);
      }
      const f = change.standing();
      return f?.change.kind === "turn" ? change.redo({ ...f.change, deg: f.change.deg < 0 ? -v : v }) : tr("Prvo klikni centar okretanja");
    },
    cancel: () => setBegun(null),
    onAxis: onFacing,
    onCtrl: () => onCopy(!copy),
    canRetype: () => !!change.standing(),
    hint: () => {
      if (zero)
        return finger
          ? tr("Dodirni dokle se okreće, ili upiši ugao u polje dole")
          : tr("Klikni dokle se okreće, ili ukucaj ugao pa Enter · {0} · Esc prekida", copy ? tr("pravi se kopija") : tr("Ctrl pravi kopiju"));
      if (op)
        return finger
          ? tr("Dodirni odakle se meri ugao, ili upiši ugao u polje dole")
          : tr("Klikni odakle se meri ugao, ili odmah ukucaj ugao pa Enter · strelice biraju osu (↑ visina, → širina, ← dubina) · Esc prekida");
      if (change.standing()?.copies) return tr("Kopija je tu: ukucaj x5 za pet u krug, ili /5 za pet do tog ugla");
      const keys = finger ? "" : ` ${tr("· strelice biraju osu (↑ visina, → širina, ← dubina) · Ctrl pravi kopiju")}`;
      return chosen
        ? tr("Klikni centar oko kog se okreće izabrano ({0}){1}", chosen, keys)
        : tr("Klikni deo koji okrećeš, za tačku oko koje se okreće{0}", keys);
    },
    measure: tr("Ugao"),
    unit: "°",
    live: (u) => {
      if (!zero || !u || !("arm" in u) || !u.arm) return null;
      const k = axis && axisOf(axis);
      return { value: short(u.arm.deg), color: k !== null ? AXES[k].color : null };
    },
  });
  const { under } = tool;
  const spot = !op && under && "spot" in under ? under.spot : null;
  const arm = op && under && "arm" in under ? under.arm : null;
  const c = op?.c;
  const deg = zero && arm ? arm.deg : null;

  const about = axis ?? spot?.plane.n ?? null;
  const k = about && axisOf(about);
  const color = k !== null ? AXES[k].color : FREE;
  const at = c ?? spot?.p;
  return (
    <>
      {op && axis && deg !== null && <Turned parts={op.parts} copy={copy} c={op.c} axis={axis} deg={deg} />}
      {at && about && <Protractor c={at} axis={about} color={color} />}
      {spot && <Mark p={spot.p} label={spot.label} color={SNAPPED} />}
      {op && zero && <Stroke points={[op.c, zero.to]} color={FREE} />}
      {op && arm && <Stroke points={[op.c, arm.to]} color={color} />}
      {arm && <Mark p={arm.to} value={zero ? `${copy ? "+ " : ""}${short(arm.deg)}°` : null} label={arm.label} color={arm.label ? SNAPPED : color} />}
    </>
  );
}
