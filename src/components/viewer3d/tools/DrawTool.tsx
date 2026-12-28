import { tr } from "@/lib/i18n";
import { useMemo, useRef, useState } from "react";
import { exampleLength, measure } from "@/lib/format";
import { drawnBar } from "@/lib/sketch/draw";
import type { MemberDraft, PanelDraft, Vec3 } from "@/lib/types";
import { AXES, drawEnd, drawStart, snapScene, type Anchor, type DrawResult } from "@/lib/viewer3d/infer";
import { parseMeasure } from "@/lib/viewer3d/typed";
import { add, mul, roundPoint } from "@/lib/viewer3d/vec";
import { Dot, FREE, GhostBars, Mark, SNAPPED, Stroke } from "./marks";
import { newRun } from "./useChange";
import { onTouch, useTool, type ToolProps } from "./useTool";

/** The bar drawn last, whose length can still be typed. */
interface Done {
  members: MemberDraft[];
  panels: PanelDraft[];
  before: MemberDraft[];
  bar: MemberDraft;
  dir: Vec3;
  key: string;
  chained: boolean;
}

export const badMeasureNote = () => tr("Upiši meru u milimetrima, na primer {0} (može i 120 cm ili 1,2 m)", exampleLength(1200));
export const badMeasure = (v: number | null) => v === null || Math.abs(v) < 1 || Math.abs(v) > 100_000;

/** A bar from click to click. */
export function DrawTool({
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
  profileCode,
  turned,
}: ToolProps & { profileCode: string; turned: boolean }) {
  const [begun, setBegun] = useState<{ members: MemberDraft[]; panels: PanelDraft[]; from: Anchor } | null>(null);
  // A step belongs to the drawing it was begun on, and ends when that changes (an undo).
  const op = begun && begun.members === members && begun.panels === panels ? begun : null;
  const last = useRef<Done | null>(null);
  const snaps = useMemo(() => snapScene(members, panels, byCode, cuts, bars, plates, guides), [members, panels, byCode, cuts, bars, plates, guides]);
  const standing = () => (last.current && last.current.members === members && last.current.panels === panels ? last.current : null);

  const barOf = (r: DrawResult): MemberDraft => ({
    ...drawnBar(members, profileCode, r.a, r.b, open),
    ...(turned && { turned: true }),
    ...(r.fitA && { fitA: true }),
    ...(r.fitB && { fitB: true }),
  });
  const onFrom = (next: MemberDraft[], p: Vec3) => ({ members: next, panels, from: { p, at: p, label: tr("kraj šipke"), snapped: true } });

  function commit(r: DrawResult) {
    const bar = barOf(r);
    const next = [...members, bar];
    const key = newRun("draw3d");
    onEdit(next, panels, key);
    // Like a line in a modeller: a bar ending in the air is drawn on from there, one ending on the model is done.
    last.current = { members: next, panels, before: members, bar, dir: r.dir, key, chained: !r.snapped };
    tool.clear();
    setBegun(r.snapped ? null : onFrom(next, r.b));
    onSelect({ members: [members.length], plate: null });
  }

  const finger = onTouch();
  const tool = useTool<{ start: Anchor | null } | { end: DrawResult | null }>({
    ref,
    status,
    step: op,
    watch: snaps,
    look: (eye, at, held) => (op ? { end: drawEnd(eye, snaps, at.x, at.y, op.from, held) } : { start: drawStart(eye, snaps, at.x, at.y) }),
    click: (eye, at, held) => {
      if (op) {
        const r = drawEnd(eye, snaps, at.x, at.y, op.from, held);
        if (r) commit(r);
        return;
      }
      const from = drawStart(eye, snaps, at.x, at.y);
      if (!from) return;
      tool.clear();
      setBegun({ members, panels, from });
    },
    enter: (text, eye, pointed, held) => {
      const v = parseMeasure(text);
      if (v === null || badMeasure(v)) return badMeasureNote();
      const l = Math.abs(v);
      const r = op && pointed && drawEnd(eye, snaps, pointed.x, pointed.y, op.from, held, l);
      if (r) {
        commit(r);
        return null;
      }
      // Typed right after the click: the length of the bar just drawn.
      const prev = standing();
      if (!prev) return tr("Prvo pomeri kursor u pravcu u kom ide, pa ukucaj meru");
      const bar: MemberDraft = { ...prev.bar, b: roundPoint(add(prev.bar.a, mul(prev.dir, l))) };
      delete bar.fitB;
      const next = [...prev.before, bar];
      onEdit(next, panels, prev.key);
      last.current = { ...prev, members: next, bar };
      tool.clear();
      setBegun(prev.chained ? onFrom(next, bar.b) : null);
      return null;
    },
    cancel: () => setBegun(null),
    direction: (u) => (u && "end" in u && u.end ? u.end.dir : null),
    canRetype: () => !!standing(),
    hint: () =>
      finger
        ? op
          ? tr("Dodirni gde ide, ili posle toga upiši meru u polje dole")
          : tr("Dodirni gde šipka počinje · dva prsta okreću model")
        : op
          ? tr(
              "Klikni gde se šipka završava, ili ukucaj dužinu pa Enter · strelice drže pravac (↑ visina, → širina, ← dubina), Shift drži trenutni · Esc prekida",
            )
          : tr("Klikni gde šipka počinje: na drugoj šipki, njenom kraju ili na podu · povlačenje okreće model · Esc za kraj"),
    measure: tr("Dužina"),
    live: (u) => {
      const r = u && "end" in u ? u.end : null;
      return r && { value: measure(r.length), color: r.axis !== null ? AXES[r.axis].color : null };
    },
  });
  const { under, held } = tool;
  const start = !op && under && "start" in under ? under.start : null;
  const end = op && under && "end" in under ? under.end : null;
  const color = end && end.axis !== null ? AXES[end.axis].color : FREE;
  const ghost = useMemo(
    () =>
      end && {
        bars: [{ group: "", label: "", profileCode, a: end.a, b: end.b, fitA: end.fitA, fitB: end.fitB, turned }],
        beside: end.hosts.map((i) => members[i]).filter(Boolean),
      },
    [end, profileCode, turned, members],
  );

  return (
    <>
      {ghost && <GhostBars {...ghost} byCode={byCode} />}
      {end && <Stroke points={[end.a, end.b]} color={color} bold={!!held} />}
      {op && <Dot p={end?.a ?? op.from.at} color={FREE} />}
      {start && <Mark p={start.at} label={start.label} color={start.snapped ? SNAPPED : FREE} />}
      {end && <Mark p={end.b} value={tr("{0} mm", measure(end.length))} label={end.label} color={end.snapped ? SNAPPED : color} />}
    </>
  );
}
