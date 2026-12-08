import Link from "next/link";
import { signOut } from "@/app/auth-actions";
import { getSession } from "@/lib/session";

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
      <nav className="flex gap-4 text-sm whitespace-nowrap text-steel-300">
        <Link href="/" className="hover:text-spark-400">
          Moji projekti
        </Link>
        <Link href="/novi" className="hover:text-spark-400">
          Novi projekat
        </Link>
        <Link href="/cenovnik" className="hover:text-spark-400">
          Cenovnik
        </Link>
      </nav>
      <form action={signOut} className="ml-auto flex items-center gap-3 text-sm">
        <span className="hidden max-w-48 truncate text-steel-400 md:inline" title={user.email}>
          {user.name}
        </span>
        <button className="text-steel-300 hover:text-spark-400">Odjava</button>
      </form>
    </>
  );
}
