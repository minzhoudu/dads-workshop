import { localName, tr } from "@/lib/i18n";
import { activatePrefs } from "@/lib/i18n/server";
import { prefs } from "next/root-params";
import Link from "next/link";
import type { ReactNode } from "react";
import { templateSeeds } from "@/db/seed-data";
import { AssemblyStory } from "./AssemblyStory";
import { Demo } from "./Demo";
import { DemoLink } from "./DemoLink";
import { HeroBench } from "./HeroBench";

const FEATURES: { title: string; text: string; icon: ReactNode }[] = [
  {
    get title() {
      return tr("Crtanje u 3D");
    },
    get text() {
      return tr("Šipka, ram, pomeri, okreni, povuci, rupa, meri. Sve se lepi za uglove i ivice, a mere kucaš dok crtaš.");
    },
    icon: <path d="M12 3l8 4.5v9L12 21l-8-4.5v-9L12 3zM12 12l8-4.5M12 12v9M12 12L4 7.5" />,
  },
  {
    get title() {
      return tr("2D i crtež sa merama");
    },
    get text() {
      return tr("Pogled spreda, odozgo i sa strane za brze izmene, i kotirani crtež svakog sklopa za radionicu.");
    },
    icon: <path d="M4 20V4h16v16H4zM8 16l4-8 4 8M9.5 13h5" />,
  },
  {
    get title() {
      return tr("Krojna lista bez greške");
    },
    get text() {
      return tr("Pozicije, dužine sečenja sa uglovima, rupe i otpad. Isti delovi se sami grupišu, i oni u ogledalu.");
    },
    icon: <path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01" />,
  },
  {
    get title() {
      return tr("Cenovnik iz prodavnice");
    },
    get text() {
      return tr("Cene profila, limova i okova na jednom mestu, sa osvežavanjem iz web prodavnice kad cene skoče.");
    },
    icon: <path d="M3 12l9-9h8v8l-9 9-8-8zM15.5 8.5h.01" />,
  },
  {
    get title() {
      return tr("Moji delovi");
    },
    get text() {
      return tr("Šarku, nogu stola ili celo krilo kapije sačuvaš jednom i ubacuješ u svaki sledeći projekat.");
    },
    icon: <path d="M4 7l8-4 8 4-8 4-8-4zM4 12l8 4 8-4M4 17l8 4 8-4" />,
  },
  {
    get title() {
      return tr("I na telefonu");
    },
    get text() {
      return tr("Pregled, mere i izmene na terenu, kod kupca ili na gradilištu. Sve se čuva samo.");
    },
    icon: <path d="M8 2h8a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2zM11 18h2" />,
  },
];

/** The ready-made projects by kind, with how many of each there are. */
const CATEGORIES = [...templateSeeds.reduce((m, t) => m.set(t.category, (m.get(t.category) ?? 0) + 1), new Map<string, number>())];

function Icon({ children }: { children: ReactNode }) {
  return (
    <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      {children}
    </svg>
  );
}

/** The start page for visitors who are not signed in: what the app does, told by one job from drawing to price. */
export async function Landing() {
  activatePrefs(await prefs());
  return (
    <div className="-mx-4 -my-6 overflow-x-clip lg:-mx-8">
      {/* Hero */}
      <section className="relative isolate overflow-hidden px-4 pt-12 pb-16 lg:px-8 lg:pt-20 lg:pb-24">
        <div className="absolute inset-0 -z-10 bg-[radial-gradient(900px_420px_at_75%_20%,rgba(56,189,248,0.10),transparent_60%),radial-gradient(700px_400px_at_10%_0%,rgba(255,106,26,0.12),transparent_60%)]" />
        <div className="absolute inset-0 -z-10 [mask-image:linear-gradient(to_bottom,black,transparent)] bg-[linear-gradient(rgba(186,230,253,0.05)_1px,transparent_1px),linear-gradient(90deg,rgba(186,230,253,0.05)_1px,transparent_1px)] bg-[size:48px_48px]" />
        <div className="mx-auto grid max-w-6xl items-center gap-12 lg:grid-cols-[1.05fr_1fr]">
          <div>
            <p className="inline-flex items-center gap-2 rounded-full border border-spark-500/30 bg-spark-500/10 px-3 py-1 text-xs font-semibold text-spark-300">
              <span className="h-1.5 w-1.5 rounded-full bg-spark-400 shadow-[0_0_8px_#ff8a3d]" />
              {tr("Za bravare, zavarivače i majstore za metal")}
            </p>
            <h1 className="mt-6 text-4xl leading-[1.05] font-semibold tracking-tight text-balance text-steel-100 sm:text-5xl lg:text-6xl">
              {tr("Nacrtaj. Izmeri. Iseci.")}{" "}
              <span className="bg-gradient-to-r from-spark-300 via-spark-400 to-spark-600 bg-clip-text text-transparent">{tr("Naplati.")}</span>
            </h1>
            <p className="mt-6 max-w-xl text-lg leading-relaxed text-pretty text-steel-300">
              {tr(
                "Kapija, ograda, nadstrešnica ili radni sto: nacrtaš ih u 3D ili 2D, a aplikacija sama izračuna krojnu listu, šipke i otpad, težinu čelika i cenu, pa složi ponudu za kupca.",
              )}
            </p>
            <div className="mt-8 flex flex-wrap items-center gap-3">
              <DemoLink className="btn btn-primary px-5 py-2.5 text-base shadow-[0_0_24px_rgba(255,106,26,0.35)]">{tr("Probaj odmah")}</DemoLink>
              <Link href="/registracija" className="btn btn-ghost px-5 py-2.5 text-base">
                {tr("Napravi nalog")}
              </Link>
              <Link href="/prijava" className="btn btn-ghost px-5 py-2.5 text-base">
                {tr("Prijavi se")}
              </Link>
            </div>
            <p className="mt-3 text-xs text-steel-500">{tr("Novi nalog prvo odobrava administrator.")}</p>
          </div>
          <div className="relative">
            <div className="absolute -inset-6 -z-10 rounded-[2rem] bg-sky-400/5 blur-2xl" />
            <div className="blueprint overflow-hidden rounded-2xl p-2 shadow-2xl ring-1 ring-sky-200/20">
              <div className="flex items-center gap-1.5 px-2 pt-1 pb-2" aria-hidden>
                <span className="h-2.5 w-2.5 rounded-full bg-sky-200/20" />
                <span className="h-2.5 w-2.5 rounded-full bg-sky-200/20" />
                <span className="h-2.5 w-2.5 rounded-full bg-sky-200/20" />
                <span className="ml-2 text-[11px] text-sky-100/60">{tr("Radni sto · KV 40×40×1,8")}</span>
              </div>
              <HeroBench />
            </div>
          </div>
        </div>
        <Link href="#kako-radi" className="mx-auto mt-14 flex w-fit flex-col items-center gap-1 text-xs text-steel-500 hover:text-steel-300">
          {tr("Pogledaj kako radi")}
          <svg viewBox="0 0 24 24" className="h-5 w-5 animate-bounce motion-reduce:animate-none" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden>
            <path d="M6 9l6 6 6-6" />
          </svg>
        </Link>
      </section>

      {/* The story */}
      <div id="kako-radi" className="mx-auto max-w-6xl scroll-mt-14 px-4 lg:px-8">
        <h2 className="pt-6 text-center text-sm font-semibold tracking-[0.18em] text-spark-400 uppercase">{tr("Od skice do ponude")}</h2>
        <p className="mx-auto mt-3 max-w-2xl text-center text-2xl font-semibold text-balance text-steel-100 sm:text-3xl">
          {tr("Jedan posao, od prve šipke do cene za kupca")}
        </p>
        <AssemblyStory />
      </div>

      {/* The app itself, to try */}
      <section id="demo" className="scroll-mt-14 border-y border-steel-800 bg-steel-900/40 px-4 py-16 lg:px-8" aria-labelledby="proba">
        <h2 id="proba" className="text-center text-2xl font-semibold text-steel-100 sm:text-3xl">
          {tr("Probaj bez naloga")}
        </h2>
        <p className="mx-auto mt-3 mb-8 max-w-2xl text-center text-steel-400">
          {tr("Izaberi projekat, promeni mere, crtaj u 3D i odmah vidi krojnu listu i cenu.")}
        </p>
        <Demo />
      </section>

      {/* Features */}
      <section className="mx-auto max-w-6xl px-4 py-20 lg:px-8" aria-labelledby="sve-na-jednom-mestu">
        <h2 id="sve-na-jednom-mestu" className="text-center text-2xl font-semibold text-steel-100 sm:text-3xl">
          {tr("Sve što ti treba za posao, na jednom mestu")}
        </h2>
        <div className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {FEATURES.map((f) => (
            <div
              key={f.title}
              className="group rounded-xl border border-steel-800 bg-steel-900/60 p-5 transition-colors hover:border-spark-500/40 hover:bg-steel-900"
            >
              <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-spark-500/10 text-spark-400 ring-1 ring-spark-500/25 transition-transform group-hover:scale-110">
                <Icon>{f.icon}</Icon>
              </div>
              <h3 className="mt-4 font-semibold text-steel-100">{f.title}</h3>
              <p className="mt-1.5 text-sm leading-relaxed text-steel-400">{f.text}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Ready-made projects */}
      <section className="border-y border-steel-800 bg-steel-900/40 px-4 py-16 lg:px-8">
        <div className="mx-auto max-w-6xl text-center">
          <h2 className="text-2xl font-semibold text-steel-100 sm:text-3xl">{tr("Ne počinješ od praznog papira")}</h2>
          <p className="mx-auto mt-3 max-w-2xl text-steel-400">
            {tr("{0} gotovih projekata sa merama koje menjaš: izabereš najsličniji, upišeš svoje dimenzije i sve se preračuna.", templateSeeds.length)}
          </p>
          <ul className="mt-8 flex flex-wrap justify-center gap-2">
            {CATEGORIES.map(([name, count]) => (
              <li key={name} className="rounded-full border border-steel-700 bg-steel-850 px-3.5 py-1.5 text-sm text-steel-200">
                {localName(name)} <span className="ml-1 font-mono text-xs text-spark-400">{count}</span>
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* Call to action */}
      <section className="px-4 py-20 lg:px-8">
        <div className="relative mx-auto max-w-4xl overflow-hidden rounded-2xl border border-spark-500/25 bg-gradient-to-br from-steel-900 via-steel-900 to-spark-600/20 px-6 py-12 text-center sm:px-12">
          <div className="absolute -top-24 -right-24 h-64 w-64 rounded-full bg-spark-500/20 blur-3xl" aria-hidden />
          <h2 className="relative text-3xl font-semibold text-balance text-steel-100 sm:text-4xl">{tr("Sledeću ponudu napravi za par minuta")}</h2>
          <p className="relative mx-auto mt-4 max-w-xl text-steel-300">{tr("Bez Excel tabela, bez računanja na papiru i bez zaboravljene šipke.")}</p>
          <div className="relative mt-8 flex flex-wrap justify-center gap-3">
            <Link href="/registracija" className="btn btn-primary px-5 py-2.5 text-base">
              {tr("Napravi nalog")}
            </Link>
            <Link href="/prijava" className="btn btn-ghost px-5 py-2.5 text-base">
              {tr("Već imam nalog")}
            </Link>
          </div>
        </div>
      </section>

      <footer className="border-t border-steel-800 px-4 py-6 text-center text-xs text-steel-500 lg:px-8">
        {tr("Ćaletova radionica · projekti, krojne liste i ponude za bravarske radove")}
      </footer>
    </div>
  );
}
