/**
 * Account tiers. Stored on the user as `role` (the field already existed, so every existing `role === "admin"`
 * check keeps working):
 *
 *   admin  everything: all admin tools plus every paid feature
 *   pro    everything a free account has, plus the Portfolio Advisor and Research
 *   free   the default for every new account; no admin tools, no paid features
 *
 * Accounts created before tiers existed carry the old value "standard", which is treated as free.
 * Anything unrecognised is treated as free, never as admin.
 */
export type Tier = "admin" | "pro" | "free";

export const TIERS: Tier[] = ["free", "pro", "admin"];

export function normalizeTier(role: unknown): Tier {
  return role === "admin" || role === "pro" ? role : "free";
}

export type Feature = "portfolioAdvisor" | "research";

const FEATURE_TIERS: Record<Feature, Tier[]> = {
  portfolioAdvisor: ["pro", "admin"],
  research: ["pro", "admin"],
};

export function tierAllows(role: unknown, feature: Feature): boolean {
  return FEATURE_TIERS[feature].includes(normalizeTier(role));
}

export const TIER_LABELS: Record<Tier, string> = { free: "Free", pro: "Pro", admin: "Admin" };
