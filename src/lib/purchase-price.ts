/**
 * Rules for a position's purchase price, kept pure so they are easy to reason about.
 *
 *  - Moving INTO Own/Hold from another status defaults it to the current price.
 *  - Own <-> Hold keeps what is stored.
 *  - Leaving Own/Hold clears it.
 *  - An explicit value (edited on the card) always wins while the stock is owned,
 *    and an explicit null clears it.
 */

export const isOwnedStatus = (status: string | undefined | null): boolean =>
  status === "Own" || status === "Hold";

export type PurchasePriceInput = {
  /** Status stored before this request ("" when none). */
  previousStatus: string | undefined | null;
  /** Status in this request (undefined when the request doesn't change status). */
  nextStatus: string | undefined;
  /** purchasePrice from the request body: a number, null (clear) or undefined (untouched). */
  requested: number | null | undefined;
  /** Today's price, when it could be looked up. */
  currentPrice: number | undefined;
};

/**
 * What to write for purchasePrice: a number to set, null to clear, or undefined to
 * leave the stored value alone.
 */
export function resolvePurchasePrice(input: PurchasePriceInput): number | null | undefined {
  const { previousStatus, nextStatus, requested, currentPrice } = input;
  const finalStatus = (nextStatus !== undefined ? nextStatus : previousStatus) ?? "";
  const explicit =
    typeof requested === "number" && Number.isFinite(requested) && requested > 0 ? requested : null;

  if (!isOwnedStatus(finalStatus)) {
    return nextStatus !== undefined || requested !== undefined ? null : undefined;
  }
  if (explicit !== null) return explicit;
  if (requested === null) return null;
  if (nextStatus !== undefined && !isOwnedStatus(previousStatus)) {
    return currentPrice !== undefined && currentPrice > 0 ? currentPrice : undefined;
  }
  return undefined;
}
