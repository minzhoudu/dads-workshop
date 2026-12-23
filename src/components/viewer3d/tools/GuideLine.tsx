import { Line } from "@react-three/drei";
import type { ThreeEvent } from "@react-three/fiber";
import type { Vec3 } from "@/lib/types";
import type { Guide } from "@/lib/viewer3d/infer";
import { add, mul } from "@/lib/viewer3d/vec";

const COLOR = "#c9a0ff";
/** How far a line is drawn each way; it counts as endless, mm. */
const REACH = 20_000;

/** One construction line. With `onPick` it can be clicked, for erasing. */
export function GuideLine({
  guide,
  faint = false,
  onPick,
}: {
  guide: Pick<Guide, "p" | "dir">;
  faint?: boolean;
  onPick?: (e: ThreeEvent<MouseEvent>) => void;
}) {
  const ends: Vec3[] = [add(guide.p, mul(guide.dir, -REACH)), add(guide.p, mul(guide.dir, REACH))];
  return (
    <>
      <Line points={ends} color={COLOR} lineWidth={1.5} dashed dashSize={40} gapSize={25} transparent opacity={faint ? 0.4 : 0.9} raycast={() => null} />
      {/* A line is too thin to hit: a wider one, not seen, takes the click. */}
      {onPick && <Line points={ends} lineWidth={14} transparent opacity={0} depthWrite={false} onClick={onPick} />}
    </>
  );
}
