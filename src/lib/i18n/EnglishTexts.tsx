import type { ReactNode } from "react";
import { setEnglish } from ".";
import { english } from "./en";

/** Brings the English texts to the browser; what is inside is rendered only once they are there. */
export default function EnglishTexts({ children }: { children: ReactNode }) {
  setEnglish(english);
  return children;
}
