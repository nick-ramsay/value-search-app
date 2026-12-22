import AppNavbar from "../components/AppNavbar";
import ScoreExplanationModal from "../components/ScoreExplanationModal";
import PortfolioStatusTabs from "../components/PortfolioStatusTabs";
import PortfolioCurrentSelection from "../components/PortfolioCurrentSelection";
import PortfolioAdvisor from "../components/PortfolioAdvisor";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { userHasFeature } from "@/lib/tier-server";
import { getValueBySymbol } from "@/lib/value-search";

export const metadata = { title: "Portfolio" };

type PortfolioPageProps = {
  searchParams?: Promise<{
    q?: string;
    selected?: string;
  }>;
};

export default async function PortfolioPage({
  searchParams,
}: PortfolioPageProps) {
  const resolved = await searchParams;
  const query = resolved?.q?.trim() ?? "";
  const isSelected = resolved?.selected === "1";
  const symbol = isSelected && query.length > 0 ? query : null;

  const stock = symbol ? await getValueBySymbol(symbol) : null;
  // Known on the server so the Advisor can show a loading placeholder (Pro and above) or its
  // locked row (free) from the first paint. The API still checks the tier itself.
  const session = await getServerSession(authOptions);
  const hasAdvisor = session?.user?.id ? await userHasFeature(session.user.id, "portfolioAdvisor") : false;

  return (
    <div className="min-vh-100 d-flex flex-column">
      <AppNavbar
        searchInitialQuery={query}
        searchSelected={isSelected}
      />
      <main className="container pt-5 mt-4 portfolio-page flex-grow-1 d-flex flex-column">
        <ScoreExplanationModal />
        <div className="row justify-content-center flex-grow-1">
          <div className="col-lg-8 d-flex flex-column">
            <section
              className="card glass-card monthly-balances-page-heading portfolio-page__title"
              aria-label="Portfolio"
            >
              <div className="card-body monthly-balances-page-heading-body px-3 px-sm-4">
                <h1 className="h5 mb-0">Portfolio</h1>
              </div>
            </section>
            <PortfolioCurrentSelection
              initialSymbol={symbol}
              initialStock={stock}
            />
            <PortfolioAdvisor allowed={hasAdvisor} />
            <PortfolioStatusTabs />
          </div>
        </div>
      </main>
    </div>
  );
}
