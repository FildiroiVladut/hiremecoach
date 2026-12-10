import { describe, expect, it } from "vitest";
import { parseCvText } from "../index";

const NOW = new Date(2026, 11, 10);

describe("Europass template", () => {
  const cv = parseCvText(
    `Curriculum vitae Europass
Informaţii personale
Nume / Prenume Popescu Ana
Experienţa profesională
Perioada 03/2019 - 08/2022
Funcţia sau postul ocupat Contabil
Activităţi şi responsabilităţi principale Întocmirea balanței lunare pentru 40 de clienți.
Raportări fiscale și declarații.
Numele şi adresa angajatorului SC Alfa Consult SRL, Str. Lalelor nr. 3, Cluj-Napoca
Tipul activităţii sau sectorul de activitate Contabilitate
Perioada 09/2022 - prezent
Funcţia sau postul ocupat Contabil senior
Numele şi adresa angajatorului Beta Audit SA, Bd. Eroilor 10, Cluj-Napoca
Educaţie şi formare
Perioada 2015 - 2018
Calificarea / diploma obţinută Licență în Contabilitate
Numele şi tipul instituţiei de învăţământ Universitatea Babeș-Bolyai`,
    {},
    NOW,
  );

  it("is detected and reads each value from its label", () => {
    expect(cv.source).toBe("europass");
    expect(cv.entries.map((e) => [e.title.value, e.organization.value, e.start, e.ongoing ? "now" : e.end, e.kind.value])).toEqual([
      ["Contabil", "SC Alfa Consult SRL", "2019-03", "2022-08", "job"],
      ["Contabil senior", "Beta Audit SA", "2022-09", "now", "job"],
      ["Licență în Contabilitate", "Universitatea Babeș-Bolyai", "2015-01", "2018-12", "curs"],
    ]);
    expect(cv.entries[0].summary.value).toBe("Întocmirea balanței lunare pentru 40 de clienți. Raportări fiscale și declarații.");
    expect(cv.entries.every((e) => e.title.confidence >= 0.9)).toBe(true);
  });
});

describe("LinkedIn template", () => {
  const cv = parseCvText(
    `Contact
ana@example.com
Top Skills
Account Management
B2B Sales
Negotiation
Ana Popescu
Account Manager at Bitdefender
Bucharest, Romania
Experience
Bitdefender
5 years 2 months
Account Manager
March 2021 - Present (3 years 10 months)
Bucharest, Romania
Managed 40 enterprise accounts worth 2M EUR a year.
Sales Representative
October 2019 - February 2021 (1 year 5 months)
Bucharest, Romania
Opened 25 new accounts in the first year.
eMAG
Customer Support Agent
June 2017 - September 2019 (2 years 4 months)
Handled 60 tickets a day.
Education
Academia de Studii Economice din București
Licență, Marketing · (2014 - 2017)`,
    {},
    NOW,
  );

  it("is detected and keeps the company over several roles", () => {
    expect(cv.source).toBe("linkedin");
    expect(cv.entries.map((e) => [e.title.value, e.organization.value, e.location.value, e.start])).toEqual([
      ["Account Manager", "Bitdefender", "Bucharest, Romania", "2021-03"],
      ["Sales Representative", "Bitdefender", "Bucharest, Romania", "2019-10"],
      ["Customer Support Agent", "eMAG", "", "2017-06"],
      ["Licență, Marketing", "Academia de Studii Economice din București", "", "2014-01"],
    ]);
    expect(cv.entries[1].summary.value).toBe("Opened 25 new accounts in the first year.");
  });

  it("reads Top Skills", () => {
    expect(cv.skills).toEqual(["Account Management", "B2B Sales", "Negotiation"]);
  });
});
