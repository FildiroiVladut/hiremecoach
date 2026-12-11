import { classifyHead, type AdState } from "./freshness";
import { dnsLookup, isPrivateAddress, type Lookup } from "./sources/paste";
import type { Ctx } from "./sources/types";

/**
 * D2: one HEAD request to a saved or pasted ad's page, 3 s, no redirect
 * followed (the first answer is what we read). Only public http(s) hosts, like
 * the paste fetcher. Never run over the whole feed: rate limits and cost.
 */
export async function headCheck(raw: string, ctx: Pick<Ctx, "fetch">, lookup: Lookup = dnsLookup): Promise<AdState> {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return "unknown";
  }
  if (!/^https?:$/.test(url.protocol) || url.username || url.password) return "unknown";
  try {
    const addrs = await lookup(url.hostname.replace(/^\[|\]$/g, ""));
    if (!addrs.length || addrs.some(isPrivateAddress)) return "unknown";
    const res = await ctx.fetch(url, {
      method: "HEAD",
      redirect: "manual",
      signal: AbortSignal.timeout(3_000),
      headers: { "user-agent": "Mozilla/5.0 (compatible; HireMeCoach; is this saved ad still open?)" },
      cache: "no-store",
    });
    return classifyHead(res.status, res.headers.get("location"), url.toString());
  } catch {
    return "unknown";
  }
}
