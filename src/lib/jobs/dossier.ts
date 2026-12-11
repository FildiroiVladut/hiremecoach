import type { PipelineStatus } from "@/lib/db/schema";
import { DAY, followUpOf, todayOf, type Tracked } from "./followup";
import { COLUMNS, since, type HistoryLine } from "./pipeline";

/**
 * /pipeline as a list and a dossier (r4 F7), pure and client-safe: which rows a
 * filter shows and in what order, how long a card sits in its stage, the
 * dossier's history and the next step it proposes. Nothing here moves a card.
 */

export interface DossierCard extends Tracked {
  title: string;
  company: string;
  lastActivityAt: string | null;
  channel: string | null;
  sentVersion: number | null;
  latestVersion: number | null;
  letterTone: string | null;
  source: string;
}

export const FILTERS = [
  { id: "toate", label: "Toate" },
  { id: "azi", label: "Azi" },
  { id: "asteapta", label: "Așteaptă răspuns" },
] as const;
export type Filter = (typeof FILTERS)[number]["id"];

export const stageLabel = (s: PipelineStatus) => COLUMNS.find((c) => c.id === s)?.label ?? s;

/** Whole days in the current stage: "2z". */
export function daysInStage(c: Pick<Tracked, "status" | "history">, now: Date): number {
  const at = since(c);
  return at ? Math.max(0, Math.floor((now.getTime() - new Date(at).getTime()) / DAY)) : 0;
}

/** The rows a filter shows: what needs something today first, then the last thing that happened. */
export function rowsOf<T extends DossierCard>(cards: T[], now: Date, filter: Filter, query = ""): T[] {
  const today = todayOf(cards, now);
  const needs = new Set([...today.followUps, ...today.ghosts, ...today.interviews, ...today.unsent]);
  const q = query.trim().toLowerCase();
  const last = (c: T) => new Date(c.lastActivityAt ?? c.history.at(-1)?.at ?? 0).getTime();
  return cards
    .filter((c) => (filter === "azi" ? needs.has(c.id) : filter === "asteapta" ? c.status === "applied" : true))
    .filter((c) => !q || `${c.title} ${c.company}`.toLowerCase().includes(q))
    .sort((a, b) => Number(needs.has(b.id)) - Number(needs.has(a.id)) || last(b) - last(a));
}

export function countsOf(cards: DossierCard[], now: Date): Record<Filter, number> {
  return { toate: cards.length, azi: rowsOf(cards, now, "azi").length, asteapta: rowsOf(cards, now, "asteapta").length };
}

export interface Event {
  at: string;
  what: string;
  detail: string;
  /** Filled square: the newest thing that happened. */
  latest?: boolean;
}

const CHANNEL: Record<string, string> = { gmail: "din Gmail", "email-manual": "pe email", site: "pe site-ul anunțului", other: "altfel" };
const TONE: Record<string, string> = { direct: "Direct", cald: "Cald", cifre: "Cu cifre" };

/** The dossier's "Istoric": every move from the history, said in words, newest first. */
export function timelineOf(c: DossierCard): Event[] {
  const out: Event[] = c.history.map((h: HistoryLine, i) => {
    switch (h.status) {
      case "saved":
        return { at: h.at, what: i === 0 ? `Salvat din ${c.source}` : "Înapoi la Salvat", detail: "" };
      case "tailored":
        return { at: h.at, what: "CV adaptat", detail: c.latestVersion ? `Versiunea ${c.latestVersion}${c.letterTone ? ` · scrisoare „${TONE[c.letterTone] ?? c.letterTone}”` : ""}` : "" };
      case "applied":
        return { at: h.at, what: "Aplicare trimisă", detail: [c.sentVersion ? `CV v${c.sentVersion}` : "", c.channel ? CHANNEL[c.channel] ?? "" : ""].filter(Boolean).join(" · ") };
      case "replied":
        return { at: h.at, what: "Au răspuns", detail: "" };
      case "interview":
        return { at: h.at, what: "Interviu programat", detail: "" };
      case "offer":
        return { at: h.at, what: "Ofertă primită", detail: "" };
      case "closed":
        return { at: h.at, what: c.outcome === "ghosted" ? "Închis · fără răspuns" : "Închis", detail: "" };
      default:
        return { at: h.at, what: stageLabel(h.status), detail: "" };
    }
  });
  // Follow-ups have a count, not dates: one line after the application, dated by the last activity.
  if (c.followUps > 0 && c.lastActivityAt) out.push({ at: c.lastActivityAt, what: c.followUps > 1 ? `${c.followUps} follow-up-uri trimise` : "Follow-up trimis", detail: "Trimis de tine" });
  const sorted = out.sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime());
  return sorted.map((e, i) => (i === 0 ? { ...e, latest: true } : e));
}

export type NextAction = "tailor" | "followup" | "ghost" | "interview" | "ics" | "offer" | "none";
export interface NextStep {
  title: string;
  detail: string;
  actions: NextAction[];
}

/** "Pasul următor": what this card is waiting for, and the buttons that do it. */
export function nextStepOf(c: DossierCard, now: Date): NextStep {
  const f = followUpOf(c, now);
  switch (c.status) {
    case "saved":
      return { title: "Adaptează CV-ul", detail: "Un CV și o scrisoare pentru jobul ăsta, din profilul tău.", actions: ["tailor"] };
    case "tailored":
      return { title: "Trimite aplicarea", detail: c.latestVersion ? `CV-ul e gata (versiunea ${c.latestVersion}).` : "CV-ul e gata.", actions: ["tailor"] };
    case "applied":
      if (f.askGhost) return { title: "Niciun răspuns", detail: `Au trecut ${f.days} zile. Îl marchezi „fără răspuns”?`, actions: ["ghost"] };
      if (f.due > 0) return { title: `Follow-up ${f.due} de trimis`, detail: `Ai aplicat acum ${f.days} zile.`, actions: ["followup"] };
      return { title: "Aștepți răspuns", detail: f.nextAt ? `Îți amintim de follow-up pe ${new Date(f.nextAt).toLocaleDateString("ro-RO", { day: "numeric", month: "long", timeZone: "Europe/Bucharest" })}.` : `Ai aplicat acum ${f.days} zile.`, actions: ["none"] };
    case "replied":
      return { title: "Au răspuns", detail: "Dacă te-au chemat la interviu, pune data: îți dăm și fișierul de calendar.", actions: ["interview"] };
    case "interview":
      return { title: c.interviewAt ? "Interviu" : "Interviu, fără dată", detail: c.interviewAt ? "" : "Pune data ca să-l ai în calendar.", actions: c.interviewAt ? ["ics", "offer"] : ["interview"] };
    case "offer":
      return { title: "Ai o ofertă", detail: "Felicitări. Răspunde-le când ești gata.", actions: ["none"] };
    default:
      return { title: "Închis", detail: c.outcome === "ghosted" ? "Fără răspuns." : "", actions: ["none"] };
  }
}
