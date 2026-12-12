import { describe, expect, it } from "vitest";
import { splitTitleLine } from "./titleLine";

const read = (s: string, school = false) => {
  const t = splitTitleLine(s, school);
  return t && [t.title, t.organization, t.location];
};

describe("title-line forms (U2)", () => {
  it.each([
    // lawyer
    ["Senior Associate — Dumitrescu, Vlad & Asociații SCA, București", ["Senior Associate", "Dumitrescu, Vlad & Asociații SCA", "București"]],
    ["Associate, Disputes & Investigations — Halloran Pike LLP (Bucharest office)", ["Associate, Disputes & Investigations", "Halloran Pike LLP", "București"]],
    ["Legal team, Northbridge Energy Ltd — London, UK", ["Legal team", "Northbridge Energy Ltd", "London, UK"]],
    ["Avocat stagiar — Dumitrescu, Vlad & Asociații SCA, București", ["Avocat stagiar", "Dumitrescu, Vlad & Asociații SCA", "București"]],
    ["Paralegal, Cabinet Avocat Mihai Ciobanu, Chișinău", ["Paralegal", "Cabinet Avocat Mihai Ciobanu", "Chișinău"]],
    ["Legal assistant, Ministerul Justiției al Republicii Moldova, Direcția Agent Guvernamental", ["Legal assistant", "Ministerul Justiției al Republicii Moldova", ""]],
    // engineer
    ["Sef de santier / Site Manager, Construct Nord SA, Cluj-Napoca", ["Sef de santier / Site Manager", "Construct Nord SA", "Cluj-Napoca"]],
    ["Inginer executie — Transilvania Drumuri SRL (Bistrita)", ["Inginer executie", "Transilvania Drumuri SRL", "Bistrita"]],
    ["Inginer proiectant structuri (part-time), Birou Proiectare Pop & Asociatii", ["Inginer proiectant structuri", "Birou Proiectare Pop & Asociatii", ""]],
    // nurse
    ["Asistent medical principal ATI, Spitalul Clinic Județean de Urgență „Sf. Spiridon”, Iași", ["Asistent medical principal ATI", "Spitalul Clinic Județean de Urgență „Sf. Spiridon”", "Iași"]],
    ["Staff nurse — Royal Infirmary (NHS), Leeds, UK", ["Staff nurse", "Royal Infirmary (NHS)", "Leeds, UK"]],
    ["Asistent medical, Cabinet Medical Dr. Ionescu (medicină de familie)", ["Asistent medical", "Cabinet Medical Dr. Ionescu", ""]],
    // HR, mechanic, pilot
    ["Head of People — Quintra Software, Cluj-Napoca (remote-first)", ["Head of People", "Quintra Software", "Cluj-Napoca"]],
    ["Tehnician diagnoză / Diagnostic Technician — Autodrom Nord SRL (service autorizat VW Group), Pitești", ["Tehnician diagnoză / Diagnostic Technician", "Autodrom Nord SRL", "Pitești"]],
    ["Kfz-Mechatroniker — Werkstatt Bauer GmbH, Stuttgart (DE)", ["Kfz-Mechatroniker", "Werkstatt Bauer GmbH", "Stuttgart"]],
    ["Professional Racing Driver — Carpathia Motorsport (GT4 European Series, ADAC GT4)", ["Professional Racing Driver", "Carpathia Motorsport", ""]],
    ["Instructor pilotaj / Driving Coach — freelance, Academia Pilotaj Sigur & track days", ["Instructor pilotaj / Driving Coach", "Academia Pilotaj Sigur", ""]],
    ["Sim Racing Driver & Streamer — Apex Sim Team (iRacing / ACC esports)", ["Sim Racing Driver & Streamer", "Apex Sim Team", ""]],
    ["Mecanic ajutor la Kart Club Brașov", ["Mecanic ajutor", "Kart Club Brașov", ""]],
    ["Stagiu clinic: Spitalul de Pediatrie Iași, secția Nou-născuți", ["Stagiu clinic", "Spitalul de Pediatrie Iași", ""]],
  ])("%s", (line, expected) => {
    expect(read(line)).toEqual(expected);
  });

  it.each([
    ["LLM in International Commercial Law — University of Bristol, UK", ["LLM in International Commercial Law", "University of Bristol", "UK"]],
    ["Licență în Drept — Universitatea de Stat din Moldova, Chișinău", ["Licență în Drept", "Universitatea de Stat din Moldova", "Chișinău"]],
    ["Facultatea de Constructii — Universitatea Tehnica din Cluj-Napoca", ["Facultatea de Constructii", "Universitatea Tehnica din Cluj-Napoca", ""]],
    ["Master Ingineria structurilor — UTCN", ["Master Ingineria structurilor", "UTCN", ""]],
    ["Școala Postliceală Sanitară „Grigore Ghica Vodă”, Iași — asistent medical generalist", ["Asistent medical generalist", "Școala Postliceală Sanitară „Grigore Ghica Vodă”", "Iași"]],
    ["Liceul Teoretic „Andrei Mureșanu”, Brașov — profil Matematică-Informatică", ["Matematică-Informatică", "Liceul Teoretic „Andrei Mureșanu”", "Brașov"]],
  ])("education: %s", (line, expected) => {
    expect(read(line, true)).toEqual(expected);
  });

  it("organization confidence ≥ 0.6 on every title line of the lawyer and the engineer", () => {
    for (const l of [
      "Senior Associate — Dumitrescu, Vlad & Asociații SCA, București",
      "Associate, Disputes & Investigations — Halloran Pike LLP (Bucharest office)",
      "Legal team, Northbridge Energy Ltd — London, UK",
      "Avocat stagiar — Dumitrescu, Vlad & Asociații SCA, București",
      "Sef de santier / Site Manager, Construct Nord SA, Cluj-Napoca",
      "Inginer executie — Transilvania Drumuri SRL (Bistrita)",
      "Inginer proiectant structuri (part-time), Birou Proiectare Pop & Asociatii",
    ]) expect(splitTitleLine(l)!.orgSure, l).toBeGreaterThanOrEqual(0.6);
  });

  it("keeps the specialty after a comma on the role side", () => {
    expect(splitTitleLine("Associate, Disputes & Investigations — Halloran Pike LLP (Bucharest office)")!.specialty).toBe("Disputes & Investigations");
  });

  it("leaves lines it does not recognise to the scoring", () => {
    expect(splitTitleLine("Earlier career")).toBeNull();
    expect(splitTitleLine("Bitdefender")).toBeNull();
  });
});
