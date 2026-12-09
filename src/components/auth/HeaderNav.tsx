import Link from "next/link";
import { signOut } from "@/app/auth-actions";
import { getSession } from "@/lib/session";
import { SubmitButton } from "@/components/ui/Spinner";

/** The header's links and account menu; signed out, only the way in. */
export async function HeaderNav() {
  const user = await getSession();
  if (!user) {
    return (
      <nav className="ml-auto flex gap-4 text-sm whitespace-nowrap text-steel-300">
        <Link href="/prijava" className="hover:text-spark-400">
          Prijava
        </Link>
        <Link href="/registracija" className="hover:text-spark-400">
          Registracija
        </Link>
      </nav>
    );
  }
  return (
    <>
      <nav className="flex gap-3 text-sm whitespace-nowrap text-steel-300 sm:gap-4">
        <Link href="/" className="hover:text-spark-400">
          <Short full="Moji projekti" short="Projekti" />
        </Link>
        <Link href="/novi" className="hover:text-spark-400">
          <Short full="Novi projekat" short="Novi" />
        </Link>
        <Link href="/cenovnik" className="hover:text-spark-400">
          Cenovnik
        </Link>
      </nav>
      <form action={signOut} className="ml-auto flex shrink-0 items-center gap-3 text-sm">
        <span className="hidden max-w-48 truncate text-steel-400 md:inline" title={user.email}>
          {user.name}
        </span>
        <SubmitButton className="text-steel-300 hover:text-spark-400" pendingLabel="Odjavljujem…">
          Odjava
        </SubmitButton>
      </form>
    </>
  );
}

/** Phones get the short label, so the whole header fits on one line. */
function Short({ full, short }: { full: string; short: string }) {
  return (
    <>
      <span className="sm:hidden">{short}</span>
      <span className="hidden sm:inline">{full}</span>
    </>
  );
}
