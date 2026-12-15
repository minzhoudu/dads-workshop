"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import { BusyLabel } from "@/components/ui/Spinner";
import { signIn, signUp, type AuthState } from "@/app/auth-actions";

const MIN_PASSWORD_LENGTH = 8;

export function AuthForm({ mode, next }: { mode: "signin" | "signup"; next?: string }) {
  const signup = mode === "signup";
  const [state, action, pending] = useActionState<AuthState, FormData>(signup ? signUp : signIn, {});

  if (state.sent) {
    return (
      <div className="card space-y-3" role="status">
        <h2 className="text-lg font-semibold">Zahtev je poslat</h2>
        <p className="text-sm text-steel-300">
          Administrator treba da odobri nalog. Posle toga se prijavljujete emailom i lozinkom koje ste upravo uneli. Ako već imate nalog sa ovim emailom, samo
          se prijavite.
        </p>
        <Link href="/prijava" className="btn btn-ghost w-full">
          Na prijavu
        </Link>
      </div>
    );
  }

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
        <PasswordInput name="password" autoComplete={signup ? "new-password" : "current-password"} minLength={signup ? MIN_PASSWORD_LENGTH : undefined} />
      </Field>
      {signup && (
        <Field label="Ponovite lozinku">
          <PasswordInput name="confirm" autoComplete="new-password" />
        </Field>
      )}

      {state.error && (
        <p role="alert" className="rounded-md border border-red-500/40 bg-red-500/10 px-3 py-2 text-sm text-red-300">
          {state.error}
        </p>
      )}

      <button className="btn btn-primary w-full" disabled={pending}>
        <BusyLabel busy={pending} label={signup ? "Šaljem zahtev…" : "Prijavljujem…"}>
          {signup ? "Pošalji zahtev za nalog" : "Prijavi se"}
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

function PasswordInput({ name, autoComplete, minLength }: { name: string; autoComplete: string; minLength?: number }) {
  const [shown, setShown] = useState(false);
  return (
    <span className="relative block">
      <input name={name} type={shown ? "text" : "password"} className="input w-full pr-10" autoComplete={autoComplete} required minLength={minLength} />
      <button
        type="button"
        onClick={() => setShown((v) => !v)}
        aria-label={shown ? "Sakrij lozinku" : "Prikaži lozinku"}
        aria-pressed={shown}
        title={shown ? "Sakrij lozinku" : "Prikaži lozinku"}
        className="absolute inset-y-0 right-0 flex w-10 items-center justify-center text-steel-400 hover:text-steel-100"
      >
        <svg
          viewBox="0 0 24 24"
          width="18"
          height="18"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden
        >
          <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" />
          <circle cx="12" cy="12" r="3" />
          {shown && <path d="M3 3l18 18" />}
        </svg>
      </button>
    </span>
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
