import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { Amprenta, spokeLabel } from "./Amprenta";
import { withMarks, type SkillRating } from "@/lib/amprenta";

const skills = (n: number): SkillRating[] =>
  withMarks(
    Array.from({ length: n }, (_, i) => ({
      id: `s${i}`,
      name: i === 0 ? "Arbitraj internațional și litigii comerciale" : `Skill ${i}`,
      level: 9 - (i % 8),
      proposed: 9 - (i % 8),
      selfRating: i === 0 ? 3 : null,
      evidence: [
        { key: `x:${i}`, kind: "EXP" as const, title: "Senior Associate · DVA", detail: "Counsel în 4 arbitraje ICC", experienceId: `e${i}` },
        { key: "cert", kind: "CERT" as const, title: "LLM · Univ. of Bristol", detail: "Merit" },
        { key: "text", kind: "TEXT" as const, title: "Din textul tău", detail: "Soare Energy" },
      ],
    })),
    [],
  );

describe("Amprenta ta: the section", () => {
  it("draws one spoke per skill (12), the title, the 4 stat boxes and the panel for the top skill", () => {
    const html = renderToStaticMarkup(<Amprenta onSave={async () => {}} skills={skills(12)} />);
    expect((html.match(/role="option"/g) ?? []).length).toBe(12);
    expect(html).toContain("Amprenta ta.");
    expect(html).toContain('id="amprenta"');
    for (const t of ["skilluri", "dovezi", "te subestimezi", "confirmate", "De unde vine nota", "✓ Corect, confirm", "+ Dovadă", "Ascunde", "MEDIE"]) expect(html).toContain(t);
    for (const t of [">Rol<", ">Diplomă<", ">Textul tău<"]) expect(html).toContain(t);
    expect(html).toContain('href="/quiz?edit=e0"');
    // A long name is cut on the radar, whole in the panel.
    expect(html).toContain("Arbitraj internațio…");
    expect(html).toContain("Arbitraj internațional și litigii comerciale</h3>");
    expect(html).not.toMatch(/Zid|wall/i);
  });

  it("20 skills: 16 spokes, 4 cells marked 'în afara amprentei'; 4 skills: no radar, the hint", () => {
    const html = renderToStaticMarkup(<Amprenta onSave={async () => {}} skills={skills(20)} />);
    expect((html.match(/role="option"/g) ?? []).length).toBe(16);
    expect((html.match(/în afara amprentei<\/small>/g) ?? []).length).toBe(4);
    const few = renderToStaticMarkup(<Amprenta onSave={async () => {}} skills={skills(4)} />);
    expect(few).not.toContain('role="option"');
    expect(few).toContain("Adaugă experiențe ca să-ți vezi amprenta");
  });

  it("spoke aria-label says level, proofs and the underrating", () => {
    const [s] = skills(1);
    expect(spokeLabel(s)).toBe("Arbitraj internațional și litigii comerciale, 9 din 10, 3 dovezi, te subestimezi cu 3");
  });
});
