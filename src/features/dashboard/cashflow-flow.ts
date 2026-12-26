import { categoryName } from "@/domain/category-style"
import type { Transaction } from "@/domain/models"
import { incomeAmountMinor, spendingAmountMinor } from "@/domain/spending"

/** Items below this share of the total flow are folded into "Other". */
export const OTHER_THRESHOLD = 0.03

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

export interface CashFlowGraph {
  nodes: FlowNode[]
  links: Array<{ source: number; target: number; value: number }>
  incomeMinor: number
  expenseMinor: number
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

function groupSmall(items: Item[], totalMinor: number, otherName: string): Item[] {
  const sorted = items.toSorted(
    (left, right) => right.valueMinor - left.valueMinor || left.name.localeCompare(right.name),
  )
  const small = sorted.filter((item) => item.valueMinor < totalMinor * OTHER_THRESHOLD)
  if (small.length < 2) return sorted
  return [
    ...sorted.filter((item) => !small.includes(item)),
    {
      name: otherName,
      valueMinor: small.reduce((sum, item) => sum + item.valueMinor, 0),
      colorKey: "Other",
      categories: [...new Set(small.flatMap((item) => item.categories))],
      merchants: small.flatMap((item) => item.merchants),
    },
  ]
}

/** An "Other" group can only filter on one facet, so mixed groups use categories. */
function filterFor(item: Item): FlowNode["filter"] {
  if (item.categories.length && item.merchants.length) return undefined
  if (item.merchants.length) return { merchants: item.merchants }
  return { categories: item.categories }
}

/** Income sources → Cash Flow → spending categories and Surplus. */
export function buildCashFlowGraph(transactions: readonly Transaction[]): CashFlowGraph {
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

  const total = (items: Map<string, Item>) =>
    [...items.values()].reduce((sum, item) => sum + item.valueMinor, 0)
  const incomeMinor = total(sources)
  const expenseMinor = total(spending)
  const flowMinor = Math.max(incomeMinor, expenseMinor)
  if (flowMinor === 0) return { nodes: [], links: [], incomeMinor, expenseMinor }

  const left: FlowNode[] = groupSmall([...sources.values()], flowMinor, "Other income").map(
    (item) => {
      const filter = filterFor(item)
      return {
        name: item.name,
        kind: "income",
        valueMinor: item.valueMinor,
        colorKey: item.colorKey,
        ...(filter ? { filter } : {}),
      }
    },
  )
  if (expenseMinor > incomeMinor) {
    left.push({
      name: "From savings",
      kind: "shortfall",
      valueMinor: expenseMinor - incomeMinor,
      colorKey: "Savings",
    })
  }
  const right: FlowNode[] = groupSmall([...spending.values()], flowMinor, "Other").map((item) => ({
    name: item.name,
    kind: "category",
    valueMinor: item.valueMinor,
    colorKey: item.colorKey,
    filter: { categories: item.categories },
  }))
  if (incomeMinor > expenseMinor) {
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
    incomeMinor,
    expenseMinor,
  }
}
