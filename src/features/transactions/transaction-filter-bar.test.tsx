import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { useState } from "react"

import { defaultTransactionFilters, type TransactionViewFilters } from "./filtering"
import { TransactionFilterBar } from "./transaction-filter-bar"

const baseProps = {
  groups: [{ id: "g1", name: "Trip" }],
  merchantOptions: ["Corner Deli", "Big Box Mart"],
  categoryOptions: ["Dining", "Groceries"],
  accountOptions: ["Everyday Checking"],
  providerOptions: ["Sample Credit Union"],
  transactionTypeOptions: ["Debit", "Credit"],
  onPatch: () => undefined,
  onApply: () => undefined,
  onReset: () => undefined,
}

function renderBar(filters: TransactionViewFilters = defaultTransactionFilters) {
  return render(<TransactionFilterBar filters={filters} {...baseProps} />)
}

describe("TransactionFilterBar progressive disclosure", () => {
  it("collapses advanced controls by default, keeping search, sort, and toggle visible", () => {
    renderBar()

    expect(screen.getByLabelText("Search")).toBeVisible()
    expect(screen.getByLabelText("Sort")).toBeVisible()
    expect(screen.queryByRole("combobox", { name: "Date range" })).toBeNull()
    expect(screen.queryByLabelText("From date")).toBeNull()

    const toggle = screen.getByRole("button", { name: "Filters" })
    expect(toggle).toBeVisible()
    expect(toggle).toHaveAttribute("aria-expanded", "false")
    expect(toggle).toHaveAttribute("aria-controls", "more-filters")

    expect(screen.queryByLabelText("Saved views")).toBeNull()
    expect(screen.queryByText(/Tip: use amount/)).toBeNull()
    expect(screen.queryByRole("button", { name: "Merchant" })).toBeNull()
    expect(screen.queryByRole("button", { name: "Category" })).toBeNull()
    expect(screen.queryByRole("button", { name: "Account" })).toBeNull()
    expect(screen.queryByRole("button", { name: "Provider" })).toBeNull()
    expect(screen.queryByRole("button", { name: "Transaction type" })).toBeNull()
    expect(screen.queryByLabelText("Group")).toBeNull()
    expect(screen.queryByRole("button", { name: "Clear filters" })).toBeNull()
  })

  it("expands and collapses through the Filters toggle", async () => {
    const user = userEvent.setup()
    renderBar()

    await user.click(screen.getByRole("button", { name: "Filters" }))

    const toggle = screen.getByRole("button", { name: "Filters" })
    expect(toggle).toHaveAttribute("aria-expanded", "true")
    expect(screen.getByLabelText("Saved views")).toBeVisible()
    expect(screen.getByText(/Tip: use amount/)).toBeVisible()

    await user.click(toggle)
    expect(screen.getByRole("button", { name: "Filters" })).toHaveAttribute(
      "aria-expanded",
      "false",
    )
    expect(screen.queryByLabelText("Saved views")).toBeNull()
  })

  it("preserves open state across filter interactions within the session", async () => {
    const user = userEvent.setup()
    function Harness() {
      const [filters, setFilters] = useState(defaultTransactionFilters)
      return (
        <TransactionFilterBar
          filters={filters}
          groups={baseProps.groups}
          merchantOptions={baseProps.merchantOptions}
          categoryOptions={baseProps.categoryOptions}
          accountOptions={baseProps.accountOptions}
          providerOptions={baseProps.providerOptions}
          transactionTypeOptions={baseProps.transactionTypeOptions}
          onPatch={(patch) => setFilters((current) => ({ ...current, ...patch }))}
          onApply={setFilters}
          onReset={() => setFilters(defaultTransactionFilters)}
        />
      )
    }
    render(<Harness />)

    await user.click(screen.getByRole("button", { name: "Filters" }))
    await user.type(screen.getByLabelText("Search"), "deli")

    expect(screen.getByLabelText("Search")).toHaveValue("deli")
    expect(screen.getByRole("button", { name: "Filters" })).toHaveAttribute("aria-expanded", "true")
    expect(screen.getByLabelText("Saved views")).toBeVisible()
    expect(screen.getByText(/Tip: use amount/)).toBeVisible()
  })

  it("counts applied filters on the toggle, ignoring search and sort", () => {
    renderBar({
      ...defaultTransactionFilters,
      search: "deli",
      sort: "date-asc",
      categories: ["Dining"],
      from: "2026-01-01",
    })

    expect(screen.getByRole("button", { name: "Filters (2)" })).toBeVisible()
  })

  it("keeps every filter control reachable when expanded without changing labels", async () => {
    const user = userEvent.setup()
    renderBar()

    await user.click(screen.getByRole("button", { name: "Filters" }))

    expect(screen.getByLabelText("Search")).toBeVisible()
    expect(screen.getByRole("combobox", { name: "Date range" })).toBeVisible()
    expect(screen.getByLabelText("Saved views")).toBeVisible()
    expect(screen.getByRole("button", { name: "Save view" })).toBeVisible()
    expect(screen.getByRole("button", { name: "Merchant" })).toBeVisible()
    expect(screen.getByRole("button", { name: "Category" })).toBeVisible()
    expect(screen.getByRole("button", { name: "Account" })).toBeVisible()
    expect(screen.getByRole("button", { name: "Provider" })).toBeVisible()
    expect(screen.getByRole("button", { name: "Transaction type" })).toBeVisible()
    expect(screen.getByLabelText("Group")).toBeVisible()
    expect(screen.getByLabelText("Sort")).toBeVisible()
    expect(screen.getByRole("button", { name: "Clear filters" })).toBeVisible()
  })
})
