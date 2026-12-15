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
import { fromGroups } from "../assembly";
import type { Generator, GeneratorContext, GeneratorResult } from "./types";
import type { Params, ProfileLite } from "../types";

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

/**
 * More pieces than any real project has. Joints are worked out pair by pair, so a project many times
 * this size would keep the server busy for minutes.
 */
export const MAX_PIECES = 3000;

/**
 * Refuses dimensions outside what their field allows. The form never sends them, but a forged
 * request could, and a spacing of 0 would go on adding pieces until the memory ran out.
 */
function checkNumbers(gen: Generator, params: Params) {
  for (const f of gen.fields) {
    if (f.type !== "number") continue;
    const v = Number(params[f.key]);
    if (!(v >= f.min && v <= f.max)) throw new Error(`${f.label}: dozvoljeno ${f.min} – ${f.max} ${f.unit}.`);
  }
}

export function runGenerator(key: string, params: Params, profiles: ProfileLite[]): GeneratorResult {
  const gen = getGenerator(key);
  if (!gen) throw new Error(`Nepoznat generator: ${key}`);
  const ctx = makeContext(profiles);
  const all = withDefaults(gen, params);
  checkNumbers(gen, all);
  const out = gen.generate(all, ctx);
  if (out.members.length > MAX_PIECES) {
    throw new Error(`Projekat bi imao ${out.members.length} delova, a najviše može ${MAX_PIECES}. Povećaj razmake ili podeli projekat na više manjih.`);
  }
  return { ...out, members: groupsAsAssemblies(key, settleJoints(out.members, ctx), []).members };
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

function withAssemblies<T extends { group: string; assembly?: string }>(key: string, list: T[]): T[] {
  const of = ASSEMBLY_OF[key];
  if (!of) return list;
  return list.map((m) => {
    const name = of(m.group);
    return name ? { ...m, assembly: name } : m;
  });
}

/**
 * The groups of a drawing made by template `key` turned into assemblies, as the template makes them
 * now: a project saved from it before it had assemblies opens as a fresh one would. A drawing that
 * already has assemblies only loses its group names (see `fromGroups`).
 */
export function groupsAsAssemblies<M extends { group: string; assembly?: string }, P extends { group: string; assembly?: string }>(
  key: string,
  members: M[],
  panels: P[],
): { members: M[]; panels: P[] } {
  const fresh = !members.some((m) => m.assembly) && !panels.some((p) => p.assembly);
  return fresh ? fromGroups(withAssemblies(key, members), withAssemblies(key, panels)) : fromGroups(members, panels);
}

export { defaultsOf };
export type { Generator, GeneratorResult, ParamField } from "./types";
