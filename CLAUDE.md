@AGENTS.md

# value-search-app: UI guide and working rules

A Next.js 16 (webpack) + React 19 app styled with Bootstrap 5.3 and a design-token layer in `src/app/globals.css`. This file is the written source of truth for how the UI should look and how to work on it. Update it in the same commit as any change that alters a rule below.

## Look and feel

- **Minimalist and calm.** Flat warm surfaces, hairline borders, almost no shadow, one violet accent. Prefer removing something to adding decoration.
- **Avoid "AI-generated" tells:** no all-caps, letter-spaced labels, no emoji, no gradients on UI chrome, no accent bars on rounded cards. Use title case for headings, titles ("Important Disclaimer") and **every button, tab and segmented option** ("Delete Label", "Rate at the Time", "Clear Filters"; minor words such as to, of, and, at stay lower case unless first or last). Use sentence case for field labels, helper text and messages.
- **Colour carries meaning.** Green and red mean gain and loss (or good and bad). Do not use them for decoration. The accent marks the active or selected item. Trend tags are coloured text with a dot, not pills.
- **Buttons and fields are rounded rectangles, not pills.** Every clickable control (text buttons, icon buttons, chips, filter and sector chips) uses `var(--radius-btn)` (8px); text inputs, selects, search boxes and textareas use `var(--radius-input)` (10px). Pills remain only for non-clickable status and verdict badges (the AI rating, gains such as "+128%"), on/off switches, and the navbar's two pills: the stock search box and the user menu button.
- **Quiet over loud.** A secondary control (for example the Portfolio **Filters** button) is plain text with a chevron, so it can't be mistaken for a status. Reserve pills for non-clickable statuses and verdicts (AI rating).

### Shapes at a glance

| Element | Shape | Token / class |
|---|---|---|
| Buttons, icon buttons, chips, filter and sector chips | Rounded rectangle, 8px | `--radius-btn` |
| Text inputs, selects, search boxes, textareas | Rounded rectangle, 10px | `--radius-input` |
| Pick one of a few (USD / AUD, chart ranges, Trends views, theme, status picker, Portfolio tabs) | Segmented control: 10px track, 8px raised segment | `.segmented` |
| Navbar stock search box and navbar user menu button | Pill | (navbar only) |
| Non-clickable status and verdict badges (AI rating, gains such as "+128%") | Pill | `.badge`, `.stock-card__badge` |
| On/off switches | Pill | `.filter-toggle-slider` |
| Score health | Small dot before "Score": full green, half yellow, empty red ring | `.stock-card__score-dot` |
| Portfolio status in a card's action row | Desktop: coloured pill. Phones: thin outline in the status colour, no fill, no dot | `--radius-btn` |
| Hover on tabs, toolbar segments, table rows | Light accent tint, never `--glass-bg-subtle` | `--hover-bg`, `--row-hover-bg` |

## Tokens and theming

- Read colours, borders, shadows and text from tokens; never hard-code a colour that only works in one theme. Main tokens: `--glass-bg`, `--glass-bg-strong`, `--glass-bg-subtle`, `--glass-border`, `--glass-border-subtle`, `--glass-shadow*`, `--accent`, `--accent-fg`, `--accent-glass`, `--accent-text`, `--text-primary|secondary|tertiary`, `--status-<hue>` and `--status-<hue>-ink`, `--success`, `--danger`, `--input-bg`, `--dropdown-bg`, `--transition-fast`.
- The `--glass-*` names are legacy: the values are flat, opaque surfaces with no blur. Keep using the names.
- Two themes, light and dark. Dark applies through `[data-theme="dark"]` and through `prefers-color-scheme` when no theme is chosen (`:root:not([data-theme="light"])`). A new colour needs both. Check every change in both.
- Fonts: system sans for text, Space Grotesk (`--font-heading`) for page titles and the ticker, IBM Plex Mono (`--font-plex-mono`) for numbers and data. Use `font-variant-numeric: tabular-nums` where digits line up.

## Page structure

- Every page: `<main class="container pt-5 mt-4">` with the content in `col-lg-8` (about 616px on desktop), except the CSV upload page, which is wider.
- Page title card first (`card glass-card monthly-balances-page-heading` with an `h1.h5`). On pages that show the disclaimer, put the shared `DisclosureModal` link directly under the title card, centred, and nothing taller than a line between them.
- Do not reserve empty space for content that might appear. Empty states are one quiet line.

## Patterns to reuse

- **Settings** live on the Account page (`/account`): title card, then one card per setting (`.account-section`: heading, one-line explanation, the control). User-made lists are removable rounded-rectangle chips with an "Add …" button under them that reveals the input (with Add and Cancel); inputs for adding things are not shown until asked for.
- **Reading pages** (Economic Assessment, About): title card with a one-line lead (`.economy-assessment-heading`), a strip of key facts (`.economy-assessment-facts`), then numbered section cards (`.economy-assessment-section`). Use this for any new long-form page.
- **Toolbar / tabs:** equal-width segments in one card with hairline dividers (`.home-toolbar` on Home, `.mb-bar` on Monthly Balances). The active segment uses the accent colour. Hover fills use `--hover-bg` (table rows `--row-hover-bg`), a light accent tint that stands apart from the card; do not use `--glass-bg-subtle` for hover, it blends into the background. Hover fills must follow the control's real shape: only the first and last segment round their outer corners, and the active segment also gets a hover fill.
- **Segmented control (pick one of a few):** `.segmented` with `.segmented__btn` and `.is-active`, the shape first used for USD / AUD. A rounded-rectangle track (`--radius-input`), never a pill, on a faint fill; the chosen option is a raised light segment in accent text. Variants: `--fill` (segments share the full width), `--fill-phone` (full width on phones only, e.g. the nine chart ranges), `--sm` (chart chips), `--natural` (with `--fill`, when labels differ in length, e.g. Light / Dark / System: no label may crowd its segment's edges). Portfolio statuses use `segmented__btn--avoid|watch|queued|own|hold` so the chosen one takes its status colour. Used for currency and rate (Monthly Balances), chart ranges (1W … Max, 1Y / 3Y / All), Trends views, theme, the status picker and the Portfolio tabs. Any new one-of-a-few choice uses it; toolbars (`.home-toolbar`, `.mb-bar`), multi-select chips (labels, sectors) and on/off toggles stay as they are.
- **Status pills:** rating and score badges (`.badge`, `.stock-card__badge`).
- **Quote card** (`StockResultCard`): header, then ledger rows that share one label column (`.stock-card__ledger-label`: Price, Bought, Trend), then the signals row, then actions. Price shows the day's percentage change as coloured text with a caret. Price-trend flags (Momentum, Bottom, Topping, Falling Knife) live in the Trend row, only when one applies. The ticker shares its line with the card tools (About, News, Refresh, Claude check: one neutral icon style) and the company name runs full width below. Actions (Trends, Assessment, Notes, + Portfolio) are plain text under a hairline; on phones Assessment reads "AI", buttons take their natural width and drop their chevrons. The score reads "Score 93%" with a small dot before it for its health, shown by fill as well as colour so it never relies on telling green from yellow: full green above 66%, half-filled yellow 33-66%, an empty red ring below 33% (the same bands as the score badge colours). The portfolio status ends the row: a coloured pill on desktop, and on phones a thin outline in the status colour (`--radius-btn` rounded rectangle, no fill), never a dot.
- **Dropdown panels:** Home filters use Bootstrap dropdowns. The Portfolio Filters panel manages its own open state, closes on any outside click or Escape, and must stay unclipped by its container (`overflow: visible`). Bootstrap's outside-click handling failed there once a control inside the panel was toggled.
- **Sign-in screens:** "Continue with Google" (`GoogleButton`) sits above the email form with an "or" divider and renders only when Google sign-in is configured on the server. Sign-in and sign-up are the same action for Google.
- **Locks and warnings:** editing is locked by default on Monthly Balances. The Unlocked state pulses red (`.mb-bar__item--unlocked`) and respects `prefers-reduced-motion`. Destructive actions on Monthly Balances (deleting a month, archiving an account) confirm in a modal. Deleting something the user made (a note, a custom label) asks them to type it (or the confirm word) in a modal first. The Home loading skeleton lives in `src/app/(home)/` so it never shows on other pages; a page that needs a skeleton gets its own `loading.tsx`.
- **Charts:** hand-rolled SVG, no grey plot box, soft gradient area, only the latest point drawn (every point keeps a hover target), always fitted to width, 1Y / 3Y / All range chips. The stock price chart has 1W to 10Y ranges that share the full width on phones (up to nine chips), shows the range's fitted trend as a coloured dashed line, and offers Trend (with its %/yr), Support and 200-day average as legend toggles, the 200-day average on by default and Trend and Support off until the viewer switches them on. A "Signals" toggle (off by default) shades the dates each recorded price signal was firing and lists them in a labelled timeline under the chart (every period with its dates, never colour alone; more than three fold behind "Dates"). Periods come from the pyworker replaying past prices (`stock-price-history.signalPeriods`), else the recorded log under the chart with their values tagged on the price axis. Each support tag also shows how many times the price has bounced there, on a second line under the price ("3×"). Text on a filled chart tag uses `--on-accent` (white in light, near-black in dark) over an `-ink` fill, never hard-coded white: the dark theme's colours are too pale for it. **Give a chart as much width as possible, on phones and desktop:** stack a label rather than widen the price column, and let the plot run nearly to the card edges (the price chart cancels the panel's side padding, keeping 4px). The two toggles are one group: when the screen is too narrow for both beside the trend figure, both move to the next row together.
- **AI features** (Portfolio Advisor, Claude Check) show as one slim row that opens into the content, an AI sparkle icon (`bi-stars`, or `ClaudeMark` for Claude) on the row and on its run button, and never auto-open when a run finishes.

## Account tiers

- Every account has a tier, stored on the user as `role`: **free** (the default for every new account, including Google sign-ups), **pro** (everything free has, plus the Portfolio Advisor and Research) and **admin** (everything, including all admin tools). The old value `standard` counts as free. Anything unrecognised counts as free, never admin.
- Logic lives in `src/lib/tier.ts` (`normalizeTier`, `tierAllows(role, feature)`). To put a feature behind a tier, add it to `FEATURE_TIERS` there and check it on the **server** against the tier stored now (not the token; `userHasFeature` in `src/lib/tier-server.ts`), so a change applies without signing in again. The UI should hide or lock the feature, but never be the only check.
- The About page explains the app and lists what each tier includes (`TIER_ROWS` in `src/app/about/page.tsx`). Update it in the same commit as any change to a tier, a feature, a default or a schedule.
- Never show the admin tier or admin tools in anything customers see (About page, locked cards, emails, messages); list only Free and Pro. Admin UI appears only to admins.
- Admin tools stay admin only. An admin changes tiers in Admin, Accounts & Tiers (`/api/admin/users`); an admin cannot change their own tier.
- Free accounts see a locked, one-paragraph card for paid features, never a dead button.
- Paid accounts see a placeholder with the real row's layout while a paid feature loads (decide the tier on the server so it shows from the first paint), and a row between two blocks gets equal space above and below.

## Phones (390px is the reference width)

- Check every page at 390px and about 1100px. There must be no horizontal page scroll.
- Below 576px the card that groups quote cards (Home results, Portfolio status tabs) drops its frame so quote cards use the full page width.
- Wrap or scroll sideways rather than shrinking text below readable size. Sector chips are one scrolling row on phones.
- Prefer one line over two: the Home pager reads "Page 2 · 6,739 results" in a single centred label.

## Accessibility

- Visible `:focus-visible` states on every control. Icon-only buttons need `aria-label`.
- Animations respect `prefers-reduced-motion`.
- Keep real headings for each section (use `visually-hidden` when the visible heading is removed).

## Icons

Icons are a generated Bootstrap Icons subset. After adding any `bi-*` class, run `python3 scripts/subset-icons.py`, and `python3 scripts/subset-icons.py --check` before committing.

## Known gaps (do not copy these, fix them when touched)

- Some section headings (for example sector names on the Sector page, and the Home filter labels) are all-caps. They predate the no-all-caps rule. The quote card's labels are already sentence case.
- Several legacy class names say `monthly-balances-*` but are shared by every page title card.

## Verifying UI changes

- Run `npx tsc --noEmit` and `npx eslint src` before committing. There is no automated UI test suite, so verify in a browser (Playwright with Chrome) at 390px and 1100px, in light and dark.
- For signed-in pages, seed a throwaway user (its own `userId`) through the real API, never touch real users' or stock data, and delete the throwaway data afterwards.
- For any non-trivial visual change, show the user proposals with before and after screenshots and wait for approval before building.

## Git and release

- Never push without the user's explicit approval. Commit and merge into `main` locally first.
- This repo has two remotes: push `origin` first, then `prod` (separate commands). `prod` deploys to production.
- Server functions run in Sydney (`vercel.json`: `"regions": ["syd1"]`), next to the MongoDB Atlas cluster in AWS `ap-southeast-2`. Keep them together; with the functions in the US every database round trip crossed the Pacific and pages took about 2 s longer.
- Do not open pull requests unless asked.
