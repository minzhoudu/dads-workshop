import { tr } from "@/lib/i18n";
import { Html } from "@react-three/drei";
import { useMemo, useState } from "react";
import { number } from "@/lib/format";
import type { Vec3 } from "@/lib/types";
import { snapScene } from "@/lib/viewer3d/infer";
import { angleAt, angleBetween, cornerOfAngle, lineAt, measureAt, measureScene, type AngleMark, type LineSpot, type MeasureSpot } from "@/lib/viewer3d/measure";
import { cross, len, mul, sub, turnVector, unitVector } from "@/lib/viewer3d/vec";
import { Dot, FREE, Mark, PixelGroup, SNAPPED, Stroke } from "./marks";
import { onTouch, useTool, type ToolProps } from "./useTool";

/** How long the arms, the arc and the way to the number are, in pixels. */
const ARM = 90;
const ARC = 44;
const LABEL = 74;

const degrees = (v: number) => number(Math.round(v * 10) / 10, 1);

/** An angle drawn at its corner, the same size at any zoom. */
function AngleShape({ mark: { c, u, v, deg } }: { mark: AngleMark }) {
  const { arc, middle } = useMemo(() => {
    const n = cross(u, v);
    // Arms along one line: the arc goes over whichever side.
    const axis = len(n) > 1e-4 ? unitVector(n) : unitVector(cross(u, Math.abs(u[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]));
    const steps = Math.max(2, Math.ceil(deg / 5));
    return { arc: Array.from({ length: steps + 1 }, (_, k): Vec3 => mul(turnVector(u, axis, (deg * k) / steps), ARC)), middle: turnVector(u, axis, deg / 2) };
  }, [u, v, deg]);
  return (
    <PixelGroup p={c}>
      <Stroke points={[mul(u, ARM), [0, 0, 0], mul(v, ARM)]} color={FREE} bold />
      {deg > 0.05 && <Stroke points={arc} color={FREE} />}
      <Html position={mul(middle, LABEL)} center zIndexRange={[20, 0]} style={{ pointerEvents: "none" }}>
        <div className="pointer-events-none rounded bg-steel-950/90 px-2 py-1 text-center font-mono text-xs whitespace-nowrap text-amber-200 ring-1 ring-amber-300/40">
          <div className="text-sm font-semibold">{degrees(deg)}°</div>
          <div className="text-[10px] text-steel-300">{deg < 0.05 ? tr("paralelno") : tr("dopuna {0}°", degrees(180 - deg))}</div>
        </div>
      </Html>
    </PixelGroup>
  );
}

/** What has been clicked: the first line, or the corner and the first arm; then the angle measured. */
type Step = { kind: "line"; one: LineSpot } | { kind: "corner"; c: Vec3; arm: Vec3 | null } | { kind: "done"; mark: AngleMark; lines: [Vec3, Vec3][] };
type Under = { corner: MeasureSpot } | { line: LineSpot; mark?: AngleMark } | { arm: MeasureSpot; mark?: AngleMark | null };

/**
 * The protractor: two lines (edges, bars) clicked anywhere on them, or a corner and a point on each
 * arm. The angle is the true one in space. Nothing is changed.
 */
export function AngleTool({ ref, status, members, panels, byCode, cuts, bars, plates, guides }: ToolProps) {
  const [step, setStep] = useState<Step | null>(null);
  const scene = useMemo(
    () => measureScene(snapScene(members, panels, byCode, cuts, bars, plates, guides), members, panels, byCode, cuts),
    [members, panels, byCode, cuts, bars, plates, guides],
  );

  const finger = onTouch();
  const click = finger ? tr("Dodirni") : tr("Klikni");
  const tool = useTool<Under>({
    ref,
    status,
    step,
    watch: scene,
    look: (eye, { x, y }) => {
      if (step?.kind === "line") {
        const line = lineAt(eye, scene, x, y);
        return line && { line, mark: angleBetween(step.one, line) };
      }
      if (step?.kind === "corner") {
        const arm = measureAt(eye, scene, x, y, step.c);
        return arm && { arm, mark: step.arm && angleAt(step.c, step.arm, arm.p) };
      }
      const corner = cornerOfAngle(eye, scene, x, y);
      if (corner) return { corner };
      const line = lineAt(eye, scene, x, y);
      return line && { line };
    },
    click: (eye, { x, y }) => {
      if (step?.kind === "line") {
        const line = lineAt(eye, scene, x, y);
        if (!line) return tool.setNote(tr("{0} drugu ivicu ili šipku", click));
        tool.clear();
        setStep({
          kind: "done",
          mark: angleBetween(step.one, line),
          lines: [
            [step.one.a, step.one.b],
            [line.a, line.b],
          ],
        });
        return;
      }
      if (step?.kind === "corner") {
        const arm = measureAt(eye, scene, x, y, step.c);
        const mark = arm && step.arm && angleAt(step.c, step.arm, arm.p);
        if (!arm || (step.arm && !mark) || len(sub(arm.p, step.c)) < 0.5) return tool.setNote(tr("{0} tačku na kraku, dalje od temena", click));
        tool.clear();
        setStep(
          mark
            ? {
                kind: "done",
                mark,
                lines: [
                  [step.c, step.arm!],
                  [step.c, arm.p],
                ],
              }
            : { ...step, arm: arm.p },
        );
        return;
      }
      const corner = cornerOfAngle(eye, scene, x, y);
      const line = corner ? null : lineAt(eye, scene, x, y);
      tool.clear();
      setStep(corner ? { kind: "corner", c: corner.p, arm: null } : line && { kind: "line", one: line });
    },
    cancel: () => setStep(null),
    hint: () =>
      step?.kind === "line"
        ? tr("{0} drugu ivicu ili šipku{1}", click, finger ? "" : ` ${tr("· Esc prekida")}`)
        : step?.kind === "corner"
          ? tr("{0} tačku na {1} kraku{2}", click, step.arm ? tr("drugom") : tr("prvom"), finger ? "" : ` ${tr("· Esc prekida")}`)
          : step
            ? tr("Izmereno. {0} za novo merenje{1}", click, finger ? "" : ` ${tr("· Esc briše")}`)
            : tr("{0} dve ivice ili šipke čiji ugao meriš (bilo gde na njima), ili teme pa tačku na svakom kraku", click),
    measure: tr("Ugao"),
    unit: "°",
    live: (u) => {
      const mark = step?.kind === "done" ? step.mark : u && "mark" in u ? u.mark : null;
      return mark ? { value: degrees(mark.deg), color: null } : null;
    },
  });
  const { under } = tool;
  const mark = step?.kind === "done" ? step.mark : under && "mark" in under ? under.mark : null;
  const line = under && "line" in under ? under.line : null;
  const arm = under && "arm" in under ? under.arm : null;

  return (
    <>
      {step?.kind === "line" && <Stroke points={[step.one.a, step.one.b]} color={FREE} bold />}
      {step?.kind === "corner" && (
        <>
          <Dot p={step.c} color={FREE} />
          {step.arm && <Stroke points={[step.c, step.arm]} color={FREE} />}
          {arm && <Stroke points={[step.c, arm.p]} color={FREE} />}
        </>
      )}
      {step?.kind === "done" && step.lines.map((l, i) => <Stroke key={i} points={l} color={FREE} />)}
      {mark && <AngleShape mark={mark} />}
      {line && <Stroke points={[line.a, line.b]} color={SNAPPED} bold />}
      {line && <Mark p={line.p} label={line.label} color={SNAPPED} />}
      {arm && <Mark p={arm.p} label={arm.label} color={SNAPPED} />}
      {under && "corner" in under && <Mark p={under.corner.p} label={tr("teme: {0}", under.corner.label)} color={SNAPPED} />}
    </>
  );
}
