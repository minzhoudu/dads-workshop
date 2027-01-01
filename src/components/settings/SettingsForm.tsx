"use client";

import { useState, useTransition } from "react";
import { saveBusinessInfo } from "@/app/actions";
import { saveCalculation, saveCurrency } from "@/app/settings-actions";
import { NumberField } from "@/components/workspace/NumberField";
import { BusyLabel } from "@/components/ui/Spinner";
import { EUR_RATE_MAX, EUR_RATE_MIN, type CurrencyCode } from "@/lib/currency";
import { mm } from "@/lib/format";
import { key, tr } from "@/lib/i18n";
import { usePrefs } from "@/lib/i18n/client";
import type { Lang, Units } from "@/lib/i18n/prefs";
import { reach } from "@/lib/reach";
import type { SettingsLite } from "@/lib/types";
import { useSavePrefs } from "./LanguageSwitch";

/** Each language by its own name, so that it is found in whichever language the page is. */
const LANGUAGES: [Lang, string][] = [
  ["sr", "Srpski"],
  ["en", "English"],
];
const UNIT_NAMES: [Units, string][] = [
  ["mm", key("Milimetri")],
  ["cm", key("Centimetri")],
  ["in", key("Inči")],
];

const CURRENCY_NAMES: [CurrencyCode, string][] = [
  ["RSD", key("Dinari (din)")],
  ["EUR", key("Evri (€)")],
];

export function SettingsForm({ settings }: { settings: SettingsLite }) {
  usePrefs();
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <div className="space-y-4">
        <Display />
        <CurrencyForm settings={settings} />
      </div>
      <Workshop name={settings.businessName} details={settings.businessDetails} />
      <Calculation settings={settings} />
    </div>
  );
}

function Display() {
  const prefs = usePrefs();
  const [saving, save] = useSavePrefs();
  return (
    <section className="card space-y-5">
      <h2 className="card-title">{tr("Prikaz")}</h2>
      <Choice label={tr("Jezik")} value={prefs.lang} options={LANGUAGES} disabled={saving} onChange={(lang) => save({ ...prefs, lang })} />
      <Choice
        label={tr("Jedinica za dužinu")}
        value={prefs.units}
        options={UNIT_NAMES.map(([v, name]) => [v, `${tr(name)} (${v})`])}
        disabled={saving}
        onChange={(units) => save({ ...prefs, units })}
        hint={tr(
          "U njoj se mere prikazuju i upisuju, na ekranu i u štampi: 1 metar je {0}. Projekti se ne menjaju, a nazivi profila i težine ostaju metrički.",
          mm(1000),
        )}
      />
      <p className="text-sm text-steel-400" role="status">
        {saving ? tr("Menjam prikaz…") : null}
      </p>
    </section>
  );
}

function Choice<T extends string>({
  label,
  hint,
  value,
  options,
  disabled,
  onChange,
}: {
  label: string;
  hint?: string;
  value: T;
  options: [T, string][];
  disabled: boolean;
  onChange: (v: T) => void;
}) {
  return (
    <fieldset disabled={disabled}>
      <legend className="label">{label}</legend>
      <div className="flex flex-wrap gap-2">
        {options.map(([v, name]) => (
          <label
            key={v}
            className={`cursor-pointer rounded-md border px-3 py-2 text-sm focus-within:ring-2 focus-within:ring-spark-500 ${
              v === value ? "border-spark-500 bg-spark-500/15 text-spark-300" : "border-steel-700 text-steel-300 hover:border-steel-500"
            }`}
          >
            <input type="radio" className="sr-only" name={label} checked={v === value} onChange={() => onChange(v)} />
            {name}
          </label>
        ))}
      </div>
      {hint && <p className="mt-2 text-xs leading-relaxed text-steel-500">{hint}</p>}
    </fieldset>
  );
}

/** What a form says after saving: nothing until then, and again nothing once something is changed. */
function useSaving(call: () => Promise<{ ok: true } | { error: string }>) {
  const [result, setResult] = useState<{ ok: true } | { error: string } | null>(null);
  const [saving, start] = useTransition();
  return {
    saving,
    result,
    changed: () => setResult(null),
    submit: (e: React.FormEvent) => {
      e.preventDefault();
      start(async () => setResult(await reach(call)));
    },
  };
}

function SaveRow({ saving, result }: Pick<ReturnType<typeof useSaving>, "saving" | "result">) {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <button className="btn btn-primary" disabled={saving}>
        <BusyLabel busy={saving} label={tr("Čuvam…")}>
          {tr("Sačuvaj")}
        </BusyLabel>
      </button>
      <span role="status" className={`text-sm ${result && "error" in result ? "text-red-300" : "text-steel-300"}`}>
        {result && ("error" in result ? result.error : tr("✓ Sačuvano"))}
      </span>
    </div>
  );
}

function CurrencyForm({ settings }: { settings: SettingsLite }) {
  const [currency, setCurrency] = useState<CurrencyCode>(settings.currency.code);
  const [eurRate, setEurRate] = useState(settings.eurRate);
  const { submit, changed, ...state } = useSaving(() => saveCurrency({ currency, eurRate }));
  return (
    <form className="card space-y-4" onSubmit={submit} onChange={changed}>
      <h2 className="card-title">{tr("Valuta")}</h2>
      <Choice
        label={tr("Cene prikaži u")}
        value={currency}
        options={CURRENCY_NAMES.map(([v, name]) => [v, tr(name)])}
        disabled={state.saving}
        onChange={setCurrency}
        hint={tr("U njoj se cene prikazuju i upisuju, na ekranu i u ponudi za kupca. Cene se i dalje čuvaju u dinarima.")}
      />
      {currency === "EUR" && (
        <div>
          <span className="label">{tr("Kurs: 1 € u dinarima")}</span>
          <NumberField
            className="max-w-40"
            label={tr("Kurs: 1 € u dinarima")}
            unit="din"
            min={EUR_RATE_MIN}
            max={EUR_RATE_MAX}
            dotDecimal
            value={eurRate}
            onChange={setEurRate}
          />
          <p className="mt-1 text-xs text-steel-500">{tr("Kurs se ne menja sam. Kad ga promenite, menjaju se i iznosi u evrima u postojećim projektima.")}</p>
        </div>
      )}
      <SaveRow {...state} />
    </form>
  );
}

function Workshop(saved: { name: string; details: string }) {
  const [name, setName] = useState(saved.name);
  const [details, setDetails] = useState(saved.details);
  const { submit, changed, ...state } = useSaving(() => saveBusinessInfo({ name, details }));
  return (
    <form className="card space-y-4" onSubmit={submit} onChange={changed}>
      <h2 className="card-title">{tr("Radionica")}</h2>
      <p className="text-sm text-steel-400">{tr("Stoji na vrhu ponude koju štampate za kupca.")}</p>
      <label className="block">
        <span className="label">{tr("Naziv radionice")}</span>
        <input className="input" maxLength={120} value={name} onChange={(e) => setName(e.target.value)} />
      </label>
      <label className="block">
        <span className="label">{tr("Telefon, adresa i ostalo")}</span>
        <textarea className="input min-h-24" maxLength={600} value={details} onChange={(e) => setDetails(e.target.value)} />
      </label>
      <SaveRow {...state} />
    </form>
  );
}

function Calculation({ settings }: { settings: SettingsLite }) {
  const [v, setV] = useState({
    laborRate: settings.laborRate,
    overheadPct: settings.overheadPct,
    markupPct: settings.markupPct,
    kerfMm: settings.kerfMm,
  });
  const { submit, changed, ...state } = useSaving(() => saveCalculation(v));
  const set = (patch: Partial<typeof v>) => setV({ ...v, ...patch });
  return (
    <form className="card space-y-4 lg:col-span-2" onSubmit={submit} onChange={changed}>
      <h2 className="card-title">{tr("Računanje cene")}</h2>
      <p className="text-sm text-steel-400">
        {tr("Od ovih vrednosti polazi svaki projekat. Promena odmah važi i za postojeće projekte, osim tamo gde je u samom projektu upisana druga vrednost.")}
      </p>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div>
          <span className="label">{tr("Cena sata")}</span>
          <NumberField label={tr("Cena sata")} money={settings.currency} min={0} value={v.laborRate} onChange={(laborRate) => set({ laborRate })} />
        </div>
        <div>
          <span className="label">{tr("Režija")}</span>
          <NumberField label={tr("Režija")} unit="%" min={0} max={1000} value={v.overheadPct} onChange={(overheadPct) => set({ overheadPct })} />
        </div>
        <div>
          <span className="label">{tr("Marža")}</span>
          <NumberField label={tr("Marža")} unit="%" min={0} max={1000} value={v.markupPct} onChange={(markupPct) => set({ markupPct })} />
        </div>
        <div>
          <span className="label">{tr("Širina reza testere")}</span>
          <NumberField label={tr("Širina reza testere")} unit="mm" min={0} max={20} value={v.kerfMm} onChange={(kerfMm) => set({ kerfMm })} />
          <p className="mt-1 text-xs text-steel-500">{tr("Toliko se izgubi na svakom rezu. Uobičajeno je oko 3 mm.")}</p>
        </div>
      </div>
      <SaveRow {...state} />
    </form>
  );
}
