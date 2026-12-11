import { describe, expect, it } from "vitest";
import { coverageOf, coverCount } from "./coverage";
import type { CvDraft } from "./cv";

const bullet = (reqIds: string[], state: "proposed" | "confirmed") => ({ text: "x", reqIds, state }) as never;
const exp = (expId: string, mode: "full" | "line" | "hidden", bullets: unknown[], lineBullet: unknown = null) => ({ expId, mode, bullets, lineBullet }) as never;
const req = (reqId: string, coveredBy: string | null = null) => ({ reqId, label: reqId, coveredBy });

describe("B9: coverage agrees with the score", () => {
  const cv = {
    coverage: [req("a"), req("b"), req("c"), req("d", "skills"), req("e"), req("f")],
    experiences: [
      exp("x1", "full", [bullet(["a"], "confirmed"), bullet(["b", "c"], "proposed")]),
      exp("x2", "line", [], bullet(["e"], "proposed")),
      exp("x3", "hidden", [bullet(["f"], "confirmed")]),
    ],
  } as unknown as Pick<CvDraft, "coverage" | "experiences">;

  it("proposed evidence covers; confirmed and the skills list count as confirmed; a hidden role covers nothing", () => {
    const c = coverageOf(cv);
    expect(c.map((x) => x.state)).toEqual(["done", "proposed", "proposed", "skills", "proposed", "open"]);
    expect(coverCount(c)).toMatchObject({ total: 6, covered: 5, confirmed: 2, line: "5 din 6 acoperite · 2 confirmate" });
  });
  it("a confirmed bullet wins over a proposed one for the same requirement", () => {
    const c = coverageOf({ ...cv, experiences: [exp("x1", "full", [bullet(["a"], "proposed"), bullet(["a"], "confirmed")])] } as never);
    expect(c[0].state).toBe("done");
  });
  it("one confirmed reads singular; nothing covered reads bare", () => {
    expect(coverCount(coverageOf({ coverage: [req("a")], experiences: [exp("x", "full", [bullet(["a"], "confirmed")])] } as never)).line).toBe("1 din 1 acoperite · 1 confirmat");
    expect(coverCount(coverageOf({ coverage: [req("a")], experiences: [] } as never)).line).toBe("0 din 1 acoperite");
  });
});
