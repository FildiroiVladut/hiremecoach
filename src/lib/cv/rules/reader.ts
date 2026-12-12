import { unspace } from "./recognitions";
import { sectionOf } from "./sections";
import { isEuropassText } from "./templates/europass";
import { BULLET, collapse, isAllCaps } from "./text";
import type { CvDocument, Line } from "./types";

/**
 * Reads a CV as layout, not plain text: every line keeps its font size,
 * weight, position and the space above it. Two-column PDFs are split and read
 * column by column, which is where plain-text reading goes most wrong.
 */

const BODY_SIZE_TEXT = 10;

const newLine = (text: string, extra: Partial<Line> = {}): Line => ({
  text,
  fontSize: BODY_SIZE_TEXT,
  bold: false,
  allCaps: isAllCaps(text),
  indent: 0,
  gapAbove: 0,
  column: 0,
  page: 1,
  bullet: BULLET.test(text),
  ...extra,
});

/** Plain text (a .txt file or pasted text): one line per line, no font data. */
export function readText(raw: string): CvDocument {
  const lines: Line[] = [];
  let blank = false;
  for (const rawLine of raw.replace(/\r/g, "").split("\n")) {
    const text = collapse(rawLine);
    if (!text) {
      blank = true;
      continue;
    }
    lines.push(newLine(text, { gapAbove: blank ? 2 * BODY_SIZE_TEXT : 0 }));
    blank = false;
  }
  return { lines, layout: false, bodySize: BODY_SIZE_TEXT, lineHeight: 1.2 * BODY_SIZE_TEXT, scanned: false };
}

const decode = (s: string) =>
  s
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)));

/** Word: paragraphs from mammoth's HTML. A heading style or a paragraph all in bold counts as bold. */
export async function readDocx(data: ArrayBuffer): Promise<CvDocument> {
  const mammoth = await import("mammoth");
  // mammoth reads `arrayBuffer` in the browser build and `buffer` in Node (tests, server): pass the one that fits.
  const input = typeof window === "undefined" && typeof Buffer !== "undefined" ? { buffer: Buffer.from(data) } : { arrayBuffer: data };
  const { value: html } = await mammoth.convertToHtml(input as Parameters<typeof mammoth.convertToHtml>[0]);
  const lines: Line[] = [];
  const blocks = html.match(/<(h[1-6]|p|li)[^>]*>[\s\S]*?<\/\1>/g) ?? [];
  for (const block of blocks) {
    const tag = block.match(/^<(\w+)/)![1];
    const inner = block.replace(/^<[^>]+>|<\/\w+>$/g, "");
    const plain = decode(inner.replace(/<br\s*\/?>/g, "\n").replace(/<[^>]+>/g, ""));
    const strongText = (inner.match(/<(strong|b)>[\s\S]*?<\/\1>/g) ?? []).map((s) => s.replace(/<[^>]+>/g, "")).join("");
    const allBold = strongText.replace(/\s/g, "").length >= plain.replace(/\s/g, "").length * 0.8;
    plain.split("\n").forEach((part) => {
      const text = collapse(part);
      if (!text) return;
      const heading = tag.startsWith("h");
      lines.push(
        newLine(tag === "li" ? `• ${text}` : text, {
          bold: heading || allBold,
          fontSize: heading ? BODY_SIZE_TEXT + 4 : BODY_SIZE_TEXT,
          bullet: tag === "li" || BULLET.test(text),
        }),
      );
    });
  }
  // Word styles are not real font sizes, so the heading signal comes only from bold and capitals.
  return { lines, layout: false, bodySize: BODY_SIZE_TEXT, lineHeight: 1.2 * BODY_SIZE_TEXT, scanned: false };
}

interface Item {
  str: string;
  x: number;
  y: number;
  w: number;
  size: number;
  bold: boolean;
  /** Heads a column of a grid (set by splitHeadingGrid). */
  head?: boolean;
}

const BOLD_FONT = /bold|black|semibold|heavy|demi/i;

/** The x where a page splits into two columns, or null. */
export function findColumnSplit(items: Item[], pageWidth: number): number | null {
  const rows = new Map<number, Item[]>();
  for (const it of items) {
    const key = Math.round(it.y / 2);
    rows.set(key, [...(rows.get(key) ?? []), it]);
  }
  if (rows.size < 8) return null;
  const BIN = 2;
  const bins = new Array(Math.ceil(pageWidth / BIN) + 1).fill(0);
  for (const rowItems of rows.values()) {
    const covered = new Set<number>();
    for (const it of rowItems) {
      for (let b = Math.floor(it.x / BIN); b <= Math.floor((it.x + it.w) / BIN); b++) covered.add(b);
    }
    for (const b of covered) if (b < bins.length) bins[b]++;
  }
  const xs = items.map((i) => i.x).sort((a, b) => a - b);
  const left = xs[Math.floor(xs.length * 0.03)];
  const right = Math.max(...items.map((i) => i.x + i.w));
  const emptyEnough = (b: number) => bins[b] <= rows.size * 0.3;
  let best: { from: number; to: number } | null = null;
  for (let b = Math.ceil(left / BIN) + 1; b < Math.floor(right / BIN); b++) {
    if (!emptyEnough(b)) continue;
    let e = b;
    while (e + 1 < bins.length && emptyEnough(e + 1)) e++;
    if (!best || e - b > best.to - best.from) best = { from: b, to: e };
    b = e;
  }
  if (!best || (best.to - best.from + 1) * BIN < 24) return null;
  const split = ((best.from + best.to + 1) / 2) * BIN;
  if (split >= right - 24) return null;
  const chars = (side: Item[]) => side.reduce((n, i) => n + i.str.length, 0);
  const lhs = items.filter((i) => i.x < split);
  const rhs = items.filter((i) => i.x >= split);
  const total = chars(items);
  if (chars(lhs) < total * 0.15 || chars(rhs) < total * 0.15) return null;
  // Right-aligned dates in a one-column CV leave the same kind of gap: not a column.
  const dateOnly = rhs.filter((i) => /^\s*[\d\s./–—-]*((19|20)\d{2})?[\s–—-]*(prezent|present|current)?\s*$/i.test(i.str));
  if (dateOnly.length > rhs.length * 0.5) return null;
  return split;
}

const rowsOf = (items: Item[]) => {
  const rows: Item[][] = [];
  for (const it of [...items].sort((a, b) => b.y - a.y || a.x - b.x)) {
    const r = rows[rows.length - 1];
    if (r && Math.abs(r[0].y - it.y) <= 2) r.push(it);
    else rows.push([it]);
  }
  return rows;
};

/**
 * Sections set side by side ("LANGUAGES   EDUCATION" on one row, each with its
 * list below, or small sub-labels like "Cuisine   Leadership"): from such a row
 * down to the next one, every item belongs to the label on its left. Returns
 * the items in reading order: what is above, then each column of each grid.
 */
export function splitHeadingGrid(items: Item[]): Item[][] {
  const rows = rowsOf(items);
  const sizes = items.map((i) => i.size).sort((a, b) => a - b);
  const median = sizes[Math.floor(sizes.length / 2)] ?? 10;
  const gridStarts = (row: Item[]): number[] | null => {
    const label = (i: Item) => {
      const t = i.str.trim();
      if (t.length < 3 || t.length > 40 || /[·•,.]/.test(t)) return false;
      return isAllCaps(t) || sectionOf(t) !== null || i.size < median - 0.4;
    };
    if (!row.every(label)) return null;
    const heads = [...row].sort((a, b) => a.x - b.x);
    const spaced = heads.filter((h, k) => k === 0 || h.x - (heads[k - 1].x + heads[k - 1].w) > 12);
    if (spaced.length < 2) return null;
    const known = spaced.some((h) => sectionOf(h.str) !== null);
    const small = spaced.every((h) => h.size < median - 0.4);
    if (!known && !small) return null;
    for (const h of spaced) if (isAllCaps(h.str.trim()) || sectionOf(h.str) !== null) h.head = true;
    return spaced.map((h) => h.x);
  };
  // The grid ends at a row that runs across its columns, or at a new section heading.
  const crossesAt = (row: Item[], starts: number[]) =>
    row.some((i) => starts.some((x, c) => c > 0 && i.x < x - 3 && i.x + i.w > x + 3)) ||
    sectionOf(row.map((i) => i.str).join(" ")) !== null;
  const marks = rows
    .map((r, k) => ({ k, starts: gridStarts(r) }))
    .filter((m) => {
      if (!m.starts) return false;
      // Labels with nothing under them before a row runs across: a row of tags under a job title
      // ("STAKEHOLDER LIAISON   SOFTWARE IMPLEMENTATIONS"), not sections side by side.
      const empty = (!rows[m.k + 1] || crossesAt(rows[m.k + 1], m.starts)) && !rows[m.k].some((i) => sectionOf(i.str) !== null);
      if (empty) for (const i of rows[m.k]) i.head = false;
      return !empty;
    });
  if (!marks.length) return [items];
  const out: Item[][] = [rows.slice(0, marks[0].k).flat()];
  marks.forEach((m, n) => {
    const starts = m.starts!;
    const limit = n + 1 < marks.length ? marks[n + 1].k : rows.length;
    const crosses = (row: Item[]) => crossesAt(row, starts);
    let end = m.k + 1;
    while (end < limit && !crosses(rows[end])) end++;
    const cols: Item[][] = starts.map(() => []);
    for (const i of rows.slice(m.k, end).flat()) {
      let c = 0;
      while (c + 1 < starts.length && starts[c + 1] <= i.x + 3) c++;
      cols[c].push(i);
    }
    out.push(...cols, rows.slice(end, limit).flat());
  });
  return out.filter((g) => g.length);
}

/** Items of one column → lines: same baseline (±2 pt), left to right. */
function buildLines(items: Item[], page: number, column: number): Line[] {
  const sorted = [...items].sort((a, b) => b.y - a.y || a.x - b.x);
  const groups: Item[][] = [];
  for (const it of sorted) {
    const g = groups[groups.length - 1];
    if (g && Math.abs(g[0].y - it.y) <= 2) g.push(it);
    else groups.push([it]);
  }
  const lines: Line[] = [];
  let prevY: number | null = null;
  for (const g of groups) {
    g.sort((a, b) => a.x - b.x);
    let text = "";
    let end = -Infinity;
    for (const it of g) {
      const gap = it.x - end;
      if (text && !text.endsWith(" ") && !it.str.startsWith(" ") && gap > 0.15 * it.size) text += " ";
      text += it.str;
      end = it.x + it.w;
    }
    text = unspace(collapse(text));
    if (!text) continue;
    const chars = g.reduce((n, i) => n + i.str.trim().length, 0) || 1;
    const boldChars = g.filter((i) => i.bold).reduce((n, i) => n + i.str.trim().length, 0);
    const main = g.reduce((a, b) => (b.str.trim().length > a.str.trim().length ? b : a));
    const y = g[0].y;
    lines.push({
      text,
      fontSize: Math.round(main.size * 10) / 10,
      bold: boldChars >= chars * 0.6,
      allCaps: isAllCaps(text),
      indent: Math.round(g[0].x),
      gapAbove: prevY === null ? 0 : Math.max(0, prevY - y),
      column,
      page,
      bullet: BULLET.test(text),
      columnHead: g.some((i) => i.head),
    });
    prevY = y;
  }
  return lines;
}

/** The most common value, weighted. */
const mode = (pairs: [number, number][]) => {
  const w = new Map<number, number>();
  for (const [v, n] of pairs) w.set(v, (w.get(v) ?? 0) + n);
  return [...w.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? BODY_SIZE_TEXT;
};

/** PDF → lines with layout, via pdf.js (unpdf's build runs both in the browser and in Node). */
export async function readPdf(data: ArrayBuffer | Uint8Array): Promise<CvDocument> {
  const { getDocumentProxy } = await import("unpdf");
  const pdf = await getDocumentProxy(data instanceof Uint8Array ? data : new Uint8Array(data));
  const lines: Line[] = [];
  let totalChars = 0;
  for (let p = 1; p <= pdf.numPages; p++) {
    const page = await pdf.getPage(p);
    const { width } = page.getViewport({ scale: 1 });
    const content = await page.getTextContent();
    // Real font names (with "Bold" in them) are known once the page's fonts are loaded.
    const fontNames = new Map<string, string>();
    try {
      await page.getOperatorList();
      for (const item of content.items) {
        if (!("fontName" in item) || fontNames.has(item.fontName)) continue;
        const font = page.commonObjs.has(item.fontName) ? page.commonObjs.get(item.fontName) : null;
        fontNames.set(item.fontName, `${font?.name ?? ""} ${content.styles[item.fontName]?.fontFamily ?? ""}`);
      }
    } catch {
      // Without font names nothing is bold; sizes and positions still work.
    }
    const items: Item[] = [];
    for (const it of content.items) {
      if (!("str" in it) || !it.str.trim()) continue;
      const [a, b, c, d, e, f] = it.transform as number[];
      const size = Math.hypot(c, d) || Math.hypot(a, b);
      items.push({ str: it.str, x: e, y: f, w: it.width, size, bold: BOLD_FONT.test(fontNames.get(it.fontName) ?? "") });
      totalChars += it.str.trim().length;
    }
    // Europass puts each label in a left column and its value on the same row: keep rows whole.
    const split = isEuropassText(items.map((i) => i.str).join(" ")) ? null : findColumnSplit(items, width);
    const chars = (g: Item[]) => g.reduce((n, i) => n + i.str.length, 0);
    // The main (wider) column first: it has the name and the experience; the sidebar follows.
    const columns =
      split === null
        ? [items]
        : [items.filter((i) => i.x < split), items.filter((i) => i.x >= split)].sort((a, b) => chars(b) - chars(a));
    let column = 0;
    for (const col of columns) {
      for (const group of splitHeadingGrid(col)) lines.push(...buildLines(group, p, column++));
    }
  }
  const bodySize = mode(lines.map((l) => [l.fontSize, l.text.length]));
  const gaps = lines.filter((l) => Math.abs(l.fontSize - bodySize) < 0.6 && l.gapAbove > 0).map((l) => l.gapAbove).sort((a, b) => a - b);
  const lineHeight = gaps.length ? gaps[Math.floor(gaps.length * 0.3)] : bodySize * 1.2;
  return { lines, layout: true, bodySize, lineHeight, scanned: totalChars < 50 };
}

/** Any supported file → document. */
export async function readFile(file: File): Promise<CvDocument> {
  const name = file.name.toLowerCase();
  const data = await file.arrayBuffer();
  if (file.type === "application/pdf" || name.endsWith(".pdf")) return readPdf(data);
  if (name.endsWith(".docx")) return readDocx(data);
  return readText(new TextDecoder().decode(data));
}

export const documentText = (doc: CvDocument) => doc.lines.map((l) => l.text).join("\n");
