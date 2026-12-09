import { carportGenerator } from "./carport";
import { fenceGenerator } from "./fence";
import { gateGenerator } from "./gate";
import { defaultsOf, settleJoints } from "./helpers";
import { railingGenerator } from "./railing";
import { slidingGateGenerator } from "./sliding-gate";
import { stairsGenerator } from "./stairs";
import { tableFrameGenerator, tableLegsGenerator } from "./table";
import { trailerGenerator } from "./trailer";
import { windowGrilleGenerator } from "./window-grille";
import type { Generator, GeneratorContext, GeneratorResult } from "./types";
import type { Params, ProfileLite } from "../types";

export const CUSTOM = "custom";

export const generators: Generator[] = [
  gateGenerator,
  slidingGateGenerator,
  fenceGenerator,
  railingGenerator,
  windowGrilleGenerator,
  stairsGenerator,
  carportGenerator,
  tableFrameGenerator,
  tableLegsGenerator,
  trailerGenerator,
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
  return { ...out, members: settleJoints(out.members, ctx) };
}

export { defaultsOf };
export type { Generator, GeneratorResult, ParamField } from "./types";
