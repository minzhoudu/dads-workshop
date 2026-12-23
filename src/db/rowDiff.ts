/** The same text for equal values, whatever the order of their keys: Postgres stores jsonb with its own. */
const contentKey = (value: unknown) =>
  JSON.stringify(value, (_, v) =>
    v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) : v,
  );

export interface RowDiff<T> {
  /** Rows that changed, or have to move down the order to make room. */
  update: (T & { id: number; sortOrder: number })[];
  insert: (T & { sortOrder: number })[];
  remove: number[];
}

/**
 * What to write so that the `stored` rows (in their order) become the `next` ones, leaving rows that
 * are already right alone. Their order may have gaps, so taking a row out does not touch those after it.
 * `contentOf` gives a stored row the exact shape of a `next` one.
 */
export function diffRows<S extends { id: number; sortOrder: number }, T extends object>(stored: S[], next: T[], contentOf: (row: S) => T): RowDiff<T> {
  const oldKeys = stored.map((r) => contentKey(contentOf(r)));
  const newKeys = next.map(contentKey);
  const inOld = new Set(oldKeys);
  const inNew = new Set(newKeys);

  // Which stored row each next one takes over. Any pairing gives the right result; a good one writes less.
  const taken: (number | undefined)[] = next.map(() => undefined);
  const remove: number[] = [];
  let i = 0;
  let j = 0;
  while (i < stored.length && j < next.length) {
    const goes = !inNew.has(oldKeys[i]);
    const comes = !inOld.has(newKeys[j]);
    if (oldKeys[i] === newKeys[j] || goes === comes) taken[j++] = i++;
    else if (goes) remove.push(stored[i++].id);
    else j++;
  }
  for (; i < stored.length; i++) remove.push(stored[i].id);

  const update: RowDiff<T>["update"] = [];
  const insert: RowDiff<T>["insert"] = [];
  let last = -1;
  next.forEach((row, n) => {
    const at = taken[n];
    if (at === undefined) {
      insert.push({ ...row, sortOrder: ++last });
      return;
    }
    const old = stored[at];
    const sortOrder = Math.max(old.sortOrder, last + 1);
    if (sortOrder !== old.sortOrder || oldKeys[at] !== newKeys[n]) update.push({ ...row, id: old.id, sortOrder });
    last = sortOrder;
  });
  return { update, insert, remove };
}
