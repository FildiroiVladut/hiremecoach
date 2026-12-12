import { describe, expect, it } from "vitest";
import occupations from "@/data/esco/occupations.json";
import { FIELDS, fieldOfIsco, type FieldId } from "./fields";
import { DOMAINS } from "@/lib/quiz/domains";

const occ = occupations as { id: string; isco4: string; labels: string[] }[];
const fieldOf = (label: string) => {
  const o = occ.find((x) => x.labels[0] === label);
  if (!o) throw new Error(`no occupation "${label}"`);
  return fieldOfIsco(o.isco4, o.labels[0]);
};

describe("fields (E0)", () => {
  it("every one of the ESCO occupations gets exactly one field, and no field is empty", () => {
    const count = Object.fromEntries(FIELDS.map((f) => [f.id, 0])) as Record<FieldId, number>;
    for (const o of occ) count[fieldOfIsco(o.isco4, o.labels[0])]++;
    console.log(Object.entries(count).map(([k, v]) => `${k} ${v}`).join(" · "));
    expect(Object.values(count).reduce((a, b) => a + b, 0)).toBe(occ.length);
    for (const [k, v] of Object.entries(count)) expect(v, k).toBeGreaterThan(0);
  });

  it.each([
    ["lawyer", "legal"],
    ["legal assistant", "legal"],
    ["translator", "media"],
    ["chef", "hospitality"],
    ["nurse responsible for general care", "health"],
    ["construction manager", "construction"],
    ["software developer", "software"],
    ["data analyst", "data"],
  ])("%s → %s", (label, field) => {
    expect(fieldOf(label)).toBe(field);
  });

  it("the Dial's 12 core domains keep their ids, order and copy; short names fit the wheel", () => {
    expect(DOMAINS.map((d) => d.id)).toEqual(["software", "sales", "marketing", "design", "data", "finance", "operations", "people", "support", "engineering", "education", "hospitality"]);
    expect(DOMAINS[11].name).toBe("HoReCa și retail");
    for (const f of FIELDS) expect(f.short.length, f.id).toBeLessThanOrEqual(11);
  });
});
