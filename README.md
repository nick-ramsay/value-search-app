**value-search-app** is a [Next.js](https://nextjs.org) app, styled with Bootstrap, that surfaces AI-generated value-investing research. It reads data produced by the sibling **`value-search-pyworker`** repo (stock quotes/fundamentals scraping, LLM assessments, scoring, price-trend detection) out of a shared MongoDB database — this app itself is read-mostly against that pipeline, plus its own auth/portfolio/notes features layered on top.

## Application overview

### Stock search & assessments (`/`)
The home page lists every symbol with an AI assessment (`stock-ai-assessments`), sorted by AI rating then value-score percentage, 25 per page. Search by ticker/name, or filter by industry/sector/country, exclude ETFs, set a minimum price, or narrow to symbols currently flagged by three price/trend signals:

- **Moving average support** — `valueSearchScore.movingAverageSupport` (golden cross + price near the 50d MA)
- **Recently bottomed** — `priceTrend.bottoming.isBottoming` (fell over recent weeks, shows signs of finding a bottom)
- **Topping / choppy** — `priceTrend.toppingChop.isToppingChop` (rallied then stalled into a sideways range)

Each result renders as a card (`StockResultCard`) showing price, AI rating (tap it, or hover it with a mouse, to see when it was last updated; `AiRatingPill.tsx`), value-score badge (click for the full point breakdown), the bottoming/toppingChop pills above when they fire, and expandable panels for the full AI assessment, a "View trends" panel with three charts (value score over time, AI rating over time, and daily price history (1W to 10Y ranges, a fitted trend line with its %/yr, the percentage move for the range, and optional Support and 200-day average overlays) with the bottoming/toppingChop window shaded when applicable — `HistoryCharts.tsx`, backed by `/api/value-history`), the raw quote/fundamentals data used to generate the assessment (signed in only), and notes/status tracking (signed in only).

### Undervalued Picks (`/undervalued-picks`)
Renders the weekly AI-ranked shortlist from `stock-undervalued-reports` (`_id: "current"`, written by the pyworker's `generate_undervalued_report.py`): each pick shows its thesis/catalyst/bear case plus screening-signal chips — sector/market cap, country (tinted by market tier), any size/liquidity or value-trap warnings that survived selection, and a bottoming/topping-chop price-signal chip when one fired (display only — the pyworker doesn't let this retroactively change which stocks were picked).

### Economy Assessment (`/economy-assessment`)
Renders the current weekly macro report from `stock-economy-assessment` (`_id: "current"`, written by `generate_economy_assessment_claude.py`): State of the Economy, Leading Sectors and Industries, Late-Cycle and Overvaluation Risk, and Undervalued and Underappreciated Opportunities.

### Sector Assessments (`/sector-assessments`)
Browse `stock-sector-industry-assessments` (written by `generate_sector_industry_assessments_claude.py`) by sector, showing the current-sentiment / 12-month-outlook / investor-implications writeup for each industry within it.

### Portfolio (`/portfolio`, signed in)
Track individual symbols against a personal status — `Avoid`, `Watch`, `Queued`, `Own`, `Hold` — plus per-symbol notes, backed by `/api/user-stocks-by-status`, `/api/user-stock-counts`, and `/api/user-stock-labels`.

#### Portfolio Advisor (Pro and Admin tiers)
A card on the Portfolio page (`PortfolioAdvisor.tsx`, a slim accordion row that opens into the review). **Run review** reviews every Own and Hold item against its own AI assessment, its industry assessment and the economy assessment, plus the position itself (gain or loss against the price paid, sell target, price-trend signals, support levels, notes), and returns Keep / Keep but watch / Worth considering selling for each holding with reasons, a portfolio summary and observations. It is manual: `POST /api/portfolio-advisor` only inserts a request into `portfolio-advisor-requests`; the pyworker's request daemon runs `portfolio_advisor.py` on the local `gemma4:31b-mlx` model (about 8 minutes for ~35 holdings) and writes the result back onto that document, and the card polls `GET /api/portfolio-advisor`. Free accounts see a locked card and get no data; access is checked on the server against the stored tier. Non-admins are limited to 3 reviews a day, 10 minutes apart.

The same card has an **ETF overlap** section (`src/lib/etf-overlap.ts`, returned by `GET /api/portfolio-advisor`): which of the user's ETFs hold stocks they also own directly, which stocks are held both ways and through which ETFs, and which of their ETFs overlap each other. It is computed fresh on every read from each fund's stored top 10 holdings (`stock-quotes` `holdings`), not by the model, so it needs no review run, never goes stale, and is a minimum (holdings below a fund's top 10 are not stored).

### Account tiers
Every account has a tier (stored as `role`): **free** (default for new accounts, including Google sign-ups), **pro** (adds the Portfolio Advisor and Research) and **admin** (everything, including the admin tools). `src/lib/tier.ts` is the single place that maps features to tiers (`tierAllows`); the old value `standard` counts as free. Admins change tiers in **Admin, Accounts & Tiers** (`/api/admin/users`); an admin cannot change their own tier.

### Admin tools (`/admin` and the stock card)
Admin only. Manual refreshes for the economy assessment, undervalued picks and a single stock (the refresh button on a stock card), each a request document the pyworker daemon picks up. **Claude Check** (the Claude button next to the refresh button, `ClaudeCheckButton.tsx`, `/api/admin/claude-check`) runs a stock's assessment prompt through Claude on the Mac and shows it beside the stored Ollama assessment; a red "!" marks a disagreement. Read-only: nothing stored about the stock changes.

### Authentication
Email/password auth via NextAuth (`CredentialsProvider`), plus optional **Sign in / Sign up with Google** (`GoogleProvider`, see below), with account creation (`/create-account`, two-step via `/create-account-request`) and password reset (`/reset-password`, `/reset-password-request`) flows that send email through the configured SMTP/Gmail settings below. Monthly Balances, Portfolio and Research are gated behind sign-in (Research also needs a Pro or Admin account); the search/assessments/reports pages are open to everyone, with extra detail (research inputs, notes) unlocked once signed in.

---

## Getting Started

### MongoDB Setup

Set the following environment variables before running the app:

```bash
export MONGODB_URI="mongodb://localhost:27017"
export MONGODB_DB="value_search"
```

### Collection name overrides (optional)

The app's default collection names match what `value-search-pyworker` writes, but each can be overridden if your database uses different names:

| Variable | Default | Used by |
|---|---|---|
| `MONGODB_AI_ASSESSMENTS_COLLECTION` | *(required, no default)* | Stock search, portfolio, undervalued-picks source lookups |
| `MONGODB_STOCK_QUOTES_COLLECTION` | `stock-quotes` | Price/industry/sector/country enrichment for search results |
| `MONGODB_SECTOR_INDUSTRIES_COLLECTION` | `stock-sector-industries` | Industry picker narrowed by selected sector(s) |
| `MONGODB_SCORE_HISTORY_COLLECTION` | `stock-score-history` | "Value score over time" chart |
| `MONGODB_AI_ASSESSMENTS_HISTORY_COLLECTION` | `stock-ai-assessment-history` | "AI rating over time" chart |
| `MONGODB_PRICE_HISTORY_COLLECTION` | `stock-price-history` | "Price history" chart (about 10 years of daily closes; also holds the stored `supportLevels`) + bottoming/toppingChop chart annotations |

### Auth & email (for account creation / password reset)

| Variable | Description |
|---|---|
| `NEXTAUTH_SECRET` | NextAuth session encryption secret |
| `EMAIL_HOST` / `EMAIL_PORT` / `EMAIL_SECURE` / `EMAIL_USER` / `EMAIL_PASSWORD` / `EMAIL_FROM` | SMTP settings for account-creation/password-reset emails |
| `GMAIL_CLIENT_ID` / `GMAIL_CLIENT_SECRET` / `GMAIL_REFRESH_TOKEN` | Alternative Gmail OAuth send path, if used instead of plain SMTP |
| `NEXTAUTH_URL` | The public address of the site, for example `https://www.valuesearch.app`. NextAuth builds the Google callback address from it, so it must match the domain people actually use |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | Optional. Setting both turns on Google sign-in and sign-up; leave them unset and the Google buttons stay hidden |
| `GOOGLE_SIGNIN_ENABLED` | Optional. Set to `true` to turn on Google sign-in using the existing `GMAIL_CLIENT_ID` / `GMAIL_CLIENT_SECRET` instead of a dedicated client |
| `CRON_SECRET` | Shared secret for `/api/revalidate/*` cron-triggered cache revalidation |

### Google sign-in (optional)

1. Use a Google OAuth client of type **Web application**: either the one already used for sending email (the Gmail OAuth client) or a new one. Add the authorised redirect URI `<NEXTAUTH_URL>/api/auth/callback/google` (and `http://localhost:3000/api/auth/callback/google` for local development).
2. Either set `GOOGLE_SIGNIN_ENABLED=true` (reuses `GMAIL_CLIENT_ID` / `GMAIL_CLIENT_SECRET`) or set `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`, and make sure `NEXTAUTH_URL` is the real site address.
3. How it behaves: "Continue with Google" signs in or signs up in one step. Only a Google-verified email is accepted. A first-time email creates a free-tier (never admin) account with no password; an existing account with the same email is linked to the Google identity and keeps its data and role. Google-only users can still set a password with **Reset password**. Accounts marked `disabled: true` are refused.

### Datadog RUM (optional, client-side)

| Variable | Description |
|---|---|
| `NEXT_PUBLIC_DATADOG_RUM_APPLICATION_ID` / `NEXT_PUBLIC_DATADOG_RUM_CLIENT_TOKEN` | Datadog RUM application credentials |
| `NEXT_PUBLIC_DATADOG_SITE` / `NEXT_PUBLIC_DATADOG_ENV` | Datadog intake site and environment tag |
| `NEXT_PUBLIC_APP_VERSION` | Version tag attached to RUM sessions |

### Account page and custom labels

`/account` (signed in; in the user menu) holds account settings. **Labels:** each account keeps its own list of stock labels in `users.labelOptions`; until it is first changed it is just `valuesearch.app` (`src/lib/labels.ts`). Up to 20 labels of 30 characters, unique ignoring case (`GET`/`POST`/`DELETE /api/account/labels`, always the signed-in account). The labels picked for a stock are stored on the stock (`userstockdatas.labels`), so removing a label from the list never untags stocks; a card still offers a removed label while that stock has it, so it can be taken off. Cards share one request for the list (`src/lib/use-label-options.ts`).

### Monthly balances (signed-in users)

The **Monthly balances** page (`/monthly-balances`) is protected the same way as **Portfolio**: unauthenticated visitors are redirected to `/login` (with a return URL). After you sign in, open it from the user menu in the navbar.

- **Collections:** `usermonthlybalancesheets` (`UserMonthlyBalanceSheet`) holds accounts and month rows, plus **`yearlyNetWorthAveragesMatchSheet`** (`Boolean`, default `false`): when **`true`**, stored yearly aggregates match the sheet; **`false`** means the sheet changed since yearly averages were last computed (any PATCH that can affect Net also sets this to **`false`**). **`currencyusdexchangerates`** (`CurrencyUsdExchangeRate`) stores **USD per one unit** of each tracked ISO currency (`usdPerUnit`, timestamps). An **AUD** row is created on first use of the FX helpers so the collection is never empty of that starter entry. **`usernetworthyearlyaverages`** (`UserNetWorthYearlyAverage`) stores one document per user per **calendar year** with **`averageNetUsd`** (mean of monthly **Net (USD)** for months in that year that have a full, computable total) and **`monthCount`**. Those averages are recomputed **only when needed**: **`GET /api/monthly-balances`** and **`GET /api/monthly-balances/yearly-averages`** call the sync function **only if** `yearlyNetWorthAveragesMatchSheet` is not **`true`** (missing/`false` means stale); after a successful sync the flag is set to **`true`**. PATCH handlers do **not** run sync—they only mark the sheet stale. Years with no valid monthly nets remove that year’s row for the user.
- **Yearly trend & projection** (`usernetworthprojections` / `UserNetWorthProjection`): one document per user, upserted whenever yearly averages are recomputed. Historical **`averageNetUsd`** values are **means of monthly balance-sheet Net snapshots** (wealth levels), not monthly income. When the first and last historical averages are both positive and span at least one year, **`simpleAnnualizedGrowthRate`** stores the **CAGR** between those endpoints (fraction, e.g. `0.04` ≈ 4% per year); otherwise growth is treated as **0%** for projection. For each of the next **30** calendar years (**current year + 1** through **+30**), **`projectedNetWorthUsd`** is **baseline net (latest month)** compounded annually: baseline × **(1 + CAGR)^t** (`t` = 1 for the first projected year). If there is no yearly data left, the projection document is removed. **`GET /api/monthly-balances/yearly-averages`** returns **`rows`**, **`trendAndProjection`** (or `null` if none), and still triggers sync when the sheet is stale.
- **Monte Carlo reference (Python worker):** `usernetworthmontecarlosimulations` (`UserNetWorthMonteCarloSimulation`) can be populated by the sibling **`value-search-pyworker`** script `projections/monte_carlo_net_worth.py` (or `projections/run_all_monthly_balance_projections.py`) for distribution-style 30-year net-worth scenarios (see that repo’s README). When **Year averages** or **Projections** is selected, the client also loads **`GET /api/monthly-balances/monte-carlo-simulation`**. If a document exists, the **Projections** bar chart uses the stored **median (p50) “most likely” net worth in USD per projected year** instead of the CAGR-compounded series from **`trendAndProjection`**. Re-run the worker after upgrading it so stored `methodVersion` and numbers stay in sync with the latest estimator.
- **Behavior:** Each account has an ISO 4217 **currency**; asset balances are stored as positive numbers and debt balances as negative numbers. **Net** is always shown in **USD**: each entered cell is multiplied by that account currency’s `usdPerUnit` and summed (debts stay negative). If a rate is missing for a currency used in a row, Net shows an em dash for that row. While the sheet is loading from the API, a spinner appears in the table area instead of the grid or empty-state copy. **Edit lock:** the header **Edit** / **Locked** toggle prevents editing balance cells (desktop table and mobile cards). **Locked** uses a red (`btn-danger`) button; **Edit** uses green (`btn-success`). **Locked is the default.** The value is stored in `localStorage` under **`value-search-mb-balance-cells-locked`** (`1` = locked, `0` = explicitly unlocked; missing key keeps the default locked). Locking while a cell is focused saves that cell (same as blur) then clears edit mode.
- **Exchange rates:** When a user **creates** an account, that account’s currency is **upserted** into `currencyusdexchangerates` if it was not already present. On **sign-in** (NextAuth `signIn` event) and whenever the monthly-balances API returns sheet data, the server ensures each non-USD currency on the user’s active accounts has a row; if the rate is **missing** or **older than 24 hours**, it **fetches** current USD-based rates from the public [Frankfurter API](https://www.frankfurter.app/) (`api.frankfurter.dev`, ECB data) and updates MongoDB. The GET/PATCH responses include a **`rates`** map (code → `usdPerUnit`) for the client Net calculation. The seed upserts (`ensureAustralianDollarSeed`, `ensureCurrenciesTracked`) run with `timestamps: false` so they do not bump `updatedAt`; before that fix every page load refreshed the timestamp and the 24-hour refresh never fired, leaving today's rate stale.
- **Month-end exchange rates (history):** **`currencyusdmonthlyrates`** (`CurrencyUsdMonthlyRate`, unique on `currency` + `monthKey`) stores the **month-end** rate for each completed month: `usdPerUnit` from the last trading day in the month (`rateDate`). `getMonthlyUsdRates` in `src/lib/monthly-fx-rates.ts` reads the stored months and backfills any missing ones with **one** Frankfurter time-series request (`/v1/START..END?from=USD&to=…`; ECB data starts in 1999), then saves them; completed months never change, so each is fetched once for all users. The current and future months are not stored. The GET/PATCH responses add **`ratesByMonth`** (`YYYY-MM` → code → `usdPerUnit`); if the fetch fails, the missing months are omitted and the client uses today's rate for them.
- **Exchange-rate toggle:** when the sheet has a non-USD account that counts towards Net, a small **Rate at the Time / Today's Rate / 10-Year Average** control appears under the chart tabs (Monthly sheet and Year averages views). **Rate at the time** converts each month at its own month-end rate (today's rate for the current month), so USD totals include currency moves; **Today's rate** converts every month at today's rate, so month-to-month changes reflect balances only; **10-Year Average** (the default until another is chosen) does the same at the mean of the month-end rates of the last 120 completed months (`tenYearRates` in the API response, from `getTenYearAverageUsdRates`; a currency with fewer than 100 of those months falls back to today's rate, and the note says so). The choice applies to the Net chart, the summary figures, the Net (USD) column and change, and the Year averages chart (recomputed in the browser from the monthly points in Rate at the time mode; the stored yearly rows use today's rate). It is saved in `localStorage` as **`value-search-mb-fx-mode`** (`historical`, `today` or `average`). **Projections** always use today's rate.
- **Display currency:** next to the rate toggle, a **USD / AUD / …** control (USD plus every currency on a net-worth account) converts every total into the chosen currency: Net column and change, summary figures, Net chart, Year averages and Projections, with labels such as **Net (AUD)**. Conversions go through USD: in **Rate at the time** mode both legs use that month's end rate, so an AUD account shown in AUD is exact; **Projections** (stored in USD) convert at today's rate. Year averages are computed in the browser from the monthly points whenever the sheet has a non-USD account. The chart components read the currency from `DisplayCurrencyContext` (`src/app/monthly-balances/displayCurrency.ts`). Saved in `localStorage` as **`value-search-mb-display-currency`**; individual account cells always stay in the account's own currency.
- **Yearly averages and FX:** the stored yearly averages and projections are computed at today's rate. **`yearlyNetWorthAveragesFxStamp`** on the sheet records the rates they used (e.g. `AUD:0.647`, three decimals); GET recomputes them when the sheet changed **or** today's rate has moved since (`syncYearlyNetWorthIfStaleFromSheetDoc`).
- **Layout:** The **Monthly Balances** title sits in its own compact **`liquid-glass-card`** at the top. When the sheet has finished loading, the main column shows empty-state copy when needed, then **`monthly-balances-chart-view-section`** with a **Charts** subheading and toggles for **Monthly sheet** / **Year averages** / **Projections**, then the chart for the selected view. Directly **below the charts**, a **`monthly-balances-toolbar`** (also **`monthly-balances-table-toolbar`**) glass panel holds **Cells** (Edit/Locked), **Data** (Export CSV, Upload from CSV, Columns), and **Add new account** / **Add new month** with the same expandable panels as before—**above the balance grid** (the grid section is omitted only when there are no months and no accounts yet). The last chosen view is stored in `localStorage` as **`value-search-mb-table-view`** (`sheet`, `yearly`, or `projections`). **Year averages** shows a **bar chart** of average monthly Net (USD) per calendar year above the balance grid (same SVG styling as the monthly Net chart; years chronological left to right, x-axis shows year and month-count line). **Projections** shows a **single** bar chart: **Monte Carlo median (p50) per year** when a stored simulation exists, otherwise **CAGR-compounded total Net by year** from **`trendAndProjection`**, with a **Year-by-year values** accordion under the chart that opens to a compact table of the same estimated amounts per year. The balance table stays visible for every view so you can keep editing while reviewing averages or projections. **Year averages** and **Projections** both trigger **`GET /api/monthly-balances/yearly-averages`** (`rows` + `trendAndProjection`; yearly rows come from `usernetworthyearlyaverages`); the same fetch loads **`GET /api/monthly-balances/monte-carlo-simulation`** for the projections chart when applicable. The client refetches when the sheet data changes while you stay on either view. While loading, only a spinner card appears under the title (toolbar is omitted until data is ready). In **Monthly sheet** view, when you have at least one account and at least one month row, a **Net (USD) by month** bar chart appears above the grid, using the same Net (USD) rules as the column, with months in **chronological** order (earliest on the left; the table lists months with the newest first). The x-axis shows a **short month** and **year** on two lines; if there are many months, the chart grows wider and **scrolls horizontally** so labels stay readable—hover a bar for the full month name and net amount. When the sheet has **Real Estate** and **Mortgage** accounts, the chart is stacked: **home equity** (Real Estate plus Mortgage, converted to USD with the same rules as Net, exempt accounts left out; `homeEquityUsdForMonth` in `src/lib/monthly-balances.ts`) is the blue base layer and everything else sits above it in the usual green (or red when negative), with a small legend, and the hover text gives both figures. Mortgage Offset accounts are cash, so they count as "everything else". With no Real Estate or Mortgage balances the chart looks as it always did. **`monthly-balances-table-viewport`** is a transparent, borderless scroll container (`width`/`max-width: 100%`, **`min-width: 0`**, **`max-height`**, no padding); the **`monthly-balances-table`** keeps **`width: max-content`** so wide grids scroll inside the viewport instead of widening the page. On desktop, the viewport **starts scrolled to the right** so **Net (USD)** and the right-hand account columns appear first (scroll left to reach the Month column).
- **Sticky columns:** The Month and Net columns stay fixed while you scroll horizontally (viewport width ≥ 768px). Their backgrounds use a solid base color under the glass tint so account cells do not appear to slide past the inner edges of those columns. Scrolling account headers/cells use opaque fills instead of frosted blur so content does not read through at the seams next to sticky columns. **`thead` corner cells use higher `z-index` (7 / 8) than **`tbody` sticky cells** (2 / 3) so when scrolling vertically, body Month/Net cells stay behind the entire header row—including the Month / Net (USD) labels—like the account headers.
- **Small screens:** Below the `md` breakpoint (narrow phones and small tablets), the sheet switches to a **card-per-month** layout: each month shows Net (USD) in the header and one row per account with currency, full-width tap targets for balance entry, and the same save/edit behavior as the desktop table. The wide spreadsheet table is not shown on small viewports to avoid horizontal scrolling.
- **CSV export:** On **Monthly Balances**, under **Data**, **Export CSV** downloads a pivot file: each row is a **`YYYY-MM`** month, the first column is **`Month`**, and each remaining column is the **signed total** (assets positive, debts negative) for all accounts that share the same **asset/debt kind**, **account type**, and **English ISO currency display name** (for example `Asset Checking (US Dollar)`). Amounts are **rounded to two decimals** like the rest of the sheet; months are **oldest first**; empty cells mean no balance was entered for that group in that month.
- **CSV upload wizard:** From **Monthly Balances**, use **Upload from CSV** to open `/monthly-balances/upload` (signed-in only). The file must be `.csv`. The first column is month labels as **MONTH-YEAR** in English (e.g. `August-2018` or `Aug-2018`). The first row’s remaining columns are **account names**; every data row must have exactly as many columns as the header. Balance cells must be empty or valid numbers (invalid text fails the upload). Each **YYYY-MM** month must appear at most once. Purely negative non-zero values in a column suggest **Debt**; purely positive **Asset**; mixed-sign columns are flagged. Amounts are rounded to **two decimal places** on import (client analysis and server save). After analysis, you can **edit account names** and must **choose** account type and currency (no defaults), adjust Asset/Debt, then **Save to Monthly Balances**. If the sheet **already has** accounts or month rows, a modal offers **add as additional data** (merge, same name rules as a normal import) or **overwrite** (with a second step: type `I am sure` and confirm) which purges the sheet and imports only the CSV. The client calls `PATCH /api/monthly-balances` with `op: "wizardImport"` and `sheetMode` `merge` or `replace`. Future months are still rejected; merge mode cannot use a name that matches an active or archived account.
- **Months vs accounts:** With no saved sheet, or no months and no accounts, the table is empty. You can add months before accounts (month-only rows, no balance columns). When you have at least one account but no month rows, the server adds the **current calendar month** as the first row automatically.
- **Adding months:** The UI supports a single month (`addMonth`) or an inclusive **From / Through** range (`addMonthRange`); months already stored are skipped so nothing is duplicated.
- **Deleting months:** With the sheet in **Edit** mode (not **Locked**), each month row has a delete control. A modal requires typing the **month label** exactly as shown in the row (e.g. English full month and year as displayed). The **`removeMonth`** PATCH op deletes that `monthRow`. If you remove every month while at least one active account remains, the server inserts the **current calendar month** again (same behavior as loading with accounts but no months).
- **Archiving accounts:** Removing an account from the table uses a confirmation modal and sets `archived: true` on that account (balances remain in MongoDB but are omitted from API responses until you **restore** via `restoreAccount`). Creating a new account with the **exact same name** as an archived one returns `409` with `code: "ARCHIVED_ACCOUNT_EXISTS"` and `archivedAccountId`; the UI offers **Restore archived account** instead of duplicating.
- **Editing accounts:** The account info modal lets you change name, asset/debt, account type, and currency. Unsaved changes show a **Save** button; saving uses the `updateAccount` PATCH op (same duplicate-name and archived-name rules as `addAccount`). Switching between asset and debt **re-signs** stored balances for that column so magnitudes stay the same.
- **Unvested RSU:** Under asset account types, **Unvested RSU** adds a **vesting date** (`YYYY-MM-DD`) stored on the account; it is required when this type is selected. When you choose this type while adding an account, a date field appears and defaults to **four years** from today (local calendar date). The CSV upload wizard applies the same default if you assign **Unvested RSU** without sending a date.
- **Real Estate auto-growth:** Under asset account types, **Real Estate** adds **Annual Growth (%)** (default `4`). The value is stored on the account as `annualGrowthPercent`. When you add new month rows (`addMonth` or `addMonthRange`), each Real Estate account with a prior-month value auto-fills the new month using monthly compounding: `newMonth = priorMonth * (1 + annualGrowthPercent / 1200)`, rounded to 2 decimals.
- **Exempt from Net Worth:** In **Account details**, you can check **Exempt from Net Worth** so that account’s balances are **not** included in each row’s **Net (USD)** total (balances still display normally). The flag is stored on the account (`exemptFromNetWorth`).
- **Column visibility:** Use **Columns** in the sheet header (or the **Hide this account column** toggle in **Account details**) to show or hide account columns. Hidden column ids are saved per user on the monthly-balance sheet (`hiddenColumnIds`) so your choices persist across logins. Hiding a column affects the grid only: **Net (USD)** still includes every active account except those marked **exempt from net worth** (same totals as the monthly Net chart and server-side yearly averages).

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

You can start editing the page by modifying `src/app/(home)/page.tsx` (the Home page and its loading skeleton live in the `(home)` route group, so the skeleton never shows on other pages). The page auto-updates as you edit the file.

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Geist](https://vercel.com/font), a new font family for Vercel.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.

### Function region (keep it next to the database)

`vercel.json` pins the server functions to **`syd1`** (Sydney), the same region as the MongoDB Atlas cluster (AWS `ap-southeast-2`). Without it Vercel runs them in `iad1` (Washington DC), and every database round trip crosses the Pacific (about 200 ms each instead of about 2 ms); the home page's cards took about 2 s to arrive because of it. If the database ever moves, move this setting with it.

### MongoDB Atlas and "Server selection timed out"

If you see `MongoServerSelectionError: Server selection timed out after 30000 ms` on Vercel, the app cannot reach your MongoDB Atlas cluster. Vercel runs on dynamic IPs, so Atlas must allow connections from anywhere:

1. In [MongoDB Atlas](https://cloud.mongodb.com/) go to **Network Access**.
2. Click **Add IP Address**.
3. Choose **Allow Access from Anywhere** (adds `0.0.0.0/0`).
4. Confirm.

Use a strong database username and password; access is still protected by credentials. Ensure `MONGODB_URI` and any other required env vars are set in your Vercel project **Settings → Environment Variables**.

## Icons

The app uses a trimmed copy of Bootstrap Icons (`src/app/bootstrap-icons-subset.css` +
`src/app/fonts/bootstrap-icons-subset.woff2`, ~10KB instead of ~230KB). It is generated from
the icons actually referenced under `src/`:

```bash
npm run icons          # regenerate after adding/removing an icon (needs: pip install fonttools brotli)
npm run icons:check    # exits non-zero if the subset is stale — an icon used in code but
                       # missing here would render as a blank square
```
