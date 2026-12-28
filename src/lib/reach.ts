import { key, tr, tx } from "@/lib/i18n";
import { unstable_rethrow } from "next/navigation";

export const OFFLINE = key("Server nije dostupan. Proveri vezu, pa pokušaj ponovo.");

/**
 * Calls a server action and turns a lost connection into an ordinary `{ error }`. An action that
 * throws inside a transition would otherwise take the whole page down, with everything typed on it.
 * A redirect the action makes still goes through.
 */
export async function reach<T>(call: () => Promise<T>): Promise<T | { error: string }> {
  try {
    const answer = await call();
    // The server answers in Serbian.
    return answer && typeof answer === "object" && "error" in answer && typeof answer.error === "string" ? { ...answer, error: tx(answer.error) } : answer;
  } catch (e) {
    unstable_rethrow(e);
    console.error(e);
    return { error: tr(OFFLINE) };
  }
}
