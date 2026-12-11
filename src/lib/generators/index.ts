import { carportGenerator } from "./carport";
import { fenceGenerator } from "./fence";
import { gateGenerator } from "./gate";
import { gateSetGenerator } from "./gate-set";
import { grillGenerator } from "./grill";
import { defaultsOf, settleJoints } from "./helpers";
import { kennelGenerator } from "./kennel";
import { railingGenerator } from "./railing";
import { shelvingGenerator } from "./shelving";
import { slidingGateGenerator } from "./sliding-gate";
import { stairsGenerator } from "./stairs";
import { tableFrameGenerator, tableLegsGenerator } from "./table";
import { trailerGenerator } from "./trailer";
import { windowGrilleGenerator } from "./window-grille";
import { wineRackGenerator } from "./wine-rack";
import { barStoolGenerator, workbenchGenerator } from "./workbench";
import type { Generator, GeneratorContext, GeneratorResult } from "./types";
import type { MemberDraft, Params, ProfileLite } from "../types";

export const CUSTOM = "custom";

export const generators: Generator[] = [
  gateGenerator,
  slidingGateGenerator,
  gateSetGenerator,
  fenceGenerator,
  railingGenerator,
  windowGrilleGenerator,
  stairsGenerator,
  carportGenerator,
  tableFrameGenerator,
  tableLegsGenerator,
  workbenchGenerator,
  barStoolGenerator,
  trailerGenerator,
  kennelGenerator,
  shelvingGenerator,
  wineRackGenerator,
  grillGenerator,
];

export function getGenerator(key: string): Generator | undefined {
  return generators.find((g) => g.key === key);
}

export function makeContext(profiles: ProfileLite[]): GeneratorContext {
  const byCode = new Map(profiles.map((p) => [p.code, p]));
  return {
    profile(code) {
      const p = byCode.get(code);
      if (!p) throw new Error(`Nepoznat profil: ${code}`);
      return p;
    },
  };
}

/** Fills missing params with defaults so older saved projects keep working when fields are added. */
export function withDefaults(gen: Generator, params: Params): Params {
  return { ...defaultsOf(gen.fields), ...params };
}

export function runGenerator(key: string, params: Params, profiles: ProfileLite[]): GeneratorResult {
  const gen = getGenerator(key);
  if (!gen) throw new Error(`Nepoznat generator: ${key}`);
  const ctx = makeContext(profiles);
  const out = gen.generate(withDefaults(gen, params), ctx);
  return { ...out, members: withAssemblies(key, settleJoints(out.members, ctx)) };
}

/** The part of a template group before " – ": "Levo krilo – ispuna" → "Levo krilo". */
const head = (group: string) => group.split(" – ")[0].trim();

/**
 * Which assembly ("sklop") a template piece is welded into, from its group: a gate leaf, a fence
 * field, a window grille, a stair tread. Posts and other loose pieces stand alone.
 */
const ASSEMBLY_OF: Record<string, (group: string) => string | undefined> = {
  gate: head,
  window_grille: head,
  sliding_gate: (g) => (g === "Stubovi" ? undefined : "Krilo"),
  gate_set: (g) => (g === "Stubovi" ? undefined : head(g)),
  fence: (g) => (/^Polje \d+ – /.test(g) ? head(g) : undefined),
  stairs: (g) => (/^Gazište \d+$/.test(g) ? g : undefined),
};

function withAssemblies(key: string, members: MemberDraft[]): MemberDraft[] {
  const of = ASSEMBLY_OF[key];
  if (!of) return members;
  return members.map((m) => {
    const name = of(m.group);
    return name ? { ...m, assembly: name } : m;
  });
}

export { defaultsOf };
export type { Generator, GeneratorResult, ParamField } from "./types";
