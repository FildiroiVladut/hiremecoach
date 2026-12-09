"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { APPLICATION_STAGES } from "@/lib/db/schema";
import {
  addCustomSource,
  addManualPosting,
  hideMatch,
  markApplied,
  moveApplication,
  prepareDocuments,
  runSearch,
  saveEditedDocument,
  saveThresholds,
  setSourceStatus,
  type IngestStats,
} from "@/lib/jobs/store";
import { thresholdErrors } from "@/lib/jobs/thresholds";
import { getUserId } from "@/lib/session";

export type FormState = { error?: string; ok?: string } | undefined;

async function requireUser() {
  const id = await getUserId();
  if (!id) throw new Error("Fă întâi quizul.");
  return id;
}

const message = (e: unknown) => (e instanceof Error ? e.message : "Ceva nu a mers. Încearcă din nou.");

const summary = (s: IngestStats) =>
  s.added === 0 && s.seen === 0 && s.filtered === 0
    ? "Nu am găsit joburi noi pentru direcțiile tale."
    : `${s.added} joburi noi (${s.alerts} alerte)${s.filtered ? `, ${s.filtered} oprite de filtrele tale` : ""}${s.seen ? `, ${s.seen} deja văzute` : ""}.`;

export async function searchNow(): Promise<FormState> {
  try {
    const stats = await runSearch(await requireUser());
    refresh();
    return { ok: summary(stats) + (stats.errors.length ? ` Probleme: ${stats.errors.join("; ")}` : "") };
  } catch (e) {
    return { error: message(e) };
  }
}

const Manual = z.object({
  title: z.string().trim().min(2, "Scrie titlul jobului."),
  company: z.string().trim().min(1, "Scrie compania."),
  location: z.string().trim().default(""),
  remote: z.boolean(),
  salary: z.string().trim().default(""),
  url: z.string().trim().url("Linkul nu e valid.").or(z.literal("")),
  description: z.string().trim().min(40, "Lipește textul întreg al anunțului (cel puțin câteva rânduri)."),
  sourceId: z.coerce.number().int().positive().nullable(),
});

export async function addPosting(_: FormState, form: FormData): Promise<FormState> {
  const parsed = Manual.safeParse({
    title: form.get("title"),
    company: form.get("company"),
    location: form.get("location") ?? "",
    remote: form.get("remote") === "on",
    salary: form.get("salary") ?? "",
    url: form.get("url") ?? "",
    description: form.get("description"),
    sourceId: form.get("sourceId") || null,
  });
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const p = parsed.data;
  try {
    const stats = await addManualPosting(await requireUser(), {
      ...p,
      location: p.location || (p.remote ? "Remote" : ""),
      salary: p.salary || null,
      url: p.url || null,
    });
    refresh();
    if (stats.seen) return { error: "Ai deja jobul ăsta (aceeași companie și același titlu în ultimele 30 de zile)." };
    if (stats.filtered) return { error: "Jobul încalcă una dintre limitele tale (locație, mod de lucru, salariu sau ce nu accepți), așa că nu intră în listă." };
    return { ok: stats.alerts ? "Adăugat ca alertă, cu CV-ul și scrisoarea gata." : "Adăugat și notat." };
  } catch (e) {
    return { error: message(e) };
  }
}

const Id = z.number().int().positive();

export async function hideJob(matchId: number) {
  await hideMatch(await requireUser(), Id.parse(matchId));
  refresh();
}

export async function prepareJob(matchId: number) {
  await prepareDocuments(await requireUser(), Id.parse(matchId));
  refresh();
}

export async function applyJob(matchId: number) {
  await markApplied(await requireUser(), Id.parse(matchId));
  refresh();
}

export async function editLetter(matchId: number, letter: string) {
  await saveEditedDocument(await requireUser(), Id.parse(matchId), z.string().trim().min(20).max(4000).parse(letter));
  refresh();
}

export async function moveStage(applicationId: number, stage: string) {
  await moveApplication(await requireUser(), Id.parse(applicationId), z.enum(APPLICATION_STAGES).parse(stage));
  refresh();
}

export async function changeSource(id: number, status: "acceptat" | "respins") {
  await setSourceStatus(await requireUser(), Id.parse(id), z.enum(["acceptat", "respins"]).parse(status));
  refresh();
}

export async function addSource(_: FormState, form: FormData): Promise<FormState> {
  const parsed = z
    .object({ name: z.string().trim().min(2, "Scrie numele site-ului."), url: z.string().trim().url("Linkul nu e valid.") })
    .safeParse({ name: form.get("name"), url: form.get("url") });
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  await addCustomSource(await requireUser(), parsed.data.name, parsed.data.url);
  refresh();
  return { ok: "Sursă adăugată." };
}

export async function updateThresholds(_: FormState, form: FormData): Promise<FormState> {
  const t = { alert: Number(form.get("alert")), auto: Number(form.get("auto")), dailyLimit: Number(form.get("dailyLimit")) };
  const errors = thresholdErrors(t);
  if (errors.length) return { error: errors[0] };
  await saveThresholds(await requireUser(), t);
  refresh();
  return { ok: "Pragurile sunt salvate. Se aplică joburilor noi." };
}
