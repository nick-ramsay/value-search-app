import mongoose from "mongoose";

export type ClaudeCheckStatus = "pending" | "processing" | "complete" | "error";

export type ClaudeCheckSection = { key: string; label: string; text: string };

export interface IClaudeCheckRequest extends mongoose.Document {
  symbol: string;
  requestedBy: string;
  status: ClaudeCheckStatus;
  processingStartedAt?: Date | null;
  completedAt?: Date | null;
  errorMessage?: string | null;
  // Filled in by value-search-pyworker (claude_check.py) when the check completes.
  claudeRating?: string | null;
  claudeSections?: ClaudeCheckSection[] | null;
  claudeModel?: string | null;
  ollamaRating?: string | null;
  ollamaSections?: ClaudeCheckSection[] | null;
  ollamaAssessedAt?: Date | null;
  durationSeconds?: number | null;
  createdAt: Date;
  updatedAt: Date;
}

/**
 * Admin-only "Claude Check": a second opinion on a stock's Ollama AI assessment. This app only inserts
 * the "pending" row; value-search-pyworker's run_research_requests.py daemon (on the Mac) claims it, runs
 * the same assessment prompt through Claude and writes the result back onto this document — same
 * claim/process/write pattern as StockRefreshRequest. Nothing here changes the stock's stored assessment.
 */
const SectionSchema = new mongoose.Schema(
  { key: String, label: String, text: String },
  { _id: false },
);

const ClaudeCheckRequestSchema = new mongoose.Schema<IClaudeCheckRequest>(
  {
    symbol: { type: String, required: true, uppercase: true, trim: true, index: true },
    requestedBy: { type: String, required: true },
    status: {
      type: String,
      enum: ["pending", "processing", "complete", "error"],
      default: "pending",
    },
    processingStartedAt: { type: Date, default: null },
    completedAt: { type: Date, default: null },
    errorMessage: { type: String, default: null },
    claudeRating: { type: String, default: null },
    claudeSections: { type: [SectionSchema], default: undefined },
    claudeModel: { type: String, default: null },
    ollamaRating: { type: String, default: null },
    ollamaSections: { type: [SectionSchema], default: undefined },
    ollamaAssessedAt: { type: Date, default: null },
    durationSeconds: { type: Number, default: null },
  },
  { timestamps: true },
);

// Collection name must match value-search-pyworker's run_research_requests.py exactly.
export default mongoose.models.ClaudeCheckRequest ||
  mongoose.model<IClaudeCheckRequest>(
    "ClaudeCheckRequest",
    ClaudeCheckRequestSchema,
    "claude-check-requests",
  );
