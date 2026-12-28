/**
 * Classes that turn a table into one card per row below the md breakpoint, so phones get no
 * sideways scrolling. Hide the header row with `max-md:hidden`, give each row `row` plus its grid
 * columns (e.g. `max-md:grid-cols-2`), and each value cell `cell` with a `data-label`, which is
 * shown above the value as its column name.
 */
export const stacked = {
  table: "max-md:block max-md:[&>tbody]:block",
  row: "max-md:relative max-md:grid max-md:gap-x-3 max-md:gap-y-2.5 max-md:border-b max-md:border-steel-800 max-md:py-3",
  /** The row's name, across the whole card; leaves room for a `corner` control. */
  title: "max-md:col-span-full max-md:border-0 max-md:p-0 max-md:pr-12", // i18n-ignore: classes
  cell: "max-md:block max-md:border-0 max-md:p-0 max-md:before:mb-1 max-md:before:block max-md:before:text-[11px] max-md:before:tracking-wide max-md:before:text-steel-500 max-md:before:uppercase max-md:before:content-[attr(data-label)]",
  /** A small control pinned to the card's top-right corner (lock, remove). */
  corner: "max-md:absolute max-md:top-2.5 max-md:right-0 max-md:border-0 max-md:p-0",
};
