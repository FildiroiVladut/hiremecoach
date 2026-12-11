import { checkSavedAds } from "@/lib/jobs/applications";
import { getUserId } from "@/lib/session";

/** D2: HEAD-checks this person's saved ads (each at most once a day); answers the job ids found closed. */
export async function POST() {
  const userId = await getUserId();
  if (!userId) return Response.json({ closed: [] }, { status: 401 });
  const closed = await checkSavedAds(userId).catch(() => [] as number[]);
  return Response.json({ closed }, { headers: { "cache-control": "no-store" } });
}
