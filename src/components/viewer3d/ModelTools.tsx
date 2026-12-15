"use client";

import type { PullSpot } from "@/lib/viewer3d/aims";
import type { Target } from "@/lib/viewer3d/change";
import type { DrillDepth, DrillSpot } from "@/lib/viewer3d/drill";
import type { Grab, Guide } from "@/lib/viewer3d/infer";
import { AlignTool, type AlignStart } from "./tools/AlignTool";
import { AngleTool } from "./tools/AngleTool";
import { DrawTool } from "./tools/DrawTool";
import { GuideTool } from "./tools/GuideTool";
import { HoleTool } from "./tools/HoleTool";
import { MeasureTool } from "./tools/MeasureTool";
import { MoveTool } from "./tools/MoveTool";
import { PullTool } from "./tools/PullTool";
import { RectTool } from "./tools/RectTool";
import { TurnTool } from "./tools/TurnTool";
import type { ToolProps } from "./tools/useTool";

export type { ModelToolsHandle } from "./tools/useTool";
export type { AlignStart };

/** The tools that aim at points of the model and live inside its canvas. */
export type ModelTool = "draw" | "rect" | "plate" | "move" | "turn" | "pull" | "guide" | "hole" | "align" | "measure" | "angle";

/** What is set for the tools in the bar over the view. */
export interface ToolOptions {
  /** What bars and frames are drawn with. */
  profileCode: string;
  turned: boolean;
  material: string;
  /** The axis a rectangle faces or a turn goes about; null to follow what is pointed at. */
  facing: number | null;
  /** Moving and turning leave the original and take a copy. */
  copy: boolean;
  /** Pulling an end takes everything past it along. */
  whole: boolean;
  /** Width of the holes drilled, mm, and how deep they go. */
  holeD: number;
  depth: DrillDepth;
}

export function ModelTools({
  tool,
  options: o,
  onOptions,
  targetOf,
  lockOf,
  drillLock,
  alignFrom,
  onGuides,
  ...props
}: ToolProps & {
  tool: ModelTool;
  options: ToolOptions;
  onOptions: (next: Partial<ToolOptions>) => void;
  targetOf: (g: Grab) => Target | { error: string };
  lockOf: (spot: PullSpot) => string | null;
  drillLock: (spot: DrillSpot) => string | null;
  /** The side picked before the tool was taken, to start from. */
  alignFrom: AlignStart;
  onGuides: (next: Guide[]) => void;
}) {
  const copying = { copy: o.copy, onCopy: (copy: boolean) => onOptions({ copy }) };
  const plane = { facing: o.facing, onFacing: (facing: number | null) => onOptions({ facing }) };
  switch (tool) {
    case "draw":
      return <DrawTool {...props} profileCode={o.profileCode} turned={o.turned} />;
    case "rect":
      return <RectTool {...props} kind="frame" profileCode={o.profileCode} flat={o.turned} material={o.material} {...plane} />;
    case "plate":
      return <RectTool {...props} kind="plate" profileCode={o.profileCode} flat={o.turned} material={o.material} {...plane} />;
    case "move":
      return <MoveTool {...props} targetOf={targetOf} {...copying} />;
    case "turn":
      return <TurnTool {...props} targetOf={targetOf} {...copying} {...plane} />;
    case "pull":
      return <PullTool {...props} lockOf={lockOf} whole={o.whole} onWhole={(whole) => onOptions({ whole })} />;
    case "hole":
      return <HoleTool {...props} lockOf={drillLock} d={o.holeD} depth={o.depth} />;
    case "align":
      return <AlignTool {...props} targetOf={targetOf} start={alignFrom} />;
    case "guide":
      return <GuideTool {...props} onGuides={onGuides} />;
    case "measure":
      return <MeasureTool {...props} />;
    case "angle":
      return <AngleTool {...props} />;
  }
}
