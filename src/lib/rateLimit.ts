import { eq, lt, sql } from "drizzle-orm";
import { db } from "@/db";
import { rateLimits } from "@/db/schema";

/**
 * Counts an attempt under `key` and says whether it is still within `max` per `windowSec`. The
 * count is kept in the database: on Vercel every instance has its own memory, so a count kept
 * there would start over with each new one.
 */
export async function countAttempt(key: string, max: number, windowSec: number): Promise<{ allowed: boolean; count: number }> {
  const until = sql`now() + make_interval(secs => ${windowSec})`;
  const over = sql`${rateLimits.resetAt} <= now()`;
  // One statement, so attempts sent at the same moment are all counted.
  const [row] = await db
    .insert(rateLimits)
    .values({ key, count: 1, resetAt: until })
    .onConflictDoUpdate({
      target: rateLimits.key,
      set: {
        count: sql`case when ${over} then 1 else ${rateLimits.count} + 1 end`,
        resetAt: sql`case when ${over} then ${until} else ${rateLimits.resetAt} end`,
      },
    })
    .returning({ count: rateLimits.count });
  // A new count is a good moment to drop the ones that ran out.
  if (row.count === 1) await db.delete(rateLimits).where(lt(rateLimits.resetAt, sql`now()`));
  return { allowed: row.count <= max, count: row.count };
}

export async function clearAttempts(key: string) {
  await db.delete(rateLimits).where(eq(rateLimits.key, key));
}
