import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/** Every .tsx under src/app and src/components: the UI copy lives there. */
function uiFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((d) =>
    d.isDirectory() ? uiFiles(join(dir, d.name)) : d.name.endsWith(".tsx") ? [join(dir, d.name)] : [],
  );
}
const files = [...uiFiles("src/app"), ...uiFiles("src/components")];
const hits = (re: RegExp) => files.flatMap((f) => readFileSync(f, "utf8").split("\n").flatMap((l, i) => (re.test(l) ? [`${f}:${i + 1}: ${l.trim()}`] : [])));

describe("UI copy", () => {
  it("E2: experiences are saved, never 'blocked' (no Bloc… word, no blochează / blocat)", () => {
    expect(hits(/Bloc(?!k)|\b[bB]loc(?:hea|hez|at)/)).toEqual([]);
  });
  it("E3: the profile metric is 'profil complet', never 'putere'", () => {
    expect(hits(/[pP]utere|PUTERE/)).toEqual([]);
  });
});
