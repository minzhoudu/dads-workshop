"use client";

import { useTransition } from "react";
import { savePrefs } from "@/app/settings-actions";
import { showMessage } from "@/components/ui/dialogs";
import { tr } from "@/lib/i18n";
import { usePrefs } from "@/lib/i18n/client";
import type { Prefs } from "@/lib/i18n/prefs";
import { reach } from "@/lib/reach";

/** Saves the language and units, then loads the page again in them. */
export function useSavePrefs(): [saving: boolean, save: (next: Prefs) => void] {
  const [saving, start] = useTransition();
  const save = (next: Prefs) =>
    start(async () => {
      const r = await reach(() => savePrefs(next));
      if ("error" in r) return void showMessage({ title: tr("Nije sačuvano"), message: r.error });
      window.location.reload();
      // The old language stays "saving" until the browser gets there.
      await new Promise(() => {});
    });
  return [saving, save];
}

/** The other language, by its own name: for visitors, who have no settings page. */
export function LanguageSwitch() {
  const prefs = usePrefs();
  const [saving, save] = useSavePrefs();
  const other = prefs.lang === "sr" ? "en" : "sr";
  return (
    <button type="button" lang={other} disabled={saving} className="hover:text-spark-400 disabled:opacity-60" onClick={() => save({ ...prefs, lang: other })}>
      {/* i18n-ignore: each language by its own name */}
      {other === "en" ? "English" : "Srpski"}
    </button>
  );
}
