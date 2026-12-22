import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { userHasFeature } from "@/lib/tier-server";
import AppNavbar from "../components/AppNavbar";
import ResearchClient from "./ResearchClient";

export const metadata = { title: "Research" };

export default async function ResearchPage() {
  // Signed-in only (src/proxy.ts); the tier is read from the database, like the API routes.
  const session = await getServerSession(authOptions);
  const allowed = session?.user?.id ? await userHasFeature(session.user.id, "research") : false;
  return (
    <div className="min-vh-100 d-flex flex-column">
      <AppNavbar />
      <main className="container pt-5 mt-4 research-page flex-grow-1 d-flex flex-column">
        <div className="row justify-content-center flex-grow-1">
          <div className="col-lg-8 d-flex flex-column">
            <section
              className="card glass-card monthly-balances-page-heading research-page__title"
              aria-label="Research"
            >
              <div className="card-body monthly-balances-page-heading-body px-3 px-sm-4">
                <h1 className="h5 mb-0">Research</h1>
              </div>
            </section>
            {allowed ? (
              <ResearchClient />
            ) : (
              <section className="card glass-card research-locked" aria-labelledby="research-locked-title">
                <h2 className="research-locked__title" id="research-locked-title">
                  <i className="bi bi-stars" aria-hidden /> Part of the Pro tier
                </h2>
                <p className="research-locked__text">
                  Research answers your questions about stocks, sectors and the market using
                  valuesearch.app&apos;s own assessment data. It is available on Pro accounts.
                </p>
              </section>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}
