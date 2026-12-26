import { SlidersHorizontal } from "lucide-react"
import { useState } from "react"
import { ResponsiveContainer, Sankey } from "recharts"

import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { useChartTip } from "@/components/ui/chart-tip"
import type { Transaction } from "@/domain/models"
import { useCategoryStyles } from "@/features/categories/store"
import type { TransactionViewFilters } from "@/features/transactions/filtering"

import { buildCashFlowGraph, type FlowChoice, type FlowNode } from "./cashflow-flow"
import { useCashFlowView } from "./cashflow-view"
import { formatMoney, formatMoneyRounded, formatShare } from "./format"
import { useOpenTransactions } from "./use-open-transactions"

const ROW_HEIGHT = 44
const MIN_HEIGHT = 320

interface NodeShapeProps {
  x: number
  y: number
  width: number
  height: number
  index: number
}

interface LinkShapeProps {
  sourceX: number
  targetX: number
  sourceY: number
  targetY: number
  sourceControlX: number
  targetControlX: number
  linkWidth: number
  index: number
}

function shorten(name: string, max: number): string {
  return name.length > max ? `${name.slice(0, max - 1).trimEnd()}…` : name
}

export function CashFlowSankey({
  transactions,
  scope,
}: {
  transactions: readonly Transaction[]
  /** Dashboard filters carried into Transactions. */
  scope: Partial<TransactionViewFilters>
}) {
  const { view, setShown, setExpandOther, reset } = useCashFlowView()
  const [choosing, setChoosing] = useState(false)
  const graph = buildCashFlowGraph(transactions, view)
  const customized = view.hidden.size > 0 || view.expandOther
  const { colorFor } = useCategoryStyles()
  const openTransactions = useOpenTransactions()
  const [width, setWidth] = useState(0)
  const { show, containerProps, tip } = useChartTip()
  const [active, setActive] = useState<ReadonlySet<number> | null>(null)
  const narrow = width > 0 && width < 560
  const maxName = narrow ? 17 : 28
  const rows = Math.max(
    graph.nodes.filter((node) => node.kind === "income" || node.kind === "shortfall").length,
    graph.nodes.filter((node) => node.kind === "category" || node.kind === "surplus").length,
  )
  const height = Math.max(MIN_HEIGHT, rows * ROW_HEIGHT)

  const colorOf = (node: FlowNode) => {
    if (node.kind === "surplus") return "var(--positive)"
    if (node.kind === "shortfall") return "var(--chart-expense)"
    if (node.kind === "hub") return "var(--muted-foreground)"
    if (node.kind === "income" && node.colorKey === "Income") return "var(--chart-income)"
    return colorFor(node.colorKey)
  }
  const openNode = (node: FlowNode) => {
    if (node.filter) openTransactions({ ...scope, ...node.filter })
  }

  const hubIndex = graph.nodes.findIndex((node) => node.kind === "hub")
  const total = graph.nodes[hubIndex]?.valueMinor ?? 0
  const hover = (node: FlowNode, links: ReadonlySet<number>) => {
    setActive(links)
    show({
      title: node.name,
      color: colorOf(node),
      value: formatMoney(node.valueMinor),
      detail: formatShare(total > 0 ? node.valueMinor / total : 0),
    })
  }
  const leave = () => {
    setActive(null)
    show(null)
  }
  const linksOf = (index: number) =>
    new Set(
      graph.links.flatMap((link, at) =>
        link.source === index || link.target === index ? [at] : [],
      ),
    )

  const renderNode = ({ x, y, width: nodeWidth, height: nodeHeight, index }: NodeShapeProps) => {
    const node = graph.nodes[index]
    if (!node) return <g />
    const rightSide = node.kind === "category" || node.kind === "surplus"
    const hub = node.kind === "hub"
    const textX = hub ? x + nodeWidth / 2 : rightSide ? x - 6 : x + nodeWidth + 6
    const textY = hub ? Math.max(12, y - 20) : y + nodeHeight / 2 - 3
    const clickable = Boolean(node.filter)
    return (
      <g
        role={clickable ? "button" : undefined}
        tabIndex={clickable ? 0 : undefined}
        aria-label={`${node.name} ${formatMoney(node.valueMinor)}`}
        className={clickable ? "cursor-pointer outline-none focus-visible:underline" : undefined}
        onClick={() => openNode(node)}
        onPointerEnter={() => hover(node, linksOf(index))}
        onPointerLeave={leave}
        onKeyDown={(event) => {
          if (event.key !== "Enter" && event.key !== " ") return
          event.preventDefault()
          openNode(node)
        }}
      >
        <rect
          x={x}
          y={y}
          width={nodeWidth}
          height={Math.max(2, nodeHeight)}
          rx={2}
          fill={colorOf(node)}
        />
        <text
          x={textX}
          y={textY}
          textAnchor={hub ? "middle" : rightSide ? "end" : "start"}
          className="text-[11px] sm:text-xs"
          fill="var(--foreground)"
          stroke="var(--card)"
          strokeWidth={3}
          paintOrder="stroke"
        >
          <tspan x={textX} className="font-medium">
            {shorten(node.name, maxName)}
          </tspan>
          <tspan x={textX} dy="1.25em" fill="var(--muted-foreground)">
            {formatMoneyRounded(node.valueMinor)}
          </tspan>
        </text>
      </g>
    )
  }

  const renderLink = ({
    sourceX,
    targetX,
    sourceY,
    targetY,
    sourceControlX,
    targetControlX,
    linkWidth,
    index,
  }: LinkShapeProps) => {
    const link = graph.links[index]
    if (!link) return <path />
    const node = graph.nodes[link.source === hubIndex ? link.target : link.source]
    if (!node) return <path />
    return (
      <path
        d={`M${sourceX},${sourceY} C${sourceControlX},${sourceY} ${targetControlX},${targetY} ${targetX},${targetY}`}
        fill="none"
        stroke={colorOf(node)}
        strokeWidth={Math.max(1, linkWidth)}
        strokeOpacity={active ? (active.has(index) ? 0.6 : 0.12) : 0.3}
        className={node.filter ? "cursor-pointer" : undefined}
        onClick={() => openNode(node)}
        onPointerEnter={() => hover(node, new Set([index]))}
        onPointerLeave={leave}
      />
    )
  }

  return (
    <Card>
      <CardHeader className="flex-row flex-wrap items-start justify-between gap-2 space-y-0">
        <div className="min-w-0 flex-1 basis-56">
          <CardTitle>Cash flow</CardTitle>
          <CardDescription>Select a name to see its transactions.</CardDescription>
        </div>
        <div className="flex flex-wrap gap-1">
          {(graph.groupedCount > 0 || view.expandOther) && (
            <Button
              variant="ghost"
              size="sm"
              aria-pressed={view.expandOther}
              onClick={() => setExpandOther(!view.expandOther)}
            >
              {view.expandOther ? "Group small items" : `Expand Other (${graph.groupedCount})`}
            </Button>
          )}
          {graph.choices.length > 0 && (
            <Button
              variant="outline"
              size="sm"
              aria-expanded={choosing}
              onClick={() => setChoosing((open) => !open)}
            >
              <SlidersHorizontal className="size-3.5" aria-hidden="true" />
              Show / hide
            </Button>
          )}
        </div>
      </CardHeader>
      <CardContent className="min-w-0 px-2 sm:px-6">
        {choosing && (
          <FlowChoices
            choices={graph.choices}
            hidden={view.hidden}
            onChange={setShown}
            onReset={reset}
            customized={customized}
          />
        )}
        {graph.hidden.length > 0 && (
          <output className="mb-2 block rounded-lg bg-muted px-3 py-2 text-xs">
            Partial view: {graph.hidden.length} hidden (
            {graph.hidden.map((item) => item.name).join(", ")}). Shown here:{" "}
            {formatMoney(graph.incomeMinor)} income, {formatMoney(graph.expenseMinor)} spending.{" "}
            <button type="button" className="font-medium underline" onClick={reset}>
              Show all
            </button>
          </output>
        )}
        {graph.nodes.length === 0 ? (
          <p className="px-2 text-sm text-muted-foreground">
            {graph.hidden.length > 0
              ? "Everything with activity is hidden."
              : "No income or spending in this period."}
          </p>
        ) : (
          <figure
            style={{ height }}
            className="relative m-0"
            aria-label="Cash flow diagram"
            {...containerProps}
          >
            <ResponsiveContainer
              width="100%"
              height="100%"
              initialDimension={{ width: 600, height }}
              onResize={(next) => setWidth(next)}
            >
              <Sankey
                data={{
                  nodes: graph.nodes.map((node) => ({ name: node.name })),
                  links: graph.links,
                }}
                node={renderNode}
                link={renderLink}
                nodeWidth={10}
                nodePadding={28}
                margin={{ top: 28, right: 2, bottom: 12, left: 2 }}
                sort={false}
              />
            </ResponsiveContainer>
            {tip}
          </figure>
        )}
      </CardContent>
    </Card>
  )
}

const GROUPS = [
  ["income", "Income"],
  ["category", "Spending"],
  ["surplus", "Left over"],
] as const

function FlowChoices({
  choices,
  hidden,
  customized,
  onChange,
  onReset,
}: {
  choices: readonly FlowChoice[]
  hidden: ReadonlySet<string>
  customized: boolean
  onChange: (key: string, shown: boolean) => void
  onReset: () => void
}) {
  return (
    <section aria-label="Choose what the diagram shows" className="mb-3 rounded-lg border p-3">
      <div className="max-h-72 overflow-y-auto overscroll-contain">
        {GROUPS.map(([kind, title]) => {
          const items = choices.filter((item) => item.kind === kind)
          if (items.length === 0) return null
          return (
            <fieldset key={kind} className="mb-2 min-w-0">
              <legend className="text-xs font-semibold text-muted-foreground">{title}</legend>
              <div className="grid grid-cols-1 gap-x-4 sm:grid-cols-2 lg:grid-cols-3">
                {items.map((item) => (
                  <label
                    key={item.key}
                    className="flex min-h-11 min-w-0 items-center gap-2 text-sm"
                  >
                    <input
                      type="checkbox"
                      className="size-4 shrink-0"
                      checked={!hidden.has(item.key)}
                      onChange={(event) => onChange(item.key, event.target.checked)}
                    />
                    <span className="min-w-0 flex-1 truncate">{item.name}</span>
                    <span className="text-muted-foreground tabular-nums">
                      {formatMoneyRounded(item.valueMinor)}
                    </span>
                  </label>
                ))}
              </div>
            </fieldset>
          )
        })}
      </div>
      <Button variant="ghost" size="sm" disabled={!customized} onClick={onReset}>
        Reset
      </Button>
    </section>
  )
}
