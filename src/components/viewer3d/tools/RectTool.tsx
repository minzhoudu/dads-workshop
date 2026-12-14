import { useMemo, useRef, useState } from "react";
import { measure } from "@/lib/format";
import type { MemberDraft, PanelDraft, Vec3 } from "@/lib/types";
import { cornerAt, rectTo, type Corner, type RectResult } from "@/lib/viewer3d/aims";
import type { Drawing } from "@/lib/viewer3d/change";
import { AXES, axisOf, snapScene } from "@/lib/viewer3d/infer";
import { frameBars, rectPlate, withFrame, withPlate } from "@/lib/viewer3d/rects";
import { parseSides } from "@/lib/viewer3d/typed";
import { add, mul } from "@/lib/viewer3d/vec";
import { Dot, FREE, GhostBars, GhostPlate, Mark, SNAPPED } from "./marks";
import { newRun } from "./useChange";
import { onTouch, useTool, type ToolProps } from "./useTool";

/** What a rectangle becomes: a frame of four mitered bars, or a plate. */
export type RectKind = "frame" | "plate";

interface Done {
  before: Drawing;
  after: Drawing;
  rect: RectResult;
  /** The viewer's side, which a plate's thickness grows to. */
  out: Vec3;
  key: string;
}

const sizeText = (r: RectResult) => `${measure(Math.abs(r.w))} × ${measure(Math.abs(r.h))}`;

/** A frame or a plate from corner to corner. */
export function RectTool({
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
  kind,
  profileCode,
  flat,
  material,
  facing,
  onFacing,
}: ToolProps & {
  kind: RectKind;
  profileCode: string;
  /** The frame's section lies in its plane instead of standing on it. */
  flat: boolean;
  material: string;
  /** The axis the rectangle faces (0 from the side, 1 lying, 2 from the front), or null to follow the model. */
  facing: number | null;
  onFacing: (axis: number | null) => void;
}) {
  const [begun, setBegun] = useState<{ before: Drawing; from: Corner } | null>(null);
  const op = begun && begun.before.members === members && begun.before.panels === panels ? begun : null;
  const last = useRef<Done | null>(null);
  const standing = () => (last.current && last.current.after.members === members && last.current.after.panels === panels ? last.current : null);
  const snaps = useMemo(() => snapScene(members, panels, byCode, cuts, bars, plates, guides), [members, panels, byCode, cuts, bars, plates, guides]);
  const frame = kind === "frame";
  const profile = byCode.get(profileCode);

  function build(before: Drawing, rect: RectResult, out: Vec3, key: string): string | null {
    let after: Drawing;
    if (frame) {
      const sides = profile && frameBars(rect, profile, flat);
      if (!sides) return "Ram je premali za ovaj profil";
      after = { members: withFrame(before.members, byCode, profileCode, rect, sides, open), panels: before.panels };
    } else after = { members: before.members, panels: withPlate(before.members, before.panels, byCode, rectPlate(rect, material, out), open) };
    onEdit(after.members, after.panels, key);
    onSelect(frame ? { members: [0, 1, 2, 3].map((i) => before.members.length + i), plate: null } : { members: [], plate: before.panels.length });
    last.current = { before, after, rect, out, key };
    tool.clear();
    setBegun(null);
    return null;
  }

  const finger = onTouch();
  const planes = finger ? "" : " · strelice biraju ravan (← spreda, → sa strane, ↑ leži)";
  const tool = useTool<{ from: Corner | null } | { rect: RectResult | null; out: Vec3 }>({
    ref,
    status,
    step: op,
    watch: `${facing}:${kind}:${members.length}:${guides.length}`,
    look: (eye, at) =>
      op ? { rect: rectTo(eye, snaps, at.x, at.y, op.from, facing, frame), out: mul(eye.look, -1) } : { from: cornerAt(eye, snaps, at.x, at.y, frame) },
    click: (eye, at) => {
      if (op) {
        const rect = rectTo(eye, snaps, at.x, at.y, op.from, facing, frame);
        if (rect) tool.setNote(build(op.before, rect, mul(eye.look, -1), newRun("rect3d")));
        return;
      }
      const from = cornerAt(eye, snaps, at.x, at.y, frame);
      if (!from) return;
      tool.clear();
      setBegun({ before: { members, panels }, from });
    },
    enter: (text, eye, pointed) => {
      const sides = parseSides(text);
      if (!sides || sides.some((s) => s < 10 || s > 30_000)) return "Upiši obe mere, na primer 1000x2000";
      const prev = op ? null : standing();
      const rect = op ? pointed && rectTo(eye, snaps, pointed.x, pointed.y, op.from, facing, frame) : prev?.rect;
      if (!rect) return op ? "Prvo pomeri kursor na stranu na koju ide, pa ukucaj mere" : "Prvo klikni prvi ugao";
      const sized = { ...rect, w: Math.sign(rect.w) * sides[0], h: Math.sign(rect.h) * sides[1] };
      return build(op?.before ?? prev!.before, sized, prev?.out ?? mul(eye.look, -1), prev?.key ?? newRun("rect3d"));
    },
    cancel: () => setBegun(null),
    onAxis: onFacing,
    canRetype: () => !!standing(),
    hint: () =>
      op
        ? finger
          ? "Dodirni suprotni ugao, ili posle toga upiši obe mere u polje dole (1000x2000)"
          : `Klikni suprotni ugao, ili ukucaj obe mere (1000x2000) pa Enter${planes} · Esc prekida`
        : `${finger ? "Dodirni" : "Klikni"} prvi ugao ${frame ? "rama: na stubu, njegovom kraju ili na podu" : "ploče: na uglu dela, ivici ili na podu"}${planes}`,
    measure: frame ? "Ram" : "Ploča",
    live: (u) => (u && "rect" in u && u.rect ? { value: sizeText(u.rect), color: null } : null),
  });
  const { under } = tool;
  const from = !op && under && "from" in under ? under.from : null;
  const seen = op && under && "rect" in under ? under : null;
  const rect = seen?.rect ?? null;
  const out = seen?.out;

  const ghost = useMemo(() => {
    const sides = rect && frame && profile ? frameBars(rect, profile, flat) : null;
    return sides && sides.map((s): MemberDraft => ({ group: "", label: "", profileCode, ...s }));
  }, [rect, frame, profile, flat, profileCode]);
  const plate = useMemo<PanelDraft | null>(() => (rect && out && !frame ? rectPlate(rect, material, out) : null), [rect, out, frame, material]);

  const k = rect && axisOf(rect.plane.n);
  const color = k !== null ? AXES[k].color : FREE;
  return (
    <>
      {ghost && <GhostBars bars={ghost} byCode={byCode} />}
      {plate && <GhostPlate plate={plate} />}
      {from && <Mark p={from.p} label={from.label} color={SNAPPED} />}
      {op && <Dot p={rect?.o ?? op.from.p} color={FREE} />}
      {rect && (
        <Mark
          p={add(rect.o, add(mul(rect.plane.e1, rect.w), mul(rect.plane.e2, rect.h)))}
          value={`${sizeText(rect)} mm`}
          label={[frame && !ghost ? "premalo za ram" : "", rect.label].filter(Boolean).join(" · ")}
          color={rect.label ? SNAPPED : color}
        />
      )}
    </>
  );
}
