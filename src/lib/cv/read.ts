import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { z } from "zod";
import { EXPERIENCE_KINDS } from "@/lib/quiz/schema";
import { checkImport, parseCvText, type CvImport } from "./parse";

/** PDF, Word or plain text → the CV's text. */
export async function cvFileText(file: File): Promise<string> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (file.type === "application/pdf" || /\.pdf$/i.test(file.name)) {
    const { extractText, getDocumentProxy } = await import("unpdf");
    const pdf = await getDocumentProxy(bytes);
    const { text } = await extractText(pdf, { mergePages: true });
    return text;
  }
  if (/\.docx$/i.test(file.name)) {
    const mammoth = await import("mammoth");
    const { value } = await mammoth.extractRawText({ buffer: Buffer.from(bytes) });
    return value;
  }
  return new TextDecoder().decode(bytes);
}

const ImportSchema = z.object({
  experiences: z.array(
    z.object({
      kind: z.enum(EXPERIENCE_KINDS),
      role: z.string(),
      organization: z.string(),
      startYear: z.number().int().nullable(),
      endYear: z.number().int().nullable(),
      ongoing: z.boolean(),
      description: z.string(),
      result: z.string(),
    }),
  ),
  skills: z.array(z.object({ name: z.string(), years: z.number().nullable() })),
  languages: z.string(),
});

const SYSTEM = `Primești un CV și completezi câmpurile unui quiz de carieră. Copiezi, nu inventezi.

- O intrare pe fiecare job, freelance, proiect, voluntariat sau curs/studii. kind: job, freelance, proiect, voluntariat, curs sau altceva.
- role: titlul exact din CV. organization: firma sau instituția, gol dacă lipsește.
- startYear/endYear: anii din CV; null dacă nu apar. ongoing = true dacă scrie „prezent” sau echivalent.
- description: ce a făcut, din CV, în 1–4 propoziții scurte, în limba CV-ului.
- result: cel mai bun rezultat cu cifre, exact cum apare în CV. Gol dacă nu există cifre. Nu calcula și nu rotunji.
- skills: skillurile din CV, nume scurte; years doar dacă reiese clar din perioade, altfel null.
- languages: limbile și nivelurile, într-un rând.`;

class ImportError extends Error {}

async function readWithClaude(input: { pdfBase64?: string; text: string }): Promise<CvImport> {
  const client = new Anthropic();
  const content: Anthropic.Beta.BetaContentBlockParam[] = input.pdfBase64
    ? [
        { type: "document", source: { type: "base64", media_type: "application/pdf", data: input.pdfBase64 }, title: "CV" },
        { type: "text", text: "Completează câmpurile din CV-ul atașat." },
      ]
    : [{ type: "text", text: `Completează câmpurile din acest CV:\n\n${input.text}` }];
  try {
    const response = await client.beta.messages.parse({
      model: "claude-opus-5-5",
      max_tokens: 16000,
      output_config: { effort: "low", format: betaZodOutputFormat(ImportSchema) },
      system: [{ type: "text", text: SYSTEM, cache_control: { type: "ephemeral" } }],
      messages: [{ role: "user", content }],
    });
    const out = response.parsed_output;
    if (response.stop_reason === "refusal" || !out) throw new ImportError("Nu am putut citi CV-ul. Încearcă din nou.");
    return {
      experiences: out.experiences.map((e) => ({
        ...e,
        startYear: e.startYear ? String(e.startYear) : "",
        endYear: e.endYear && !e.ongoing ? String(e.endYear) : "",
      })),
      skills: out.skills.slice(0, 25).map((s) => ({ name: s.name, years: s.years == null ? "" : String(s.years) })),
      languages: out.languages,
      text: input.text,
      notes: [],
      by: "claude",
    };
  } catch (error) {
    if (error instanceof ImportError) throw error;
    if (error instanceof Anthropic.APIError) throw new ImportError(`Serviciul AI a răspuns cu o eroare (${error.status}). Încearcă din nou.`);
    throw error;
  }
}

export { ImportError };

/** Reads a CV with Claude when there is a key, with the rules otherwise; the result is checked either way. */
export async function readCv(input: { pdfBase64?: string; text: string }, useClaude: boolean): Promise<CvImport> {
  const data = useClaude ? await readWithClaude(input) : parseCvText(input.text);
  return checkImport(data, input.text);
}
