import { redirect } from "next/navigation";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { getLabelOptions } from "@/lib/labels-server";
import AppNavbar from "../components/AppNavbar";
import LabelSettings from "./LabelSettings";

export const metadata = { title: "Account" };

export default async function AccountPage() {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    redirect("/login?callbackUrl=%2Faccount");
  }
  const labels = await getLabelOptions(session.user.id);

  return (
    <div className="min-vh-100 d-flex flex-column">
      <AppNavbar />
      <main className="container pt-5 mt-4 flex-grow-1">
        <div className="row justify-content-center">
          <div className="col-lg-8">
            <section className="card glass-card monthly-balances-page-heading" aria-label="Account">
              <div className="card-body monthly-balances-page-heading-body">
                <h1 className="h5 mb-0">Account</h1>
                <p className="economy-assessment-lead mb-0">Settings for your account.</p>
              </div>
            </section>

            <section className="card glass-card account-section" aria-labelledby="account-labels-title">
              <h2 className="account-section__title" id="account-labels-title">
                Labels
              </h2>
              <p className="account-section__lead">
                Your own tags for stocks, such as where you heard about them. Pick them on any stock
                card under its portfolio status. Deleting one here keeps it on stocks already tagged.
              </p>
              <LabelSettings userId={session.user.id} initialLabels={labels} />
            </section>
          </div>
        </div>
      </main>
    </div>
  );
}
