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

describe("Selection accent (F0)", () => {
  // The Dial draws its selected stroke; the CV paper module (CvSheet) may use it from F3 on.
  // Amprenta (round 5): the self-rated shape, the selected diamond and "te subestimezi" are selection marks too.
  const allowed = ["src/components/DomainDial.tsx", "src/components/CvSheet.tsx", "src/app/profil/Amprenta.tsx"];
  const orange = /--acc\b|#ff5a1f|255[ _,]+90[ _,]+31/i;

  it("--acc and its orange appear in components only in the Dial and the CV paper", () => {
    expect(hits(orange).filter((h) => !allowed.some((a) => h.startsWith(a)))).toEqual([]);
  });
  it("in globals.css the orange lives only in the token, the sel-* utilities and the edited field", () => {
    const css = readFileSync("src/app/globals.css", "utf8");
    // Walk the rules: every block whose body mentions the orange must be one of these.
    const owners = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
      .filter(([, , body]) => orange.test(body))
      .map(([, sel]) => sel.trim().split("\n").pop()!.trim());
    expect(owners).toEqual([
      ":root",
      "@utility sel-line",
      "@utility sel-line-framed",
      "@utility sel-card",
      "@utility sel-row",
      "@utility sel-seg",
      ".field:focus",
    ]);
  });
});
