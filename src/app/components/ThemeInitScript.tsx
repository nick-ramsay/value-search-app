/**
 * Runs before React hydrates so the chosen light/dark mode is applied immediately and avoids
 * a flash. Reads localStorage.theme ("light" | "dark"; anything else = follow the OS) and sets
 * data-theme + data-bs-theme on <html>.
 *
 * There are exactly two themes — a standard light and a standard dark (see globals.css). The
 * old per-user background presets from /settings are gone, so a leftover 'bg-theme' value saved
 * by an earlier version is deleted here rather than left to linger in storage.
 */
export default function ThemeInitScript() {
  const script = `(function(){var el=document.documentElement;try{var t=localStorage.getItem('theme');var resolved;if(t==='light'||t==='dark'){resolved=t;el.removeAttribute('data-theme-system');}else{resolved=window.matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light';el.setAttribute('data-theme-system','true');}el.setAttribute('data-theme',resolved);el.setAttribute('data-bs-theme',resolved);localStorage.removeItem('bg-theme');el.removeAttribute('data-bg-theme');}catch(e){var d=window.matchMedia&&window.matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light';el.setAttribute('data-theme',d);el.setAttribute('data-bs-theme',d);}})();`;
  return <script dangerouslySetInnerHTML={{ __html: script }} />;
}
