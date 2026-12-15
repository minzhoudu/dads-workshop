import { unstable_rethrow } from "next/navigation";

export const OFFLINE = "Server nije dostupan. Proveri vezu, pa pokušaj ponovo.";

/**
 * Calls a server action and turns a lost connection into an ordinary `{ error }`. An action that
 * throws inside a transition would otherwise take the whole page down, with everything typed on it.
 * A redirect the action makes still goes through.
 */
export async function reach<T>(call: () => Promise<T>): Promise<T | { error: string }> {
  try {
    return await call();
  } catch (e) {
    unstable_rethrow(e);
    console.error(e);
    return { error: OFFLINE };
  }
}
