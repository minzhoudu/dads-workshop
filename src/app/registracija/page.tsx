import { AuthPage } from "@/components/auth/AuthPage";

export const metadata = { title: "Registracija · Ćaletova radionica" };

export default function SignUpPage() {
  return <AuthPage mode="signup" title="Novi nalog" intro="Svaki nalog ima svoje projekte i svoj cenovnik. Gotovi projekti su zajednički za sve." />;
}
