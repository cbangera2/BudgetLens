export const P2P_CATEGORY = "P2P payments"
export const AUTO_CATEGORY = "Auto"
export const TRANSIT_CATEGORY = "Transit & rideshare"

// Money to or from other people, even though sources file it under transfers.
const PEOPLE_APPS = /\bzelle\b|\bvenmo\b|\bcash ?app\b|\bapple cash\b/i
// PayPal also fronts ordinary merchant purchases, so it only counts on transfers.
const PAYPAL = /\bpaypal\b/i
const TRANSIT =
  /\blyft\b|\bomny|\buber\b(?![\s*]*eats)|\bwaymo\b|\bmta\b|\bnyct\b|\bnj ?transit\b|\bnjt\b|\bmetro\b|\bsmartrip\b|\bpabt\b|\bflyaway\b|\bamtrak\b|\bgreyhound\b|\btrain\b|\brail|\bbus\b|\btransit\b|\bsubway\b|\bcaltrain\b|\bbart\b|\bwmata\b|\bsepta\b/i
const CAR_INSURANCE = /\bgeico\b|\bprogressive\b|\b(auto|car|vehicle) ?ins/i

/**
 * Refines the category a source file assigned. Only transfers between the
 * user's own accounts stay "Transfer"; payments to and from people become
 * their own category, and "Auto & transport" splits into driving and riding.
 */
export function refineImportedCategory(
  category: string | null,
  description: string,
): string | null {
  const key = category?.trim().toLocaleLowerCase() ?? ""
  if (key === "transfer" || key === "transfers") {
    return PEOPLE_APPS.test(description) || PAYPAL.test(description) ? P2P_CATEGORY : category
  }
  if (key === "" || key === "uncategorized") {
    return PEOPLE_APPS.test(description) ? P2P_CATEGORY : category
  }
  if (key === "auto & transport") {
    return TRANSIT.test(description) ? TRANSIT_CATEGORY : AUTO_CATEGORY
  }
  if ((key === "insurance" || key === "bills & utilities") && CAR_INSURANCE.test(description)) {
    return AUTO_CATEGORY
  }
  return category
}
