import { fold } from "@/lib/cv/rules/text";

/** A line's words past its first one (the verb may have been turned to the past): "is this sentence already on the page". Client-safe. */
export const lineKey = (s: string) => fold(s).replace(/[^\p{L}\d]+/gu, " ").trim().split(" ").slice(1).join(" ");

/** The same line, give or take its first word, or one inside the other. */
export const sameLine = (a: string, b: string) => {
  const x = lineKey(a);
  const y = lineKey(b);
  return x.length >= 8 && y.length >= 8 && (x.includes(y) || y.includes(x));
};
