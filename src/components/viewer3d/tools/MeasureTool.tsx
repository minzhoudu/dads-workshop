import { tr } from "@/lib/i18n";
import { Html } from "@react-three/drei";
import { useMemo, useState } from "react";
import { measure } from "@/lib/format";
import type { Vec3 } from "@/lib/types";
import { AXES, axisOf, snapScene } from "@/lib/viewer3d/infer";
import { measureAt, measureScene, measureTo, type MeasureSpot, type Tape } from "@/lib/viewer3d/measure";
import { add, len, mul, sub, unitVector } from "@/lib/viewer3d/vec";
import { Dot, FREE, Mark, SNAPPED, Stroke } from "./marks";
import { onTouch, useTool, type ToolProps } from "./useTool";

/** The sides of the box between two points, one along each axis, with the way there: how far across, up and in. */
const SIGNS = ["↔", "↕", "⤢"];

/** The tape between two points: the straight distance, and how much of it goes across, up and in. */
function TapeLine({ from, to }: { from: Vec3; to: Vec3 }) {
  const d = sub(to, from);
  const l = len(d);
  const axis = l < 0.05 ? null : axisOf(unitVector(d));
  const color = axis !== null ? AXES[axis].color : FREE;
  // Between points not on one axis, the way along the axes shows where the three numbers are taken.
  const corners = [from, add(from, [d[0], 0, 0]), add(from, [d[0], 0, d[2]]), to];
  const ways = [0, 2, 1];
  return (
    <>
      {axis === null && ways.map((k, i) => Math.abs(d[k]) > 0.05 && <Stroke key={k} points={[corners[i], corners[i + 1]]} color={AXES[k].color} />)}
      <Stroke points={[from, to]} color={color} bold />
      <Dot p={from} color={SNAPPED} />
      <Dot p={to} color={SNAPPED} />
      <Html position={add(from, mul(d, 0.5))} center zIndexRange={[20, 0]} style={{ pointerEvents: "none" }}>
        <div className="pointer-events-none rounded bg-steel-950/90 px-2 py-1 text-center font-mono text-xs whitespace-nowrap text-amber-200 ring-1 ring-amber-300/40">
          <div className="text-sm font-semibold">{tr("{0} mm", measure(l))}</div>
          {axis === null && l > 0.05 && (
            <div className="text-[10px]">
              {[0, 1, 2].map((k) => (
                <span key={k} className="mx-1" style={{ color: AXES[k].color }}>
                  {SIGNS[k]} {measure(Math.abs(d[k]))}
                </span>
              ))}
            </div>
          )}
        </div>
      </Html>
    </>
  );
}

/** The tape measure: the distance between two points caught on corners, edges, middles and holes. Nothing is changed. */
export function MeasureTool({ ref, status, members, panels, byCode, cuts, bars, plates, guides }: ToolProps) {
  const [tape, setTape] = useState<{ from: Vec3; to: Vec3 | null } | null>(null);
  const scene = useMemo(
    () => measureScene(snapScene(members, panels, byCode, cuts, bars, plates, guides), members, panels, byCode, cuts),
    [members, panels, byCode, cuts, bars, plates, guides],
  );
  const from = tape && !tape.to ? tape.from : null;

  const finger = onTouch();
  const tool = useTool<{ start: MeasureSpot | null } | { to: Tape | null }>({
    ref,
    status,
    step: tape,
    watch: scene,
    look: (eye, at, held) => (from ? { to: measureTo(eye, scene, at.x, at.y, from, held) } : { start: measureAt(eye, scene, at.x, at.y) }),
    click: (eye, at, held) => {
      if (from) {
        const r = measureTo(eye, scene, at.x, at.y, from, held);
        if (!r) return tool.setNote(tr("{0} deo modela: ugao, ivicu, rupu ili stranu", finger ? tr("Dodirni") : tr("Klikni")));
        tool.clear();
        setTape({ from, to: r.to });
        return;
      }
      const s = measureAt(eye, scene, at.x, at.y);
      // A click past the model clears what was measured.
      tool.clear();
      setTape(s && { from: s.p, to: null });
    },
    cancel: () => setTape(null),
    direction: (u) => {
      if (!from || !u || !("to" in u) || !u.to) return null;
      const d = sub(u.to.to, from);
      return len(d) < 1 ? null : unitVector(d);
    },
    hint: () =>
      from
        ? finger
          ? tr("Dodirni drugu tačku")
          : tr("Klikni drugu tačku · strelice: samo po visini (↑), širini (→) ili dubini (←) · Shift drži pravac · Esc prekida")
        : tape
          ? tr("Izmereno. {0} sledeću tačku za novo merenje{1}", finger ? tr("Dodirni") : tr("Klikni"), finger ? "" : ` ${tr("· Esc briše")}`)
          : tr("{0} prvu tačku: lepi se za uglove, ivice, sredine i centre rupa", finger ? tr("Dodirni") : tr("Klikni")),
    measure: tr("Rastojanje"),
    live: (u) => {
      const to = tape?.to ?? (u && "to" in u ? u.to?.to : null);
      if (!tape || !to) return null;
      const d = sub(to, tape.from);
      const axis = len(d) < 0.05 ? null : axisOf(unitVector(d));
      return { value: measure(len(d)), color: axis !== null ? AXES[axis].color : null };
    },
  });
  const { under, held } = tool;
  const start = !from && under && "start" in under ? under.start : null;
  const to = from && under && "to" in under ? under.to : null;

  return (
    <>
      {tape?.to && <TapeLine from={tape.from} to={tape.to} />}
      {start && <Mark p={start.p} label={start.label} color={SNAPPED} />}
      {from && !to && <Dot p={from} color={FREE} />}
      {from && to && (
        <>
          <TapeLine from={from} to={to.to} />
          {held && <Stroke points={[to.to, to.at]} color={FREE} />}
          <Mark p={to.at} label={to.label} color={SNAPPED} />
        </>
      )}
    </>
  );
}
