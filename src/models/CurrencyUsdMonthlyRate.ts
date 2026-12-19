import mongoose from "mongoose";

/**
 * Month-end FX rate: how many USD one unit of {@link currency} was worth at the end of
 * {@link monthKey} (`YYYY-MM`). Only completed months are stored; they never change.
 */
export interface ICurrencyUsdMonthlyRate extends mongoose.Document {
  currency: string;
  monthKey: string;
  usdPerUnit: number;
  /** The trading day the rate comes from (last available day in the month), `YYYY-MM-DD`. */
  rateDate: string;
}

const CurrencyUsdMonthlyRateSchema = new mongoose.Schema<ICurrencyUsdMonthlyRate>(
  {
    currency: { type: String, required: true, uppercase: true, trim: true },
    monthKey: { type: String, required: true, trim: true },
    usdPerUnit: { type: Number, required: true },
    rateDate: { type: String, required: true, trim: true },
  },
  { timestamps: true },
);

CurrencyUsdMonthlyRateSchema.index({ currency: 1, monthKey: 1 }, { unique: true });

export default mongoose.models.CurrencyUsdMonthlyRate ||
  mongoose.model<ICurrencyUsdMonthlyRate>(
    "CurrencyUsdMonthlyRate",
    CurrencyUsdMonthlyRateSchema,
  );
