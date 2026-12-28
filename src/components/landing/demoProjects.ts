import { key } from "@/lib/i18n";

/** The ready-made projects a visitor can open in the demo, by their name among the templates. */
export const DEMO_TEMPLATES = [
  "Ram za radni sto 150×70 sa ukrutama",
  "Pešačka kapija 100×200", // i18n-ignore
  "Regal za garažu 200×50×200 (5 polica)", // i18n-ignore
  "Nadstrešnica za terasu uz kuću 4×3 m", // i18n-ignore
] as const;

/** A drawing with nothing on it yet. */
export const EMPTY_DRAWING = key("Prazan crtež");

export const DEMO_CHOICES = [...DEMO_TEMPLATES, EMPTY_DRAWING];
