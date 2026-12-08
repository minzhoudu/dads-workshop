import { createProject } from "@/app/actions";
import { CUSTOM, generators } from "@/lib/generators";

export default function NewProjectPage() {
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold">Novi projekat</h1>
        <p className="mt-1 text-sm text-steel-400">
          Izaberite tip – aplikacija pravi delove, skicu i cenu iz mera koje unesete. Za nešto sasvim drugačije
          izaberite ručni projekat.
        </p>
      </div>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {generators.map((g) => (
          <form key={g.key} action={createProject} className="card flex flex-col gap-2">
            <input type="hidden" name="generator" value={g.key} />
            <span className="text-xs text-steel-400">{g.category}</span>
            <h3 className="font-semibold">{g.name}</h3>
            <p className="flex-1 text-sm text-steel-400">{g.description}</p>
            <button className="btn btn-primary mt-2 self-start">Napravi</button>
          </form>
        ))}
        <form action={createProject} className="card flex flex-col gap-2 border-dashed">
          <input type="hidden" name="generator" value={CUSTOM} />
          <span className="text-xs text-steel-400">Ostalo</span>
          <h3 className="font-semibold">Ručni projekat</h3>
          <p className="flex-1 text-sm text-steel-400">
            Prazan projekat: sami dodajete šipke i ramove sa tačnim koordinatama. Skica, krojna lista i cena se računaju
            isto kao kod gotovih tipova.
          </p>
          <button className="btn btn-ghost mt-2 self-start">Napravi prazan</button>
        </form>
      </div>
    </div>
  );
}
