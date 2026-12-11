import { z } from "zod";

/**
 * How the CV paper looks (r4 F3 "Aspect"): colour profile, font, layout,
 * photo shape, density and text size, plus the order and visibility of the
 * sections. Everything here only touches the paper: the app around it keeps
 * its own colours. Saved with each version, so a version prints as it looked.
 */

export interface ColorProfile {
  id: string;
  name: string;
  /** Accent (name, headings), sidebar fill, rule lines. */
  acc: string;
  side: string;
  line: string;
}

export const PROFILES: readonly ColorProfile[] = [
  { id: "terracotta", name: "Terracotta", acc: "#b4381e", side: "#f6efe9", line: "#e4d7cd" },
  { id: "navy", name: "Navy", acc: "#1f3a5f", side: "#edf1f6", line: "#d5dde8" },
  { id: "padure", name: "Pădure", acc: "#2f5d46", side: "#eef3ef", line: "#d3e0d7" },
  { id: "grafit", name: "Grafit", acc: "#222222", side: "#f1f1f0", line: "#dadad8" },
  { id: "bordeaux", name: "Bordeaux", acc: "#7a1f2b", side: "#f6eef0", line: "#e6d3d7" },
  { id: "ocean", name: "Ocean", acc: "#0e6e7a", side: "#ecf5f6", line: "#cfe3e6" },
];

export const FONTS = [
  { id: "clasic", label: "Clasic · Geist" },
  { id: "elegant", label: "Elegant · Serif" },
  { id: "condensat", label: "Condensat" },
] as const;
export const LAYOUTS = [
  { id: "stanga", label: "Bară stânga" },
  { id: "dreapta", label: "Bară dreapta" },
  { id: "coloana", label: "O coloană" },
] as const;
export const PHOTO_SHAPES = [
  { id: "rotunda", label: "Rotundă" },
  { id: "patrata", label: "Pătrată" },
  { id: "fara", label: "Fără" },
] as const;

/** The paper's sections. Contact, skills and the short lists sit in the bar; the rest in the main column. */
export const SECTIONS = [
  { id: "contact", label: "Contact", side: true },
  { id: "summary", label: "Profil", side: false },
  { id: "experience", label: "Experiență", side: false },
  { id: "skills", label: "Competențe", side: true },
  { id: "languages", label: "Limbi", side: true },
  { id: "education", label: "Educație", side: true },
  { id: "certificates", label: "Certificări", side: true },
  { id: "kitchens", label: "Bucătării recunoscute", side: true },
] as const;
export type SectionId = (typeof SECTIONS)[number]["id"];
const SECTION_IDS = SECTIONS.map((s) => s.id) as unknown as readonly [SectionId, ...SectionId[]];

const Hex = z.string().regex(/^#[0-9a-f]{6}$/i);
/** The photo: a square JPEG, at most 400×400 (see photo.ts), as a data URL. */
export const PhotoS = z.string().max(400_000).regex(/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/);

export const StyleS = z.object({
  profile: z.string().max(20).default("terracotta"),
  /** "+ culoarea ta": overrides the profile; bar and lines are mixed from it. */
  custom: Hex.nullable().default(null),
  font: z.enum(["clasic", "elegant", "condensat"]).default("clasic"),
  layout: z.enum(["stanga", "dreapta", "coloana"]).default("stanga"),
  photo: z.enum(["rotunda", "patrata", "fara"]).default("rotunda"),
  /** 0 = tight … 1 = airy. */
  density: z.number().min(0).max(1).default(0.5),
  /** Body text, in points. */
  size: z.number().min(8.5).max(10.5).multipleOf(0.25).default(9.5),
  sections: z
    .array(z.object({ id: z.enum(SECTION_IDS), on: z.boolean() }))
    .max(SECTIONS.length)
    .default(SECTIONS.map((s) => ({ id: s.id, on: true }))),
});
export type CvStyle = z.infer<typeof StyleS>;

export const DEFAULT_STYLE: CvStyle = StyleS.parse({});

/** A stored or typed style, made whole: unknown or missing parts fall back to the defaults, every section present once. */
export function parseStyle(x: unknown): CvStyle {
  const r = StyleS.safeParse(x ?? {});
  const s = r.success ? r.data : DEFAULT_STYLE;
  const seen = new Set<SectionId>();
  const sections = s.sections.filter((x) => !seen.has(x.id) && !!seen.add(x.id));
  for (const d of SECTIONS) if (!seen.has(d.id)) sections.push({ id: d.id, on: true });
  return { ...s, sections };
}

/** `hex` mixed with white: 0.92 → a 92 % white tint. */
export function mixWhite(hex: string, white: number): string {
  const n = parseInt(hex.slice(1), 16);
  const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) => Math.round(c * (1 - white) + 255 * white));
  return `#${ch.map((c) => c.toString(16).padStart(2, "0")).join("")}`;
}

export function colorsOf(style: Pick<CvStyle, "profile" | "custom">): Pick<ColorProfile, "acc" | "side" | "line"> {
  if (style.custom) return { acc: style.custom.toLowerCase(), side: mixWhite(style.custom, 0.92), line: mixWhite(style.custom, 0.82) };
  const p = PROFILES.find((x) => x.id === style.profile) ?? PROFILES[0];
  return { acc: p.acc, side: p.side, line: p.line };
}

const FONT_STACK: Record<CvStyle["font"], { body: string; head: string; stretch: string }> = {
  clasic: { body: "var(--font-geist), var(--font-inter), system-ui, sans-serif", head: "var(--font-geist), var(--font-inter), system-ui, sans-serif", stretch: "normal" },
  elegant: { body: "Georgia, 'Times New Roman', serif", head: "Georgia, 'Times New Roman', serif", stretch: "normal" },
  condensat: { body: "var(--font-geist), var(--font-inter), system-ui, sans-serif", head: "var(--font-archivo), 'Arial Narrow', sans-serif", stretch: "75%" },
};

/** The CSS variables the paper reads. Set on the paper element only, so nothing else changes colour. */
export function paperVars(style: CvStyle): Record<string, string> {
  const c = colorsOf(style);
  const f = FONT_STACK[style.font];
  return {
    "--cv-acc": c.acc,
    "--cv-side": c.side,
    "--cv-line": c.line,
    "--cv-font": f.body,
    "--cv-head": f.head,
    "--cv-head-stretch": f.stretch,
    "--cv-size": `${style.size}pt`,
    "--cv-lh": (1.3 + 0.25 * style.density).toFixed(3),
    "--cv-gap": `${(8 + 10 * style.density).toFixed(1)}px`,
  };
}

/** Visible sections in order, split into the bar and the main column. One column: everything in main, contact first. */
export function columnsOf(style: CvStyle): { side: SectionId[]; main: SectionId[] } {
  const on = style.sections.filter((s) => s.on).map((s) => s.id);
  if (style.layout === "coloana") return { side: [], main: on };
  const isSide = (id: SectionId) => SECTIONS.find((s) => s.id === id)!.side;
  return { side: on.filter(isSide), main: on.filter((id) => !isSide(id)) };
}

/** Section `from` moved to where `to` is (drag on the paper or in "Secțiuni"). */
export function moveSection(style: CvStyle, from: SectionId, to: SectionId): CvStyle {
  const list = [...style.sections];
  const i = list.findIndex((s) => s.id === from);
  const j = list.findIndex((s) => s.id === to);
  if (i < 0 || j < 0 || i === j) return style;
  const [x] = list.splice(i, 1);
  list.splice(j, 0, x);
  return { ...style, sections: list };
}

export const toggleSection = (style: CvStyle, id: SectionId): CvStyle => ({ ...style, sections: style.sections.map((s) => (s.id === id ? { ...s, on: !s.on } : s)) });

/** A4 at 96 dpi: the paper is drawn at this size and scaled to fit the screen; print uses it as is. */
export const A4 = { width: 794, height: 1123 };
