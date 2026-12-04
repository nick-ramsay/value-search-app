// Countries are stored exactly as FMP supplies them: ISO-3166 alpha-2 codes
// ("US", "CN"). This only turns a code into a display name for the UI, using the
// platform's own locale data — there is no hand-kept lookup table.
const regionNames: Intl.DisplayNames | null = (() => {
  try {
    return new Intl.DisplayNames(["en"], { type: "region" });
  } catch {
    return null;
  }
})();

export function countryLabel(code: string | null | undefined): string {
  const value = (code ?? "").trim();
  if (!value) return "";
  if (!/^[A-Za-z]{2}$/.test(value)) return value;
  try {
    return regionNames?.of(value.toUpperCase()) ?? value;
  } catch {
    return value;
  }
}
