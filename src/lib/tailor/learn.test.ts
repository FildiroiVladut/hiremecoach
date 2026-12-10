import { describe, expect, it } from "vitest";
import type { CvDraft, CvEdits, CvExperience } from "./cv";
import { applyLearned, editsOf } from "./learn";

const exp = (expId: string, group: string, mode: CvExperience["mode"]): CvExperience => ({ expId, title: expId, org: "", kind: "job", period: "", relevance: 0, group, onField: mode === "full", mode, collapsed: mode !== "full", bullets: [], lineBullet: null });
const cv = (over: Partial<CvDraft> = {}): CvDraft => ({
  lang: "ro", headline: "", headlines: [], summary: "", summaries: [], years: 1, domain: "", jobGroup: "25",
  experiences: [exp("a", "it", "full"), exp("k1", "hospitality", "line"), exp("k2", "hospitality", "line")],
  lineGroups: [], education: [], skills: ["HTML", "Italian cuisine"], skillPool: [], languages: [], certificates: [], recognitions: [], coverage: [], proposals: [], pool: [], notes: [], ...over,
});

describe("learning from edits", () => {
  it("editsOf: what was shown less, and the skills removed", () => {
    const s = cv();
    const f = cv({ experiences: [exp("a", "it", "full"), exp("k1", "hospitality", "hidden"), exp("k2", "hospitality", "line")], skills: ["HTML"] });
    expect(editsOf(s, f)).toEqual({ jobGroup: "25", demoted: [{ group: "hospitality", mode: "hidden" }], promoted: [], removedSkills: ["Italian cuisine"], addedSkills: [] });
  });
  it("twice for similar jobs: applied, and said so; once, or for other jobs: nothing", () => {
    const e: CvEdits = { jobGroup: "25", demoted: [{ group: "hospitality", mode: "hidden" }], removedSkills: ["Italian cuisine"] };
    const out = applyLearned(cv(), [e, e]);
    expect(out.experiences.filter((x) => x.group === "hospitality").every((x) => x.mode === "hidden")).toBe(true);
    expect(out.skills).toEqual(["HTML"]);
    expect(out.notes).toEqual(["Am ascuns bucătăriile, ca data trecută.", "Am scos „Italian cuisine”, ca data trecută."]);
    expect(applyLearned(cv(), [e])).toEqual(cv());
    expect(applyLearned(cv(), [{ ...e, jobGroup: "34" }, { ...e, jobGroup: "34" }])).toEqual(cv());
  });
  it("never shows more than suggested, and a mixed choice is the milder one", () => {
    const hid: CvEdits = { jobGroup: "25", demoted: [{ group: "hospitality", mode: "hidden" }], removedSkills: [] };
    const line: CvEdits = { ...hid, demoted: [{ group: "hospitality", mode: "line" }] };
    const out = applyLearned(cv({ experiences: [exp("k1", "hospitality", "full")] }), [hid, line]);
    expect(out.experiences[0].mode).toBe("line");
    expect(out.notes[0]).toBe("Am restrâns bucătăriile la un rând, ca data trecută.");
  });
  it("the newest edit undoes a learned hide: the field shown again stays shown", () => {
    const e: CvEdits = { jobGroup: "25", demoted: [{ group: "hospitality", mode: "hidden" }], removedSkills: [] };
    const back: CvEdits = { jobGroup: "25", demoted: [], promoted: ["hospitality"], removedSkills: [] };
    expect(applyLearned(cv(), [back, e, e])).toEqual(cv());
  });
});
