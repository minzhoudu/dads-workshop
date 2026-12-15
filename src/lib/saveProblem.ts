import type { z } from "zod";

/** What was sent, as far as it is needed to name the piece a problem is in. */
interface Sent {
  members?: { label?: unknown }[];
  panels?: { label?: unknown }[];
  manualItems?: { name?: unknown }[];
}

const FIELDS: Record<string, string> = {
  name: "Naziv",
  customerName: "Kupac",
  notes: "Napomene",
  laborHours: "Sati rada",
  laborRate: "Cena sata",
  overheadPct: "Režija",
  markupPct: "Marža",
  extraFee: "Dostava / montaža",
  laborFixed: "Cena rada",
  label: "Naziv",
  group: "Grupa",
  quantity: "Količina",
  unit: "Jedinica",
  unitPrice: "Cena",
  holes: "Rupe",
  fittings: "Okov",
  members: "Šipke",
  panels: "Ploče",
  manualItems: "Stavke",
};

const LISTS = { members: "Šipka", panels: "Ploča", manualItems: "Stavka" } as const;

/** Why a project was refused, in words the welder can act on: which piece, which field and what is wrong with it. */
export function saveProblem(issue: z.core.$ZodIssue | undefined, sent: unknown): string {
  if (!issue) return "Podaci nisu ispravni.";
  const path = issue.path.map((p) => (typeof p === "symbol" ? "" : p));
  const list = path[0] as keyof typeof LISTS;
  let where = "";
  if (LISTS[list] && typeof path[1] === "number") {
    const row = (sent as Sent | null)?.[list]?.[path[1]] as { label?: unknown; name?: unknown } | undefined;
    const name = String(row?.label ?? row?.name ?? "").slice(0, 40);
    where = `${LISTS[list]} ${name ? `„${name}“` : `br. ${path[1] + 1}`}: `;
  }
  // The last part of the path that has a name ("holes", 3, "at" reads as "Rupe").
  const key = [...path].reverse().find((p) => typeof p === "string" && FIELDS[p]) as string | undefined;
  const field = key && !(where && key === list) ? FIELDS[key] : "";
  const say = (what: string) => {
    const text = `${where}${field ? `${field} – ` : ""}${what}`;
    return text.charAt(0).toUpperCase() + text.slice(1);
  };
  if (issue.code === "custom") return say(issue.message);
  if (issue.code === "too_big") {
    const max = Number(issue.maximum).toLocaleString("sr-Latn-RS");
    return say(
      issue.origin === "string" ? `najviše ${max} znakova.` : issue.origin === "array" ? `može najviše ${max}.` : `broj je prevelik (najviše ${max}).`,
    );
  }
  if (issue.code === "too_small") {
    const min = Number(issue.minimum).toLocaleString("sr-Latn-RS");
    return say(
      issue.origin === "string" ? "polje je prazno." : issue.origin === "array" ? `potrebno je najmanje ${min}.` : `broj je premali (najmanje ${min}).`,
    );
  }
  return say("vrednost nije ispravna.");
}
