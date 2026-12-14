"use client";

import type { PullSpot } from "@/lib/viewer3d/aims";
import type { Target } from "@/lib/viewer3d/change";
import type { Grab, Guide } from "@/lib/viewer3d/infer";
import { DrawTool } from "./tools/DrawTool";
import { GuideTool } from "./tools/GuideTool";
import { MoveTool } from "./tools/MoveTool";
import { PullTool } from "./tools/PullTool";
import { RectTool, type RectKind } from "./tools/RectTool";
import { TurnTool } from "./tools/TurnTool";
import type { ToolProps } from "./tools/useTool";

export type { ModelToolsHandle } from "./tools/useTool";
export type { RectKind };

/** The tools that aim at points of the model and live inside its canvas. */
export type ModelTool = "draw" | "rect" | "move" | "turn" | "pull" | "guide";

/** What is set for the tools in the bar over the view. */
export interface ToolOptions {
  /** What bars and frames are drawn with. */
  profileCode: string;
  turned: boolean;
  rect: RectKind;
  material: string;
  /** The axis a rectangle faces or a turn goes about; null to follow what is pointed at. */
  facing: number | null;
  /** Moving and turning leave the original and take a copy. */
  copy: boolean;
  /** Pulling an end takes everything past it along. */
  whole: boolean;
}

export function ModelTools({
  tool,
  options: o,
  onOptions,
  targetOf,
  lockOf,
  onGuides,
  ...props
}: ToolProps & {
  tool: ModelTool;
  options: ToolOptions;
  onOptions: (next: Partial<ToolOptions>) => void;
  targetOf: (g: Grab) => Target | { error: string };
  lockOf: (spot: PullSpot) => string | null;
  onGuides: (next: Guide[]) => void;
}) {
  const copying = { copy: o.copy, onCopy: (copy: boolean) => onOptions({ copy }) };
  const plane = { facing: o.facing, onFacing: (facing: number | null) => onOptions({ facing }) };
  switch (tool) {
    case "draw":
      return <DrawTool {...props} profileCode={o.profileCode} turned={o.turned} />;
    case "rect":
      return <RectTool {...props} kind={o.rect} profileCode={o.profileCode} flat={o.turned} material={o.material} {...plane} />;
    case "move":
      return <MoveTool {...props} targetOf={targetOf} {...copying} />;
    case "turn":
      return <TurnTool {...props} targetOf={targetOf} {...copying} {...plane} />;
    case "pull":
      return <PullTool {...props} lockOf={lockOf} whole={o.whole} onWhole={(whole) => onOptions({ whole })} />;
    case "guide":
      return <GuideTool {...props} onGuides={onGuides} />;
  }
}
