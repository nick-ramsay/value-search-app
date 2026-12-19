import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { connectDB } from "@/lib/mongoose-connect";
import PortfolioAdvisorRequest from "@/models/PortfolioAdvisorRequest";
import UserStockData from "@/models/UserStockData";
import User from "@/models/User";
import { normalizeTier, tierAllows } from "@/lib/tier";
import { computeEtfOverlap, type EtfHolding } from "@/lib/etf-overlap";
import mongoose from "mongoose";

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

/**
 * ETF overlap for the user's Own and Hold items: which of their ETFs hold stocks they also own directly. Computed fresh on
 * every read from the stored top holdings of each fund (stock-quotes `holdings`), so it needs no review run and never goes
 * stale. Null when the database handle is unavailable.
 */
async function etfOverlapFor(symbols: string[]) {
  const db = mongoose.connection.db;
  if (!db || symbols.length === 0) return null;
  const assessments = await db
    .collection(process.env.MONGODB_AI_ASSESSMENTS_COLLECTION ?? "stock-ai-assessments")
    .find({ symbol: { $in: symbols } }, { projection: { symbol: 1, name: 1, isEtf: 1 } })
    .toArray();
  const byAssessment = new Map(assessments.map((a) => [String(a.symbol).toUpperCase(), a]));
  const etfSymbols = symbols.filter((s) => byAssessment.get(s)?.isEtf === true);
  const stocks = symbols
    .filter((s) => !etfSymbols.includes(s))
    .map((s) => ({ symbol: s, name: String(byAssessment.get(s)?.name ?? s) }));
  if (etfSymbols.length === 0) return computeEtfOverlap({ stocks, etfs: [] });
  const quotes = await db
    .collection(process.env.MONGODB_STOCK_QUOTES_COLLECTION ?? "stock-quotes")
    .find({ symbol: { $in: etfSymbols } }, { projection: { symbol: 1, holdings: 1 } })
    .toArray();
  const holdingsBySymbol = new Map(quotes.map((q) => [String(q.symbol).toUpperCase(), Array.isArray(q.holdings) ? (q.holdings as EtfHolding[]) : []]));
  const etfs = etfSymbols.map((s) => ({
    symbol: s,
    name: String(byAssessment.get(s)?.name ?? s),
    holdings: holdingsBySymbol.get(s) ?? [],
  }));
  return computeEtfOverlap({ stocks, etfs });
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
  const etfOverlap = await etfOverlapFor(symbols.map((x) => x.toUpperCase())).catch(() => null);
  return NextResponse.json({ access: true, holdingCount: symbols.length, latest: latest ? serialize(latest, symbols) : null, etfOverlap });
}
