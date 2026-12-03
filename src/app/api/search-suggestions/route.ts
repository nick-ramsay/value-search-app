import { NextResponse } from "next/server";

import clientPromise from "@/lib/mongodb";

type Suggestion = {
  symbol?: string;
  name?: string;
};

function escapeRegExp(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const rawQuery = searchParams.get("q") ?? "";
  const query = rawQuery.trim();

  if (!query) {
    return NextResponse.json({ suggestions: [] });
  }

  const dbName = process.env.MONGODB_DB;
  const aiAssessmentsCollection = process.env.MONGODB_AI_ASSESSMENTS_COLLECTION;

  if (!dbName || !aiAssessmentsCollection) {
    return NextResponse.json(
      { suggestions: [], error: "Missing database configuration." },
      { status: 500 },
    );
  }

  const client = await clientPromise;
  const db = client.db(dbName);
  const collection = db.collection(aiAssessmentsCollection);

  // Rank by relevance, not alphabet. Previously every symbol OR name that merely
  // CONTAINED the text matched and the list was sorted by symbol, so "aapl"
  // listed AAPB/AAPD/AAPE ahead of AAPL and "SF" led with ACSI. Tiers, best first:
  //   1. the symbol IS the query            (SFM  <- "sfm")
  //   2. the symbol STARTS with the query   (SFM, SFL <- "sf")
  //   3. a word in the NAME starts with it  ("Sprouts Farmers Market" <- "spro")
  //   4. the symbol or name contains it anywhere
  // Each tier is its own small query, run together; results are merged in tier
  // order (alphabetical within a tier), de-duplicated, and cut to 10.
  const LIMIT = 10;
  const q = escapeRegExp(query);
  const baseFilter = { symbol: { $exists: true, $ne: "" } };
  const tier = (filter: Record<string, unknown>) =>
    collection
      .find({ ...baseFilter, ...filter })
      .project({ symbol: 1, name: 1 })
      .sort({ symbol: 1, name: 1 })
      .limit(LIMIT)
      .toArray();

  const [exact, symbolPrefix, namePrefix, contains] = await Promise.all([
    tier({ symbol: query.toUpperCase() }),
    tier({ symbol: new RegExp(`^${q}`, "i") }),
    tier({ name: new RegExp(`(^|[\\s(\\-/&.])${q}`, "i") }),
    tier({ $or: [{ symbol: new RegExp(q, "i") }, { name: new RegExp(q, "i") }] }),
  ]);

  const seen = new Set<string>();
  const suggestions: Suggestion[] = [];
  for (const doc of [...exact, ...symbolPrefix, ...namePrefix, ...contains]) {
    const symbol = typeof doc.symbol === "string" ? doc.symbol : undefined;
    const name = typeof doc.name === "string" ? doc.name : undefined;
    if (!symbol && !name) continue;
    const key = symbol ?? name ?? "";
    if (seen.has(key)) continue;
    seen.add(key);
    suggestions.push({ symbol, name });
    if (suggestions.length >= LIMIT) break;
  }

  return NextResponse.json({ suggestions });
}
