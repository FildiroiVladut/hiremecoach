import { describe, expect, it } from "vitest";
import { analyse, draftOf } from "./pipeline";

/**
 * Round 5: any CV, any profession. Each fixture goes through the whole no-AI
 * pipeline; the assertions grow task by task (U, E, P chapters).
 * `it.fails` marks a check that is still red: it flips to `it` when fixed.
 */
const NON_HOSPITALITY = [
  "avocat-ilinca.pdf",
  "avocat-ilinca-docx.docx",
  "inginer-constructii.txt",
  "asistenta-medicala.txt",
  "cv-test-hr-corina-vasilescu-moraru.pdf",
  "cv-test-mecanic-sorin-tanase.pdf",
  "cv-test-pilot-radu-ilies.pdf",
];
/** Still red: none since E6. */
const RED = new Set<string>();
const HORECA = /bucăt|bucatar|\bchef\b|horeca|restaurant|food cost|hospitality|gătit/i;
/** A real summer job in a kitchen (the mechanic's pizzeria) may keep its own lane; nothing else may come from it. */
const HAS_KITCHEN_JOB = new Set(["cv-test-mecanic-sorin-tanase.pdf"]);

describe("no HoReCa leaks for CVs outside hospitality (E6)", () => {
  for (const f of NON_HOSPITALITY) {
    (RED.has(f) ? it.fails : it)(`${f}: nothing from hospitality in the analysis`, async () => {
      const r = analyse(await draftOf([f]));
      if (HAS_KITCHEN_JOB.has(f)) {
        expect(JSON.stringify({ d: r.profile.directions, s: r.profile.skills, a: r.analysis.directions, k: r.analysis.skills })).not.toMatch(HORECA);
        expect(r.results.lanes[0].domain).not.toBe("hospitality");
      } else expect(JSON.stringify({ analysis: r.analysis, profile: r.profile, results: r.results })).not.toMatch(HORECA);
    });
  }
});

const entriesOf = async (f: string) => {
  const { parseDocument } = await import("@/lib/cv/rules");
  const { readFixture, NOW } = await import("./pipeline");
  return parseDocument(await readFixture(f), {}, NOW).entries;
};
const row = (e: { title: { value: string }; organization: { value: string }; start: string | null; end: string | null; ongoing: boolean; kind: { value: string } }) =>
  `${e.kind.value}|${e.title.value}|${e.organization.value}|${e.start}|${e.ongoing ? "now" : e.end}`;

const parsed = async (f: string) => {
  const { parseDocument } = await import("@/lib/cv/rules");
  const { readFixture, NOW } = await import("./pipeline");
  return parseDocument(await readFixture(f), {}, NOW);
};

describe("the reader (chapter U)", () => {
  it("U7: lawyer header, languages, skills with quotes, certifications", async () => {
    const { parseLanguages } = await import("@/lib/quiz/about");
    const cv = await parsed("avocat-ilinca.pdf");
    expect(cv.headline).toBe("Avocat definitiv · Commercial Disputes & Arbitration Lawyer");
    expect(cv.location.value).toBe("București");
    expect(parseLanguages(cv.languages.value)).toEqual([
      { code: "ro", level: "nativ" },
      { code: "en", level: "C2" },
      { code: "ru", level: "C1" },
      { code: "fr", level: "B1" },
    ]);
    expect(cv.summary).toMatch(/in-house role in energy or infrastructure/);
    expect(cv.declared.length).toBeGreaterThanOrEqual(10);
    for (const d of cv.declared) expect(d.quote.length, d.name).toBeLessThanOrEqual(122);
    expect(cv.declared.find((d) => d.name === "arbitraj internațional")?.quote).toMatch(/arbitraj internațional \(ICC, LCIA, CCIR\)/);
    expect(cv.declared.find((d) => d.name === "Westlaw UK")?.tool).toBe(true);
    const courses = cv.entries.filter((e) => e.section === "certifications").map((e) => `${e.title.value}|${e.organization.value}|${e.start?.slice(0, 4)}`);
    expect(courses).toContain("Mediator autorizat|Consiliul de Mediere|2020");
    expect(courses.some((c) => c.startsWith("SQE1") && c.endsWith("2023"))).toBe(true);
    expect(courses.some((c) => /SQE2/.test(c))).toBe(false);
  });

  it("U7: languages inside the skills section, certifications in a txt CV", async () => {
    const { parseLanguages } = await import("@/lib/quiz/about");
    const nurse = await parsed("asistenta-medicala.txt");
    expect(parseLanguages(nurse.languages.value).map((l) => l.code)).toEqual(["ro", "en"]);
    expect(nurse.skills).not.toContain("Limbi: română");
    const eng = await parsed("inginer-constructii.txt");
    expect(eng.entries.filter((e) => e.section === "certifications").map((e) => `${e.title.value}|${e.start?.slice(0, 4)}`)).toEqual(["Diriginte de santier ISC (2.2, 3.1)|2021"]);
  });

  it.each(["avocat-ilinca.pdf", "avocat-ilinca-docx.docx"])("U5: %s splits 'Earlier career' into its 5 roles, each with its own period and kind", async (f) => {
    const rows = (await entriesOf(f)).map(row);
    for (const r of [
      "job|Paralegal|Cabinet Avocat Mihai Ciobanu|2012-01|2014-12",
      "job|Legal assistant|Ministerul Justiției al Republicii Moldova|2011-06|2011-08",
      "freelance|Traducător freelance EN/RO/RU||2010-01|2013-12",
      "stagiu|Vacation scheme|Ashby Marlowe LLP|2015-07|2015-07",
      "voluntariat|Volunteer adviser|University of Bristol Law Clinic|2014-09|2015-06",
    ]) expect(rows).toContain(r);
    expect(rows.some((r) => /Earlier career/.test(r))).toBe(false);
  });

  it("U4: lawyer kinds and the Northbridge secondment", async () => {
    const es = await entriesOf("avocat-ilinca.pdf");
    const by = (t: string) => es.find((e) => e.title.value === t)!;
    expect(by("Senior Associate").kind.value).toBe("job");
    expect(by("Avocat stagiar").kind.value).toBe("stagiu");
    expect(by("Legal team").kind.value).toBe("job");
    expect(by("Legal team").secondedFrom).toBe("Dumitrescu, Vlad & Asociații");
  });

  it("U5: engineer splits 'Stagii și începuturi' into 3 roles", async () => {
    const rows = (await entriesOf("inginer-constructii.txt")).map(row);
    for (const r of [
      "stagiu|Practica de vara|Hidroconstructia SA|2013-07|2013-08",
      "job|Tehnician topograf|Topo Expert SRL|2014-01|2015-12",
      "stagiu|Erasmus internship|Bouygues Construction|2016-02|2016-04",
    ]) expect(rows).toContain(r);
  });

  it("U5: HR promotion block becomes two roles at Telcova; the unmarked BRV Bank summer is a stage", async () => {
    const rows = (await entriesOf("cv-test-hr-corina-vasilescu-moraru.pdf")).map(row);
    expect(rows).toContain("job|HR Generalist|Telcova SA|2012-03|2014-05");
    expect(rows).toContain("job|HR Business Partner|Telcova SA|2014-06|2016-08");
    expect(rows.find((r) => r.includes("BRV Bank"))).toMatch(/^stagiu\|Stagiu\|BRV Bank\|2005-0[67]\|2005-08$/);
  });

  it("U4: nurse 'Stagiu clinic' and mechanic's Dacia practice are stages", async () => {
    expect((await entriesOf("asistenta-medicala.txt")).map(row)).toContain("stagiu|Stagiu clinic|Spitalul de Pediatrie Iași|2013-06|2013-08");
    expect((await entriesOf("cv-test-mecanic-sorin-tanase.pdf")).map(row)).toContain("stagiu|Practică|Dacia Mioveni|2009-01|2009-12");
  });

  it("U6: the Senior Associate result keeps '2–40 mil. EUR'", async () => {
    const { parseDocument } = await import("@/lib/cv/rules");
    const { readFixture, NOW } = await import("./pipeline");
    const cv = parseDocument(await readFixture("avocat-ilinca.pdf"), {}, NOW);
    expect(cv.entries[0].result).toBe("Coordonez o echipă de 3 avocați pe dosare de litigii comerciale cu valoare de 2–40 mil. EUR");
  });
});

describe("U8: the uploaded CV is kept", () => {
  it("a PDF upload keeps the text, the PDF and the file id; a second CV does not overwrite them", async () => {
    const { parseDocument, toCvImport } = await import("@/lib/cv/rules");
    const { readFixture, NOW } = await import("./pipeline");
    const { emptyDraft } = await import("@/app/quiz/draft");
    const { addCv } = await import("@/app/quiz/master");
    const data = toCvImport(parseDocument(await readFixture("avocat-ilinca.pdf"), {}, NOW), NOW);
    const d = addCv(emptyDraft(), data, { label: "CV", pdf: { name: "avocat.pdf", base64: "AAAA" }, fileId: "f-1", now: NOW }).draft;
    expect(d.cv.text).toContain("Dumitrescu, Vlad");
    expect(d.cv.pdfName).toBe("avocat.pdf");
    expect(d.cv.fileId).toBe("f-1");
    expect(d.cv.headline).toMatch(/^Avocat definitiv/);
    const again = addCv(d, data, { label: "CV 2", pdf: { name: "altul.pdf", base64: "BBBB" }, fileId: "f-2", now: NOW }).draft;
    expect([again.cv.pdfName, again.cv.fileId]).toEqual(["avocat.pdf", "f-1"]);
  });
});

describe("the profession (chapter E)", () => {
  const occupations = async (f: string) => {
    const d = await draftOf([f]);
    return d.experiences.filter((e) => e.occupation).map((e) => ({ role: e.role, org: e.organization, ...e.occupation! }));
  };
  const find = (list: Awaited<ReturnType<typeof occupations>>, role: string) => {
    const hit = list.find((x) => x.role === role);
    if (!hit) throw new Error(`no role "${role}" in ${list.map((x) => x.role).join(", ")}`);
    return hit;
  };

  it("E2: lawyer roles map to legal occupations, with the firm quoted", async () => {
    const list = await occupations("avocat-ilinca.pdf");
    const senior = find(list, "Senior Associate");
    expect(senior.label).toBe("Avocat");
    expect(senior.why.join(" ")).toMatch(/Asociații SCA|avocați/);
    expect(senior.seniority).toBe("senior");
    expect(["Avocat", "Avocat societăți comerciale"]).toContain(find(list, "Associate, Disputes & Investigations").label);
    expect(["Consilier juridic", "Avocat"]).toContain(find(list, "Legal team").label);
    const trainee = find(list, "Avocat stagiar");
    expect([trainee.label, trainee.trainee]).toEqual(["Avocat", true]);
    expect(find(list, "Paralegal").label).toBe("Asistent juridic");
    expect(find(list, "Traducător freelance EN/RO/RU").label).toBe("Traducător");
  });

  it("E2: engineer and nurse", async () => {
    const eng = await occupations("inginer-constructii.txt");
    expect(find(eng, "Sef de santier / Site Manager").label).toBe("Șef șantier");
    expect(find(eng, "Inginer executie").label).toBe("Inginer construcții civile");
    const nurse = await occupations("asistenta-medicala.txt");
    for (const role of ["Asistent medical principal ATI", "Staff nurse"]) expect(find(nurse, role).field, role).toBe("health");
  });

  it("E2: HR, mechanic and pilot read in their own trade", async () => {
    const hr = await occupations("cv-test-hr-corina-vasilescu-moraru.pdf");
    for (const role of ["HR Director", "Head of People", "Interim HR Manager", "Asistent HR", "Recruiter"]) expect(find(hr, role).field, role).toBe("people");
    const mech = await occupations("cv-test-mecanic-sorin-tanase.pdf");
    for (const role of ["Mecanic auto", "Kfz-Mechatroniker", "Mecanic și vulcanizare", "Ucenic"]) expect(find(mech, role).label, role).toBe("Mecanic calificat autovehicule");
    const pilot = await occupations("cv-test-pilot-radu-ilies.pdf");
    expect(find(pilot, "Simulator & Development Driver").label).toBe("Pilot încercare autovehicule rutiere");
    expect(find(pilot, "Vânzător").field).toBe("sales");
  });

  it("E2: no role of the three fixtures maps to hospitality; the chef's kitchen roles do", async () => {
    for (const f of ["avocat-ilinca.pdf", "inginer-constructii.txt", "asistenta-medicala.txt", "cv-test-hr-corina-vasilescu-moraru.pdf", "cv-test-pilot-radu-ilies.pdf"])
      for (const o of await occupations(f)) expect(o.field, `${f}: ${o.role} → ${o.label}`).not.toBe("hospitality");
    const chef = await occupations("chef-anon.txt");
    for (const o of chef) expect(o.field, o.role).toBe("hospitality");
  });

  it("E2/E3: a correction is remembered for the same title (0.9)", async () => {
    const { understand } = await import("@/lib/esco/understand");
    const { byTitle } = await import("@/lib/esco/index");
    const mediator = byTitle("mediator")[0];
    const answered = { id: mediator.id, label: mediator.ro, field: mediator.field, confidence: 1, alternatives: [], why: [], trainee: false, cleaned: "associate", source: "user" as const, confirmed: true };
    const out = understand({
      experiences: [
        { id: "a", kind: "job", role: "Associate", organization: "X", occupation: answered },
        { id: "b", kind: "job", role: "Senior Associate", organization: "Y" },
      ],
    });
    expect(out.a).toEqual(answered);
    expect([out.b.id, out.b.confidence]).toEqual([mediator.id, 0.9]);
  });

  it("E4: skills only with a quote; the lawyer's are legal, the engineer's and nurse's their own", async () => {
    const { PACKS } = await import("@/data/packs");
    const { fold } = await import("@/lib/cv/rules/text");
    const skillsOf = async (f: string) => (await draftOf([f])).escoSkills ?? [];
    const names = (list: { name: string }[]) => list.map((s) => fold(s.name)).join(" | ");

    const lawyer = await skillsOf("avocat-ilinca.pdf");
    expect(lawyer.length).toBeGreaterThanOrEqual(6);
    for (const s of lawyer) expect(s.quote.length, s.name).toBeGreaterThan(5);
    const wanted = ["cercetare juridica", "drept comercial", "proceduri judiciare", "reprezint", "negociere", "mediere", "arbitraj", "due diligence", "protectia datelor", "data protection"];
    expect(wanted.filter((w) => names(lawyer).includes(w)).length).toBeGreaterThanOrEqual(3);
    const kitchen = PACKS.find((p) => p.id === "hospitality")!;
    const kitchenSkills = new Set(Object.values(kitchen.skillAliases).map((n) => fold(n)));
    for (const s of lawyer) expect(kitchenSkills.has(fold(s.name)), s.name).toBe(false);

    const eng = names(await skillsOf("inginer-constructii.txt"));
    expect(["autocad", "ms project", "planificare", "controlul calitatii", "citire planuri", "ssm"].filter((w) => eng.includes(w)).length).toBeGreaterThanOrEqual(2);

    const nurse = (await skillsOf("asistenta-medicala.txt")).filter((s) => s.source === "cv");
    expect(nurse.length).toBeGreaterThanOrEqual(2);
  });

  it("E4: a common word alone proves nothing; levels never reach 5", async () => {
    const lawyer = (await draftOf(["avocat-ilinca.pdf"])).escoSkills ?? [];
    const ma = lawyer.find((s) => s.name === "M&A support");
    expect(ma?.source).toBe("declared");
    expect(Math.max(...lawyer.map((s) => s.level))).toBeLessThanOrEqual(4);
  });

  it("E5: lanes follow the occupation's field; the main lane is the field with the most years", async () => {
    const lawyer = analyse(await draftOf(["avocat-ilinca.pdf"]));
    expect(lawyer.results.lanes[0].label).toBe("Juridic");
    expect(lawyer.results.lanes.map((l) => l.domain)).not.toContain("altele");
    const main = async (f: string) => analyse(await draftOf([f])).results.lanes[0].domain;
    expect(await main("cv-test-hr-corina-vasilescu-moraru.pdf")).toBe("people");
    expect(await main("cv-test-mecanic-sorin-tanase.pdf")).toBe("engineering");
    expect(await main("inginer-constructii.txt")).toBe("construction");
    expect(await main("asistenta-medicala.txt")).toBe("health");
    expect(["wellness", "transport", "trades"]).toContain(await main("cv-test-pilot-radu-ilies.pdf"));
  });

  it("E7: a profession without a hand pack searches with its ESCO titles", async () => {
    const { PACKS } = await import("@/data/packs");
    const { packsWithEsco } = await import("@/lib/esco/pack");
    const { buildQueries } = await import("@/lib/jobs/queries");
    const d = await draftOf(["avocat-ilinca.pdf"]);
    const ids = d.experiences.flatMap((e) => (e.occupation ? [e.occupation.id] : []));
    const packs = packsWithEsco(PACKS, [], ids);
    expect(packs[0].id).toBe("esco");
    const roles = [
      { role: "Avocat", fit: 82, following: true, unexpected: false },
      { role: "Consilier juridic", fit: 74, following: true, unexpected: false },
    ];
    const ro = buildQueries(roles, packs).map((q) => q.keywords.toLowerCase());
    const en = buildQueries(roles, packs, undefined, "en").map((q) => q.keywords.toLowerCase());
    expect(ro).toContain("avocat");
    expect(ro).toContain("consilier juridic");
    expect(en).toContain("lawyer");
    expect(en.some((q) => /legal (counsel|consultant|adviser|advisor)/.test(q))).toBe(true);
    expect([...ro, ...en].join(" ")).not.toMatch(HORECA);
    // A chef keeps the hand packs: no ESCO pack.
    const chef = (await draftOf(["chef-anon.txt"])).experiences.flatMap((e) => (e.occupation ? [e.occupation.id] : []));
    expect(packsWithEsco(PACKS, ["hospitality"], chef.filter((id) => !ids.includes(id))).some((p) => p.id === "esco")).toBe(false);
    // A lawyer with "Software" left on the Dial still searches as a lawyer.
    const left = packsWithEsco(PACKS, ["software"], ids);
    expect(left.some((p) => p.id === "esco")).toBe(true);
    expect(buildQueries(roles, left).map((q) => q.keywords.toLowerCase())).toContain("lawyer");
  });
});

describe("the analysis for any profession (chapter P)", () => {
  it("P0/P1: the lawyer's directions are legal or nearby, wild cards have a bridge in the CV", async () => {
    const r = analyse(await draftOf(["avocat-ilinca.pdf"]));
    const dirs = r.profile.directions;
    const roles = dirs.map((d) => d.role);
    expect(roles).toContain("Avocat");
    expect(roles.slice(0, 3)).toContain("Consilier juridic");
    const near = ["Mediator", "Avocat societăți comerciale", "Ofițer politici juridice", "Consultant proprietate intelectuală", "Procuror"];
    expect(near.filter((n) => roles.includes(n)).length).toBeGreaterThanOrEqual(2);
    const wild = dirs.filter((d) => d.unexpected);
    expect(wild.length).toBeGreaterThanOrEqual(2);
    for (const d of wild) expect(d.why, d.role).toMatch(/„[^”]+” .*\(din CV\)/);
    expect(JSON.stringify(dirs)).not.toMatch(HORECA);
    expect(dirs.find((d) => d.role === "Avocat")!.fit).toBeGreaterThanOrEqual(70);
  });

  it("P1: the engineer gets a construction manager direction; the nurse and HR their own", async () => {
    const roles = async (f: string) => analyse(await draftOf([f])).profile.directions.map((d) => d.role);
    expect(await roles("inginer-constructii.txt")).toContain("Șef șantier");
    expect((await roles("asistenta-medicala.txt"))[0]).toMatch(/^Asistent medical/);
    expect(await roles("cv-test-hr-corina-vasilescu-moraru.pdf")).toContain("Manager resurse umane");
    expect((await roles("cv-test-mecanic-sorin-tanase.pdf")).join(" ")).not.toMatch(/Bucătar|Curier/);
  });

  it("P2: a declared-only skill counts less than a proven one", async () => {
    const { computeFitParts } = await import("@/lib/scoring/fit");
    const req = [{ name: "Cercetare juridică", mandatory: true, minLevel: 6 }];
    const proven = computeFitParts(req, [{ name: "Cercetare juridică", level: 3 * 2, enjoyment: null }], "medie", "mid");
    const declared = computeFitParts(req, [{ name: "Cercetare juridică", level: 2 * 2, enjoyment: null }], "medie", "mid");
    expect(proven.coverage).toBeGreaterThan(declared.coverage);
  });

  it("P3: the lawyer's player card says Jurist, not Altele", async () => {
    const r = analyse(await draftOf(["avocat-ilinca.pdf"]));
    expect(r.results.archetype).toMatch(/^Jurist/);
  });
});


describe("Amprenta ta on real CVs", () => {
  it("lawyer: legal skills only, Arbitraj internațional with Rol + Diplomă + CV, FIDIC underrated at 2/5", async () => {
    const { ratingsOf, withMarks, radarOf, isUnder } = await import("@/lib/amprenta");
    const r = analyse(await draftOf(["avocat-ilinca.pdf"]));
    const all = withMarks(ratingsOf(r.results.skills, r.quiz.experiences, r.quiz.cv.text ?? ""), []);
    const { spokes } = radarOf(all);
    expect(JSON.stringify(spokes.map((s) => s.name))).not.toMatch(HORECA);
    const arb = all.find((s) => /^arbitraj/i.test(s.name))!;
    expect([...new Set(arb.evidence.map((e) => e.kind))].sort()).toEqual(["CERT", "CV", "EXP"]);
    const fidic = all.find((s) => /fidic/i.test(s.name))!;
    expect(isUnder({ ...fidic, selfRating: 2 })).toBe(true);
  });
});

describe("P3 finish: the pilot's data bridge and 'unde o dovedești'", () => {
  it("pilot: a data analyst wild card quoting the goal and two CV skills; one wild card → the note", async () => {
    const r = analyse(await draftOf(["cv-test-pilot-radu-ilies.pdf"]));
    const wild = r.profile.directions.filter((d) => d.unexpected);
    const data = wild.find((d) => /Analist/.test(d.role))!;
    expect(data.why).toMatch(/^Ai scris: „I want to move into IT[^”]*”, iar CV-ul arată deja „(SQL|Excel|Python)” și „(SQL|Excel|Python)”\.$/);
    expect(r.analysis.wildNote).toBe(wild.length === 1 ? "Am găsit o singură direcție neașteptată care chiar se sprijină pe CV-ul tău." : null);
    expect(JSON.stringify(r.profile.directions)).not.toMatch(HORECA);
  });

  it("HR: a missing skill with a near CV line says where it is proven", async () => {
    const r = analyse(await draftOf(["cv-test-hr-corina-vasilescu-moraru.pdf"]));
    const hr = r.profile.directions.find((d) => d.role === "Manager resurse umane")!;
    expect(hr.missing).toMatch(/\(ai „[^”]+”: adaugă-l la competențe\)/);
  });

  it("lawyer: no hint from a single common word ('juridic')", async () => {
    const r = analyse(await draftOf(["avocat-ilinca.pdf"]));
    for (const d of r.profile.directions) expect(d.missing, d.role).not.toMatch(/terminologie juridică \(ai/);
  });
});
