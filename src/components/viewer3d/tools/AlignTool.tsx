import { tr } from "@/lib/i18n";
import { useMemo, useState } from "react";
import { measure } from "@/lib/format";
import type { MemberDraft, PanelDraft, Vec3 } from "@/lib/types";
import { movingParts, type Change, type Target } from "@/lib/viewer3d/change";
import { sideOutline } from "@/lib/viewer3d/faces";
import { hit, snapScene, type Eye, type Grab, type SnapScene } from "@/lib/viewer3d/infer";
import { parseMeasure } from "@/lib/viewer3d/typed";
import { add, dot, mul, sub } from "@/lib/viewer3d/vec";
import { badMeasureNote, badMeasure } from "./DrawTool";
import { FREE, Mark, SNAPPED, Stroke } from "./marks";
import { useChange } from "./useChange";
import { usePreview, type Parts } from "./usePreview";
import { onTouch, useTool, type At, type ToolProps } from "./useTool";

/** A side of a bar or plate: a point on it, the way it looks, and its outline. */
interface Side {
  grab: Grab;
  p: Vec3;
  n: Vec3;
  outline: Vec3[];
}

interface Op {
  members: MemberDraft[];
  panels: PanelDraft[];
  side: Side;
  target: Target;
  moves: Parts;
}

/** How the moving side comes to the other: into one plane with it, or against it. */
interface Meet {
  side: Side;
  /** How far the side moves along its own normal; null when the two don't run the same way. */
  by: number | null;
  /** The same as a move in the model. */
  d: Vec3 | null;
  against: boolean;
}

function sideAt(eye: Eye, at: At, scene: SnapScene): Side | null {
  const h = hit(eye.ray(at.x, at.y), [...scene.bars, ...scene.plates]);
  return h && { grab: { p: h.p, label: "", [h.s.kind]: h.s.index }, p: h.p, n: h.n, outline: closed(sideOutline(h.s, h.n)) };
}

const closed = (ps: Vec3[]) => (ps.length ? [...ps, ps[0]] : ps);

function meetAt(eye: Eye, at: At, scene: SnapScene, from: Side): Meet | null {
  const side = sideAt(eye, at, scene);
  if (!side) return null;
  const c = dot(side.n, from.n);
  const by = Math.abs(c) > 0.9998 ? dot(sub(side.p, from.p), from.n) : null;
  return { side, by, d: by === null ? null : mul(from.n, by), against: c < 0 };
}

/** The side of a bar the tool starts with, when one was already picked. */
export type AlignStart = { index: number; p: Vec3; n: Vec3 } | null;

/**
 * A side of a piece brought level with another side, or against it: the first click says what moves
 * and by which side, the second where to. A measure typed leaves that much between the two.
 */
export function AlignTool({
  ref,
  status,
  members,
  panels,
  byCode,
  cuts,
  bars,
  plates,
  open,
  onSelect,
  onEdit,
  targetOf,
  start,
}: ToolProps & { targetOf: (g: Grab) => Target | { error: string }; start: AlignStart }) {
  const whole = useMemo(() => snapScene(members, panels, byCode, cuts, bars, plates), [members, panels, byCode, cuts, bars, plates]);

  function begin(side: Side): Op | { error: string } {
    const target = targetOf(side.grab);
    return "error" in target ? target : { members, panels, side, target, moves: movingParts({ members, panels }, byCode, target) };
  }
  const [begun, setBegun] = useState<Op | null>(() => {
    const s = start && whole.bars.find((b) => b.index === start.index);
    const op = s && begin({ grab: { p: start.p, label: "", bar: start.index }, p: start.p, n: start.n, outline: closed(sideOutline(s, start.n)) });
    return op && !("error" in op) ? op : null;
  });
  const op = begun && begun.members === members && begun.panels === panels ? begun : null;
  const change = useChange({ members, panels, byCode, open, onEdit, onSelect });
  const [last, setLast] = useState<{ n: Vec3; by: number; against: boolean } | null>(null);
  const gone = op?.moves;
  const snaps = useMemo(
    () =>
      gone
        ? { ...whole, bars: whole.bars.filter((b) => !gone.members.includes(b.index)), plates: whole.plates.filter((p) => !gone.plates.includes(p.index)) }
        : whole,
    [whole, gone],
  );

  function finish(step: Op, by: number, against: boolean): string | null {
    const wrong = Math.abs(by) < 0.05 ? null : change.commit(step.target, { kind: "shift", d: mul(step.side.n, by) }, false, "align3d");
    if (wrong) return wrong;
    setLast({ n: step.side.n, by, against });
    tool.clear();
    setBegun(null);
    return null;
  }

  const finger = onTouch();
  const tool = useTool<{ side: Side | null } | { to: Meet | null }>({
    ref,
    status,
    step: op,
    watch: snaps,
    look: (eye, at) => (op ? { to: meetAt(eye, at, snaps, op.side) } : { side: sideAt(eye, at, snaps) }),
    click: (eye, at) => {
      if (!op) {
        const side = sideAt(eye, at, snaps);
        if (!side) return;
        const next = begin(side);
        if ("error" in next) return tool.setNote(next.error);
        onSelect(next.target);
        tool.clear();
        setBegun(next);
        return;
      }
      const to = meetAt(eye, at, snaps, op.side);
      if (!to) return;
      tool.setNote(to.by === null ? tr("Te dve strane nisu paralelne, pa ne mogu da se poravnaju") : finish(op, to.by, to.against));
    },
    enter: (text, eye, pointed) => {
      const v = parseMeasure(text);
      if (v === null || badMeasure(v)) return badMeasureNote();
      // Against a side the measure is the gap left; level with it, how far past it the side goes.
      const off = (by: number, against: boolean) => (against ? by - v : by + v);
      if (op) {
        const to = pointed && meetAt(eye, pointed, snaps, op.side);
        return to && to.by !== null ? finish(op, off(to.by, to.against), to.against) : tr("Prvo pokaži stranu sa kojom se poravnava, pa ukucaj razmak");
      }
      return last && change.standing()
        ? change.redo({ kind: "shift", d: mul(last.n, off(last.by, last.against)) })
        : tr("Prvo klikni stranu dela koji pomeraš");
    },
    cancel: () => setBegun(null),
    canRetype: () => !!last && !!change.standing(),
    hint: () =>
      op
        ? tr(
            "{0} stranu sa kojom se poravnava · strana okrenuta ka njoj se nasloni, ista dođe u ravan{1}",
            finger ? tr("Dodirni") : tr("Klikni"),
            finger ? "" : ` ${tr("· pokaži pa ukucaj razmak i Enter · Esc prekida")}`,
          )
        : change.standing()
          ? tr("Poravnato. Ukucaj razmak ako treba da ostane odmaknuto, ili klikni sledeću stranu")
          : tr(
              "{0} stranu dela koji se pomera (baš onu koja treba da legne){1}",
              finger ? tr("Dodirni") : tr("Klikni"),
              finger ? "" : ` ${tr("· Esc za kraj")}`,
            ),
    measure: tr("Razmak"),
    live: (u) => (u && "to" in u && u.to && u.to.by !== null ? { value: measure(Math.abs(u.to.by)), color: null } : null),
  });
  const { under } = tool;
  const side = !op && under && "side" in under ? under.side : null;
  const to = op && under && "to" in under ? under.to : null;
  const shown = useMemo<Change | null>(() => (to?.d ? { kind: "shift", d: to.d } : null), [to]);
  usePreview(op?.moves ?? null, false, shown);

  return (
    <>
      {side && <Stroke points={side.outline} color={SNAPPED} bold />}
      {op && <Stroke points={to?.d ? op.side.outline.map((p) => add(p, to.d!)) : op.side.outline} color={FREE} bold />}
      {to && <Stroke points={to.side.outline} color={to.by === null ? "#ff5d5d" : SNAPPED} bold />}
      {to && (
        <Mark
          p={to.side.p}
          value={to.by === null ? null : tr("{0} mm", measure(Math.abs(to.by)))}
          label={to.by === null ? tr("strane nisu paralelne") : to.against ? tr("nasloni na ovu stranu") : tr("u ravan sa ovom stranom")}
          color={to.by === null ? "#ff5d5d" : SNAPPED}
        />
      )}
    </>
  );
}
