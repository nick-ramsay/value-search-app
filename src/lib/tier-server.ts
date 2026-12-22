import { connectDB } from "@/lib/mongoose-connect";
import User from "@/models/User";
import { normalizeTier, tierAllows, type Feature, type Tier } from "@/lib/tier";

/** The account's tier as stored now, so an upgrade or downgrade applies without signing in again. */
export async function storedTier(userId: string): Promise<Tier> {
  await connectDB();
  const user = await User.findById(userId).select("role").lean<{ role?: string } | null>();
  return normalizeTier(user?.role);
}

export async function userHasFeature(userId: string, feature: Feature): Promise<boolean> {
  return tierAllows(await storedTier(userId), feature);
}
