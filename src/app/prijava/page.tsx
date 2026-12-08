import { AuthPage } from "@/components/auth/AuthPage";

export const metadata = { title: "Prijava · Ćaletova radionica" };

export default function SignInPage({ searchParams }: PageProps<"/prijava">) {
  const next = searchParams.then((p) => (typeof p.next === "string" ? p.next : undefined));
  return <AuthPage mode="signin" title="Prijava" intro="Prijavite se da biste videli svoje projekte i cenovnik." next={next} />;
}
