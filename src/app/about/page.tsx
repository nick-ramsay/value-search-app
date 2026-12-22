import AppNavbar from "../components/AppNavbar";
import DisclosureModal from "../components/DisclosureModal";

export const metadata = { title: "About" };

/** What each tier includes. Keep in step with src/lib/tier.ts and the sign-in rules in src/proxy.ts. */
const TIER_ROWS: { feature: string; free: boolean; pro: boolean; admin: boolean }[] = [
  { feature: "Portfolio statuses, targets, notes, custom labels and bookmarks", free: true, pro: true, admin: true },
  { feature: "Daily price alert email", free: true, pro: true, admin: true },
  { feature: "Monthly Balances", free: true, pro: true, admin: true },
  { feature: "Portfolio Advisor", free: false, pro: true, admin: true },
  { feature: "Research", free: false, pro: true, admin: true },
  { feature: "Admin tools: manage accounts, refresh data on demand, Claude second opinion", free: false, pro: false, admin: true },
];

function Included({ yes }: { yes: boolean }) {
  return (
    <>
      {yes ? (
        <i className="bi bi-check-lg about-tiers__yes" aria-hidden />
      ) : (
        <span className="about-tiers__no" aria-hidden>
          &ndash;
        </span>
      )}
      <span className="visually-hidden">{yes ? "Included" : "Not included"}</span>
    </>
  );
}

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
                  What valuesearch.app does, how its assessments are made and what each account includes.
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
                    <p>
                      valuesearch.app is an application for exploring potential investment
                      opportunities. Search for any stock or ETF by name or ticker and get an
                      AI-written assessment, a rating and a value score, alongside the sector,
                      industry and economic backdrop it sits in.
                    </p>
                    <p className="mb-0">
                      Searching, stock cards, charts and the market write-ups are open to
                      everyone. An account adds your own portfolio and tools.
                    </p>
                  </div>
                </div>
              </section>
              <section className="card glass-card economy-assessment-section mb-4" aria-label="How assessments are made">
                <div className="card-body economy-assessment-section-body">
                  <h3 className="economy-assessment-section-title">
                    <span className="economy-assessment-section-number">2</span>
                    <span>How assessments are made</span>
                  </h3>
                  <div className="economy-assessment-text about-page__text">
                    <p>
                      Each stock is assessed by AI models run locally. A fast model (
                      <code className="about-page-code">gemma4:26b-mlx</code>) rates every
                      stock, and a larger one (
                      <code className="about-page-code">gemma4:31b-mlx</code>) gives a second
                      opinion on every Buy and Strong Buy. A large change from the previous
                      rating is checked again with several votes before it is saved.
                    </p>
                    <p>
                      The models read current quote data, fundamentals (such as
                      Price-to-Earnings, Price-to-Sales, Price-to-Book and moving averages), a
                      summary of recent news, and the sector, industry and economy assessments.
                      Ratings are deliberately cautious: a good company is not automatically a
                      good investment at today&apos;s price, and very small or low-priced stocks
                      have a ceiling on the rating they can get.
                    </p>
                    <p className="mb-0">
                      Sector and industry outlooks, the economy assessment and Undervalued
                      Picks are researched and written by Claude using live web research.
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
                        industry, country, AI rating, price trend, price and score.
                      </li>
                      <li>
                        <strong>Portfolio</strong> groups your stocks by status, with filters for
                        target reached and AI rating.
                      </li>
                      <li>
                        <strong>Portfolio Advisor</strong>, on the Portfolio page, reviews what
                        you own and hold against its industries and the economy, and shows where
                        your ETFs overlap with your stocks. A review takes about ten minutes; Pro
                        accounts can run three a day.
                      </li>
                      <li>
                        <strong>Research</strong> answers a free-text question using this
                        application&apos;s stock data and web search.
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
                        <strong>Account</strong> holds your settings. Create your own stock
                        labels there; new accounts start with &ldquo;valuesearch.app&rdquo;.
                      </li>
                      <li>
                        <strong>Monthly Balances</strong> is a personal net-worth tracker. Record
                        each account month by month, in any currency, as an asset or a debt. View
                        totals in any of those currencies, at each month&apos;s exchange rate or
                        today&apos;s, with year averages, projections and spreadsheet import and
                        export.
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
                      A card shows the price with its change since the previous close, the AI
                      rating (Strong Buy to Strong Sell) and the value score. The dot beside the
                      score shows its health: full for good (above 66%), half for fair (33% to
                      66%) and an empty ring for poor. Tap the score to see how it adds up.
                    </p>
                    <p>
                      <strong>Trends</strong> charts the price, signals, rating and score over
                      time. The price chart shows the 200-day average; you can also switch on a
                      fitted trend line and support levels, each marked with how many times the
                      price has bounced there.
                    </p>
                    <p>
                      A <strong>Trend</strong> label appears on the card when the price matches a
                      pattern:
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
              <section className="card glass-card economy-assessment-section mb-4" aria-label="Account tiers">
                <div className="card-body economy-assessment-section-body">
                  <h3 className="economy-assessment-section-title">
                    <span className="economy-assessment-section-number">6</span>
                    <span>Account tiers</span>
                  </h3>
                  <div className="economy-assessment-text about-page__text">
                    <p>
                      Anyone can create a <strong>Free</strong> account, with an email address or
                      Google, and use it straight away. <strong>Pro</strong> adds the AI tools
                      and is granted by an administrator. <strong>Admin</strong> is for running
                      the service.
                    </p>
                    <table className="about-tiers">
                      <thead>
                        <tr>
                          <th scope="col">
                            <span className="visually-hidden">Feature</span>
                          </th>
                          <th scope="col">Free</th>
                          <th scope="col">Pro</th>
                          <th scope="col">Admin</th>
                        </tr>
                      </thead>
                      <tbody>
                        {TIER_ROWS.map((row) => (
                          <tr key={row.feature}>
                            <th scope="row">{row.feature}</th>
                            <td>
                              <Included yes={row.free} />
                            </td>
                            <td>
                              <Included yes={row.pro} />
                            </td>
                            <td>
                              <Included yes={row.admin} />
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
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
                          turn. Recent news is fetched at the same time.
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
              <section className="card glass-card economy-assessment-section mb-4" aria-label="Your portfolio and alerts">
                <div className="card-body economy-assessment-section-body">
                  <h3 className="economy-assessment-section-title">
                    <span className="economy-assessment-section-number">7</span>
                    <span>Your portfolio and alerts</span>
                  </h3>
                  <div className="economy-assessment-text about-page__text">
                    <p>
                      Sort stocks into <strong>Avoid</strong>, <strong>Watch</strong>,{" "}
                      <strong>Queued</strong>, <strong>Own</strong> and <strong>Hold</strong>,
                      take notes, set buy and sell price targets and add labels.
                    </p>
                    <p className="mb-0">
                      On weekday evenings (Sydney time) an email lists the stocks that have
                      reached your buy or sell targets, and any price signals on your Queued,
                      Own and Hold stocks, with links back to each one.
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
