import { tx } from "@/lib/i18n";
import { Html, Line } from "@react-three/drei";
import { useFrame, useThree } from "@react-three/fiber";
import { type ReactNode, useEffect, useMemo, useRef } from "react";
import { EdgesGeometry, type Group, type Mesh, type PerspectiveCamera, Quaternion, Vector3 } from "three";
import { isSlanted, resolveCuts } from "@/lib/joints";
import type { MemberDraft, PanelDraft, ProfileLite, Vec3 } from "@/lib/types";
import { planeFacing } from "@/lib/viewer3d/aims";
import { cutGeometry, memberMatrix, panelGeometry, profileGeometry } from "@/lib/viewer3d/profile3d";

/** What the tools draw over the model while they work. None of it can be clicked. */

export const FREE = "#ffd166";
export const SNAPPED = "#7ddc7d";
const DRAWN = "#ff8a3d";

/** Keeps `set` sized in screen pixels however far it is: called with the millimetres of one pixel at `p`. */
function usePixelScale(p: Vec3, set: (perPx: number) => void) {
  useFrame(({ camera, size }) => {
    const depth = new Vector3(...p).sub(camera.position).dot(camera.getWorldDirection(new Vector3()));
    set(Math.max(depth, 1) * ((2 * Math.tan(((camera as PerspectiveCamera).fov * Math.PI) / 360)) / size.height));
  });
}

/** Holds what is drawn in pixels around `p`, whatever the zoom. */
export function PixelGroup({ p, children }: { p: Vec3; children: ReactNode }) {
  const group = useRef<Group>(null);
  usePixelScale(p, (px) => group.current?.scale.setScalar(px));
  return (
    <group ref={group} position={p}>
      {children}
    </group>
  );
}

/** A dot of the same size on screen however far it is. */
export function Dot({ p, color }: { p: Vec3; color: string }) {
  const dot = useRef<Mesh>(null);
  usePixelScale(p, (px) => dot.current?.scale.setScalar(px * 5));
  return (
    <mesh ref={dot} position={p} renderOrder={12} raycast={() => null}>
      <sphereGeometry args={[1, 12, 8]} />
      <meshBasicMaterial color={color} depthTest={false} transparent />
    </mesh>
  );
}

/** A dot with what it is caught on, and the measure of the moment. */
export function Mark({ p, value, label, color }: { p: Vec3; value?: string | null; label?: string; color: string }) {
  const { camera } = useThree();
  // Near the right or the bottom edge the label goes to the other side of the point, to stay in view.
  const seen = new Vector3(...p).project(camera);
  const aside = `${seen.x > 0.45 ? "-translate-x-full -ml-3" : "ml-3"} ${seen.y < -0.6 ? "-translate-y-full -mt-3" : "mt-3"}`;
  return (
    <>
      <Dot p={p} color={color} />
      {(value || label) && (
        <Html position={p} zIndexRange={[20, 0]} style={{ pointerEvents: "none" }}>
          <div
            className={`pointer-events-none w-max rounded bg-steel-950/90 px-2 py-1 font-mono text-xs whitespace-nowrap text-steel-100 ring-1 ring-steel-600 ${aside}`}
          >
            {value && <span className="font-semibold">{value}</span>}
            {value && label && " · "}
            <span className="text-steel-300">{label && tx(label)}</span>
          </div>
        </Html>
      )}
    </>
  );
}

export function Stroke({ points, color, bold = false }: { points: Vec3[]; color: string; bold?: boolean }) {
  return <Line points={points} color={color} lineWidth={bold ? 4 : 2} depthTest={false} renderOrder={11} raycast={() => null} />;
}

/** Bars as they would be, with their real sections and cuts; `beside` are pieces of the drawing they are cut against. */
export function GhostBars({ bars, beside, byCode }: { bars: MemberDraft[]; beside?: MemberDraft[]; byCode: Map<string, ProfileLite> }) {
  // Sections are made once and kept while the bars stretch.
  const codes = [...new Set(bars.map((b) => b.profileCode))].sort().join("|");
  const shapes = useMemo(
    () => new Map(codes.split("|").flatMap((c) => (byCode.get(c) ? [[c, profileGeometry(byCode.get(c)!)] as const] : []))),
    [codes, byCode],
  );
  useEffect(() => () => shapes.forEach((g) => g.dispose()), [shapes]);
  const slanted = useMemo(() => {
    const flagged = bars.some((b) => b.fitA || b.fitB || b.miterA || b.miterB);
    if (!flagged) return [];
    const cuts = resolveCuts([...bars, ...(beside ?? [])], byCode);
    return bars.map((b, i) => {
      const base = shapes.get(b.profileCode);
      return base && isSlanted(cuts[i]) ? cutGeometry(base, b.a, b.b, cuts[i], b) : null;
    });
  }, [bars, beside, shapes, byCode]);
  useEffect(() => () => slanted.forEach((g) => g?.dispose()), [slanted]);
  return bars.map((b, i) => {
    const geometry = slanted[i] ?? shapes.get(b.profileCode);
    const matrix = memberMatrix(b.a, b.b, b);
    return (
      geometry &&
      matrix && (
        <mesh key={i} geometry={geometry} matrix={matrix} matrixAutoUpdate={false} raycast={() => null}>
          <meshStandardMaterial color={DRAWN} metalness={0.3} roughness={0.5} emissive={DRAWN} emissiveIntensity={0.2} transparent opacity={0.75} />
        </mesh>
      )
    );
  });
}

/** A plate as it would be. */
export function GhostPlate({ plate }: { plate: PanelDraft }) {
  const [geometry, edges] = useMemo(() => {
    const g = panelGeometry(plate);
    return [g, new EdgesGeometry(g, 25)];
  }, [plate]);
  useEffect(
    () => () => {
      geometry.dispose();
      edges.dispose();
    },
    [geometry, edges],
  );
  return (
    <>
      <mesh geometry={geometry} raycast={() => null} renderOrder={2}>
        <meshStandardMaterial color={DRAWN} emissive={DRAWN} emissiveIntensity={0.2} transparent opacity={0.55} depthWrite={false} />
      </mesh>
      <lineSegments geometry={edges} raycast={() => null}>
        <lineBasicMaterial color={DRAWN} />
      </lineSegments>
    </>
  );
}

/** The protractor: a circle across `axis` with a tick every 15°, long ones every 45°. */
export function Protractor({ c, axis, color }: { c: Vec3; axis: Vec3; color: string }) {
  const group = useRef<Group>(null);
  usePixelScale(c, (px) => group.current?.scale.setScalar(px * 64));
  const turn = useMemo(() => new Quaternion().setFromUnitVectors(new Vector3(0, 0, 1), new Vector3(...axis)), [axis]);
  // Ticks start at the plane's own first axis, where the snapping counts from.
  const lines = useMemo(() => {
    const e = new Vector3(...planeFacing(axis).e1).applyQuaternion(turn.clone().invert());
    const t0 = Math.atan2(e.y, e.x);
    const at = (deg: number, r: number): Vec3 => [r * Math.cos(t0 + (deg * Math.PI) / 180), r * Math.sin(t0 + (deg * Math.PI) / 180), 0];
    const circle = Array.from({ length: 73 }, (_, k) => at(k * 5, 1));
    const ticks = Array.from({ length: 24 }, (_, k) => [at(k * 15, 1), at(k * 15, k % 3 ? 0.9 : 0.78)]).flat();
    return { circle, ticks };
  }, [axis, turn]);
  return (
    <group ref={group} position={c} quaternion={turn}>
      <Line points={lines.circle} color={color} lineWidth={1.5} depthTest={false} renderOrder={10} raycast={() => null} />
      <Line points={lines.ticks} segments color={color} lineWidth={1.5} depthTest={false} renderOrder={10} raycast={() => null} />
    </group>
  );
}
