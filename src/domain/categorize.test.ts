import { describe, expect, it } from "vitest"

import { refineImportedCategory } from "./categorize"
import { cashFlowKind } from "./spending"

describe("refineImportedCategory", () => {
  it("moves person-to-person payments out of Transfer in both directions", () => {
    for (const description of [
      "Zelle payment to Sample Person",
      "VENMO",
      "Cash App transfer",
      "APPLE CASH SENT MONEY",
      "PayPal Transfer",
    ]) {
      const category = refineImportedCategory("Transfer", description)
      expect(category).toBe("P2P payments")
      expect(cashFlowKind({ category, amountMinor: -500, transactionType: "debit" })).toBe(
        "expense",
      )
      expect(cashFlowKind({ category, amountMinor: 500, transactionType: "credit" })).toBe("income")
    }
  })

  it("keeps own-account moves and card payments as transfers", () => {
    for (const description of [
      "To Savings - 1234",
      "Internet transfer to Sample Bank account",
      "SAMPLE CARD AUTOPAY PYMT",
      "APPLECARD PAYMENT",
    ]) {
      expect(refineImportedCategory("Transfer", description)).toBe("Transfer")
    }
  })

  it("leaves categorized merchant purchases alone", () => {
    expect(refineImportedCategory("Shopping", "PAYPAL *SAMPLESHOP")).toBe("Shopping")
    expect(refineImportedCategory("Uncategorized", "PAYPAL *SAMPLESHOP")).toBe("Uncategorized")
  })

  it("splits driving costs from transit and rideshare", () => {
    for (const description of ["Sample Gas Station", "City Parking Meter", "Sample Auto Repair"]) {
      expect(refineImportedCategory("Auto & transport", description)).toBe("Auto")
    }
    for (const description of [
      "Lyft",
      "UBER *TRIP",
      "Waymo",
      "NJ Transit",
      "Metro Bus Pass",
      "OMNY CHARGE",
    ]) {
      expect(refineImportedCategory("Auto & transport", description)).toBe("Transit & rideshare")
    }
    expect(refineImportedCategory("Insurance", "GEICO premium")).toBe("Auto")
    expect(refineImportedCategory("Insurance", "Sample Renters Cover")).toBe("Insurance")
    expect(refineImportedCategory("Food & dining", "UBER EATS")).toBe("Food & dining")
  })
})
