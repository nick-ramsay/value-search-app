import ReactMarkdown from "react-markdown";

import { parseAssessmentSections } from "@/lib/assessment-sections";
import { toParagraphs } from "@/lib/paragraphs";

/**
 * A sector/industry assessment laid out as labelled sections (Current Sentiment, 12-Month Outlook,
 * What This Means for Investors, ...), the same way each Undervalued Pick shows Thesis / Catalyst /
 * Bear case. Falls back to the plain text when the assessment isn't in the expected shape.
 */
export default function AssessmentSections({ text, fallbackClassName }: { text: string; fallbackClassName?: string }) {
  const parsed = parseAssessmentSections(text);
  if (!parsed) {
    return (
      <div className={fallbackClassName}>
        <ReactMarkdown>{text}</ReactMarkdown>
      </div>
    );
  }

  return (
    <dl className="undervalued-pick__fields assessment-sections mb-0">
      {parsed.sections.map((section, i) => {
        // A long single paragraph reads better broken at sentence boundaries.
        const paragraphs =
          section.key === "sources"
            ? section.paragraphs
            : section.paragraphs.flatMap((p) => toParagraphs(p, { minLength: 700, target: 420 }));
        return (
          <div className="undervalued-pick__field" key={`${section.key}-${i}`}>
            {section.label ? (
              <dt className={`assessment-label assessment-label--${section.key}`}>{section.label}</dt>
            ) : null}
            <dd className="undervalued-pick__value assessment-sections__body stock-card__assessment-markdown mb-0">
              {paragraphs.map((p, j) => (
                <ReactMarkdown key={j}>{p}</ReactMarkdown>
              ))}
            </dd>
          </div>
        );
      })}
    </dl>
  );
}
