import { redirect } from "next/navigation";
import { Suspense } from "react";
import { getSession } from "@/lib/session";
import { AuthForm } from "./AuthForm";

/** Shared frame of the sign-in and sign-up pages; someone already signed in goes straight home. */
export function AuthPage({
  mode,
  title,
  intro,
  next,
}: {
  mode: "signin" | "signup";
  title: string;
  intro: string;
  next?: Promise<string | undefined>;
}) {
  return (
    <div className="mx-auto max-w-sm space-y-6 pt-6">
      <div>
        <h1 className="text-2xl font-semibold">{title}</h1>
        <p className="mt-1 text-sm text-steel-300">{intro}</p>
      </div>
      <Suspense fallback={<div className="card h-72 animate-pulse" />}>
        <SignedOutOnly mode={mode} next={next} />
      </Suspense>
    </div>
  );
}

async function SignedOutOnly({ mode, next }: { mode: "signin" | "signup"; next?: Promise<string | undefined> }) {
  if (await getSession()) redirect("/");
  return <AuthForm mode={mode} next={await next} />;
}
