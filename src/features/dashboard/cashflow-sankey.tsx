import { useState } from "react"
import { ResponsiveContainer, Sankey } from "recharts"

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import type { Transaction } from "@/domain/models"
import { useCategoryStyles } from "@/features/categories/store"
import type { TransactionViewFilters } from "@/features/transactions/filtering"

import { buildCashFlowGraph, type FlowNode } from "./cashflow-flow"
import { formatMoney, formatMoneyRounded } from "./format"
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
  const graph = buildCashFlowGraph(transactions)
  const { colorFor } = useCategoryStyles()
  const openTransactions = useOpenTransactions()
  const [width, setWidth] = useState(0)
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
  const open = (node: FlowNode) => {
    if (node.filter) openTransactions({ ...scope, ...node.filter })
  }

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
        onClick={() => open(node)}
        onKeyDown={(event) => {
          if (event.key !== "Enter" && event.key !== " ") return
          event.preventDefault()
          open(node)
        }}
      >
        <title>{`${node.name}: ${formatMoney(node.valueMinor)}`}</title>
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
    const hubIndex = graph.nodes.findIndex((node) => node.kind === "hub")
    const node = graph.nodes[link.source === hubIndex ? link.target : link.source]
    if (!node) return <path />
    return (
      <path
        d={`M${sourceX},${sourceY} C${sourceControlX},${sourceY} ${targetControlX},${targetY} ${targetX},${targetY}`}
        fill="none"
        stroke={colorOf(node)}
        strokeWidth={Math.max(1, linkWidth)}
        strokeOpacity={0.3}
        className={node.filter ? "cursor-pointer" : undefined}
        onClick={() => open(node)}
      />
    )
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Cash flow</CardTitle>
        <CardDescription>
          Where income went. Transfers, investments, and excluded transactions are left out. Select
          a name to see its transactions.
        </CardDescription>
      </CardHeader>
      <CardContent className="min-w-0 px-2 sm:px-6">
        {graph.nodes.length === 0 ? (
          <p className="px-2 text-sm text-muted-foreground">
            No income or spending in this period.
          </p>
        ) : (
          <div style={{ height }} role="group" aria-label="Cash flow diagram">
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
          </div>
        )}
      </CardContent>
    </Card>
  )
}
