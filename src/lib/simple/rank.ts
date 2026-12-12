import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { z } from "zod";
import type { SimpleProfile } from "./profile";

/**
 * One AI call reads the best jobs (after the hard filters) against the profile
 * and says, for each, how well it fits and why. The caller stores the answer
 * per profile version, so a job is read once, not on every visit.
 */

const MODEL = "claude-haiku-5-5";
/** Jobs read in one call. */
export const RANK_BATCH = 20;
const AD_CHARS = 1800;

const RankingSchema = z.object({
  jobs: z.array(
    z.object({
      id: z.number().int().describe("Id-ul jobului, exact ca în listă"),
      score: z.number().int().describe("0–100: cât de bine se potrivește omului; 80+ doar dacă are aproape tot ce cere anunțul"),
      why: z.array(z.string()).describe("1–2 motive scurte și concrete, din CV-ul lui (ex. „4 ani de React la Shopfront”)"),
      missing: z.array(z.string()).describe("0–3 cerințe importante din anunț pe care nu le are; gol dacă nu lipsește nimic"),
    }),
  ),
});

const SYSTEM = `Compari joburi cu profilul unui om, pentru HireMeCoach. Ești onest: un job bun primește scor mare, unul slab scor mic, fără menajamente.

Cum notezi (0–100):
- Rolul: e meseria lui sau pasul firesc următor? Un rol din altă meserie rămâne sub 40.
- Cerințele: câte din ce cere anunțul are dovedit în CV. Cerințele obligatorii lipsă scad mult.
- Nivelul: anii și seniority cerute față de ale lui.
Motivele și ce lipsește le scrii în română, scurt, fără să inventezi ceva ce nu e în CV sau în anunț.`;

export interface RankInput {
  id: number;
  title: string;
  company: string;
  location: string;
  text: string;
}

export interface Ranked {
  id: number;
  score: number;
  why: string[];
  missing: string[];
}

function describeProfile(p: SimpleProfile): string {
  const x = p.person;
  return [
    `Rol: ${x.headline} · nivel ${x.seniority} · ${x.yearsExperience} ani`,
    `Skilluri: ${x.skills.join(", ") || "—"}`,
    `Limbi: ${x.languages.map((l) => `${l.code} ${l.level}`).join(", ") || "—"}`,
    `Caută: ${p.search.titles.join(", ")}`,
    "Experiențe:",
    ...x.experiences.map((e) => `- ${e.title}${e.company ? ` @ ${e.company}` : ""} (${e.period}): ${e.summary}`),
  ].join("\n");
}

const clamp = (n: number) => Math.max(0, Math.min(100, Math.round(n)));
const short = (list: string[], n: number) => list.map((s) => s.trim().slice(0, 160)).filter(Boolean).slice(0, n);

/** The AI's reading of up to RANK_BATCH jobs. Jobs it skips or names wrongly are left out; the caller keeps its own score for them. */
export async function rankJobs(profile: SimpleProfile, jobs: readonly RankInput[]): Promise<Ranked[]> {
  const batch = jobs.slice(0, RANK_BATCH);
  if (!batch.length) return [];
  const list = batch
    .map((j) => `### Job ${j.id}\n${j.title} · ${j.company || "firmă nespecificată"} · ${j.location || "—"}\n${j.text.replace(/\s+/g, " ").slice(0, AD_CHARS)}`)
    .join("\n\n");
  const client = new Anthropic();
  const response = await client.beta.messages.parse({
    model: MODEL,
    max_tokens: 8000,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    output_config: { format: betaZodOutputFormat(RankingSchema) },
    system: [{ type: "text", text: SYSTEM, cache_control: { type: "ephemeral" } }],
    messages: [{ role: "user", content: `## Profilul\n${describeProfile(profile)}\n\n## Joburi\n${list}\n\nNotează fiecare job din listă.` }],
  });
  if (!response.parsed_output) return [];
  const ids = new Set(batch.map((j) => j.id));
  const seen = new Set<number>();
  return response.parsed_output.jobs
    .filter((r) => ids.has(r.id) && !seen.has(r.id) && !!seen.add(r.id))
    .map((r) => ({ id: r.id, score: clamp(r.score), why: short(r.why, 2), missing: short(r.missing, 3) }));
}
