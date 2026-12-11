import { z } from "zod";

/**
 * What the tailor page may send back to the server: the CV and letter it
 * edited. Checked by the server actions; a separate module so tests can run
 * every drafted CV through it (r4 E6: a "9,5 ani" CV was refused as not an
 * integer, and "Lock it in" looked like it did nothing).
 */
export const Text = z.string().trim().min(1).max(600);
const BulletS = z.object({ text: Text, reqIds: z.array(z.string().max(200)).max(40), hasFact: z.boolean(), alternatives: z.array(Text).max(20), altReqIds: z.array(z.array(z.string().max(200)).max(40)).max(10).optional(), state: z.enum(["proposed", "confirmed"]), bold: z.boolean().optional(), italic: z.boolean().optional() });
const Lines = z.array(z.string().max(300)).max(60);
const Ids = z.array(z.string().max(200)).max(40);
const Mode = z.enum(["full", "line", "hidden"]);
const ExpS = z.object({
  expId: z.string().max(40),
  title: z.string().max(200),
  org: z.string().max(200),
  kind: z.string().max(20),
  period: z.string().max(60),
  relevance: z.number(),
  group: z.string().max(40).nullable(),
  onField: z.boolean(),
  mode: Mode,
  collapsed: z.boolean(),
  bullets: z.array(BulletS).max(20),
  lineBullet: BulletS.nullable(),
});
const PoolS = z.object({ kind: z.enum(["bullet", "fact"]), expId: z.string().max(40), text: Text, reqIds: Ids, hasFact: z.boolean() });
export const CvS = z.object({
  lang: z.enum(["ro", "en"]),
  sourceLang: z.enum(["ro", "en"]).nullable().optional(),
  headline: z.string().max(300),
  headlines: Lines,
  summary: z.string().max(1500),
  summaries: z.array(z.string().max(1500)).max(5),
  // Half years: "9,5 ani" (A5).
  years: z.number().min(0).max(80).multipleOf(0.5),
  domain: z.string().max(120),
  jobGroup: z.string().max(4).nullable(),
  experiences: z.array(ExpS).max(40),
  lineGroups: z.array(z.object({ group: z.string().max(40), label: z.string().max(120) })).max(20),
  education: z.array(z.object({ title: z.string().max(200), org: z.string().max(200), period: z.string().max(60) })).max(20),
  skills: Lines,
  skillPool: z.array(z.string().max(300)).max(200),
  languages: Lines,
  certificates: Lines,
  recognitions: Lines,
  kitchens: z.array(z.object({ org: z.string().max(200), awards: z.array(z.string().max(120)).max(10) })).max(20).optional(),
  coverage: z.array(z.object({ reqId: z.string().max(200), label: z.string().max(200), coveredBy: z.string().max(80).nullable() })).max(40),
  proposals: z.array(z.object({ reqId: z.string().max(200), expId: z.string().max(40), text: Text, reqIds: Ids, hasFact: z.boolean() })).max(40),
  pool: z.array(PoolS).max(200),
  notes: z.array(z.string().max(300)).max(10),
  suggestions: z
    .array(
      z.object({
        reqId: z.string().max(200),
        items: z.array(z.object({ expId: z.string().max(40), source: z.string().max(1500), text: z.object({ exact: z.string().max(1600), avantajos: z.string().max(1600), indraznet: z.string().max(1600) }), onPage: z.boolean() })).max(2),
        noNumber: z.boolean(),
      }),
    )
    .max(40)
    .optional(),
  contact: z.object({ city: z.string().max(120), phone: z.string().max(60), email: z.string().max(200) }).optional(),
});
const ParagraphS = z.object({ id: z.enum(["opener", "proof", "gap", "close"]), text: z.string().max(1500), alternatives: z.array(z.string().max(1500)).max(5), variant: z.number().int().min(0).max(10), state: z.enum(["proposed", "confirmed"]) });
export const LetterS = z.object({
  lang: z.enum(["ro", "en"]),
  salutation: z.string().max(200),
  paragraphs: z.array(ParagraphS).max(6),
  tone: z.enum(["direct", "cald", "cifre"]).optional(),
  tones: z.object({ direct: z.array(ParagraphS).max(6).optional(), cald: z.array(ParagraphS).max(6).optional(), cifre: z.array(ParagraphS).max(6).optional() }).optional(),
  signoff: z.string().max(80),
  name: z.string().max(120),
  words: z.number().int().min(0).max(2000),
});

