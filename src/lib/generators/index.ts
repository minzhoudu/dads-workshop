import { fenceGenerator } from "./fence";
import { gateGenerator } from "./gate";
import { defaultsOf } from "./helpers";
import { railingGenerator } from "./railing";
import { tableFrameGenerator, tableLegsGenerator } from "./table";
import { trailerGenerator } from "./trailer";
import type { Generator, GeneratorContext, GeneratorResult } from "./types";
import type { Params, ProfileLite } from "../types";

export const CUSTOM = "custom";

export const generators: Generator[] = [
  gateGenerator,
  fenceGenerator,
  railingGenerator,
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
  return gen.generate(withDefaults(gen, params), makeContext(profiles));
}

export { defaultsOf };
export type { Generator, GeneratorResult, ParamField } from "./types";
