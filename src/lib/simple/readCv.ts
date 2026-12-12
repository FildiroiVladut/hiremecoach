import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { CvReadingSchema, normalizeProfile, type SimpleProfile } from "./profile";

/**
 * One AI call turns a CV (PDF, Word or text) into the simple profile: who the
 * person is and a first guess at what they search for. It replaces the
 * rule-based reader for this flow, and works for any trade.
 */

const MODEL = "claude-sonnet-5-5";
export const CV_MAX_BYTES = 5 * 1024 * 1024;
const TEXT_MAX = 60_000;

const SYSTEM = `Citești CV-uri pentru HireMeCoach, o aplicație care caută joburi potrivite.

Reguli:
- Scoate doar ce scrie în CV. Nu inventa experiențe, cifre, skilluri sau limbi.
- Skillurile sunt concrete și scurte, cum le-ar căuta un recrutor (ex. „React”, „Negociere B2B”, „HACCP”, „Excel avansat”). Fără trăsături vagi („comunicativ”, „harnic”).
- Seniority după anii reali și responsabilități: sub 1 an „intern”, 1–3 ani „junior”, 3–6 „mid”, peste 6 „senior”; „lead” doar dacă a condus oameni. Un titlu cu „manager” nu înseamnă automat „lead”.
- Titlurile de căutare sunt posturi reale de pe job boarduri: rolul lui actual și pasul firesc următor. Nu pune roluri pentru care nu are experiență.
- Limbile: dacă CV-ul nu dă un nivel, estimează prudent (limba CV-ului: cel puțin B2).
- Scrie textele (headline, rezumate) în română.`;

export class CvReadError extends Error {}

export type CvFile = { name: string; mime: string; bytes: Buffer };

/** Real reading needs credentials; without them the start page offers the example profile. */
export const hasAiKey = () => Boolean(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN);

const kindOf = (f: CvFile): "pdf" | "docx" | "text" | null => {
  const name = f.name.toLowerCase();
  if (f.mime === "application/pdf" || name.endsWith(".pdf")) return "pdf";
  if (name.endsWith(".docx")) return "docx";
  if (f.mime.startsWith("text/") || name.endsWith(".txt") || name.endsWith(".md")) return "text";
  return null;
};

async function contentOf(f: CvFile): Promise<Anthropic.Beta.BetaContentBlockParam[]> {
  const kind = kindOf(f);
  if (!kind) throw new CvReadError("Încarcă CV-ul ca PDF, Word (.docx) sau text.");
  if (kind === "pdf") {
    return [{ type: "document", source: { type: "base64", media_type: "application/pdf", data: f.bytes.toString("base64") }, title: f.name.slice(0, 200) }];
  }
  let text: string;
  if (kind === "docx") {
    const mammoth = await import("mammoth");
    text = (await mammoth.extractRawText({ buffer: f.bytes })).value;
  } else {
    text = f.bytes.toString("utf8");
  }
  text = text.trim();
  if (text.length < 80) throw new CvReadError("Nu am găsit text în fișier. Dacă e o poză scanată, încarcă-l ca PDF.");
  return [{ type: "text", text: `CV:\n\n${text.slice(0, TEXT_MAX)}` }];
}

export async function readCv(f: CvFile): Promise<SimpleProfile> {
  if (f.bytes.length > CV_MAX_BYTES) throw new CvReadError("Fișierul e prea mare (maxim 5 MB).");
  const content = await contentOf(f);
  content.push({ type: "text", text: "Citește CV-ul de mai sus și completează profilul." });
  const client = new Anthropic();
  try {
    const response = await client.beta.messages.parse({
      model: MODEL,
      max_tokens: 8000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      output_config: { format: betaZodOutputFormat(CvReadingSchema) },
      system: [{ type: "text", text: SYSTEM, cache_control: { type: "ephemeral" } }],
      messages: [{ role: "user", content }],
    });
    if (response.stop_reason === "refusal") throw new CvReadError("CV-ul nu a putut fi citit. Încearcă alt fișier.");
    if (response.stop_reason === "max_tokens" || !response.parsed_output) throw new CvReadError("Citirea a ieșit incompletă. Încearcă din nou.");
    return normalizeProfile(response.parsed_output);
  } catch (error) {
    if (error instanceof CvReadError) throw error;
    if (error instanceof Anthropic.AuthenticationError) throw new CvReadError("Cheia Anthropic nu e validă. Verifică ANTHROPIC_API_KEY.");
    if (error instanceof Anthropic.RateLimitError) throw new CvReadError("Prea multe cereri acum. Încearcă din nou peste un minut.");
    if (error instanceof Anthropic.APIError) throw new CvReadError(`Serviciul AI a răspuns cu o eroare (${error.status}). Încearcă din nou.`);
    throw error;
  }
}
