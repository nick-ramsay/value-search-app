import AppNavbar from "../components/AppNavbar";
import DisclosureModal from "../components/DisclosureModal";

export const metadata = { title: "About" };

export default function AboutPage() {
  return (
    <div className="min-vh-100">
      <AppNavbar />
      <main className="container pt-5 mt-4 about-page">
        <div className="row justify-content-center">
          <div className="col-lg-8">
            <section
              className="card glass-card monthly-balances-page-heading about-page__title"
              aria-label="About"
            >
              <div className="card-body monthly-balances-page-heading-body px-3 px-sm-4">
                <h1 className="h5 mb-0">About</h1>
              </div>
            </section>
            <p className="text-center small mb-0 about-page__disclaimer">
              <DisclosureModal />
            </p>

            <div className="about-page-sections">
              <section className="about-page-section">
                <h2 className="about-page-section-title">
                  <i className="bi bi-search about-page-section-icon" aria-hidden />
                  What is valuesearch.app?
                </h2>
                <p className="about-page-lead mb-0">
                  valuesearch.app is an application for exploring potential investment
                  opportunities. Search for any stock by name or ticker and get an
                  AI-written assessment, a rating and a value score, alongside the
                  sector, industry and economic backdrop it sits in.
                </p>
              </section>

              <section className="about-page-section">
                <h2 className="about-page-section-title">
                  <i className="bi bi-cpu about-page-section-icon" aria-hidden />
                  How it works
                </h2>
                <p>
                  Each stock is assessed by locally run AI models: a fast model (
                  <code className="about-page-code">gemma4:26b-mlx</code>) rates every
                  stock, and a larger one (
                  <code className="about-page-code">gemma4:31b-mlx</code>) double-checks
                  its more optimistic ratings. They use current quote data,
                  fundamentals (such as Price-to-Earnings, moving averages,
                  Price-to-Sales and Price-to-Book), a summary of recent news, and the
                  sector, industry and economy assessments for its market. Ratings are
                  calibrated to be cautious: a good company is not automatically a good
                  investment at today&apos;s price.
                </p>
                <p className="mb-0">
                  The market-wide write-ups (sector and industry outlooks, the economy
                  assessment and Undervalued Picks) are researched and written by
                  Claude using live web research.
                </p>
              </section>

              <section className="about-page-section">
                <h2 className="about-page-section-title">
                  <i className="bi bi-grid about-page-section-icon" aria-hidden />
                  What&apos;s in the app
                </h2>
                <ul className="about-page-list">
                  <li>
                    <strong>Home</strong> searches every assessed stock. Filter by sector,
                    industry, country, AI rating, price trend, price and score, and save
                    searches as bookmarks.
                  </li>
                  <li>
                    <strong>Portfolio</strong> keeps your stocks by status, with filters for
                    target reached and AI rating.
                  </li>
                  <li>
                    <strong>Sector &amp; Industry Assessments</strong> are AI outlooks for each
                    sector and industry. They also feed into individual stock assessments.
                  </li>
                  <li>
                    <strong>Economy &amp; Market Assessment</strong> is a weekly synthesis of
                    every sector and industry assessment plus the macro picture.
                  </li>
                  <li>
                    <strong>Undervalued Picks</strong> is a weekly ranked shortlist of the
                    most undervalued assessed stocks.
                  </li>
                  <li>
                    <strong>Research</strong> answers a free-text question using this
                    application&apos;s own stock data. Available on Pro accounts.
                  </li>
                  <li>
                    <strong>Monthly Balances</strong> is a personal net-worth tracker.
                    Record each account&apos;s balance month by month, in any currency, as
                    an asset or a debt. Balances convert to a single{" "}
                    <strong>Net (USD)</strong> figure. See year averages and projections,
                    import from or export to a spreadsheet, and exclude accounts from
                    the net total.
                  </li>
                </ul>
              </section>

              <section className="about-page-section">
                <h2 className="about-page-section-title">
                  <i className="bi bi-graph-up about-page-section-icon" aria-hidden />
                  Reading a stock card
                </h2>
                <p>
                  Each card shows the price with its change since the previous close, the
                  AI rating (Strong Buy to Strong Sell) and a value score. A{" "}
                  <strong>Trend</strong> label appears when the price chart matches a pattern:
                </p>
                <ul className="about-page-list">
                  <li>
                    <strong>Momentum</strong>: rising and still pushing to fresh highs.
                  </li>
                  <li>
                    <strong>Early Momentum</strong>: in an uptrend, just turned up and broke
                    out of a base, still well below its 52-week high.
                  </li>
                  <li>
                    <strong>Bottom</strong>: fell over recent weeks but shows signs of finding
                    a bottom.
                  </li>
                  <li>
                    <strong>Topping</strong>: rallied, then stalled into a sideways range.
                  </li>
                  <li>
                    <strong>Falling Knife</strong>: still making fresh lows, not necessarily a
                    bargain.
                  </li>
                </ul>
              </section>

              <section className="about-page-section">
                <h2 className="about-page-section-title">
                  <i className="bi bi-arrow-repeat about-page-section-icon" aria-hidden />
                  Data refresh schedule
                </h2>
                <ul className="about-page-list">
                  <li>
                    <strong>Quotes</strong> refresh each weekday, starting at 6:00 PM US
                    Eastern Time. The run takes several hours.
                  </li>
                  <li>
                    <strong>Fundamentals</strong> refresh once a week, starting at 6:00 PM US
                    Eastern Time on Fridays.
                  </li>
                  <li>
                    <strong>Stock assessments</strong> refresh continuously. The stock whose
                    assessment is oldest is redone first, so every stock is revisited in
                    turn.
                  </li>
                  <li>
                    <strong>Sector and industry assessments</strong> are refreshed daily in
                    batches.
                  </li>
                  <li>
                    The <strong>economy assessment</strong> and <strong>Undervalued Picks</strong>{" "}
                    are each refreshed weekly.
                  </li>
                </ul>
              </section>

              <section className="about-page-section">
                <h2 className="about-page-section-title">
                  <i className="bi bi-collection about-page-section-icon" aria-hidden />
                  Accounts and portfolios
                </h2>
                <p>
                  Create an account to organise stocks into <strong>Avoid</strong>,{" "}
                  <strong>Watch</strong>, <strong>Queued</strong>, <strong>Own</strong> and{" "}
                  <strong>Hold</strong>, take notes, set buy and sell price targets, and
                  add labels. When a stock reaches a target you set, it is marked on its
                  card and listed in a morning email on weekdays.
                </p>
                <p className="about-page-note mb-0">
                  Anyone can create an account and use it straight away. A verified email address is all it takes.
                </p>
              </section>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
