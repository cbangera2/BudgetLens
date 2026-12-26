import type { ReactNode } from "react"

import { ActionMenu } from "@/components/ui/menu"
import { cn } from "@/lib/cn"

export interface PageHeaderProps {
  title: ReactNode
  titleId?: string
  /** One line of context, such as the period shown. */
  meta?: ReactNode
  primaryAction?: ReactNode
  /** MenuItem elements, collected behind a `⋯` button. */
  secondaryActions?: ReactNode
  /** Controls that stay visible beside the actions. */
  controls?: ReactNode
  /** A toolbar row under the title: period control, tabs. */
  children?: ReactNode
  privateTitle?: boolean
}

/** Every page starts the same way: title left, actions right, on one row. */
export function PageHeader({
  title,
  titleId,
  meta,
  primaryAction,
  secondaryActions,
  controls,
  children,
  privateTitle,
}: PageHeaderProps) {
  return (
    <header className="grid gap-3">
      <div className="flex min-h-10 items-center justify-between gap-2">
        <div className="min-w-0">
          <h1
            id={titleId}
            className="truncate text-2xl font-semibold tracking-tight"
            {...(privateTitle ? { "data-private-name": true } : {})}
          >
            {title}
          </h1>
          {meta ? <p className="text-xs text-muted-foreground">{meta}</p> : null}
        </div>
        <div className="flex shrink-0 items-center gap-1 sm:gap-2">
          {controls}
          {secondaryActions ? (
            <ActionMenu label="Page actions">{secondaryActions}</ActionMenu>
          ) : null}
          {primaryAction}
        </div>
      </div>
      {children}
    </header>
  )
}

/** The page column. `narrow` is for forms and settings. */
export function PageLayout({
  width = "wide",
  className,
  children,
}: {
  width?: "wide" | "narrow"
  className?: string
  children: ReactNode
}) {
  return (
    <div
      className={cn(
        "flex min-w-0 flex-col gap-(--page-gap)",
        width === "narrow" && "mx-auto w-full max-w-3xl",
        className,
      )}
    >
      {children}
    </div>
  )
}
