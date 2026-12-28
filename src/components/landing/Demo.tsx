"use client";

import dynamic from "next/dynamic";
import { useEffect, useState } from "react";
import { localTitle, tr } from "@/lib/i18n";
import { usePrefs } from "@/lib/i18n/client";
import { START_DEMO } from "./DemoLink";
import { DEMO_CHOICES, EMPTY_DRAWING } from "./demoProjects";

/** The whole workspace with its 3D view, so it is downloaded only by those who start the demo. */
const DemoWorkspace = dynamic(() => import("./DemoWorkspace"), { ssr: false, loading: () => <DemoLoading /> });

function DemoLoading() {
  usePrefs();
  return (
    <div className="grid gap-4 lg:grid-cols-[340px_1fr]" role="status" aria-label={tr("Otvaram radionicu…")}>
      <div className="card h-96 animate-pulse" />
      <div className="blueprint h-96 animate-pulse rounded-lg" />
    </div>
  );
}

/** The app itself on the start page, for visitors to try. Nothing they do reaches the server. */
export function Demo() {
  usePrefs();
  const [choice, setChoice] = useState<string | null>(null);

  // "Probaj odmah" at the top of the page leads here and starts the demo right away, as does an address with #demo.
  useEffect(() => {
    const start = () => setChoice((c) => c ?? DEMO_CHOICES[0]);
    if (window.location.hash === "#demo") start();
    window.addEventListener(START_DEMO, start);
    return () => window.removeEventListener(START_DEMO, start);
  }, []);

  return (
    <>
      <div className="mb-6 flex flex-wrap justify-center gap-2" role="group" aria-label={tr("Šta želiš da probaš?")}>
        {DEMO_CHOICES.map((c) => (
          <button key={c} className={`btn ${choice === c ? "btn-primary" : "btn-ghost"}`} aria-pressed={choice === c} onClick={() => setChoice(c)}>
            {c === EMPTY_DRAWING ? tr(EMPTY_DRAWING) : localTitle(c)}
          </button>
        ))}
      </div>
      {choice && <DemoWorkspace choice={choice} />}
    </>
  );
}
