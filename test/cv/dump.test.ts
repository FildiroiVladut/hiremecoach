import { readFileSync } from "node:fs";
import { it } from "vitest";
import { readDocx, readPdf, readText } from "@/lib/cv/rules/reader";
import { parseDocument } from "@/lib/cv/rules";

// CV_DUMP=path npm run cv:accuracy -- dump  → prints what the reader sees and what it extracts.
it.runIf(process.env.CV_DUMP)("dump", async () => {
  const path = process.env.CV_DUMP!;
  const bytes = readFileSync(path);
  const doc = /\.pdf$/i.test(path)
    ? await readPdf(new Uint8Array(bytes))
    : /\.docx$/i.test(path)
      ? await readDocx(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength))
      : readText(bytes.toString("utf8"));
  console.log(`body ${doc.bodySize}pt, line ${doc.lineHeight}pt, ${doc.lines.length} lines, scanned=${doc.scanned}`);
  for (const l of doc.lines) console.log(`p${l.page} c${l.column} ${l.fontSize}${l.bold ? "B" : " "} gap${Math.round(l.gapAbove)} | ${l.text}`);
  const cv = parseDocument(doc);
  console.log(JSON.stringify({ ...cv, text: undefined }, null, 1));
});
