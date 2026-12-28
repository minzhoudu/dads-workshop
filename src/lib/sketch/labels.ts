import { tr } from "@/lib/i18n";
import type { MemberDraft } from "@/lib/types";

/** "Šipka 3" → ["Šipka ", 3]; a label without a number at the end gives null. */
function split(label: string): [string, number] | null {
  const m = /^(.*?)(\d+)$/.exec(label.trim());
  return m ? [m[1], Number(m[2])] : null;
}

/** The highest number used after `prefix` among the labels, or 0. */
function highest(labels: string[], prefix: string): number {
  let n = 0;
  for (const l of labels) {
    const s = split(l);
    if (s && s[0] === prefix) n = Math.max(n, s[1]);
  }
  return n;
}

/** A name for a new piece, "Šipka N", one past the highest such number in use. */
export function nextBarLabel(members: MemberDraft[]): string {
  const prefix = `${tr("Šipka")} `;
  const labels = members.map((m) => m.label);
  return `${prefix}${highest(labels, prefix) + 1}`;
}

/**
 * Renames copies whose name ends in a number to the next free numbers with the same start, so a
 * copy of "Šipka 3" becomes e.g. "Šipka 9" and every bar on the drawing has its own name. Names
 * without a number ("Noga", "Leva strana") are kept: those name a kind of piece, not one bar.
 */
export function numberCopies(members: MemberDraft[], copies: MemberDraft[]): MemberDraft[] {
  const used = new Map<string, number>();
  return copies.map((m) => {
    const s = split(m.label);
    if (!s) return m;
    const prefix = s[0];
    const n =
      (used.get(prefix) ??
        highest(
          members.map((x) => x.label),
          prefix,
        )) + 1;
    used.set(prefix, n);
    return { ...m, label: `${prefix}${n}` };
  });
}
