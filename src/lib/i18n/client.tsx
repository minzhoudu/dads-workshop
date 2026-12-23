"use client";

import dynamic from "next/dynamic";
import { createContext, use, type ReactNode } from "react";
import { setPrefs } from ".";
import { DEFAULT_PREFS, type Prefs } from "./prefs";

const PrefsContext = createContext<Prefs>(DEFAULT_PREFS);

/** A file of its own, so that Serbian pages do not download the English texts. */
const EnglishTexts = dynamic(() => import("./EnglishTexts"));

/** Around everything on the page: its language and units, and the texts of that language. */
export function PrefsProvider({ prefs, children }: { prefs: Prefs; children: ReactNode }) {
  setPrefs(prefs);
  return <PrefsContext value={prefs}>{prefs.lang === "en" ? <EnglishTexts>{children}</EnglishTexts> : children}</PrefsContext>;
}

/**
 * The language and units of this page. Every client component that a server component renders calls
 * this first: on the server another request may have been rendering in another language meanwhile.
 */
export function usePrefs(): Prefs {
  const prefs = use(PrefsContext);
  setPrefs(prefs);
  return prefs;
}
