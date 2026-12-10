import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { parseDocument } from "@/lib/cv/rules";
import { readDocx, readPdf, readText } from "@/lib/cv/rules/reader";
import { fold } from "@/lib/cv/rules/text";

/**
 * `npm run cv:accuracy`: reads every CV in test/fixtures/cv (and private/,
 * which git ignores) and compares it with its hand-written *.expected.json:
 * [{ organization, title, start, end }] per entry, end null when ongoing.
 * Targets: periods ≥ 90%, organization and title ≥ 80%. CV_STRICT=1 fails below them.
 */

interface Expected {
  organization: string;
  title: string;
  start: string;
  end: string | null;
}

const ROOT = join(process.cwd(), "test/fixtures/cv");
const NOW = new Date(2026, 11, 10);
const norm = (s: string) => fold(s).replace(/[^\p{L}\d]+/gu, " ").trim();

const files = [ROOT, join(ROOT, "private")]
  .filter(existsSync)
  .flatMap((dir) => readdirSync(dir).map((f) => join(dir, f)))
  .filter((f) => /\.(pdf|txt|docx)$/i.test(f) && existsSync(f.replace(/\.\w+$/, ".expected.json")));

it("CV accuracy", async () => {
  const fields = ["organization", "title", "start", "end"] as const;
  const hits = Object.fromEntries(fields.map((f) => [f, 0])) as Record<(typeof fields)[number], number>;
  let total = 0;
  const rows: string[] = [];
  for (const file of files) {
    const bytes = readFileSync(file);
    const doc = /\.pdf$/i.test(file)
      ? await readPdf(new Uint8Array(bytes))
      : /\.docx$/i.test(file)
        ? await readDocx(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength))
        : readText(bytes.toString("utf8"));
    const cv = parseDocument(doc, {}, NOW);
    const expected = JSON.parse(readFileSync(file.replace(/\.\w+$/, ".expected.json"), "utf8")) as Expected[];
    const fileHits = Object.fromEntries(fields.map((f) => [f, 0])) as typeof hits;
    const used = new Set<number>();
    expected.forEach((want, i) => {
      // Entries are matched by start month and title, each read entry once (split blocks share both), then by order.
      const free = (e: (typeof cv.entries)[number]) => !used.has(cv.entries.indexOf(e));
      const same = (e: (typeof cv.entries)[number]) => free(e) && e.start === want.start && norm(e.title.value) === norm(want.title);
      const got = cv.entries.find((e) => same(e) && norm(e.organization.value) === norm(want.organization)) ?? cv.entries.find(same) ?? cv.entries[i];
      if (got) used.add(cv.entries.indexOf(got));
      if (!got) return;
      if (norm(got.organization.value) === norm(want.organization)) fileHits.organization++;
      if (norm(got.title.value) === norm(want.title)) fileHits.title++;
      if (got.start === want.start) fileHits.start++;
      if ((got.ongoing ? null : got.end) === want.end) fileHits.end++;
    });
    for (const f of fields) hits[f] += fileHits[f];
    total += expected.length;
    const name = file.slice(ROOT.length + 1);
    rows.push(`${name.padEnd(34)} ${String(expected.length).padStart(3)} ${fields.map((f) => `${fileHits[f]}/${expected.length}`.padStart(8)).join("")}  ${cv.source}`);
  }
  const pct = (n: number) => (total ? `${Math.round((n / total) * 100)}%` : "–");
  console.log(
    [
      `${"file".padEnd(34)} ${"n".padStart(3)}${fields.map((f) => f.slice(0, 7).padStart(8)).join("")}  source`,
      ...rows,
      `${"TOTAL".padEnd(34)} ${String(total).padStart(3)}${fields.map((f) => pct(hits[f]).padStart(8)).join("")}`,
      "targets: start/end ≥ 90%, organization/title ≥ 80%",
    ].join("\n"),
  );
  if (process.env.CV_STRICT && total) {
    expect(hits.start / total).toBeGreaterThanOrEqual(0.9);
    expect(hits.end / total).toBeGreaterThanOrEqual(0.9);
    expect(hits.organization / total).toBeGreaterThanOrEqual(0.8);
    expect(hits.title / total).toBeGreaterThanOrEqual(0.8);
  }
});
