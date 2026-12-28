import { useEffect, useMemo } from "react";
import { BufferGeometry, DoubleSide, Float32BufferAttribute } from "three";
import type { Vec3 } from "@/lib/types";
import { Stroke, SNAPPED } from "./tools/marks";

/** The picked side of a bar, lit up on the model. Its outline goes around once, so it fills as a fan. */
export function FaceLight({ outline }: { outline: Vec3[] }) {
  const fill = useMemo(() => {
    const g = new BufferGeometry();
    g.setAttribute(
      "position",
      new Float32BufferAttribute(
        outline.slice(1, -1).flatMap((p, i) => [...outline[0], ...p, ...outline[i + 2]]),
        3,
      ),
    );
    return g;
  }, [outline]);
  useEffect(() => () => fill.dispose(), [fill]);
  return (
    <>
      <mesh geometry={fill} raycast={() => null} renderOrder={3}>
        <meshBasicMaterial
          color={SNAPPED}
          transparent
          opacity={0.45}
          side={DoubleSide}
          depthWrite={false}
          polygonOffset
          polygonOffsetFactor={-4}
          polygonOffsetUnits={-4}
        />
      </mesh>
      <Stroke points={[...outline, outline[0]]} color={SNAPPED} bold />
    </>
  );
}
