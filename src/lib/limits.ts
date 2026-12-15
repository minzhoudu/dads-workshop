/** The most the server accepts in one save; the fields and buttons on the page hold to the same. */

/** Pieces in a custom project. */
export const MAX_PIECES = 2000;
/** Plates in a project. */
export const MAX_PANELS = 500;
/** Holes in one bar, and hardware on one bar. */
export const MAX_HOLES = 200;
export const MAX_FITTINGS = 100;
/** Holes in one plate. */
export const MAX_PLATE_HOLES = 500;
/** Items added by hand. */
export const MAX_ITEMS = 500;

/** How far from the origin a piece may be, mm. */
export const MAX_COORD = 1_000_000;

/** Letters in the name or group of a piece or a plate. */
export const MAX_LABEL = 120;
/** Letters in a project's name and in the customer's. */
export const MAX_NAME = 200;
export const MAX_NOTES = 5000;
export const MAX_ITEM_NAME = 200;
export const MAX_UNIT = 20;

/** The largest id a row can have (a Postgres integer); anything above it cannot be looked up. */
export const MAX_ID = 2_147_483_647;
