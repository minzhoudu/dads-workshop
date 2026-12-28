import Link from "next/link";
import { prefs } from "next/root-params";
import { tr } from "@/lib/i18n";
import { activatePrefs } from "@/lib/i18n/server";

export default async function NotFound() {
  activatePrefs(await prefs());
  return (
    <div className="mx-auto max-w-sm space-y-4 pt-16 text-center">
      <h1 className="text-2xl font-semibold">{tr("Stranica ne postoji")}</h1>
      <p className="text-sm text-steel-300">{tr("Možda je obrisana, ili adresa nije tačna.")}</p>
      <Link href="/" className="btn btn-primary">
        {tr("Na početnu")}
      </Link>
    </div>
  );
}
