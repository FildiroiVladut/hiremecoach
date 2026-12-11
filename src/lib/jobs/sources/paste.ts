import { createHash } from "node:crypto";
import { decodeEntities, toText } from "./html";
import { iso, type Ctx, type SourcedJob } from "./types";
import { classifyHead } from "../freshness";

/**
 * A job the person brings: pasted text, or the one URL they gave (eJobs,
 * BestJobs, LinkedIn… have no public API). The page is fetched once, with a
 * 5 s timeout and a 1 MB cap, and read from its JobPosting JSON-LD (what boards
 * publish for Google Jobs), else from its og: tags and main text.
 */

export type PasteResult = { state: "ok"; job: SourcedJob } | { state: "blocked"; reason: string };

const hash = (s: string) => createHash("sha1").update(s).digest("hex").slice(0, 16);

/** Pasted text: the first line is the title. */
export function fromText(text: string, url?: string): SourcedJob {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  // The first line is the title only when it reads like one; otherwise the whole text is the ad.
  const head = looksLikeTitle(lines[0] ?? "");
  const title = head ? lines[0] : titleIn(lines.join("\n"));
  return { source: "paste", externalId: url ? `url:${url}` : `text:${hash(text.trim())}`, url: url ?? "", title, company: "", location: "", text: (head ? lines.slice(1) : lines).join("\n") };
}

/** "Ospătar", "Senior Data Analyst (m/f/d)": short, not a sentence. */
function looksLikeTitle(line: string): boolean {
  return line.length > 0 && line.length <= 80 && line.split(/\s+/).length <= 10 && !/[.!?;:]$/.test(line) && !/[.!?]\s/.test(line);
}

// "Căutăm un ospătar cu experiență…", "We're looking for a Data Analyst to…", "Post: Bucătar".
const ROLE_CUES = [
  /\b(?:c[aă]ut[aă]m|angaj[aă]m|recrut[aă]m)\s+(?:(?:un|o|doi|dou[aă])\s+)?(?:nou\s+|nou[aă]\s+)?([^.,;:!?\n]{3,60}?)(?=\s+(?:cu|care|pentru|[iî]n|la|s[aă]|din)\b|[.,;:!?\n]|$)/i,
  /\b(?:looking for|hiring|seeking)\s+(?:an?\s+)?([^.,;:!?\n]{3,60}?)(?=\s+(?:to|who|with|for|in|at|that)\b|[.,;:!?\n]|$)/i,
  /\b(?:post|pozi[tț]ie|job title|position|rol)\s*:\s*([^.,;!?\n]{3,60})/i,
];

/** A short title for an ad pasted without one: the role it names, else its first words. */
function titleIn(text: string): string {
  for (const cue of ROLE_CUES) {
    const m = cue.exec(text);
    if (m) {
      const role = m[1].trim();
      return role.charAt(0).toUpperCase() + role.slice(1);
    }
  }
  const words = text.split(/\s+/);
  let out = "";
  for (const w of words) {
    if ((out + " " + w).trim().length > 60) break;
    out = `${out} ${w}`.trim();
  }
  return out.length < text.length ? `${out.replace(/[.,;:]$/, "")}…` : out;
}

type Ld = Record<string, unknown>;
const str = (v: unknown) => (typeof v === "string" ? v : typeof v === "number" ? String(v) : "");

function postings(node: unknown): Ld[] {
  if (Array.isArray(node)) return node.flatMap(postings);
  if (!node || typeof node !== "object") return [];
  const o = node as Ld;
  const type = o["@type"];
  const mine = (Array.isArray(type) ? type : [type]).includes("JobPosting") ? [o] : [];
  return [...mine, ...postings(o["@graph"])];
}

function placeOf(loc: unknown): string {
  const one = (l: unknown) => {
    const a = ((l as Ld)?.address ?? {}) as Ld;
    return [str(a.addressLocality), str(a.addressRegion), str((a.addressCountry as Ld)?.name ?? a.addressCountry)].filter(Boolean).join(", ");
  };
  return (Array.isArray(loc) ? loc.map(one) : [one(loc)]).filter(Boolean).join(" / ");
}

function salaryOf(s: unknown): string | undefined {
  const o = s as Ld | undefined;
  if (!o) return undefined;
  const v = (o.value ?? {}) as Ld;
  const range = [str(v.minValue ?? v.value), str(v.maxValue)].filter(Boolean).join(" - ");
  return range ? `${range} ${str(o.currency)} ${str(v.unitText).toLowerCase()}`.trim() : undefined;
}

const meta = (html: string, prop: string) => {
  const m = html.match(new RegExp(`<meta[^>]+(?:property|name)=["']${prop}["'][^>]*>`, "i"))?.[0];
  return m ? decodeEntities(m.match(/content=["']([^"']*)["']/i)?.[1] ?? "") : "";
};

/** A fetched page to a job, or null when there's nothing worth reading. */
export function readPage(html: string, url: string): SourcedJob | null {
  for (const m of html.matchAll(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    let data: unknown;
    try {
      data = JSON.parse(m[1].trim());
    } catch {
      continue;
    }
    const p = postings(data)[0];
    if (!p) continue;
    const org = p.hiringOrganization as Ld | string | undefined;
    return {
      source: "paste",
      externalId: `url:${url}`,
      url,
      title: toText(str(p.title)),
      company: typeof org === "string" ? org : toText(str(org?.name)),
      location: placeOf(p.jobLocation) || (str(p.jobLocationType) === "TELECOMMUTE" ? "Remote" : ""),
      text: toText(str(p.description)),
      postedAt: iso(str(p.datePosted)),
      remote: str(p.jobLocationType) === "TELECOMMUTE",
      ...(iso(str(p.validThrough)) ? { validThrough: iso(str(p.validThrough)) } : {}),
      ...(salaryOf(p.baseSalary) ? { salaryText: salaryOf(p.baseSalary) } : {}),
    };
  }
  const title = meta(html, "og:title") || toText(html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? "");
  const main = html.match(/<(main|article)[^>]*>([\s\S]*?)<\/\1>/i)?.[2] ?? html.match(/<body[^>]*>([\s\S]*)<\/body>/i)?.[1] ?? "";
  const text = toText(main.replace(/<(nav|header|footer|aside|form)[\s\S]*?<\/\1>/gi, " "));
  const body = text.length >= 200 ? text : meta(html, "og:description");
  if (!title || body.length < 80) return null;
  return { source: "paste", externalId: `url:${url}`, url, title, company: meta(html, "og:site_name"), location: "", text: body };
}

// ---------- fetching the one URL ----------

const PRIVATE_V4 = [/^0\./, /^10\./, /^127\./, /^169\.254\./, /^172\.(1[6-9]|2\d|3[01])\./, /^192\.168\./, /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./, /^22[4-9]\./, /^2[3-5]\d\./];
export const isPrivateAddress = (ip: string) => {
  const v4 = ip.replace(/^::ffff:/i, "");
  if (/^\d+\.\d+\.\d+\.\d+$/.test(v4)) return PRIVATE_V4.some((re) => re.test(v4));
  const v6 = ip.toLowerCase();
  return v6 === "::" || v6 === "::1" || /^f[cd]/.test(v6) || /^fe[89ab]/.test(v6);
};

export type Lookup = (host: string) => Promise<string[]>;
export const dnsLookup: Lookup = async (host) => (await (await import("node:dns/promises")).lookup(host, { all: true })).map((a) => a.address);

const MAX_BYTES = 1_000_000;
const BLOCKED = "This site doesn't let us read it. Paste the text instead.";
const CLOSED = "Anunțul pare închis: pagina lui nu mai există sau te trimite la lista de joburi.";

/** Fetches the one page the person gave. Only public http(s) hosts; redirects are checked one by one. */
export async function fetchPage(raw: string, ctx: Ctx, lookup: Lookup = dnsLookup): Promise<PasteResult> {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return { state: "blocked", reason: "That isn't a link. Paste the text instead." };
  }
  try {
    for (let hop = 0; hop < 4; hop++) {
      if (!/^https?:$/.test(url.protocol) || url.username || url.password) return { state: "blocked", reason: BLOCKED };
      const addrs = await lookup(url.hostname.replace(/^\[|\]$/g, ""));
      if (!addrs.length || addrs.some(isPrivateAddress)) return { state: "blocked", reason: BLOCKED };
      const res = await ctx.fetch(url, {
        redirect: "manual",
        signal: AbortSignal.timeout(5_000),
        headers: { "user-agent": "Mozilla/5.0 (compatible; HireMeCoach; one page the user pasted)", accept: "text/html" },
        cache: "no-store",
      });
      // D2: a page that is gone, or now sends you to the job list, is a closed ad.
      if (classifyHead(res.status, res.headers.get("location"), url.toString()) === "closed") return { state: "blocked", reason: CLOSED };
      if (res.status >= 300 && res.status < 400 && res.headers.get("location")) {
        url = new URL(res.headers.get("location")!, url);
        continue;
      }
      if (!res.ok || !(res.headers.get("content-type") ?? "text/html").includes("html")) return { state: "blocked", reason: BLOCKED };
      const html = await readCapped(res);
      const job = readPage(html, url.toString());
      return job ? { state: "ok", job } : { state: "blocked", reason: BLOCKED };
    }
  } catch {
    return { state: "blocked", reason: BLOCKED };
  }
  return { state: "blocked", reason: BLOCKED };
}

async function readCapped(res: Response): Promise<string> {
  if (!res.body) return (await res.text()).slice(0, MAX_BYTES);
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (size < MAX_BYTES) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    size += value.byteLength;
  }
  await reader.cancel().catch(() => {});
  return new TextDecoder().decode(Buffer.concat(chunks).subarray(0, MAX_BYTES));
}
