import { describe, expect, it } from "vitest";
import { adPage, bodyOf, channelOf, mailtoOf, pdfName, subjectOf } from "./apply";

describe("F5 Aplică sheet", () => {
  it("the PDF is CV_<Nume>_<Rol>, diacritics and spaces folded", () => {
    expect(pdfName("CV", "Vlăduț Fildiroi", "Bucătar-șef restaurant italian")).toBe("CV_Vladut_Fildiroi_Bucatar_sef_restaurant_italian");
    expect(pdfName("CV", "", "")).toBe("CV_Nume_Rol");
  });
  it("mailto carries to, subject and body; a bad address leaves To empty", () => {
    const m = mailtoOf("hr@firma.ro", "Aplicare: Bucătar", "Bună ziua,\nSunt…");
    expect(m.startsWith("mailto:hr@firma.ro?subject=")).toBe(true);
    expect(decodeURIComponent(m.split("body=")[1])).toBe("Bună ziua,\nSunt…");
    expect(mailtoOf("not an email", "s", "b").startsWith("mailto:?subject=")).toBe(true);
  });
  it("subject and body in the CV's language; the body says the CV is attached", () => {
    expect(subjectOf("ro", "Bucătar-șef", "Ana Pop")).toBe("Aplicare: Bucătar-șef · Ana Pop");
    expect(subjectOf("en", "Head Chef", "")).toBe("Application: Head Chef");
    expect(bodyOf("ro", "Text.")).toMatch(/Am atașat CV-ul în PDF\.$/);
  });
  it("channel: an address → email, else the ad's page → site, else other", () => {
    expect(channelOf("hr@firma.ro", null)).toBe("email-manual");
    expect(channelOf("", "https://ejobs.ro/x")).toBe("site");
    expect(channelOf("", "paste:abc")).toBe("other");
    expect(adPage("paste:abc")).toBeNull();
  });
});
