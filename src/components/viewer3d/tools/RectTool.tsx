import { tr } from "@/lib/i18n";
import { useMemo, useRef, useState } from "react";
import { exampleLength, measure } from "@/lib/format";
import type { MemberDraft, PanelDraft, Vec3 } from "@/lib/types";
import { cornerAt, rectTo, type Corner, type RectResult } from "@/lib/viewer3d/aims";
import type { Drawing } from "@/lib/viewer3d/change";
import { AXES, axisOf, hit, snapScene } from "@/lib/viewer3d/infer";
import { fillPlace, openingAt, type Opening } from "@/lib/openings";
import { rectCut } from "@/lib/plates";
import { barEndPlaces } from "@/lib/sketch/platePlaces";
import { distance } from "@/lib/geometry";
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

const exampleSides = () => `${exampleLength(1000)}x${exampleLength(2000)}`;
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
      if (!sides) return tr("Ram je premali za ovaj profil");
      after = { members: withFrame(before.members, profileCode, sides, open), panels: before.panels };
    } else after = { members: before.members, panels: withPlate(before.members, before.panels, rectPlate(rect, material, out), open) };
    onEdit(after.members, after.panels, key);
    onSelect(frame ? { members: [0, 1, 2, 3].map((i) => before.members.length + i), plate: null } : { members: [], plate: before.panels.length });
    last.current = { before, after, rect, out, key };
    tool.clear();
    setBegun(null);
    return null;
  }

  const finger = onTouch();
  const planes = finger ? "" : ` ${tr("· strelice biraju ravan (← spreda, → sa strane, ↑ leži)")}`;
  /**
   * A plate's first click inside a frame opening fills the opening (the plate it would be, or null),
   * unless it is on a point of the frame around it, where a plate drawn corner to corner starts.
   */
  function fillAt(eye: Parameters<typeof cornerAt>[0], x: number, y: number, from: Corner | null): { opening: Opening; plate: PanelDraft } | null {
    if (frame) return null;
    const ray = eye.ray(x, y);
    const front = hit(ray, snaps.bars) ?? hit(ray, snaps.plates);
    const opening = openingAt(members, byCode, ray, front ? front.t : Infinity);
    if (!opening || (from?.bar !== undefined && opening.bars.includes(from.bar))) return null;
    const plate = opening.plan.build(fillPlace(opening.plan.n), material, 0);
    return "error" in plate ? null : { opening, plate };
  }

  /**
   * A plate's first click on the end of a bar (not on a corner of it) puts a plate across that end, as
   * an anchor or end plate: square, 50 mm wider than the bar on every side, centred on its axis.
   */
  function endPlateAt(from: Corner | null): { at: Vec3; plate: PanelDraft } | null {
    if (frame || !from || from.bar === undefined || from.label === "ugao") return null;
    const m = members[from.bar];
    const profile = m && byCode.get(m.profileCode);
    const length = m ? distance(m.a, m.b) : 0;
    if (!profile || length < 1) return null;
    const dir = [0, 1, 2].map((k) => (m.b[k] - m.a[k]) / length);
    const t = [0, 1, 2].reduce((sum, k) => sum + (from.p[k] - m.a[k]) * dir[k], 0);
    const end = Math.abs(t) < 1 ? "a" : Math.abs(t - length) < 1 ? "b" : null;
    const place = end && barEndPlaces(m).find((x) => x.key === end);
    if (!place) return null;
    const size = Math.ceil((Math.max(profile.widthMm, profile.heightMm) + 100) / 10) * 10;
    return { at: end === "a" ? m.a : m.b, plate: { group: "", label: "", material, ...place.frame(size, size), cut: rectCut(size, size) } };
  }

  function fill(plate: PanelDraft) {
    const after = { members, panels: withPlate(members, panels, plate, open) };
    onEdit(after.members, after.panels, newRun("fill3d"));
    onSelect({ members: [], plate: panels.length });
    last.current = null;
    tool.clear();
  }

  /** What the first click of a plate does besides starting one: fill an opening, or cover the end of a bar. */
  function placeAt(eye: Parameters<typeof cornerAt>[0], x: number, y: number, from: Corner | null): { at: Vec3; label: string; plate: PanelDraft } | null {
    const end = endPlateAt(from);
    if (end) return { ...end, label: tr("ploča na kraj šipke") };
    const filled = fillAt(eye, x, y, from);
    return filled && { at: filled.opening.at, label: tr("ispuni otvor"), plate: filled.plate };
  }

  const tool = useTool<{ from: Corner | null; fill: { at: Vec3; label: string; plate: PanelDraft } | null } | { rect: RectResult | null; out: Vec3 }>({
    ref,
    status,
    step: op,
    watch: `${facing}:${kind}:${material}:${members.length}:${guides.length}`,
    look: (eye, at) =>
      op
        ? { rect: rectTo(eye, snaps, at.x, at.y, op.from, facing, frame), out: mul(eye.look, -1) }
        : (() => {
            const from = cornerAt(eye, snaps, at.x, at.y, frame);
            return { from, fill: placeAt(eye, at.x, at.y, from) };
          })(),
    click: (eye, at) => {
      if (op) {
        const rect = rectTo(eye, snaps, at.x, at.y, op.from, facing, frame);
        if (rect) tool.setNote(build(op.before, rect, mul(eye.look, -1), newRun("rect3d")));
        return;
      }
      const from = cornerAt(eye, snaps, at.x, at.y, frame);
      const filled = placeAt(eye, at.x, at.y, from);
      if (filled) return fill(filled.plate);
      if (!from) return;
      tool.clear();
      setBegun({ before: { members, panels }, from });
    },
    enter: (text, eye, pointed) => {
      const sides = parseSides(text);
      if (!sides || sides.some((s) => s < 10 || s > 30_000)) return tr("Upiši obe mere, na primer {0}", exampleSides());
      const prev = op ? null : standing();
      const rect = op ? pointed && rectTo(eye, snaps, pointed.x, pointed.y, op.from, facing, frame) : prev?.rect;
      if (!rect) return op ? tr("Prvo pomeri kursor na stranu na koju ide, pa ukucaj mere") : tr("Prvo klikni prvi ugao");
      const sized = { ...rect, w: Math.sign(rect.w) * sides[0], h: Math.sign(rect.h) * sides[1] };
      return build(op?.before ?? prev!.before, sized, prev?.out ?? mul(eye.look, -1), prev?.key ?? newRun("rect3d"));
    },
    cancel: () => setBegun(null),
    onAxis: onFacing,
    canRetype: () => !!standing(),
    hint: () =>
      op
        ? finger
          ? tr("Dodirni suprotni ugao, ili posle toga upiši obe mere u polje dole ({0})", exampleSides())
          : tr("Klikni suprotni ugao, ili ukucaj obe mere ({0}) pa Enter{1} · Esc prekida", exampleSides(), planes)
        : frame
          ? tr("{0} prvi ugao rama: na stubu, njegovom kraju ili na podu{1}", finger ? tr("Dodirni") : tr("Klikni"), planes)
          : tr(
              "{0} unutar rama da ga ispuniš, na kraj šipke za ankernu ploču, ili prvi ugao ploče: na uglu dela, ivici ili na podu{1}",
              finger ? tr("Dodirni") : tr("Klikni"),
              planes,
            ),
    measure: frame ? tr("Ram") : tr("Ploča"),
    live: (u) => (u && "rect" in u && u.rect ? { value: sizeText(u.rect), color: null } : null),
  });
  const { under } = tool;
  const from = !op && under && "from" in under ? under.from : null;
  const filling = !op && under && "fill" in under ? under.fill : null;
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
      {filling && <GhostPlate plate={filling.plate} />}
      {filling && <Mark p={filling.at} label={filling.label} color={SNAPPED} />}
      {from && !filling && <Mark p={from.p} label={from.label} color={SNAPPED} />}
      {op && <Dot p={rect?.o ?? op.from.p} color={FREE} />}
      {rect && (
        <Mark
          p={add(rect.o, add(mul(rect.plane.e1, rect.w), mul(rect.plane.e2, rect.h)))}
          value={tr("{0} mm", sizeText(rect))}
          label={[frame && !ghost ? tr("premalo za ram") : "", rect.label].filter(Boolean).join(" · ")}
          color={rect.label ? SNAPPED : color}
        />
      )}
    </>
  );
}
