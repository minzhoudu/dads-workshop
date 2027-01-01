import { localName, tr } from "@/lib/i18n";
import type { ReactNode } from "react";
import { assemblyRows, type AssemblyRow } from "@/lib/assembly";
import { resolveCuts } from "@/lib/joints";
import { assemblyCaption, assemblyDrawing } from "@/lib/sketch/drawingScope";
import { Blueprint } from "@/components/blueprint/Blueprint";
import { twinNote, type Position, type StockPiece, type StockPlan } from "@/lib/cutlist";
import type { Currency } from "@/lib/currency";
import { date, mm, money, number, plural, quantity, toUnit } from "@/lib/format";
import type { CostSection, PriceBreakdown } from "@/lib/pricing";
import { panelRows, panelSize } from "@/lib/panels";
import { PlateDrawing } from "@/components/sketch/PlateDrawing";
import { SheetLayouts } from "@/components/workspace/SheetLayouts";
import type { ItemDraft, MemberDraft, PanelDraft, ProfileLite } from "@/lib/types";

/** Everything the printed sheets show, taken from the project as it is on screen (saved or not). */
export interface SheetData {
  name: string;
  customerName: string;
  notes: string;
  members: MemberDraft[];
  panels: PanelDraft[];
  profiles: ProfileLite[];
  memberPos: number[];
  positions: Position[];
  stock: StockPlan[];
  items: ItemDraft[];
  kerfMm: number;
  price: PriceBreakdown;
  /** The price taken apart, for the workshop's own costing sheet. */
  costing: { sections: CostSection[]; total: number };
  extraFee: number;
  overheadPct: number;
  markupPct: number;
  currency: Currency;
  today: Date;
}

export interface ShopOptions {
  drawing: boolean;
  /** A drawing of every assembly on its own. */
  assemblies: boolean;
  plan: boolean;
  /** A 3D picture of the piece. */
  model: boolean;
}

/** The 3D picture for a sheet: its data URL, null while it is being made, or "none" when it cannot be. */
export type ModelImage = string | null | "none";

/** The workshop as it appears at the top of a quote. */
export interface Business {
  name: string;
  /** Phone, address and the like, one per line. */
  details: string;
}

export interface QuoteOptions {
  quoteNo: string | null;
  business: Business;
  description: string;
  validDays: number;
  leadTime: string;
  customerNote: string;
  /** "split" shows material and work separately, "total" only the final price. */
  priceMode: "split" | "total";
  drawing: boolean;
  /** A 3D picture of the piece. */
  model: boolean;
}

/** The 3D picture, kept to a part of the page whatever the shape of the piece. */
function ModelPicture({ image, title }: { image: ModelImage; title: string }) {
  if (image === "none") return null;
  return (
    <section className="break-inside-avoid">
      <SheetTitle>{title}</SheetTitle>
      {image ? (
        // A data URL made in the browser; next/image has nothing to optimise here.
        // eslint-disable-next-line @next/next/no-img-element
        <img src={image} alt={tr("3D izgled")} className="mx-auto block max-h-[95mm] w-auto max-w-full object-contain" />
      ) : (
        <div className="flex h-24 items-center justify-center text-xs text-gray-400">{tr("Pravim 3D sliku…")}</div>
      )}
    </section>
  );
}

/** End cuts of a position for the saw: "45° / 45°", "45° / ravno" or "ravno". */
function cutText(p: Position): string {
  const [a, b] = p.angles;
  if (a === 0) return tr("ravno");
  return `${number(a)}° / ${b > 0 ? `${number(b)}°` : tr("ravno")}`;
}

function SheetTitle({ children }: { children: ReactNode }) {
  return <h2 className="mt-5 mb-2 border-b border-gray-400 pb-1 text-xs font-bold tracking-widest text-gray-700 uppercase">{children}</h2>;
}

const th = "border-b border-gray-400 px-1.5 py-1 text-left text-[11px] font-semibold text-gray-600";
const td = "border-b border-gray-200 px-1.5 py-1 align-top";

/**
 * The stock bars of one profile as lines to cut by: equal pieces in a bar read "8 × 740 (3)" and equal
 * bars in a row share one line, so a gate with 56 equal pickets prints in a few lines.
 */
function barGroups(s: StockPlan, kerfMm: number) {
  const groups: { first: number; count: number; cuts: string; left: number }[] = [];
  s.bars.forEach((bar, i) => {
    const runs: (StockPiece & { n: number })[] = [];
    for (const piece of bar) {
      const last = runs[runs.length - 1];
      if (last && last.lengthMm === piece.lengthMm && last.no === piece.no) last.n++;
      else runs.push({ ...piece, n: 1 });
    }
    const cuts = runs.map((r) => `${r.n > 1 ? `${r.n} × ` : ""}${toUnit(r.lengthMm)} (${r.no}${r.spliced ? ", nastavak" : ""})`).join(" + ");
    const used = bar.reduce((sum, piece) => sum + piece.lengthMm, 0) + bar.length * kerfMm;
    const left = Math.max(0, s.profile.stockLengthMm - used);
    const prev = groups[groups.length - 1];
    if (prev && prev.cuts === cuts && prev.left === left) prev.count++;
    else groups.push({ first: i + 1, count: 1, cuts, left });
  });
  return groups;
}

/** A4 sheet for the workbench: what to cut, at which angle, from which bars, plus the drawing. No prices. */
export function ShopSheet({ data, options, image }: { data: SheetData; options: ShopOptions; image: ModelImage }) {
  const pieces = data.positions.reduce((s, p) => s + p.quantity, 0);
  const kg = data.positions.reduce((s, p) => s + p.weightKg, 0);
  return (
    <article className="text-[13px] leading-snug text-gray-900">
      <header className="flex items-start justify-between gap-4 border-b-2 border-gray-900 pb-2">
        <div>
          <div className="text-[11px] font-semibold tracking-widest text-gray-500 uppercase">{tr("Radionički list")}</div>
          <h1 className="text-xl font-bold">{data.name}</h1>
          {data.customerName && <div className="text-gray-700">{tr("Kupac: {0}", data.customerName)}</div>}
        </div>
        <div className="text-right text-xs text-gray-600">
          <div>{date(data.today)}</div>
          <div>{pieces > 0 && tr("{0} kom · {1} kg čelika", pieces, number(kg, 1))}</div>
        </div>
      </header>

      {options.model && <ModelPicture image={image} title={tr("Izgled")} />}

      {options.drawing && (
        <>
          <SheetTitle>{tr("Crtež sa merama")}</SheetTitle>
          <Blueprint members={data.members} panels={data.panels} profiles={data.profiles} memberPos={data.memberPos} paper />
          {data.positions.length > 0 && <p className="mt-1 text-[11px] text-gray-500">{tr("Brojevi u krugovima su pozicije iz krojne liste.")}</p>}
        </>
      )}

      {data.positions.length > 0 && (
        <>
          <SheetTitle>{tr("Krojna lista")}</SheetTitle>
          <table className="w-full border-collapse">
            <thead>
              <tr>
                <th className={th}>{tr("Poz.")}</th>
                <th className={th}>{tr("Deo")}</th>
                <th className={th}>{tr("Profil")}</th>
                <th className={`${th} text-right`}>{tr("Dužina")}</th>
                <th className={th}>{tr("Rez")}</th>
                <th className={`${th} text-right`}>{tr("Unutra")}</th>
                <th className={`${th} text-right`}>{tr("Kom")}</th>
                <th className={`${th} w-8 text-center`}>✓</th>
              </tr>
            </thead>
            <tbody>
              {data.positions.map((p) => (
                <tr key={p.no} className="break-inside-avoid">
                  <td className={`${td} font-bold`}>{p.no}</td>
                  <td className={td}>
                    {p.labels.join(", ")}
                    {p.twin && <div className="text-[11px] font-semibold text-gray-700">{tr("{0}: isto, ali kao u ogledalu", twinNote(p))}</div>}
                    {p.holes && <div className="text-[11px] text-gray-600">{tr("Rupe: {0}", p.holes)}</div>}
                  </td>
                  <td className={td}>{p.profile.name}</td>
                  <td className={`${td} text-right font-mono font-bold whitespace-nowrap`}>{tr("{0} mm", toUnit(p.lengthMm))}</td>
                  <td className={`${td} whitespace-nowrap`}>{cutText(p)}</td>
                  <td className={`${td} text-right font-mono whitespace-nowrap`}>{p.shortMm < p.lengthMm ? tr("{0} mm", toUnit(p.shortMm)) : ""}</td>
                  <td className={`${td} text-right font-bold`}>{p.quantity}</td>
                  <td className={`${td} text-center`}>
                    <span className="inline-block h-3.5 w-3.5 border border-gray-500" />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-1 text-[11px] text-gray-500">
            {tr(
              "Dužina je mera na dužoj (spoljnoj) ivici. Rez: ugao testere od pravog reza na svakom kraju; „unutra“ je dužina na unutrašnjoj ivici dela sečenog u gerung ili koso.",
            )}
          </p>
        </>
      )}

      <SheetAssemblies data={data} drawings={options.assemblies} />

      {data.panels.length > 0 && (
        <>
          <SheetTitle>{tr("Ploče")}</SheetTitle>
          <table className="w-full border-collapse">
            <thead>
              <tr>
                <th className={th}>{tr("Ploča")}</th>
                <th className={th}>{tr("Materijal")}</th>
                <th className={`${th} text-right`}>{tr("Mera")}</th>
                <th className={`${th} text-right`}>{tr("Kom")}</th>
                <th className={`${th} w-8 text-center`}>✓</th>
              </tr>
            </thead>
            <tbody>
              {panelRows(data.panels).map((r, k) => (
                <tr key={k} className="break-inside-avoid">
                  <td className={td}>
                    {r.names.join(", ") || tr("Ploča")}
                    {r.note && <div className="text-[11px] text-gray-600">{r.note}</div>}
                  </td>
                  <td className={td}>{r.label}</td>
                  <td className={`${td} text-right font-mono font-bold whitespace-nowrap`}>{tr("{0} × {1} mm", toUnit(r.w), toUnit(r.h))}</td>
                  <td className={`${td} text-right font-bold`}>{r.count}</td>
                  <td className={`${td} text-center`}>
                    <span className="inline-block h-3.5 w-3.5 border border-gray-500" />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {panelRows(data.panels).some((r) => r.note) && (
            <>
              <SheetTitle>{tr("Limeni delovi (radionički crteži)")}</SheetTitle>
              <div className="grid grid-cols-2 gap-4">
                {panelRows(data.panels)
                  .filter((r) => r.note)
                  .map((r, k) => {
                    const p = data.panels[r.indices[0]];
                    const s = panelSize(p);
                    return (
                      <figure key={k} className="break-inside-avoid border border-gray-300 p-2">
                        <figcaption className="mb-1 text-sm font-semibold">
                          {tr("{0} · {1} kom · {2}", r.names.join(", ") || tr("Ploča"), r.count, r.label)}
                          <div className="text-[11px] font-normal text-gray-600">{tr("{0} · {1} kg/kom", r.note, number(r.kg / r.count, 2))}</div>
                        </figcaption>
                        {p.cut && <PlateDrawing cut={p.cut} w={s.w} h={s.h} mode="paper" className="h-auto w-full" />}
                      </figure>
                    );
                  })}
              </div>
            </>
          )}
          {options.plan && (
            <>
              <SheetTitle>{tr("Raspored na tabli")}</SheetTitle>
              <SheetLayouts panels={data.panels} paper />
            </>
          )}
        </>
      )}

      {options.plan && data.stock.length > 0 && (
        <>
          <SheetTitle>{tr("Nabavka i plan sečenja")}</SheetTitle>
          <div className="space-y-3">
            {data.stock.map((s) => (
              <section key={s.profile.code} className="break-inside-avoid">
                <div className="font-semibold">
                  {tr(
                    "{0}: {1} {2} × {3} m",
                    s.profile.name,
                    s.barsNeeded,
                    plural(s.barsNeeded, "šipka", "šipke", "šipki"),
                    quantity(s.profile.stockLengthMm / 1000),
                  )}
                </div>
                <ol className="mt-0.5 space-y-0.5 font-mono text-[12px]">
                  {barGroups(s, data.kerfMm).map((g) => (
                    <li key={g.first}>
                      {g.count > 1 ? tr("Šipke {0}–{1}", g.first, g.first + g.count - 1) : tr("Šipka {0}", g.first)}: {g.cuts}
                      <span className="text-gray-500"> {tr("· ostatak {0} mm", toUnit(g.left))}</span>
                    </li>
                  ))}
                </ol>
                {s.oversize.length > 0 && (
                  <div className="text-[12px] text-red-700">{tr("Duže od šipke, mora da se nastavlja: {0}", s.oversize.map((l) => mm(l)).join(", "))}</div>
                )}
              </section>
            ))}
          </div>
          <p className="mt-1 text-[11px] text-gray-500">
            {tr("U zagradi je pozicija iz krojne liste. Uračunato {0} mm na svaki rez testere.", toUnit(data.kerfMm))}
          </p>
        </>
      )}

      {data.items.length > 0 && (
        <>
          <SheetTitle>{tr("Oprema i materijal")}</SheetTitle>
          <ul className="grid grid-cols-2 gap-x-6 gap-y-0.5">
            {data.items.map((item, i) => (
              <li key={i} className="flex justify-between gap-2 border-b border-gray-200 py-0.5">
                <span>{item.name}</span>
                <span className="whitespace-nowrap font-semibold">
                  {quantity(item.quantity)} {localName(item.unit)}
                </span>
              </li>
            ))}
          </ul>
        </>
      )}

      {data.notes.trim() && (
        <>
          <SheetTitle>{tr("Napomene")}</SheetTitle>
          <p className="whitespace-pre-line">{data.notes}</p>
        </>
      )}
    </article>
  );
}

/**
 * The customer's share of the price. Overhead and markup are the workshop's own business, so they are
 * spread over material and work in proportion; the lines still add up to the total exactly.
 */
/**
 * A4 costing for the workshop itself: every amount with how it is worked out, overhead and markup
 * included. Not for the customer.
 */
export function CostingSheet({ data }: { data: SheetData }) {
  const cur = data.currency;
  const { price } = data;
  return (
    <article className="text-[13px] leading-snug text-gray-900">
      <header className="flex items-start justify-between gap-4 border-b-2 border-gray-900 pb-2">
        <div>
          <div className="text-[11px] font-semibold tracking-widest text-gray-500 uppercase">{tr("Obračun po stavkama")}</div>
          <h1 className="text-xl font-bold">{data.name}</h1>
          {data.customerName && <div className="text-gray-700">{tr("Kupac: {0}", data.customerName)}</div>}
        </div>
        <div className="text-right text-xs text-gray-600">
          <div>{date(data.today)}</div>
          <div>{tr("{0} kg čelika", number(price.steelWeightKg, 1))}</div>
        </div>
      </header>

      <table className="mt-4 w-full border-collapse">
        <thead>
          <tr>
            <th className={th}>{tr("Stavka")}</th>
            <th className={th}>{tr("Obračun")}</th>
            <th className={`${th} text-right`}>{tr("Iznos")}</th>
          </tr>
        </thead>
        {data.costing.sections.map((sec) => (
          <tbody key={sec.title} className="break-inside-avoid">
            <tr>
              <td colSpan={3} className="px-1.5 pt-3 pb-1 text-[11px] font-bold tracking-widest text-gray-700 uppercase">
                {sec.title}
              </td>
            </tr>
            {sec.rows.map((r, i) => (
              <tr key={i}>
                <td className={td}>{r.label}</td>
                <td className={`${td} text-[12px] text-gray-600`}>{r.detail}</td>
                <td className={`${td} text-right font-mono whitespace-nowrap`}>{money(r.amount, cur)}</td>
              </tr>
            ))}
            {sec.rows.length > 1 && (
              <tr>
                <td colSpan={2} className="px-1.5 py-1 text-right text-[12px] text-gray-600">
                  {tr("Ukupno {0}", sec.title.toLowerCase())}
                </td>
                <td className="px-1.5 py-1 text-right font-mono font-semibold whitespace-nowrap">{money(sec.total, cur)}</td>
              </tr>
            )}
          </tbody>
        ))}
        <tbody>
          <tr className="border-t-2 border-gray-900 text-base font-bold">
            <td colSpan={2} className="px-1.5 py-1.5">
              {tr("Ukupno za kupca")}
            </td>
            <td className="px-1.5 py-1.5 text-right font-mono whitespace-nowrap">{money(data.costing.total, cur)}</td>
          </tr>
        </tbody>
      </table>

      <div className="mt-3 space-y-0.5 text-[12px] text-gray-600">
        <p>{tr("Trošak bez marže: {0}", money(price.subtotal, cur))}</p>
        <p>{tr("Zarada (rad + marža): {0}", money(price.labor + price.markup, cur))}</p>
      </div>
      {data.notes.trim() && (
        <>
          <SheetTitle>{tr("Napomene")}</SheetTitle>
          <p className="whitespace-pre-line">{data.notes}</p>
        </>
      )}
      <p className="mt-6 text-[11px] text-gray-500">{tr("Interni obračun radionice – ne daje se kupcu.")}</p>
    </article>
  );
}

export function customerLines(input: Pick<SheetData, "price" | "extraFee" | "overheadPct" | "markupPct">) {
  const { price } = input;
  const grow = (1 + input.overheadPct / 100) * (1 + input.markupPct / 100);
  const total = Math.round(price.total);
  const material = Math.round(price.materials * grow);
  const delivery = Math.round(input.extraFee * (1 + input.markupPct / 100));
  return { material, work: total - material - delivery, delivery, total };
}

/** A4 offer for the customer: what is made, what is included and the price. No cut list and no internal costs. */
export function QuoteSheet({ data, options, image }: { data: SheetData; options: QuoteOptions; image: ModelImage }) {
  const lines = customerLines(data);
  const cur = data.currency;
  const validUntil = new Date(data.today.getTime() + options.validDays * 86_400_000);
  const firm = options.business.name.trim();
  const details = options.business.details.trim();

  return (
    <article className="text-[13px] leading-snug text-gray-900">
      <header className="flex items-start justify-between gap-6 border-b-2 border-gray-900 pb-3">
        <div className="min-w-0">
          {firm || details ? (
            <>
              {firm && <div className="text-lg font-bold">{firm}</div>}
              {details && <div className="whitespace-pre-line text-gray-700">{details}</div>}
            </>
          ) : (
            <div className="text-gray-400 italic">{tr("Naziv i podaci radionice")}</div>
          )}
        </div>
        <div className="shrink-0 text-right">
          <div className="text-2xl font-bold tracking-wide">{tr("PONUDA")}</div>
          {options.quoteNo && <div className="text-gray-700">{tr("br. {0}", options.quoteNo)}</div>}
          <div className="text-gray-700">{tr("Datum: {0}", date(data.today))}</div>
          <div className="text-gray-700">{tr("Važi do: {0}", date(validUntil))}</div>
        </div>
      </header>

      <dl className="mt-4 grid grid-cols-[max-content_1fr] gap-x-4 gap-y-1">
        <dt className="text-gray-500">{tr("Kupac")}</dt>
        <dd className="font-semibold">{data.customerName || "—"}</dd>
        <dt className="text-gray-500">{tr("Predmet")}</dt>
        <dd className="font-semibold">{data.name}</dd>
        {options.description.trim() && (
          <>
            <dt className="text-gray-500">{tr("Opis")}</dt>
            <dd className="whitespace-pre-line">{options.description}</dd>
          </>
        )}
      </dl>

      {options.model && <ModelPicture image={image} title={tr("Izgled")} />}

      {options.drawing && (
        <>
          <SheetTitle>{tr("Skica sa merama")}</SheetTitle>
          <Blueprint members={data.members} panels={data.panels} profiles={data.profiles} memberPos={data.memberPos} paper />
        </>
      )}

      <SheetTitle>{tr("Uključeno u cenu")}</SheetTitle>
      <ul className="list-disc space-y-0.5 pl-5">
        {data.stock.length > 0 && (
          <li>{tr("Čelični profili ({0} kg): {1}", number(data.price.steelWeightKg, 1), data.stock.map((s) => s.profile.name).join(", "))}</li>
        )}
        {data.items.map((item, i) => (
          <li key={i}>
            {item.name} – {quantity(item.quantity)} {localName(item.unit)}
          </li>
        ))}
        <li>{tr("Sečenje, varenje i izrada{0}", data.extraFee > 0 ? tr("; dostava i montaža") : "")}</li>
      </ul>

      <SheetTitle>{tr("Cena")}</SheetTitle>
      <table className="ml-auto w-full max-w-sm border-collapse">
        <tbody>
          {options.priceMode === "split" && (
            <>
              <tr>
                <td className="py-1 text-gray-700">{tr("Materijal i oprema")}</td>
                <td className="py-1 text-right font-mono">{money(lines.material, cur)}</td>
              </tr>
              <tr>
                <td className="py-1 text-gray-700">{tr("Izrada")}</td>
                <td className="py-1 text-right font-mono">{money(lines.work, cur)}</td>
              </tr>
              {lines.delivery > 0 && (
                <tr>
                  <td className="py-1 text-gray-700">{tr("Dostava i montaža")}</td>
                  <td className="py-1 text-right font-mono">{money(lines.delivery, cur)}</td>
                </tr>
              )}
            </>
          )}
          <tr className="border-t-2 border-gray-900 text-base font-bold">
            <td className="py-1.5">{tr("Ukupno")}</td>
            <td className="py-1.5 text-right font-mono">{money(lines.total, cur)}</td>
          </tr>
        </tbody>
      </table>

      <div className="mt-5 space-y-1">
        {options.leadTime.trim() && (
          <p>
            <span className="text-gray-500">{tr("Rok izrade:")}</span> {options.leadTime}
          </p>
        )}
        {options.customerNote.trim() && <p className="whitespace-pre-line">{options.customerNote}</p>}
        <p className="text-[11px] text-gray-500">{tr("Ponuda važi {0} dana od datuma izdavanja.", options.validDays)}</p>
      </div>

      <footer className="mt-12 grid grid-cols-2 gap-12 break-inside-avoid text-center text-[12px] text-gray-600">
        <div className="border-t border-gray-500 pt-1">{tr("Za radionicu")}</div>
        <div className="border-t border-gray-500 pt-1">{tr("Kupac")}</div>
      </footer>
    </article>
  );
}

/** The assemblies to weld, each with what one of them is made of, for the shop sheet. */
/** The assemblies of the project, equal ones once. */
function sheetAssemblies(data: SheetData): AssemblyRow[] {
  const byNo = new Map(data.positions.map((p) => [p.no, p]));
  return assemblyRows(data.members, data.panels, data.memberPos, (no) => {
    const p = byNo.get(no);
    return p ? p.weightKg / p.quantity : 0;
  });
}

/** Every assembly drawn on its own, square to the paper, with the numbers of the cut list. */
function AssemblyDrawings({ data, rows }: { data: SheetData; rows: AssemblyRow[] }) {
  const byCode = new Map(data.profiles.map((p) => [p.code, p]));
  const cuts = resolveCuts(data.members, byCode);
  return (
    <>
      <SheetTitle>{tr("Crteži sklopova")}</SheetTitle>
      <div className="space-y-4">
        {rows.map((r) => {
          const d = assemblyDrawing(data.members, data.panels, byCode, cuts, r.paths[0]);
          if (!d.members.length) return null;
          return (
            <section key={r.paths[0]} className="break-inside-avoid">
              <h3 className="mb-1.5 text-sm font-bold">
                {tr("{0} · {1} kom", assemblyCaption(r), r.quantity)}
                <span className="font-normal text-gray-600">
                  {" "}
                  {tr("· {0} kg komad{1}", number(r.weightKg, 1), d.turned && ` ${tr("· u projektu stoji pod uglom, ovde je ispravljen")}`)}
                </span>
              </h3>
              <Blueprint
                members={d.members}
                panels={d.panels}
                cuts={d.cuts}
                profiles={data.profiles}
                memberPos={d.indices.map((i) => data.memberPos[i])}
                paper
              />
            </section>
          );
        })}
      </div>
    </>
  );
}

function SheetAssemblies({ data, drawings }: { data: SheetData; drawings: boolean }) {
  const rows = sheetAssemblies(data);
  if (!rows.length) return null;
  return (
    <>
      <SheetTitle>{tr("Sklopovi (vare se kao celina)")}</SheetTitle>
      <table className="w-full border-collapse">
        <thead>
          <tr>
            <th className={th}>{tr("Sklop")}</th>
            <th className={`${th} text-right`}>{tr("Kom")}</th>
            <th className={th}>{tr("Jedan sklop: pozicija × komada")}</th>
            <th className={`${th} text-right`}>{tr("Masa (1 kom)")}</th>
            <th className={`${th} w-8 text-center`}>✓</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.paths[0]} className="break-inside-avoid">
              <td className={`${td} font-bold`}>{r.names.join(", ")}</td>
              <td className={`${td} text-right font-bold`}>{r.quantity}</td>
              <td className={td}>
                {[
                  ...r.parts.map((p) => tr("poz. {0} × {1}", p.no, p.quantity)),
                  ...r.subs.map((x) => tr("„{0}“ × {1}", x.name, x.quantity)),
                  ...(r.plates ? [tr("ploča × {0}", r.plates)] : []),
                ].join(" · ")}
              </td>
              <td className={`${td} text-right whitespace-nowrap`}>{tr("{0} kg", number(r.weightKg, 1))}</td>
              <td className={`${td} text-center`}>
                <span className="inline-block h-3.5 w-3.5 border border-gray-500" />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {drawings && <AssemblyDrawings data={data} rows={rows} />}
    </>
  );
}
