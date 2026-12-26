import { Link } from "@tanstack/react-router"
import { SearchX } from "lucide-react"

import { Button } from "@/components/ui/button"
import { EmptyState } from "@/components/ui/empty-state"
import { PageHeader, PageLayout } from "@/components/ui/page-header"

export function NotFoundPage() {
  return (
    <PageLayout width="narrow">
      <PageHeader title="Page not found" />
      <EmptyState
        icon={SearchX}
        title="Nothing lives at this address"
        action={
          <Button asChild>
            <Link to="/">Go to Overview</Link>
          </Button>
        }
      >
        The link may be old or mistyped.
      </EmptyState>
    </PageLayout>
  )
}
