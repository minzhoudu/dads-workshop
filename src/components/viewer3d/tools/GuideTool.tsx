import { tr } from "@/lib/i18n";
import { useMemo, useRef, useState } from "react";
import { measure } from "@/lib/format";
import type { Vec3 } from "@/lib/types";
import { guideStart, guideTo, type GuideResult, type GuideStart } from "@/lib/viewer3d/aims";
import { AXES, snapScene, type Guide } from "@/lib/viewer3d/infer";
import { parseMeasure } from "@/lib/viewer3d/typed";
import { add, mul } from "@/lib/viewer3d/vec";
import { badMeasureNote, badMeasure } from "./DrawTool";
import { GuideLine } from "./GuideLine";
import { Dot, FREE, Mark, SNAPPED, Stroke } from "./marks";
import { onTouch, useTool, type ToolProps } from "./useTool";

/** Construction lines laid beside an edge, at a measure from it. */
export function GuideTool({ ref, status, members, panels, byCode, cuts, bars, plates, guides, onGuides }: ToolProps & { onGuides: (next: Guide[]) => void }) {
  const [from, setFrom] = useState<GuideStart | null>(null);
  const last = useRef<{ guides: Guide[]; from: GuideStart; off: Vec3 } | null>(null);
  const snaps = useMemo(() => snapScene(members, panels, byCode, cuts, bars, plates, guides), [members, panels, byCode, cuts, bars, plates, guides]);
  const standing = () => (last.current?.guides === guides ? last.current : null);

  function lay(start: GuideStart, off: Vec3, length: number, before: Guide[]) {
    const next = [...before, { p: add(start.p, mul(off, length)), dir: start.dir }];
    onGuides(next);
    last.current = { guides: next, from: start, off };
    tool.clear();
    setFrom(null);
  }

  const finger = onTouch();
  const tool = useTool<{ start: GuideStart | null } | { to: GuideResult | null }>({
    ref,
    status,
    step: from,
    watch: snaps,
    look: (eye, at, held) => (from ? { to: guideTo(eye, snaps, at.x, at.y, from, held) } : { start: guideStart(eye, snaps, at.x, at.y) }),
    click: (eye, at, held) => {
      if (from) {
        const r = guideTo(eye, snaps, at.x, at.y, from, held);
        if (r) lay(from, r.off, r.length, guides);
        return;
      }
      const s = guideStart(eye, snaps, at.x, at.y);
      if (!s) return tool.setNote(tr("Klikni ivicu šipke ili ploče, pa odmeri od nje"));
      tool.clear();
      setFrom(s);
    },
    enter: (text, eye, pointed, held) => {
      const v = parseMeasure(text);
      if (v === null || badMeasure(v)) return badMeasureNote();
      if (from) {
        const r = pointed && guideTo(eye, snaps, pointed.x, pointed.y, from, held);
        if (!r) return tr("Prvo pomeri kursor na stranu na koju ide, pa ukucaj meru");
        lay(from, r.off, v, guides);
        return null;
      }
      const prev = standing();
      if (!prev) return tr("Prvo klikni ivicu od koje se meri");
      lay(prev.from, prev.off, v, guides.slice(0, -1));
      return null;
    },
    cancel: () => setFrom(null),
    direction: (u) => (u && "to" in u && u.to ? u.to.off : null),
    canRetype: () => !!standing(),
    hint: () =>
      from
        ? finger
          ? tr("Dodirni gde linija ide, ili posle toga upiši meru u polje dole")
          : tr("Klikni gde linija ide, ili ukucaj koliko od ivice pa Enter · Esc prekida")
        : tr("Pomoćna linija: {0} ivicu (ili osu) šipke od koje se meri · briše se gumicom", finger ? tr("dodirni") : tr("klikni")),
    measure: tr("Od ivice"),
    live: (u) => (u && "to" in u && u.to ? { value: measure(u.to.length), color: u.to.axis !== null ? AXES[u.to.axis].color : null } : null),
  });
  const { under, held } = tool;
  const start = !from && under && "start" in under ? under.start : null;
  const to = from && under && "to" in under ? under.to : null;
  const color = to && to.axis !== null ? AXES[to.axis].color : FREE;

  return (
    <>
      {start && <GuideLine guide={start} faint />}
      {start && <Mark p={start.p} label={start.label} color={SNAPPED} />}
      {from && <Dot p={from.p} color={FREE} />}
      {from && to && (
        <>
          <GuideLine guide={{ p: to.p, dir: from.dir }} />
          <Stroke points={[from.p, to.p]} color={color} bold={!!held} />
          <Mark p={to.p} value={tr("{0} mm", measure(to.length))} label={to.label} color={to.label ? SNAPPED : color} />
        </>
      )}
    </>
  );
}
