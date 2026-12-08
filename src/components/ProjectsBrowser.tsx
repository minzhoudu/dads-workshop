"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { statusLabels } from "@/lib/format";

export interface ProjectCard {
  id: number;
  name: string;
  description: string;
  category: string;
  status: string;
  customerName: string;
  generator: string;
}

const CATEGORY_ICONS: Record<string, string> = {
  Kapije: "🚪",
  Ograde: "🧱",
  Rukohvati: "🪜",
  Stolovi: "🪑",
  Prikolice: "🚚",
  Ostalo: "🔧",
};

export function ProjectsBrowser({ projects }: { projects: ProjectCard[] }) {
  const mine = projects.filter((p) => p.status !== "template");
  const [tab, setTab] = useState<"templates" | "mine">(mine.length ? "mine" : "templates");
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<string | null>(null);

  const source = tab === "mine" ? mine : projects.filter((p) => p.status === "template");
  const categories = useMemo(() => [...new Set(source.map((p) => p.category))].sort(), [source]);
  const q = query.trim().toLowerCase();
  const visible = source.filter(
    (p) =>
      (!category || p.category === category) &&
      (!q || `${p.name} ${p.description} ${p.customerName}`.toLowerCase().includes(q)),
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex rounded-lg border border-steel-700 bg-steel-900 p-1">
          {(
            [
              ["mine", `Moji projekti (${mine.length})`],
              ["templates", `Gotovi projekti (${projects.length - mine.length})`],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              onClick={() => {
                setTab(key);
                setCategory(null);
              }}
              className={`rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${
                tab === key ? "bg-spark-500 text-steel-950" : "text-steel-300 hover:text-steel-100"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
        <input
          className="input max-w-xs"
          placeholder="Pretraga…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <Link href="/novi" className="btn btn-primary ml-auto">
          + Novi projekat
        </Link>
      </div>

      {categories.length > 1 && (
        <div className="flex flex-wrap gap-2">
          <Chip active={!category} onClick={() => setCategory(null)}>
            Sve
          </Chip>
          {categories.map((c) => (
            <Chip key={c} active={category === c} onClick={() => setCategory(c)}>
              {CATEGORY_ICONS[c] ?? "🔧"} {c}
            </Chip>
          ))}
        </div>
      )}

      {visible.length === 0 ? (
        <div className="card text-center text-sm text-steel-400">
          {tab === "mine" ? (
            <>
              Još nemate svojih projekata. Otvorite neki od{" "}
              <button className="text-spark-400 underline" onClick={() => setTab("templates")}>
                gotovih projekata
              </button>{" "}
              i sačuvajte ga sa svojim merama.
            </>
          ) : (
            "Nema projekata za ovu pretragu."
          )}
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {visible.map((p) => (
            <Link
              key={p.id}
              href={`/projekti/${p.id}`}
              className="card group flex flex-col gap-2 transition-colors hover:border-spark-500/60"
            >
              <div className="flex items-start justify-between gap-3">
                <span className="text-2xl">{CATEGORY_ICONS[p.category] ?? "🔧"}</span>
                <span className="rounded-full bg-steel-800 px-2 py-0.5 text-[11px] text-steel-300">
                  {p.generator === "custom" ? "Ručni" : statusLabels[p.status]}
                </span>
              </div>
              <h3 className="font-semibold group-hover:text-spark-300">{p.name}</h3>
              {p.customerName && <p className="text-xs text-spark-300">Kupac: {p.customerName}</p>}
              <p className="line-clamp-2 text-sm text-steel-400">{p.description}</p>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}

function Chip({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      onClick={onClick}
      className={`rounded-full border px-3 py-1 text-xs transition-colors ${
        active ? "border-spark-500 bg-spark-500/15 text-spark-300" : "border-steel-700 text-steel-300 hover:border-steel-500"
      }`}
    >
      {children}
    </button>
  );
}
