import { headers } from "next/headers";
import { z } from "zod";
import { drawSource } from "@/lib/jobs/board";
import { getUserId } from "@/lib/session";

/**
 * One source's cards for /jobs. A route, not a server action: the page asks
 * every source at once, and server actions from one page run one at a time,
 * so a slow source would hold back the others.
 */
const Scope = z.object({ ro: z.literal(true), remote: z.boolean(), abroad: z.boolean(), countries: z.array(z.string().regex(/^[a-z]{2}$/)).max(10), off: z.array(z.string().max(40)).max(20).optional() });
const Body = z.object({ source: z.string().max(40), scope: Scope, fresh: z.boolean(), plan: z.enum(["A", "B"]).default("A") });

export async function POST(req: Request) {
  const userId = await getUserId();
  if (!userId) return Response.json(null, { status: 401 });
  const body = Body.safeParse(await req.json().catch(() => null));
  if (!body.success) return Response.json(null, { status: 400 });
  const h = await headers();
  const ip = h.get("x-forwarded-for")?.split(",")[0]?.trim() || undefined;
  const draw = await drawSource(userId, body.data.source, body.data.scope, { ip, ua: h.get("user-agent") ?? undefined, fresh: body.data.fresh, plan: body.data.plan });
  return Response.json(draw, { headers: { "cache-control": "no-store" } });
}
