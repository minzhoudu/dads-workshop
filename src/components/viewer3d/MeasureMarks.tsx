import { Html, Line } from "@react-three/drei";
import type { Vector3 } from "three";
import { number } from "@/lib/format";

const COLOR = "#ffd166";

/** What has been measured in the view: the clicked points, the distance between two or the angle of three. */
export function MeasureMarks({
  points,
  size,
  angle,
  angled,
  angleAt,
  measured,
}: {
  points: Vector3[];
  /** How big the model is, so the points show at any scale. */
  size: number;
  /** An angle is measured: the first point is its corner. */
  angle: boolean;
  /** The angle in degrees, once there are three points, and where it is written. */
  angled: number | null;
  angleAt: Vector3 | null;
  /** From the first point to the second. */
  measured: Vector3 | null;
}) {
  return (
    <>
      {points.map((p, i) => (
        <mesh key={i} position={p} renderOrder={10}>
          <sphereGeometry args={[size * 0.006, 12, 8]} />
          <meshBasicMaterial color={COLOR} depthTest={false} />
        </mesh>
      ))}
      {angle &&
        points.length > 1 &&
        points.slice(1).map((p, i) => (
          <Line key={i} points={[points[0], p]} color={COLOR} lineWidth={2} depthTest={false} renderOrder={10} />
        ))}
      {angled !== null && angleAt && (
        <Html position={angleAt} center zIndexRange={[20, 0]}>
          <div className="pointer-events-none rounded bg-steel-950/90 px-2 py-1 text-center font-mono text-xs whitespace-nowrap text-amber-200 ring-1 ring-amber-300/40">
            <div className="text-sm font-semibold">{number(Math.round(angled * 10) / 10, 1)}°</div>
            <div className="text-[10px] text-steel-300">dopuna {number(Math.round((180 - angled) * 10) / 10, 1)}°</div>
          </div>
        </Html>
      )}
      {measured && (
        <>
          <Line points={[points[0], points[1]]} color={COLOR} lineWidth={2} depthTest={false} renderOrder={10} />
          <Html position={points[0].clone().add(points[1]).multiplyScalar(0.5)} center zIndexRange={[20, 0]}>
            <div className="pointer-events-none rounded bg-steel-950/90 px-2 py-1 text-center font-mono text-xs whitespace-nowrap text-amber-200 ring-1 ring-amber-300/40">
              <div className="text-sm font-semibold">{number(Math.round(measured.length()))} mm</div>
              <div className="text-[10px] text-steel-300">
                ↔ {number(Math.abs(Math.round(measured.x)))} · ↕ {number(Math.abs(Math.round(measured.y)))} · ⤢ {number(Math.abs(Math.round(measured.z)))}
              </div>
            </div>
          </Html>
        </>
      )}
    </>
  );
}
