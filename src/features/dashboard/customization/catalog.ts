import type { LucideIcon } from "lucide-react"
import {
  Activity,
  ChartColumnBig,
  ChartNoAxesCombined,
  CircleDollarSign,
  Goal,
  Import,
  PiggyBank,
  ReceiptText,
} from "lucide-react"

export const DASHBOARD_MODULE_IDS = [
  "metrics",
  "safeToSpend",
  "transactions",
  "cashflow",
  "monthlyTrends",
  "categories",
  "categoryMonths",
  "calendar",
  "spendingPace",
  "categoryChanges",
  "topMerchants",
  "largestPurchases",
  "habits",
  "recurring",
  "trips",
  "forecast",
  "insights",
  "customCharts",
  "totals",
  "budgetGoals",
  "imports",
  "netWorth",
  "yearReview",
] as const

export type DashboardModuleId = (typeof DASHBOARD_MODULE_IDS)[number]
export type DashboardModuleCategory = "Analyze" | "Plan" | "Review" | "Manage"
export type DashboardModuleSpan = "half" | "full"

export interface DashboardModuleDefinition {
  id: DashboardModuleId
  title: string
  description: string
  category: DashboardModuleCategory
  defaultSpan: DashboardModuleSpan
  icon: LucideIcon
  searchTerms: readonly string[]
}

export const DASHBOARD_MODULE_CATALOG: readonly DashboardModuleDefinition[] = [
  {
    id: "safeToSpend",
    title: "Safe to spend",
    description: "What is left this month after bills and budgets.",
    category: "Plan",
    defaultSpan: "half",
    icon: PiggyBank,
    searchTerms: ["remaining", "available", "left"],
  },
  {
    id: "metrics",
    title: "Key metrics",
    description: "Income, expenses, savings, and transaction count.",
    category: "Analyze",
    defaultSpan: "full",
    icon: Activity,
    searchTerms: ["summary", "income", "expenses", "savings"],
  },
  {
    id: "cashflow",
    title: "Cash flow diagram",
    description: "Income sources flowing into spending categories and surplus.",
    category: "Analyze",
    defaultSpan: "full",
    icon: ChartNoAxesCombined,
    searchTerms: ["sankey", "income", "surplus", "flow"],
  },
  {
    id: "forecast",
    title: "Cash-flow forecast",
    description: "Project recurring charges and budgets 90 days ahead.",
    category: "Plan",
    defaultSpan: "full",
    icon: ChartNoAxesCombined,
    searchTerms: ["projection", "future", "balance"],
  },
  {
    id: "insights",
    title: "Insights",
    description: "Notable changes in your recent spending.",
    category: "Review",
    defaultSpan: "full",
    icon: Activity,
    searchTerms: ["digest", "changes", "alerts"],
  },
  {
    id: "customCharts",
    title: "Custom charts",
    description: "Build and save personalized financial visualizations.",
    category: "Analyze",
    defaultSpan: "full",
    icon: ChartNoAxesCombined,
    searchTerms: ["graph", "visualization", "builder"],
  },
  {
    id: "categories",
    title: "Spending by category",
    description: "Compare spending across categories and merchants.",
    category: "Analyze",
    defaultSpan: "full",
    icon: ChartColumnBig,
    searchTerms: ["spending", "merchant", "breakdown"],
  },
  {
    id: "totals",
    title: "Total metrics",
    description: "All-time and selected-period financial totals.",
    category: "Analyze",
    defaultSpan: "half",
    icon: CircleDollarSign,
    searchTerms: ["sum", "income", "expense", "balance"],
  },
  {
    id: "monthlyTrends",
    title: "Monthly trends",
    description: "Track income, spending, and cash flow over time.",
    category: "Analyze",
    defaultSpan: "full",
    icon: ChartNoAxesCombined,
    searchTerms: ["cash flow", "history", "trend", "month"],
  },
  {
    id: "transactions",
    title: "Transactions and recent activity",
    description: "Review recent activity or a detailed transaction table.",
    category: "Review",
    defaultSpan: "half",
    icon: ReceiptText,
    searchTerms: ["table", "recent", "activity", "purchases"],
  },
  {
    id: "budgetGoals",
    title: "Budget goals",
    description: "Monitor progress toward category and period budgets.",
    category: "Plan",
    defaultSpan: "half",
    icon: Goal,
    searchTerms: ["limits", "progress", "planning"],
  },
  {
    id: "imports",
    title: "Import shortcut",
    description: "Quickly add new transaction or wealth exports.",
    category: "Manage",
    defaultSpan: "half",
    icon: Import,
    searchTerms: ["csv", "upload", "credit karma"],
  },
  {
    id: "netWorth",
    title: "Net-worth summary",
    description: "See current net worth, investments, and recent movement.",
    category: "Plan",
    defaultSpan: "half",
    icon: PiggyBank,
    searchTerms: ["wealth", "investments", "assets"],
  },
  {
    id: "yearReview",
    title: "Year in review",
    description: "A shareable snapshot of the year: income, spending, top categories.",
    category: "Review",
    defaultSpan: "full",
    icon: ChartNoAxesCombined,
    searchTerms: ["annual", "yearly", "share", "summary"],
  },
  {
    id: "spendingPace",
    title: "Spending pace",
    description: "Running total against the period before.",
    category: "Analyze",
    defaultSpan: "half",
    icon: ChartNoAxesCombined,
    searchTerms: ["cumulative", "compare", "month"],
  },
  {
    id: "categoryChanges",
    title: "What changed",
    description: "Categories that moved the most.",
    category: "Analyze",
    defaultSpan: "half",
    icon: Activity,
    searchTerms: ["compare", "increase", "trend"],
  },
  {
    id: "topMerchants",
    title: "Top merchants",
    description: "Where the most money goes.",
    category: "Analyze",
    defaultSpan: "half",
    icon: ChartColumnBig,
    searchTerms: ["vendor", "store", "payee"],
  },
  {
    id: "largestPurchases",
    title: "Largest purchases",
    description: "The biggest charges in the period.",
    category: "Review",
    defaultSpan: "half",
    icon: ReceiptText,
    searchTerms: ["big", "expensive", "outliers"],
  },
  {
    id: "habits",
    title: "Spending habits",
    description: "Daily and monthly averages, and weekdays.",
    category: "Analyze",
    defaultSpan: "half",
    icon: CircleDollarSign,
    searchTerms: ["average", "weekday", "daily"],
  },
  {
    id: "recurring",
    title: "Recurring charges",
    description: "Subscriptions and bills per month.",
    category: "Plan",
    defaultSpan: "half",
    icon: Goal,
    searchTerms: ["subscriptions", "bills"],
  },
  {
    id: "trips",
    title: "Trip spending",
    description: "What trips in this period cost.",
    category: "Review",
    defaultSpan: "half",
    icon: PiggyBank,
    searchTerms: ["travel", "vacation"],
  },
  {
    id: "categoryMonths",
    title: "Spending by month",
    description: "Which categories are growing, stacked by month.",
    category: "Analyze",
    defaultSpan: "full",
    icon: ChartColumnBig,
    searchTerms: ["stacked", "trend", "category"],
  },
  {
    id: "calendar",
    title: "Daily spending",
    description: "A year of days, shaded by how much was spent.",
    category: "Analyze",
    defaultSpan: "full",
    icon: ChartColumnBig,
    searchTerms: ["heatmap", "calendar", "daily"],
  },
] as const

const moduleIdSet = new Set<string>(DASHBOARD_MODULE_IDS)

export function isDashboardModuleId(value: unknown): value is DashboardModuleId {
  return typeof value === "string" && moduleIdSet.has(value)
}

export function getDashboardModule(id: DashboardModuleId): DashboardModuleDefinition {
  const definition = DASHBOARD_MODULE_CATALOG.find((module) => module.id === id)
  if (!definition) throw new Error(`Unknown dashboard module: ${id}`)
  return definition
}
