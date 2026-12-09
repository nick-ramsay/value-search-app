/**
 * Display-only paragraph splitting for long blocks of prose that arrive as a single paragraph
 * (e.g. company descriptions). Text that already has blank-line breaks keeps them; a long single
 * paragraph is split at sentence boundaries into paragraphs of roughly 2–4 sentences. The stored
 * text is never changed.
 */

const ABBREVIATIONS = new Set([
  "inc", "corp", "co", "ltd", "llc", "plc", "lp", "mr", "mrs", "ms", "dr", "st", "no", "vs", "etc",
  "u.s", "u.k", "e.g", "i.e", "s.a", "n.v", "a.g", "s.p.a", "jr", "sr", "mt", "ft", "approx",
]);

/** Sentences of `text`, splitting only where a period/!/? is followed by a capital letter or quote
 *  and the word before it isn't a common abbreviation ("Inc.", "U.S.", "Co."). */
function splitSentences(text: string): string[] {
  const parts: string[] = [];
  const re = /([.!?]["”')\]]?)\s+(?=["“(]?[A-Z0-9])/g;
  let start = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    const end = m.index + m[1].length;
    const before = text.slice(start, m.index + 1);
    const lastWord = (before.replace(/\.$/, "").match(/([A-Za-z.]+)$/)?.[1] ?? "").toLowerCase();
    const isAbbrev =
      m[1] === "." && (ABBREVIATIONS.has(lastWord) || /^[A-Za-z]$/.test(lastWord)); // "Inc.", "J. Smith"
    if (isAbbrev) continue;
    parts.push(text.slice(start, end).trim());
    start = m.index + m[0].length;
  }
  const rest = text.slice(start).trim();
  if (rest) parts.push(rest);
  return parts;
}

export function toParagraphs(text: string, opts: { minLength?: number; target?: number } = {}): string[] {
  const { minLength = 520, target = 380 } = opts;
  const clean = text.replace(/\r\n/g, "\n").trim();
  if (!clean) return [];
  if (/\n\s*\n/.test(clean)) return clean.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);
  if (clean.length <= minLength) return [clean];

  const sentences = splitSentences(clean.replace(/\s*\n\s*/g, " "));
  const paragraphs: string[] = [];
  let current = "";
  for (const s of sentences) {
    current = current ? `${current} ${s}` : s;
    if (current.length >= target) {
      paragraphs.push(current);
      current = "";
    }
  }
  if (current) {
    // Don't leave a tiny orphan paragraph: fold it into the previous one.
    if (paragraphs.length > 0 && current.length < 140) paragraphs[paragraphs.length - 1] += ` ${current}`;
    else paragraphs.push(current);
  }
  return paragraphs;
}
