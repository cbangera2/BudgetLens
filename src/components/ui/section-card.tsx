import type { ReactNode } from "react"

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"

/** A titled card, the frame every dashboard section shares. */
export function SectionCard({
  title,
  description,
  empty,
  children,
}: {
  title: ReactNode
  description?: ReactNode
  /** Shown instead of the content when there is nothing to draw. */
  empty?: ReactNode
  children?: ReactNode
}) {
  return (
    <Card className="h-full min-w-0">
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        {description ? <CardDescription>{description}</CardDescription> : null}
      </CardHeader>
      <CardContent>
        {empty ? <p className="text-sm text-muted-foreground">{empty}</p> : children}
      </CardContent>
    </Card>
  )
}
