import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parseDocument } from "@/lib/cv/rules";
import { analyse, draftOf, FIXTURES, NOW, readFixture, summary } from "./pipeline";

/**
 * Round 5 guard: the chef profiles must read and analyse exactly as before the
 * round. Snapshots were written on main @ 3820ff0 (first run writes them when
 * missing); the owner's private one stays in private/ (git ignores it).
 * To accept an intended change: delete the snapshot file and run again.
 */
function guard(file: string, now: () => Promise<unknown>) {
  return async () => {
    const got = JSON.parse(JSON.stringify(await now()));
    if (!existsSync(file)) {
      writeFileSync(file, JSON.stringify(got, null, 1) + "\n");
      return;
    }
    expect(got).toEqual(JSON.parse(readFileSync(file, "utf8")));
  };
}

const entries = async (f: string) =>
  parseDocument(await readFixture(f), {}, NOW).entries.map((e) => ({
    kind: e.kind,
    title: e.title.value,
    organization: e.organization.value,
    start: e.start,
    end: e.ongoing ? null : e.end,
  }));

describe("chef CVs keep their round-4 result", () => {
  for (const f of ["chef-anon.txt", "two-careers-anon.txt", "two-careers-old-anon.txt"]) {
    it(`${f}: entries`, guard(join(FIXTURES, "snapshots", `${f}.entries.json`), () => entries(f)));
  }
  it(
    "chef-anon.txt: analysis (hospitality picked)",
    guard(join(FIXTURES, "snapshots", "chef-anon.analysis.json"), async () => summary(analyse(await draftOf(["chef-anon.txt"], ["hospitality"])))),
  );
  it(
    "two-careers-anon.txt: analysis (hospitality + software picked)",
    guard(join(FIXTURES, "snapshots", "two-careers.analysis.json"), async () =>
      summary(analyse(await draftOf(["two-careers-old-anon.txt", "two-careers-anon.txt"], ["hospitality", "software"]))),
    ),
  );

  const OWN = ["private/two-column.pdf", "private/ats-one-column.pdf"];
  it.skipIf(!OWN.every((f) => existsSync(join(FIXTURES, f))))(
    "owner's own CVs (private): analysis",
    guard(join(FIXTURES, "private", "owner.analysis.json"), async () => summary(analyse(await draftOf(OWN, ["hospitality", "software"])))),
  );
});
