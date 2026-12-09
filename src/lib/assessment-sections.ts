/**
 * Splits a sector/industry assessment into its labelled parts ("Current Sentiment", "12-Month
 * Outlook", "What This Means for Investors", ...). The generator writes them in three shapes:
 *
 *   "Current Sentiment: The most recent source…"        (label and text in one paragraph)
 *   "Current Sentiment" / "The most recent source…"     (label on its own paragraph, text in the next)
 *   "Current Sentiment\nThe most recent source…"        (label on the first line of the paragraph)
 *
 * plus a "Data currency: <when>" line and, occasionally, a "Sources:" markdown list.
 */

export type AssessmentSectionKey = "sentiment" | "outlook" | "investors" | "sources" | "other";

export type ParsedAssessmentSection = {
  key: AssessmentSectionKey;
  label: string;
  /** Markdown paragraphs of the section body, in order. */
  paragraphs: string[];
};

export type ParsedAssessment = {
  sections: ParsedAssessmentSection[];
  dataCurrency: string | null;
};

const KNOWN: { re: RegExp; key: AssessmentSectionKey; label: string }[] = [
  { re: /^current sentiment$/i, key: "sentiment", label: "Current Sentiment" },
  { re: /^12[- ]month outlook$/i, key: "outlook", label: "12-Month Outlook" },
  { re: /^what this means for investors$/i, key: "investors", label: "What This Means for Investors" },
  { re: /^sources?$/i, key: "sources", label: "Sources" },
];

function stripBold(s: string): string {
  return s.replace(/^\*\*(.+?)\*\*/, "$1").trim();
}

/** The label a paragraph opens with, and the rest of the paragraph, or null if it has none. */
function readLabel(paragraph: string): { label: string; rest: string } | null {
  const p = stripBold(paragraph.trim());
  // "Current Sentiment\nThe text…": the label is the paragraph's first line.
  const nl = p.indexOf("\n");
  if (nl > 0) {
    const first = p.slice(0, nl).replace(/:$/, "").trim();
    if (first.length <= 45 && (KNOWN.some((k) => k.re.test(first)) || /^data currency$/i.test(first))) {
      return { label: first, rest: p.slice(nl + 1).trim() };
    }
  }
  const inline = p.match(/^([A-Za-z0-9][A-Za-z0-9&'’ \-]{1,45}?)\s*:\s*([\s\S]*)$/);
  if (inline) {
    const label = inline[1].trim();
    if (/^data currency$/i.test(label) || KNOWN.some((k) => k.re.test(label))) {
      return { label, rest: inline[2].trim() };
    }
  }
  // A paragraph that is only a label ("Current Sentiment" or "Current Sentiment:")
  const alone = p.replace(/:$/, "").trim();
  if (alone.length <= 45 && (KNOWN.some((k) => k.re.test(alone)) || /^data currency$/i.test(alone))) {
    return { label: alone, rest: "" };
  }
  return null;
}

export function parseAssessmentSections(text: string): ParsedAssessment | null {
  const blocks = text.replace(/\r\n/g, "\n").split(/\n\s*\n/).map((b) => b.trim()).filter(Boolean);
  const sections: ParsedAssessmentSection[] = [];
  let dataCurrency: string | null = null;
  let current: ParsedAssessmentSection | null = null;
  let expectCurrency = false;

  for (const block of blocks) {
    const found = readLabel(block);
    if (found) {
      if (/^data currency$/i.test(found.label)) {
        if (found.rest) dataCurrency = found.rest;
        else expectCurrency = true;
        current = null;
        continue;
      }
      const known = KNOWN.find((k) => k.re.test(found.label))!;
      current = { key: known.key, label: known.label, paragraphs: [] };
      sections.push(current);
      if (found.rest) current.paragraphs.push(found.rest);
      continue;
    }
    if (expectCurrency) {
      dataCurrency = block.replace(/^[-*]\s*/, "");
      expectCurrency = false;
      continue;
    }
    if (!current) {
      current = { key: "other", label: "", paragraphs: [] };
      sections.push(current);
    }
    current.paragraphs.push(block);
  }

  const labelled = sections.filter((s) => s.key !== "other" && s.paragraphs.length > 0);
  if (labelled.length === 0) return null; // unrecognised shape: caller shows the plain text
  return { sections: sections.filter((s) => s.paragraphs.length > 0), dataCurrency };
}
