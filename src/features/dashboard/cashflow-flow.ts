import { categoryName } from "@/domain/category-style"
import type { Transaction } from "@/domain/models"
import { incomeAmountMinor, spendingAmountMinor } from "@/domain/spending"

/** Items below this share of the total flow are folded into "Other". */
export const OTHER_THRESHOLD = 0.03
/** Expanding "Other" lists at most this many items per side, to stay legible. */
export const MAX_EXPANDED = 20

export type FlowNodeKind = "income" | "hub" | "category" | "surplus" | "shortfall"

export interface FlowNode {
  name: string
  kind: FlowNodeKind
  valueMinor: number
  /** Category whose colour the node takes. */
  colorKey: string
  /** What the node opens on Transactions; absent for totals. */
  filter?: { categories?: string[]; merchants?: string[] }
}

/** Something the user can show or hide. */
export interface FlowChoice {
  key: string
  name: string
  kind: "income" | "category" | "surplus"
  valueMinor: number
}

export interface CashFlowView {
  hidden: ReadonlySet<string>
  /** Show small items one by one instead of folding them into "Other". */
  expandOther: boolean
}

export const SURPLUS_KEY = "surplus"

export interface CashFlowGraph {
  nodes: FlowNode[]
  links: Array<{ source: number; target: number; value: number }>
  /** Totals of what is shown, which hiding items changes. */
  incomeMinor: number
  expenseMinor: number
  choices: FlowChoice[]
  hidden: FlowChoice[]
  /** Items currently folded into an "Other" node. */
  groupedCount: number
}

interface Item {
  name: string
  valueMinor: number
  colorKey: string
  categories: string[]
  merchants: string[]
}

/** Income filed under a generic category is split by who paid it instead. */
const GENERIC_INCOME = new Set(["income", "uncategorized"])

function addItem(items: Map<string, Item>, key: string, item: Item): void {
  const existing = items.get(key)
  if (existing) existing.valueMinor += item.valueMinor
  else items.set(key, item)
}

function groupSmall(
  items: Item[],
  totalMinor: number,
  otherName: string,
  expand: boolean,
): { items: Item[]; grouped: number } {
  const sorted = items.toSorted(
    (left, right) => right.valueMinor - left.valueMinor || left.name.localeCompare(right.name),
  )
  const small = sorted.filter((item) => item.valueMinor < totalMinor * OTHER_THRESHOLD)
  if (expand) {
    if (sorted.length <= MAX_EXPANDED) return { items: sorted, grouped: 0 }
    small.splice(0, small.length, ...sorted.slice(MAX_EXPANDED - 1))
  }
  if (small.length < 2) return { items: sorted, grouped: 0 }
  const folded = [
    ...sorted.filter((item) => !small.includes(item)),
    {
      name: otherName,
      valueMinor: small.reduce((sum, item) => sum + item.valueMinor, 0),
      colorKey: "Other",
      categories: [...new Set(small.flatMap((item) => item.categories))],
      merchants: small.flatMap((item) => item.merchants),
    },
  ]
  return { items: folded, grouped: small.length }
}

/** An "Other" group can only filter on one facet, so mixed groups use categories. */
function filterFor(item: Item): FlowNode["filter"] {
  if (item.categories.length && item.merchants.length) return undefined
  if (item.merchants.length) return { merchants: item.merchants }
  return { categories: item.categories }
}

function totalOf(items: readonly { item: Item }[]): number {
  return items.reduce((sum, entry) => sum + entry.item.valueMinor, 0)
}

function ranked(items: ReadonlyMap<string, Item>, kind: "income" | "category") {
  return [...items.values()]
    .map((item) => ({ key: `${kind}:${item.name}`, item }))
    .toSorted((left, right) => right.item.valueMinor - left.item.valueMinor)
}

/** Income sources → Cash Flow → spending categories and Surplus. */
export function buildCashFlowGraph(
  transactions: readonly Transaction[],
  view: CashFlowView = { hidden: new Set(), expandOther: false },
): CashFlowGraph {
  const sources = new Map<string, Item>()
  const spending = new Map<string, Item>()
  for (const transaction of transactions) {
    const category = categoryName(transaction.category)
    const earned = incomeAmountMinor(transaction)
    if (earned > 0) {
      const byMerchant = GENERIC_INCOME.has(category.toLocaleLowerCase())
      const name = byMerchant ? transaction.description.trim() || category : category
      addItem(sources, `${byMerchant ? "m" : "c"}:${name}`, {
        name,
        valueMinor: earned,
        colorKey: byMerchant ? "Income" : category,
        categories: byMerchant ? [] : [category],
        merchants: byMerchant ? [transaction.description] : [],
      })
    }
    const spent = spendingAmountMinor(transaction)
    if (spent > 0) {
      addItem(spending, category, {
        name: category,
        valueMinor: spent,
        colorKey: category,
        categories: [category],
        merchants: [],
      })
    }
  }

  const allSources = ranked(sources, "income")
  const allSpending = ranked(spending, "category")
  const shownSources = allSources.filter(({ key }) => !view.hidden.has(key))
  const shownSpending = allSpending.filter(({ key }) => !view.hidden.has(key))
  const incomeMinor = totalOf(shownSources)
  const expenseMinor = totalOf(shownSpending)

  const choice = (kind: "income" | "category") => (entry: { key: string; item: Item }) => ({
    key: entry.key,
    name: entry.item.name,
    kind,
    valueMinor: entry.item.valueMinor,
  })
  const choices: FlowChoice[] = [
    ...allSources.map(choice("income")),
    ...allSpending.map(choice("category")),
  ]
  if (incomeMinor > expenseMinor) {
    choices.push({
      key: SURPLUS_KEY,
      name: "Surplus",
      kind: "surplus",
      valueMinor: incomeMinor - expenseMinor,
    })
  }
  const hidden = choices.filter((entry) => view.hidden.has(entry.key))
  const flowMinor = Math.max(incomeMinor, expenseMinor)
  const summary = { incomeMinor, expenseMinor, choices, hidden }
  if (flowMinor === 0) return { nodes: [], links: [], groupedCount: 0, ...summary }

  const groupedSources = groupSmall(
    shownSources.map(({ item }) => item),
    flowMinor,
    "Other income",
    view.expandOther,
  )
  const groupedSpending = groupSmall(
    shownSpending.map(({ item }) => item),
    flowMinor,
    "Other",
    view.expandOther,
  )

  const left: FlowNode[] = groupedSources.items.map((item) => {
    const filter = filterFor(item)
    return {
      name: item.name,
      kind: "income",
      valueMinor: item.valueMinor,
      colorKey: item.colorKey,
      ...(filter ? { filter } : {}),
    }
  })
  if (expenseMinor > incomeMinor) {
    left.push({
      name: "From savings",
      kind: "shortfall",
      valueMinor: expenseMinor - incomeMinor,
      colorKey: "Savings",
    })
  }
  const right: FlowNode[] = groupedSpending.items.map((item) => ({
    name: item.name,
    kind: "category",
    valueMinor: item.valueMinor,
    colorKey: item.colorKey,
    filter: { categories: item.categories },
  }))
  if (incomeMinor > expenseMinor && !view.hidden.has(SURPLUS_KEY)) {
    right.push({
      name: "Surplus",
      kind: "surplus",
      valueMinor: incomeMinor - expenseMinor,
      colorKey: "Surplus",
    })
  }

  const hub: FlowNode = { name: "Cash Flow", kind: "hub", valueMinor: flowMinor, colorKey: "Other" }
  const hubIndex = left.length
  return {
    nodes: [...left, hub, ...right],
    links: [
      ...left.map((node, index) => ({ source: index, target: hubIndex, value: node.valueMinor })),
      ...right.map((node, index) => ({
        source: hubIndex,
        target: hubIndex + 1 + index,
        value: node.valueMinor,
      })),
    ],
    groupedCount: groupedSources.grouped + groupedSpending.grouped,
    ...summary,
  }
}
