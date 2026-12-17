import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { connectDB } from "@/lib/mongoose-connect";
import ClaudeCheckRequest from "@/models/ClaudeCheckRequest";

function serialize(d: InstanceType<typeof ClaudeCheckRequest>) {
  return {
    id: d._id.toString(),
    symbol: d.symbol,
    status: d.status,
    errorMessage: d.errorMessage ?? null,
    createdAt: d.createdAt,
    completedAt: d.completedAt ?? null,
    claudeRating: d.claudeRating ?? null,
    claudeSections: d.claudeSections ?? null,
    claudeModel: d.claudeModel ?? null,
    ollamaRating: d.ollamaRating ?? null,
    ollamaSections: d.ollamaSections ?? null,
    ollamaAssessedAt: d.ollamaAssessedAt ?? null,
    durationSeconds: d.durationSeconds ?? null,
  };
}

async function requireAdmin() {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return { error: NextResponse.json({ message: "Unauthorized" }, { status: 401 }) };
  }
  if (session.user.role !== "admin") {
    return { error: NextResponse.json({ message: "Forbidden" }, { status: 403 }) };
  }
  return { session };
}

/**
 * Starts a Claude Check for one symbol: a pure Mongo insert. value-search-pyworker's
 * run_research_requests.py daemon picks the "pending" row up and runs the stock's assessment prompt
 * through Claude (see claude_check.py). Admin-only; one in-flight check per symbol.
 */
export async function POST(request: Request) {
  const auth = await requireAdmin();
  if (auth.error) return auth.error;

  let body: { symbol?: string };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ message: "Invalid JSON" }, { status: 400 });
  }
  const symbol = body.symbol?.trim().toUpperCase();
  if (!symbol) {
    return NextResponse.json({ message: "Symbol is required" }, { status: 400 });
  }

  await connectDB();

  const latest = await ClaudeCheckRequest.findOne({ symbol }).sort({ createdAt: -1 });
  if (latest && (latest.status === "pending" || latest.status === "processing")) {
    return NextResponse.json(
      { message: "A Claude check for this stock is already in progress.", request: serialize(latest) },
      { status: 409 },
    );
  }

  const doc = await ClaudeCheckRequest.create({
    symbol,
    requestedBy: auth.session!.user.email,
    status: "pending",
  });
  return NextResponse.json(serialize(doc));
}

/** The symbol's most recent check (any status), for the button to poll and to show the last result. */
export async function GET(request: Request) {
  const auth = await requireAdmin();
  if (auth.error) return auth.error;

  const symbol = new URL(request.url).searchParams.get("symbol")?.trim().toUpperCase();
  if (!symbol) {
    return NextResponse.json({ message: "Symbol is required" }, { status: 400 });
  }

  await connectDB();
  const latest = await ClaudeCheckRequest.findOne({ symbol }).sort({ createdAt: -1 });
  return NextResponse.json({ latestRequest: latest ? serialize(latest) : null });
}
