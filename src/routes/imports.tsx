import { useSearch } from "@tanstack/react-router"

import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { PageHeader, PageLayout } from "@/components/ui/page-header"
import { ImportPage } from "@/features/imports/import-page"
import { useCanEdit } from "@/features/self-hosted/role"
import { usePrivacy } from "@/lib/money"

export function ImportsPage() {
  usePrivacy()
  const canEdit = useCanEdit()
  const { from } = useSearch({ from: "/imports" })
  if (!canEdit) {
    return (
      <PageLayout>
        <PageHeader title="Imports" />
        <Card>
          <CardHeader>
            <CardTitle>Imports happen on the device that edits</CardTitle>
            <CardDescription>
              This device keeps a read-only copy from your server. Import files on the device that
              edits; they appear here after the next sync.
            </CardDescription>
          </CardHeader>
        </Card>
      </PageLayout>
    )
  }
  return <ImportPage {...(from ? { linkedUrls: from } : {})} />
}
