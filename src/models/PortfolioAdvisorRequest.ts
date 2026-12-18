import mongoose from "mongoose";

export type PortfolioAdvisorStatus = "pending" | "processing" | "complete" | "error";
export type AdvisorAction = "KEEP" | "WATCH" | "CONSIDER_SELLING";

export type AdvisorHolding = {
  symbol: string;
  name: string;
  status: string;
  sector?: string | null;
  industry?: string | null;
  isEtf?: boolean;
  aiRating?: string | null;
  price?: number | null;
  purchasePrice?: number | null;
  pnlPct?: number | null;
  sellTarget?: number | null;
  action: AdvisorAction;
  rationale: string;
  risks?: string | null;
  watchFor?: string | null;
};

export type AdvisorResult = {
  summary: string;
  observations: string[];
  holdings: AdvisorHolding[];
  sectorWeights: { sector: string; count: number; pct: number }[];
  holdingCount: number;
  model: string;
  durationSeconds: number;
  generatedAt: string;
};

export interface IPortfolioAdvisorRequest extends mongoose.Document {
  userId: string;
  status: PortfolioAdvisorStatus;
  processingStartedAt?: Date | null;
  completedAt?: Date | null;
  errorMessage?: string | null;
  result?: AdvisorResult | null;
  createdAt: Date;
  updatedAt: Date;
}

/**
 * Portfolio Advisor: a manual, per-user AI review of everything marked Own or Hold. This app only inserts the
 * "pending" row; value-search-pyworker's run_research_requests.py daemon claims it, runs portfolio_advisor.py
 * on the local model and writes `result` back onto this document (same claim/process/write pattern as
 * StockRefreshRequest and ClaudeCheckRequest). Nothing about the user's holdings is changed by a run.
 */
const PortfolioAdvisorRequestSchema = new mongoose.Schema<IPortfolioAdvisorRequest>(
  {
    userId: { type: String, required: true, index: true },
    status: { type: String, enum: ["pending", "processing", "complete", "error"], default: "pending" },
    processingStartedAt: { type: Date, default: null },
    completedAt: { type: Date, default: null },
    errorMessage: { type: String, default: null },
    result: { type: mongoose.Schema.Types.Mixed, default: null },
  },
  { timestamps: true },
);

// Collection name must match value-search-pyworker's run_research_requests.py exactly.
export default mongoose.models.PortfolioAdvisorRequest ||
  mongoose.model<IPortfolioAdvisorRequest>(
    "PortfolioAdvisorRequest",
    PortfolioAdvisorRequestSchema,
    "portfolio-advisor-requests",
  );
