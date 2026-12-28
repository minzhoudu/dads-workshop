import type { CatalogItemLite, ItemDraft, MemberDraft, PanelDraft, ProfileLite } from "../types";
import { localName, localTitle, tx } from ".";

/*
 * The names inside a project in the current language. They are stored as they were when the project
 * was saved, whichever language that was. Stored ones are turned on the server: a Serbian page in the
 * browser has no English texts to read an English name back with.
 */

/** A project in a list: its title when it is a ready-made one or named by the app, and the app's description. */
export const localCard = <T extends { name: string; description: string }>(p: T): T => ({ ...p, name: localTitle(p.name), description: tx(p.description) });

export function localPieces<T extends Pick<MemberDraft, "label" | "group" | "assembly">>(pieces: T[]): T[] {
  return pieces.map((m) => ({
    ...m,
    label: localName(m.label),
    group: localName(m.group),
    ...(m.assembly === undefined ? {} : { assembly: localName(m.assembly) }),
  }));
}

export const localPlates = (plates: PanelDraft[]): PanelDraft[] => localPieces(plates);

export const localItems = (items: ItemDraft[]): ItemDraft[] => items.map((i) => ({ ...i, name: localName(i.name), unit: localName(i.unit) }));

/** Profiles and goods by their names in the current language. The category and unit of goods stay Serbian: the app tells goods apart by them. */
export const localProfiles = (profiles: ProfileLite[]): ProfileLite[] => profiles.map((p) => ({ ...p, name: localName(p.name) }));
export const localCatalog = (catalog: CatalogItemLite[]): CatalogItemLite[] => catalog.map((c) => ({ ...c, name: localName(c.name) }));
