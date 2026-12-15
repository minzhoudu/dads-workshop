"use client";

import Link from "next/link";
import { useEffect } from "react";

/** Shown in place of a page that failed; the header with its links stays. */
export default function PageError({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);
  return (
    <div className="card mx-auto mt-10 max-w-lg space-y-4 text-center" role="alert">
      <h1 className="text-lg font-semibold">Stranica nije mogla da se prikaže</h1>
      <p className="text-sm text-steel-300">Veza sa serverom je možda prekinuta. Sačuvani projekti i cene su na sigurnom.</p>
      <div className="flex justify-center gap-2">
        <button className="btn btn-primary" onClick={() => retry()}>
          Pokušaj ponovo
        </button>
        <Link href="/" className="btn btn-ghost">
          Moji projekti
        </Link>
      </div>
    </div>
  );
}
