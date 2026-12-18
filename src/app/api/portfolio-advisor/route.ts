import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { connectDB } from "@/lib/mongoose-connect";
import PortfolioAdvisorRequest from "@/models/PortfolioAdvisorRequest";
import UserStockData from "@/models/UserStockData";
import User from "@/models/User";
import { normalizeTier, tierAllows } from "@/lib/tier";

/** Non-admins: at most this many reviews in a rolling 24 hours, and a pause between reviews. */
const DAILY_LIMIT = 3;
const MIN_GAP_MS = 10 * 60 * 1000;

function serialize(d: InstanceType<typeof PortfolioAdvisorRequest>, currentSymbols: string[]) {
  const result = d.result ?? null;
  const reviewed: string[] = result?.holdings?.map((h: { symbol: string }) => h.symbol) ?? [];
  const stale =
    d.status === "complete" &&
    (reviewed.length !== currentSymbols.length || reviewed.some((s) => !currentSymbols.includes(s)));
  return {
    id: d._id.toString(),
    status: d.status,
    errorMessage: d.errorMessage ?? null,
    createdAt: d.createdAt,
    completedAt: d.completedAt ?? null,
    result,
    stale,
  };
}

/** The account's tier as stored now (not the one in the sign-in token), so a promotion applies straight away. */
async function currentTier(userId: string) {
  const user = await User.findById(userId).select("role").lean<{ role?: string } | null>();
  return normalizeTier(user?.role);
}

async function currentHoldingSymbols(userId: string): Promise<string[]> {
  const docs = await UserStockData.find({ userId, status: { $in: ["Own", "Hold"] } }).select("symbol").lean();
  return docs.map((d) => String(d.symbol).toUpperCase());
}

/** Starts a review of the signed-in user's Own and Hold items. A pure database insert; the pyworker daemon runs it. */
export async function POST() {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) return NextResponse.json({ message: "Unauthorized" }, { status: 401 });
  const userId = session.user.id;

  await connectDB();
  const tier = await currentTier(userId);
  if (!tierAllows(tier, "portfolioAdvisor")) {
    return NextResponse.json({ message: "The Portfolio Advisor is part of the Pro tier." }, { status: 403 });
  }
  const isAdmin = tier === "admin";
  const symbols = await currentHoldingSymbols(userId);
  if (symbols.length === 0) {
    return NextResponse.json({ message: "Mark some stocks as Own or Hold first." }, { status: 400 });
  }

  const latest = await PortfolioAdvisorRequest.findOne({ userId }).sort({ createdAt: -1 });
  if (latest && (latest.status === "pending" || latest.status === "processing")) {
    return NextResponse.json(
      { message: "A review is already in progress.", request: serialize(latest, symbols) },
      { status: 409 },
    );
  }
  if (!isAdmin) {
    if (latest && Date.now() - new Date(latest.createdAt).getTime() < MIN_GAP_MS) {
      return NextResponse.json({ message: "Please wait a few minutes before running another review." }, { status: 429 });
    }
    const recent = await PortfolioAdvisorRequest.countDocuments({
      userId,
      createdAt: { $gte: new Date(Date.now() - 24 * 60 * 60 * 1000) },
    });
    if (recent >= DAILY_LIMIT) {
      return NextResponse.json({ message: `You can run ${DAILY_LIMIT} reviews a day.` }, { status: 429 });
    }
  }

  const doc = await PortfolioAdvisorRequest.create({ userId, status: "pending" });
  return NextResponse.json(serialize(doc, symbols));
}

/** The signed-in user's latest review (any status) and how many Own/Hold items they have now. */
export async function GET() {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) return NextResponse.json({ message: "Unauthorized" }, { status: 401 });
  await connectDB();
  const tier = await currentTier(session.user.id);
  if (!tierAllows(tier, "portfolioAdvisor")) {
    // Free accounts get no data, only the fact that the feature is part of the Pro tier.
    return NextResponse.json({ access: false, holdingCount: 0, latest: null });
  }
  const symbols = await currentHoldingSymbols(session.user.id);
  const latest = await PortfolioAdvisorRequest.findOne({ userId: session.user.id }).sort({ createdAt: -1 });
  return NextResponse.json({ access: true, holdingCount: symbols.length, latest: latest ? serialize(latest, symbols) : null });
}
