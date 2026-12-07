import { randomUUID } from "crypto";
import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { connectDB } from "@/lib/mongoose-connect";
import clientPromise from "@/lib/mongodb";
import { isOwnedStatus, resolvePurchasePrice } from "@/lib/purchase-price";
import UserStockData, {
  type StatusType,
  type IComment,
} from "@/models/UserStockData";

type UserStockDataDoc = {
  status?: string;
  comments?: unknown[];
  buyTarget?: number | null;
  sellTarget?: number | null;
  purchasePrice?: number | null;
  label?: string | null;
  labels?: unknown[];
} | null;

/** The JSON a card needs for one symbol (empty defaults when the user has no
 * saved data for it). Shared by the single-symbol and batched reads. */
function toPayload(doc: UserStockDataDoc) {
  const rawLabel = typeof doc?.label === "string" ? doc.label.trim() : "";
  const rawLabels = Array.isArray(doc?.labels) ? doc.labels : [];
  const labels: string[] =
    rawLabels.length > 0
      ? (rawLabels as unknown[]).filter((l): l is string => typeof l === "string")
      : rawLabel
        ? [rawLabel]
        : [];

  return {
    status: doc?.status ?? "",
    comments: doc?.comments ?? [],
    buyTarget: doc?.buyTarget ?? undefined,
    sellTarget: doc?.sellTarget ?? undefined,
    purchasePrice: doc?.purchasePrice ?? undefined,
    label: rawLabel || undefined,
    labels,
  };
}

/** Most symbols one batched read may ask for (a results page is 25). */
const MAX_BATCH_SYMBOLS = 100;

export async function GET(request: Request) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({ message: "Unauthorized" }, { status: 401 });
  }
  const { searchParams } = new URL(request.url);

  // Batched read: ?symbols=A,B,C -> { data: { A: {...}, B: {...}, C: {...} } }.
  // One round trip (and one query) for a whole page of cards instead of one
  // request per symbol per component.
  const symbolsParam = searchParams.get("symbols");
  if (symbolsParam !== null) {
    const symbols = Array.from(
      new Set(
        symbolsParam
          .split(",")
          .map((s) => s.trim().toUpperCase())
          .filter(Boolean),
      ),
    );
    if (symbols.length === 0 || symbols.length > MAX_BATCH_SYMBOLS) {
      return NextResponse.json(
        { message: `Provide between 1 and ${MAX_BATCH_SYMBOLS} symbols` },
        { status: 400 },
      );
    }
    await connectDB();
    const docs = await UserStockData.find({
      userId: session.user.id,
      symbol: { $in: symbols },
    });
    const bySymbol = new Map(docs.map((d) => [String(d.symbol).toUpperCase(), d]));
    const data: Record<string, ReturnType<typeof toPayload>> = {};
    for (const symbol of symbols) {
      data[symbol] = toPayload((bySymbol.get(symbol) as UserStockDataDoc) ?? null);
    }
    return NextResponse.json({ data });
  }

  const symbol = searchParams.get("symbol")?.trim().toUpperCase();
  if (!symbol) {
    return NextResponse.json(
      { message: "Symbol is required" },
      { status: 400 }
    );
  }
  await connectDB();
  const doc = await UserStockData.findOne({
    userId: session.user.id,
    symbol,
  });

  return NextResponse.json(toPayload(doc as unknown as UserStockDataDoc));
}

type PatchBody = {
  symbol: string;
  status?: StatusType;
  comments?: IComment[];
  /** Appended as a new comment, server-side — lets a caller (e.g. the status
   * confirmation prompt) add one note alongside a status change without
   * first fetching the existing comments array to replace it wholesale. */
  note?: string;
  buyTarget?: number | null;
  sellTarget?: number | null;
  /** Price paid per share; only kept while the status is Own or Hold. */
  purchasePrice?: number | null;
  label?: string | null;
  labels?: string[];
};

/** The stock's current price from the quotes collection (undefined if unavailable). */
async function currentPriceFor(symbol: string): Promise<number | undefined> {
  const dbName = process.env.MONGODB_DB;
  if (!dbName) return undefined;
  try {
    const client = await clientPromise;
    const doc = await client
      .db(dbName)
      .collection(process.env.MONGODB_STOCK_QUOTES_COLLECTION ?? "stock-quotes")
      .findOne({ symbol }, { projection: { "quote.price": 1 } });
    const price = Number((doc as { quote?: { price?: unknown } } | null)?.quote?.price);
    return Number.isFinite(price) && price > 0 ? price : undefined;
  } catch {
    return undefined;
  }
}

export async function PATCH(request: Request) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({ message: "Unauthorized" }, { status: 401 });
  }
  let body: PatchBody;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ message: "Invalid JSON" }, { status: 400 });
  }
  const symbol = body.symbol?.trim().toUpperCase();
  if (!symbol) {
    return NextResponse.json(
      { message: "Symbol is required" },
      { status: 400 }
    );
  }
  const validStatuses: StatusType[] = ["", "Avoid", "Watch", "Queued", "Own", "Hold"];
  if (
    body.status !== undefined &&
    !validStatuses.includes(body.status as StatusType)
  ) {
    return NextResponse.json(
      { message: "Invalid status" },
      { status: 400 }
    );
  }
  await connectDB();
  const update: Partial<{
    status: StatusType;
    comments: IComment[];
    buyTarget?: number | null;
    sellTarget?: number | null;
    purchasePrice?: number | null;
    label?: string | null;
    labels?: string[];
  }> = {};
  if (body.status !== undefined) update.status = body.status as StatusType;
  if (body.comments !== undefined) update.comments = body.comments;
  if (body.buyTarget !== undefined) update.buyTarget = body.buyTarget;
  if (body.sellTarget !== undefined) update.sellTarget = body.sellTarget;

  // Purchase price rules (see lib/purchase-price.ts): defaults to today's price when moving
  // into Own/Hold, survives Own <-> Hold, cleared on leaving, explicit edits win.
  const existing = await UserStockData.findOne({ userId: session.user.id, symbol }).lean<{
    status?: string;
  } | null>();
  const enteringOwned =
    body.status !== undefined && isOwnedStatus(body.status) && !isOwnedStatus(existing?.status);
  const purchasePrice = resolvePurchasePrice({
    previousStatus: existing?.status,
    nextStatus: body.status,
    requested: body.purchasePrice,
    currentPrice:
      enteringOwned && body.purchasePrice === undefined ? await currentPriceFor(symbol) : undefined,
  });
  if (purchasePrice !== undefined) update.purchasePrice = purchasePrice;
  if (Array.isArray(body.labels)) {
    const normalized = Array.from(
      new Set(
        body.labels
          .map((l) => (typeof l === "string" ? l.trim() : ""))
          .filter(Boolean),
      ),
    );
    update.labels = normalized;
    update.label = normalized[0] ?? null;
  } else if (body.label !== undefined) {
    const trimmed =
      typeof body.label === "string" ? body.label.trim() : "";
    const arr = trimmed ? [trimmed] : [];
    update.label = trimmed || null;
    update.labels = arr;
  }
  const trimmedNote = typeof body.note === "string" ? body.note.trim() : "";
  const mongoUpdate: Record<string, unknown> = { $set: update };
  if (trimmedNote) {
    mongoUpdate.$push = {
      comments: { id: randomUUID(), text: trimmedNote, createdAt: new Date() },
    };
  }
  const doc = await UserStockData.findOneAndUpdate(
    { userId: session.user.id, symbol },
    mongoUpdate,
    { new: true, upsert: true }
  );
  return NextResponse.json({
    status: doc.status,
    comments: doc.comments,
    buyTarget: doc.buyTarget ?? undefined,
    sellTarget: doc.sellTarget ?? undefined,
    purchasePrice: doc.purchasePrice ?? undefined,
    label: typeof doc.label === "string" ? doc.label : undefined,
    labels: Array.isArray(doc.labels)
      ? (doc.labels as unknown[]).filter(
          (l): l is string => typeof l === "string",
        )
      : [],
  });
}
