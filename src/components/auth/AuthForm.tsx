"use client";

import Link from "next/link";
import { useActionState } from "react";
import { BusyLabel } from "@/components/ui/Spinner";
import { signIn, signUp, type AuthState } from "@/app/auth-actions";

const MIN_PASSWORD_LENGTH = 8;

export function AuthForm({ mode, next }: { mode: "signin" | "signup"; next?: string }) {
  const signup = mode === "signup";
  const [state, action, pending] = useActionState<AuthState, FormData>(signup ? signUp : signIn, {});

  return (
    <form action={action} className="card space-y-4">
      {next && <input type="hidden" name="next" value={next} />}
      {signup && (
        <Field label="Ime">
          <input name="name" className="input w-full" autoComplete="name" required maxLength={100} defaultValue={state.name} />
        </Field>
      )}
      <Field label="Email">
        <input name="email" type="email" className="input w-full" autoComplete="email" required defaultValue={state.email} />
      </Field>
      <Field label="Lozinka">
        <input
          name="password"
          type="password"
          className="input w-full"
          autoComplete={signup ? "new-password" : "current-password"}
          required
          minLength={signup ? MIN_PASSWORD_LENGTH : undefined}
        />
      </Field>
      {signup && (
        <Field label="Ponovite lozinku">
          <input name="confirm" type="password" className="input w-full" autoComplete="new-password" required />
        </Field>
      )}

      {state.error && (
        <p role="alert" className="rounded-md border border-red-500/40 bg-red-500/10 px-3 py-2 text-sm text-red-300">
          {state.error}
        </p>
      )}

      <button className="btn btn-primary w-full" disabled={pending}>
        <BusyLabel busy={pending} label={signup ? "Pravim nalog…" : "Prijavljujem…"}>
          {signup ? "Napravi nalog" : "Prijavi se"}
        </BusyLabel>
      </button>

      <p className="text-center text-sm text-steel-400">
        {signup ? "Već imate nalog? " : "Nemate nalog? "}
        <Link href={signup ? "/prijava" : "/registracija"} className="text-spark-400 hover:underline">
          {signup ? "Prijavite se" : "Registrujte se"}
        </Link>
      </p>
    </form>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="label">{label}</span>
      {children}
    </label>
  );
}
