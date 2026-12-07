import mongoose from "mongoose";

export type StatusType = "" | "Avoid" | "Watch" | "Queued" | "Own" | "Hold";

export interface IComment {
  id: string;
  text: string;
  createdAt: Date;
}

export interface IUserStockData extends mongoose.Document {
  userId: string;
  symbol: string;
  status: StatusType;
  comments: IComment[];
  /** Dollar amount at which to consider buying (for Avoid/Watch). */
  buyTarget?: number;
  /** Dollar amount at which to consider selling (for Own/Hold). */
  sellTarget?: number;
  /** Price paid per share (for Own/Hold). Defaults to the price when the stock moved to Own/Hold. */
  purchasePrice?: number;
  /** Single label selected from the dropdown. */
  label?: string;
  /** Labels array (for future multi-label support). */
  labels?: string[];
}

const CommentSchema = new mongoose.Schema(
  {
    id: { type: String, required: true },
    text: { type: String, required: true },
    createdAt: { type: Date, default: Date.now },
  },
  { _id: false }
);

const UserStockDataSchema = new mongoose.Schema<IUserStockData>(
  {
    userId: { type: String, required: true, index: true },
    symbol: { type: String, required: true, uppercase: true, trim: true },
    status: {
      type: String,
      enum: ["", "Avoid", "Watch", "Queued", "Own", "Hold"],
      default: "",
    },
    comments: { type: [CommentSchema], default: [] },
    buyTarget: { type: Number },
    sellTarget: { type: Number },
    purchasePrice: { type: Number },
    label: { type: String },
    labels: { type: [String], default: [] },
  },
  { timestamps: true }
);

UserStockDataSchema.index({ userId: 1, symbol: 1 }, { unique: true });

export default mongoose.models.UserStockData ||
  mongoose.model<IUserStockData>("UserStockData", UserStockDataSchema);
