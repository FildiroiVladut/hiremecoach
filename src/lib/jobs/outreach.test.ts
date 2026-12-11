import { describe, expect, it } from "vitest";
import type { Fact } from "@/lib/cv/facts";
import TABLE from "@/data/packs/employers/hospitality.json";
import { employersFor, forCompany, outreachMessage, type OutreachInput } from "./outreach";

const facts: Fact[] = [
  { text: "Led a 15-person brigade at 100+ covers a day", value: 15, unit: "person", kind: "people", from: "e1" },
  { text: "Led a 15-person brigade at 100+ covers a day", value: 100, unit: "covers", kind: "volume", from: "e1" },
  { text: "Ran a 30–40 cover bistro", value: 40, unit: "cover", kind: "volume", from: "e2" },
];
const input: OutreachInput = { pack: "hospitality", role: { ro: "bucătar șef", en: "executive chef" }, years: { ro: "8,5 ani", en: "8.5 years" }, facts, availability: "1-luna" };
/** A run of 3+ English stopwords: a source fragment left inside Romanian text (A4). */
const EN_RUN = /\b(?:the|and|a|at|of|while|to)\b(?:\W+\b(?:\w+)\b){0,1}\W+\b(?:the|and|a|at|of|while|to)\b/i;

describe("D6: the outreach message", () => {
  it("Romanian: facts present, retold, no English run inside", () => {
    const m = forCompany(outreachMessage(input, "ro"), "Grupul Exemplu");
    expect(m.subject).toBe("Candidatură spontană: Bucătar șef");
    expect(m.body).toContain("Sunt bucătar șef cu 8,5 ani în bucătării profesionale.");
    expect(m.body).toContain("o brigadă de 15 oameni și 100+ de porții pe zi");
    expect(m.body).toContain("la Grupul Exemplu");
    expect(m.body).toContain("Pot începe în cel mult o lună");
    expect(m.body).not.toMatch(EN_RUN);
    expect(m.body).not.toMatch(/\b(?:led|brigade|covers)\b/i);
    expect(m.body).not.toContain("{");
  });
  it("English: the same facts in English, the right article", () => {
    const m = forCompany(outreachMessage(input, "en"), "Example Group");
    expect(m.subject).toBe("Open application: Executive chef");
    expect(m.body).toContain("I am an executive chef with 8.5 years");
    expect(m.body).toContain("a brigade of 15 and 100+ covers a day");
    expect(m.body).toContain("within a month");
  });
  it("no numbers → the line is left out, not half-filled", () => {
    const m = outreachMessage({ ...input, facts: [] }, "ro");
    expect(m.body).not.toContain("Câteva cifre");
    expect(m.body).not.toMatch(/\n\n\n/);
  });
  it("a pack without templates uses the generic ones", () => {
    expect(outreachMessage({ ...input, pack: "it", role: { ro: "programator", en: "developer" } }, "ro").body).toContain("Sunt programator cu 8,5 ani de experiență.");
  });
});

describe("D6: employers", () => {
  it("HoReCa has the curated list, all real and checked, typed with the table's own types; other packs none", () => {
    const list = employersFor(["hospitality"]);
    expect(list.length).toBeGreaterThanOrEqual(20);
    expect(list.some((e) => e.placeholder)).toBe(false);
    expect(new Set(list.map((e) => e.name)).size).toBe(list.length);
    expect(list.every((e) => e.why && e.city && Object.keys(TABLE.types).includes(e.type) && e.typeLabel !== e.type)).toBe(true);
    expect(list.every((e) => /^https:\/\//.test(e.url) && /^\d{4}-\d{2}-\d{2}$/.test(e.checkedAt ?? ""))).toBe(true);
    expect(employersFor(["it"])).toEqual([]);
  });
});
