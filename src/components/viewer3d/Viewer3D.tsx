"use client";

import { OrbitControls } from "@react-three/drei";
import { Canvas, useThree, type ThreeEvent } from "@react-three/fiber";
import { useEffect, useMemo, useRef, useState } from "react";
import { EdgesGeometry, type BufferGeometry, type Matrix4, MOUSE, TOUCH, Vector3 } from "three";
import type { OrbitControls as OrbitControlsImpl } from "three-stdlib";
import { number } from "@/lib/format";
import type { MemberDraft, ProfileLite, Vec3 } from "@/lib/types";
import { shareTouchWithPage } from "@/lib/touch";
import { cutSummary, isMitered, resolveCuts } from "@/lib/joints";
import { cutGeometry, memberMatrix, modelBounds, profileGeometry } from "@/lib/viewer3d/profile3d";

export interface Viewer3DProps {
  members: MemberDraft[];
  profiles: ProfileLite[];
  /** Cut-list position of each member, for the highlight shared with the cut list. */
  memberPos: number[];
  highlight?: number | null;
  onHighlight?: (pos: number | null) => void;
  selected: number[];
  onSelect: (indices: number[]) => void;
}

type Preset = "iso" | "front" | "top" | "side";

/** Camera direction (from the model towards the camera) and up vector of each preset view. */
const PRESETS: Record<Preset, { label: string; dir: Vec3; up: Vec3 }> = {
  iso: { label: "3D", dir: [0.9, 0.75, 1.25], up: [0, 1, 0] },
  // The 2D views: front looks along -Z, top looks down with -Z up the screen, side looks along +X.
  front: { label: "Spreda", dir: [0, 0, 1], up: [0, 1, 0] },
  top: { label: "Odozgo", dir: [0, 1, 0], up: [0, 0, -1] },
  side: { label: "Sa strane", dir: [-1, 0, 0], up: [0, 1, 0] },
};

const COLORS = { steel: "#9aa6b2", edge: "#1b232b", selected: "#ff8a3d", highlight: "#7cc4ff" };

interface Piece {
  index: number;
  matrix: Matrix4;
  geometry: BufferGeometry;
  edges: BufferGeometry;
  pos: number;
}

/**
 * Read-only 3D view of the bars, built from the same data as the 2D views: each bar is its real
 * profile section extruded between its two ends. Selection and the cut-list highlight are shared
 * with the drawing and the tables.
 */
export default function Viewer3D({ members, profiles, memberPos, highlight, onHighlight, selected, onSelect }: Viewer3DProps) {
  const byCode = useMemo(() => new Map(profiles.map((p) => [p.code, p])), [profiles]);

  // One unit-length geometry per profile, stretched per bar by its matrix.
  const shapes = useMemo(() => {
    const out = new Map<string, { geometry: BufferGeometry; edges: BufferGeometry }>();
    for (const m of members) {
      const p = byCode.get(m.profileCode);
      if (!p || out.has(p.code)) continue;
      const geometry = profileGeometry(p);
      out.set(p.code, { geometry, edges: new EdgesGeometry(geometry, 25) });
    }
    return out;
  }, [members, byCode]);
  useEffect(
    () => () => {
      for (const s of shapes.values()) {
        s.geometry.dispose();
        s.edges.dispose();
      }
    },
    [shapes],
  );

  // Mitered bars get their own geometry with the end faces tilted; square-cut bars share their profile's.
  const cuts = useMemo(() => resolveCuts(members, byCode), [members, byCode]);
  const mitered = useMemo(() => {
    const out = new Map<number, { geometry: BufferGeometry; edges: BufferGeometry }>();
    members.forEach((m, index) => {
      const shape = shapes.get(m.profileCode);
      if (!shape || !isMitered(cuts[index])) return;
      const geometry = cutGeometry(shape.geometry, m.a, m.b, cuts[index]);
      out.set(index, { geometry, edges: new EdgesGeometry(geometry, 25) });
    });
    return out;
  }, [members, shapes, cuts]);
  useEffect(
    () => () => {
      for (const s of mitered.values()) {
        s.geometry.dispose();
        s.edges.dispose();
      }
    },
    [mitered],
  );

  const pieces = useMemo(() => {
    const out: Piece[] = [];
    members.forEach((m, index) => {
      const shape = mitered.get(index) ?? shapes.get(m.profileCode);
      const matrix = memberMatrix(m.a, m.b);
      if (shape && matrix) out.push({ index, matrix, ...shape, pos: memberPos[index] });
    });
    return out;
  }, [members, shapes, mitered, memberPos]);

  const bounds = useMemo(() => {
    const pad = Math.max(0, ...members.map((m) => byCode.get(m.profileCode)?.widthMm ?? 0)) / 2;
    return modelBounds(
      members.flatMap((m) => [m.a, m.b]),
      pad,
    );
  }, [members, byCode]);

  const [preset, setPreset] = useState<Preset>("iso");
  // Bumped to re-apply the current preset (the "Uklopi" button) after the user has orbited away.
  const [fitKey, setFitKey] = useState(0);
  const selSet = useMemo(() => new Set(selected), [selected]);
  const [hover, setHover] = useState<number | null>(null);
  const down = useRef<{ x: number; y: number } | null>(null);

  function pick(e: ThreeEvent<MouseEvent>, index: number) {
    e.stopPropagation();
    // A drag that orbits the model ends in a click too; only a real click selects.
    if (e.delta > 4) return;
    const additive = e.nativeEvent.ctrlKey || e.nativeEvent.metaKey || e.nativeEvent.shiftKey;
    if (!additive) onSelect([index]);
    else onSelect(selSet.has(index) ? selected.filter((i) => i !== index) : [...selected, index]);
  }

  const info = selected.length === 1 ? members[selected[0]] : null;
  const infoProfile = info ? byCode.get(info.profileCode) : undefined;
  const [min, max] = bounds;
  const floorY = min[1];
  const span = Math.max(max[0] - min[0], max[2] - min[2], 1000);

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <div className="inline-flex overflow-hidden rounded-md border border-steel-600">
          {(Object.keys(PRESETS) as Preset[]).map((key) => (
            <button
              key={key}
              className={`px-3 py-1.5 text-xs font-semibold ${preset === key ? "bg-steel-600 text-steel-100" : "bg-steel-800 text-steel-400 hover:text-steel-200"}`}
              onClick={() => {
                setPreset(key);
                setFitKey((k) => k + 1);
              }}
            >
              {PRESETS[key].label}
            </button>
          ))}
        </div>
        <button className="btn btn-ghost px-2.5 py-1.5 text-xs" onClick={() => setFitKey((k) => k + 1)} title="Vrati ceo model u kadar">
          ⤢ Uklopi
        </button>
      </div>

      <div
        className="relative overflow-hidden rounded-lg bg-gradient-to-b from-steel-800 to-steel-950 ring-1 ring-sky-200/10"
        style={{ height: "min(68vh, 560px)" }}
        onPointerDown={(e) => (down.current = { x: e.clientX, y: e.clientY })}
      >
        <Canvas
          frameloop="demand"
          dpr={[1, 2]}
          camera={{ fov: 35, near: 1, far: 1_000_000, position: [3000, 2500, 4000] }}
          onPointerMissed={(e) => {
            const d = down.current;
            // Clicking empty space clears the selection, but not at the end of an orbit drag.
            if (d && Math.hypot(e.clientX - d.x, e.clientY - d.y) <= 4) onSelect([]);
          }}
        >
          <hemisphereLight args={["#eef4ff", "#3a3226", 1.1]} />
          <directionalLight position={[1, 2, 1.5]} intensity={1.6} />
          <directionalLight position={[-1.5, 0.5, -1]} intensity={0.5} />
          <gridHelper
            args={[Math.ceil((span * 2) / 1000) * 1000, Math.ceil((span * 2) / 100), "#3d4a57", "#26303a"]}
            position={[(min[0] + max[0]) / 2, floorY - 0.5, (min[2] + max[2]) / 2]}
          />

          {pieces.map((p) => {
            const isSel = selSet.has(p.index);
            const lit = !isSel && (hover === p.index || (highlight != null && highlight === p.pos));
            return (
              <group key={p.index} matrix={p.matrix} matrixAutoUpdate={false}>
                <mesh
                  geometry={p.geometry}
                  onClick={(e) => pick(e, p.index)}
                  onPointerOver={(e) => {
                    e.stopPropagation();
                    setHover(p.index);
                    onHighlight?.(p.pos);
                  }}
                  onPointerOut={() => {
                    setHover((h) => (h === p.index ? null : h));
                    onHighlight?.(null);
                  }}
                >
                  <meshStandardMaterial
                    color={isSel ? COLORS.selected : lit ? COLORS.highlight : COLORS.steel}
                    metalness={0.55}
                    roughness={0.45}
                    emissive={isSel ? COLORS.selected : "#000000"}
                    emissiveIntensity={isSel ? 0.25 : 0}
                  />
                </mesh>
                <lineSegments geometry={p.edges}>
                  <lineBasicMaterial color={COLORS.edge} />
                </lineSegments>
              </group>
            );
          })}

          <CameraRig bounds={bounds} preset={preset} fitKey={fitKey} />
        </Canvas>

        <div className="pointer-events-none absolute bottom-2 left-2 rounded bg-steel-950/80 px-2 py-1 text-[11px] text-steel-300">
          {info && infoProfile ? (
            <>
              <b className="text-spark-300">{info.label || info.group}</b> · {infoProfile.name} · {number(Math.round(cuts[selected[0]].longMm))} mm
              {cutSummary(cuts[selected[0]]) && <> · {cutSummary(cuts[selected[0]])}</>}
            </>
          ) : selected.length > 1 ? (
            `Izabrano ${selected.length}`
          ) : (
            "Okreći levim tasterom, pomeraj desnim, zumiraj točkićem · na telefonu sa dva prsta"
          )}
        </div>
      </div>
    </div>
  );
}

/**
 * Orbit controls plus camera placement: on load, and whenever a preset is picked or "Uklopi" is
 * pressed, the camera looks at the whole model from the preset's direction.
 */
function CameraRig({ bounds, preset, fitKey }: { bounds: [Vec3, Vec3]; preset: Preset; fitKey: number }) {
  const { camera, invalidate, size } = useThree();
  // The element OrbitControls listens on, as drei picks it.
  const eventTarget = useThree((st) => (st.events.connected ?? st.gl.domElement) as HTMLElement | null);
  const controls = useRef<OrbitControlsImpl>(null);

  useEffect(() => {
    const [min, max] = bounds;
    const center = new Vector3((min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2);
    const radius = Math.max(new Vector3(max[0] - min[0], max[1] - min[1], max[2] - min[2]).length() / 2, 200);
    const { dir, up } = PRESETS[preset];
    const fov = ((camera as { fov?: number }).fov ?? 35) * (Math.PI / 180);
    const aspect = size.width / Math.max(size.height, 1);
    // Distance at which a sphere around the model fits the view; a sphere is generous for flat
    // frames, so the camera comes a bit closer.
    const fit = radius / Math.sin(Math.min(fov, 2 * Math.atan(Math.tan(fov / 2) * aspect)) / 2);
    camera.up.set(...up);
    camera.position.copy(center).add(new Vector3(...dir).normalize().multiplyScalar(fit * 0.85));
    camera.lookAt(center);
    controls.current?.target.copy(center);
    controls.current?.update();
    invalidate();
    // The size is left out on purpose: resizing keeps the user's own camera.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bounds, preset, fitKey, camera, invalidate]);

  // Like the 2D drawing on a phone: one finger scrolls the page, two fingers turn and zoom the model.
  useEffect(() => {
    // OrbitControls (a child, so its effect runs first) has just set `touch-action: none` here.
    return eventTarget ? shareTouchWithPage(eventTarget) : undefined;
  }, [eventTarget]);

  return (
    <OrbitControls
      ref={controls}
      makeDefault
      enableDamping={false}
      mouseButtons={{ LEFT: MOUSE.ROTATE, MIDDLE: MOUSE.DOLLY, RIGHT: MOUSE.PAN }}
      // One finger is left to the page; -1 matches no touch action.
      touches={{ ONE: -1 as TOUCH, TWO: TOUCH.DOLLY_ROTATE }}
    />
  );
}
