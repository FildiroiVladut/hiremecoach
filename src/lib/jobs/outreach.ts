import { z } from "zod";
import HOSPITALITY_EMPLOYERS from "@/data/packs/employers/hospitality.json";
import { FACT_PRIORITY, type Fact } from "@/lib/cv/facts";
import type { Availability } from "@/lib/quiz/about";
import { factPhrase } from "@/lib/tailor/factPhrase";
import type { Lang } from "@/lib/tailor/lang";
import GENERIC_EN from "@/lib/tailor/templates/outreach.generic.en.json";
import GENERIC_RO from "@/lib/tailor/templates/outreach.generic.ro.json";
import HOSPITALITY_EN from "@/lib/tailor/templates/outreach.hospitality.en.json";
import HOSPITALITY_RO from "@/lib/tailor/templates/outreach.hospitality.ro.json";

/**
 * D6: the hidden market. Employers who hire often for the person's role,
 * curated by hand per pack (public company sites only), and a message to
 * them, filled only with facts retold in the message's language (A4): the
 * role, the years (A5), one or two numbers, when they can start. Nothing is
 * sent from here.
 */

const EmployerSchema = z.object({
  name: z.string().min(1),
  type: z.string().min(1),
  city: z.string().min(1),
  /** The company's public site; empty only on a placeholder. */
  url: z.union([z.string().url(), z.literal("")]),
  why: z.string().min(1),
  /** When Vladimir last checked the site (ISO day); null on a placeholder. */
  checkedAt: z.string().nullable(),
  placeholder: z.boolean().optional(),
});
const TableSchema = z.object({ pack: z.string(), types: z.record(z.string(), z.string()), employers: z.array(EmployerSchema) });
export type Employer = z.infer<typeof EmployerSchema> & { typeLabel: string };

const TABLES = [HOSPITALITY_EMPLOYERS].map((t) => TableSchema.parse(t));

/** The employers of the person's packs; a real entry always needs a site. */
export function employersFor(packIds: readonly string[]): Employer[] {
  return TABLES.filter((t) => packIds.includes(t.pack)).flatMap((t) =>
    t.employers.filter((e) => e.placeholder || e.url).map((e) => ({ ...e, typeLabel: t.types[e.type] ?? e.type })),
  );
}

/** Shown open when the main deck has fewer jobs than this. */
export const THIN_DECK = 5;

const TemplateSchema = z.object({ subject: z.string(), body: z.array(z.string()), numbers: z.string() });
type Template = z.infer<typeof TemplateSchema>;
const TEMPLATES: Record<string, Record<Lang, Template>> = {
  hospitality: { ro: TemplateSchema.parse(HOSPITALITY_RO), en: TemplateSchema.parse(HOSPITALITY_EN) },
  generic: { ro: TemplateSchema.parse(GENERIC_RO), en: TemplateSchema.parse(GENERIC_EN) },
};

const START: Record<Availability, Record<Lang, string>> = {
  acum: { ro: "imediat", en: "right away" },
  "1-luna": { ro: "în cel mult o lună", en: "within a month" },
  "3-luni": { ro: "în cel mult trei luni", en: "within three months" },
};

export interface OutreachInput {
  pack: string;
  /** The role as each language names it ("bucătar șef" / "head chef"). */
  role: Record<Lang, string>;
  /** "8,5 ani" / "8.5 years" (A5). */
  years: Record<Lang, string>;
  facts: readonly Fact[];
  availability: Availability;
}

export interface Message {
  subject: string;
  /** With "{company}" left in: filled per employer by `forCompany`. */
  body: string;
}

/** Up to two numbers, of different kinds, the strongest first; only those that can be said in `lang`. */
export function factsLine(facts: readonly Fact[], lang: Lang): string[] {
  const out: string[] = [];
  const kinds = new Set<string>();
  for (const f of [...facts].sort((a, b) => FACT_PRIORITY.indexOf(a.kind) - FACT_PRIORITY.indexOf(b.kind) || b.value - a.value)) {
    if (out.length === 2 || kinds.has(f.kind)) continue;
    const p = factPhrase(f, lang);
    if (!p) continue;
    out.push(p);
    kinds.add(f.kind);
  }
  return out;
}

/** The message in one language, {company} still open. A line with nothing to say is left out, never half-filled. */
export function outreachMessage(input: OutreachInput, lang: Lang): Message {
  const t = (TEMPLATES[input.pack] ?? TEMPLATES.generic)[lang];
  const numbers = factsLine(input.facts, lang);
  const fill = (s: string) =>
    s
      .replaceAll("{a}", /^[aeiou]/i.test(input.role.en) ? "an" : "a")
      .replaceAll("{role}", input.role[lang])
      .replaceAll("{years}", input.years[lang])
      .replaceAll("{availability}", START[input.availability][lang])
      .replaceAll("{numbers}", numbers.length ? t.numbers.replace("{facts}", numbers.join(lang === "ro" ? " și " : " and ")) : "");
  const body = t.body
    .map(fill)
    .filter((l, i) => !(l === "" && t.body[i] === "{numbers}"))
    .join("\n");
  // The role opens the subject: "Candidatură spontană: bucătar șef" → capital first letter.
  const subject = fill(t.subject).replace(/: (\p{L})/u, (_, c: string) => `: ${c.toUpperCase()}`);
  return { subject, body };
}

/** The message for one employer. */
export const forCompany = (m: Message, company: string): Message => ({ subject: m.subject, body: m.body.replaceAll("{company}", company) });
