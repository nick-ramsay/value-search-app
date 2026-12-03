import Link from "next/link";

import AppNavbar from "./components/AppNavbar";

export const metadata = { title: "Page not found" };

export default function NotFound() {
  return (
    <div className="min-vh-100">
      <AppNavbar />
      <main className="container pt-5 mt-4">
        <div className="row justify-content-center">
          <div className="col-lg-8">
            <section
              className="card glass-card monthly-balances-page-heading"
              aria-label="Page not found"
            >
              <div className="card-body monthly-balances-page-heading-body px-3 px-sm-4">
                <h1 className="h5 mb-0">Page not found</h1>
                <p className="home-page__tagline mb-0">
                  We couldn&apos;t find that page. It may have moved, or the address may be wrong.
                </p>
              </div>
            </section>
            <div className="text-center mt-3">
              <Link href="/" className="glass-btn glass-btn-primary">
                Back to assessments
              </Link>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
