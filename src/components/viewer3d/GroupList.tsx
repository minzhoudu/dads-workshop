/** The groups of the drawing with how many pieces each has, to show or hide them. */
export function GroupList({
  groups,
  hidden,
  colours,
  onToggle,
  onOnly,
}: {
  groups: [string, number][];
  hidden: ReadonlySet<string>;
  /** The colours the groups are painted in, when they are. */
  colours: string[] | null;
  onToggle: (group: string) => void;
  /** Shows this group alone. */
  onOnly: (group: string) => void;
}) {
  return (
    <ul className="overflow-y-auto py-1">
      {groups.map(([g, n], i) => (
        <li key={g} className="group/row flex items-center gap-2 px-2.5 py-1 hover:bg-steel-800/70">
          <input type="checkbox" checked={!hidden.has(g)} onChange={() => onToggle(g)} className="accent-spark-500" id={`g3d-${i}`} />
          {colours && <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: colours[i % colours.length] }} />}
          <label htmlFor={`g3d-${i}`} className={`min-w-0 flex-1 truncate ${hidden.has(g) ? "text-steel-500" : "text-steel-200"}`} title={g}>
            {g || "Bez grupe"} <span className="text-steel-500">{n}</span>
          </label>
          <button
            className="text-[11px] text-steel-500 opacity-0 focus-visible:opacity-100 group-hover/row:opacity-100 hover:text-spark-300 max-md:opacity-100"
            title="Prikaži samo ovu grupu"
            onClick={() => onOnly(g)}
          >
            samo
          </button>
        </li>
      ))}
    </ul>
  );
}
