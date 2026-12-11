import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { connectDB } from "@/lib/mongoose-connect";
import UserStockData from "@/models/UserStockData";
import { docToValueRecord, getPricesBySymbols, getNewsSummaryBySymbols, type ValueRecord } from "@/lib/value-search";
import mongoose from "mongoose";

const STATUSES = ["Avoid", "Watch", "Queued", "Own", "Hold"] as const;

export async function GET(request: Request) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({ message: "Unauthorized" }, { status: 401 });
  }
  const { searchParams } = new URL(request.url);
  const status = searchParams.get("status") ?? "";
  const full = searchParams.get("full") === "1" || searchParams.get("full") === "true";
  if (!STATUSES.includes(status as (typeof STATUSES)[number])) {
    return NextResponse.json(
      { message: "Valid status is required (Avoid, Watch, Queued, Own, Hold)" },
      { status: 400 }
    );
  }
  await connectDB();
  const docs = await UserStockData.find({
    userId: session.user.id,
    status,
  })
    .select("symbol buyTarget sellTarget")
    .lean();
  const targetsBySymbol: Record<string, { buyTarget?: number; sellTarget?: number }> = {};
  for (const d of docs) {
    if (!d.symbol) continue;
    targetsBySymbol[String(d.symbol).toUpperCase()] = {
      buyTarget: typeof d.buyTarget === "number" ? d.buyTarget : undefined,
      sellTarget: typeof d.sellTarget === "number" ? d.sellTarget : undefined,
    };
  }
  const symbols = docs.map((d) => d.symbol).filter(Boolean);
  if (symbols.length === 0) {
    return NextResponse.json({ stocks: [] });
  }
  const db = mongoose.connection.db;
  const collName = process.env.MONGODB_AI_ASSESSMENTS_COLLECTION;
  if (!db || !collName) {
    return NextResponse.json({
      stocks: full
        ? (symbols.map((s) => docToValueRecord({ _id: s, symbol: s, name: s })) as ValueRecord[])
        : symbols.map((s) => ({ symbol: s, name: s })),
    });
  }
  if (full) {
    const assessments = await db
      .collection(collName)
      .find({ symbol: { $in: symbols } })
      .toArray();
    const [priceBySymbol, newsSummaryBySymbol] = await Promise.all([
      getPricesBySymbols(symbols as string[]),
      getNewsSummaryBySymbols(symbols as string[]),
    ]);
    const stocks = assessments.map((doc) => {
      const record = docToValueRecord(doc);
      const raw = record.symbol?.trim();
      if (raw) {
        const sym = raw.toUpperCase();
        const baseSym = sym.includes(".") ? sym.split(".")[0] : sym;
        const snapshot = priceBySymbol[sym] ?? priceBySymbol[baseSym];
        if (snapshot?.price !== undefined) {
          record.price = snapshot.price;
          if (snapshot.lastUpdated) {
            record.priceLastUpdated = snapshot.lastUpdated;
          }
          if (snapshot.changePercent !== undefined) {
            record.priceChangePercent = snapshot.changePercent;
          }
        }
        // Industry/sector/country live in stock-quotes, not the assessment doc.
        if (snapshot) {
          record.industry = record.industry ?? snapshot.industry;
          record.sector = record.sector ?? snapshot.sector;
          record.country = record.country ?? snapshot.country;
        }
        const targets = targetsBySymbol[sym];
        if (targets) {
          record.buyTarget = targets.buyTarget;
          record.sellTarget = targets.sellTarget;
        }
        const newsSummarySnapshot = newsSummaryBySymbol[sym] ?? newsSummaryBySymbol[baseSym];
        if (newsSummarySnapshot) {
          record.newsSummary = newsSummarySnapshot.summary;
          record.newsSummaryUpdatedAt = newsSummarySnapshot.updatedAt;
          record.newsSummaryCheckedAt = newsSummarySnapshot.checkedAt;
        }
      }
      return record;
    });
    stocks.sort((a, b) => (a.name ?? a.symbol ?? "").localeCompare(b.name ?? b.symbol ?? "", undefined, { sensitivity: "base" }));
    return NextResponse.json({ stocks });
  }
  const assessments = await db
    .collection(collName)
    .find({ symbol: { $in: symbols } })
    .project({ symbol: 1, name: 1 })
    .toArray();
  const nameBySymbol: Record<string, string> = {};
  for (const a of assessments) {
    const sym = typeof a.symbol === "string" ? a.symbol : "";
    const name = typeof a.name === "string" ? a.name : sym;
    nameBySymbol[sym] = name;
  }
  const stocks = symbols.map((symbol) => ({
    symbol,
    name: nameBySymbol[symbol] ?? symbol,
  }));
  stocks.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" }));
  return NextResponse.json({ stocks });
}
