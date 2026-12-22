import AppNavbar from "../components/AppNavbar";
import DisclosureModal from "../components/DisclosureModal";

export const metadata = { title: "About" };

export default function AboutPage() {
  return (
    <div className="min-vh-100">
      <AppNavbar />
      <main className="container pt-5 mt-4 about-page">
        <div className="row justify-content-center">
          <div className="col-lg-8 economy-assessment-page">
            <section
              className="card glass-card monthly-balances-page-heading economy-assessment-heading"
              aria-label="About"
            >
              <div className="card-body monthly-balances-page-heading-body">
                <h1 className="h5 mb-0">About</h1>
                <p className="economy-assessment-lead mb-0">
                  What valuesearch.app does, how its assessments are made and how often they refresh.
                </p>
              </div>
            </section>
            <p className="text-center small about-page__disclaimer">
              <DisclosureModal />
            </p>

            <section className="economy-assessment-facts" aria-label="Refresh at a glance">
              <dl className="economy-assessment-facts__list">
                <div className="economy-assessment-fact">
                  <dt>Quotes</dt>
                  <dd>
                    Weekdays
                    <span className="economy-assessment-fact__sub">after the US close</span>
                  </dd>
                </div>
                <div className="economy-assessment-fact">
                  <dt>Stock assessments</dt>
                  <dd>
                    Continuous
                    <span className="economy-assessment-fact__sub">oldest first</span>
                  </dd>
                </div>
                <div className="economy-assessment-fact">
                  <dt>Economy and picks</dt>
                  <dd>
                    Weekly
                    <span className="economy-assessment-fact__sub">written by Claude</span>
                  </dd>
                </div>
              </dl>
            </section>

            <div className="economy-assessment-section-list">
              <section className="card glass-card economy-assessment-section mb-4" aria-label="What is valuesearch.app?">
                <div className="card-body economy-assessment-section-body">
                  <h3 className="economy-assessment-section-title">
                    <span className="economy-assessment-section-number">1</span>
                    <span>What is valuesearch.app?</span>
                  </h3>
                  <div className="economy-assessment-text about-page__text">
                      <p className="mb-0">
                        valuesearch.app is an application for exploring potential investment
                        opportunities. Search for any stock by name or ticker and get an
                        AI-written assessment, a rating and a value score, alongside the
                        sector, industry and economic backdrop it sits in.
                      </p>
                  </div>
                </div>
              </section>
              <section className="card glass-card economy-assessment-section mb-4" aria-label="How it works">
                <div className="card-body economy-assessment-section-body">
                  <h3 className="economy-assessment-section-title">
                    <span className="economy-assessment-section-number">2</span>
                    <span>How it works</span>
                  </h3>
                  <div className="economy-assessment-text about-page__text">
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
                  </div>
                </div>
              </section>
              <section className="card glass-card economy-assessment-section mb-4" aria-label="What's in the app">
                <div className="card-body economy-assessment-section-body">
                  <h3 className="economy-assessment-section-title">
                    <span className="economy-assessment-section-number">3</span>
                    <span>What&apos;s in the app</span>
                  </h3>
                  <div className="economy-assessment-text about-page__text">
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
                  </div>
                </div>
              </section>
              <section className="card glass-card economy-assessment-section mb-4" aria-label="Reading a stock card">
                <div className="card-body economy-assessment-section-body">
                  <h3 className="economy-assessment-section-title">
                    <span className="economy-assessment-section-number">4</span>
                    <span>Reading a stock card</span>
                  </h3>
                  <div className="economy-assessment-text about-page__text">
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
                  </div>
                </div>
              </section>
              <section className="card glass-card economy-assessment-section mb-4" aria-label="Data refresh schedule">
                <div className="card-body economy-assessment-section-body">
                  <h3 className="economy-assessment-section-title">
                    <span className="economy-assessment-section-number">5</span>
                    <span>Data refresh schedule</span>
                  </h3>
                  <div className="economy-assessment-text about-page__text">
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
                  </div>
                </div>
              </section>
              <section className="card glass-card economy-assessment-section mb-4" aria-label="Accounts and portfolios">
                <div className="card-body economy-assessment-section-body">
                  <h3 className="economy-assessment-section-title">
                    <span className="economy-assessment-section-number">6</span>
                    <span>Accounts and portfolios</span>
                  </h3>
                  <div className="economy-assessment-text about-page__text">
                      <p>
                        Create an account to organise stocks into <strong>Avoid</strong>,{" "}
                        <strong>Watch</strong>, <strong>Queued</strong>, <strong>Own</strong> and{" "}
                        <strong>Hold</strong>, take notes, set buy and sell price targets, and
                        add labels. When a stock reaches a target you set, it is marked on its
                        card and listed in a weekday email, sent at 7 PM Sydney time.
                      </p>
                      <p className="about-page-note mb-0">
                        Anyone can create an account and use it straight away. A verified email address is all it takes.
                      </p>
                  </div>
                </div>
              </section>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
