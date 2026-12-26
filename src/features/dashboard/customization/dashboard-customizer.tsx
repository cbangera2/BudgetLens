import { GripVertical, Plus, X } from "lucide-react"
import { useState, type ReactNode } from "react"

import { Button } from "@/components/ui/button"
import { Dialog, DialogTitle } from "@/components/ui/dialog"

import { DashboardCustomizationPanel } from "./customization-panel"
import { defaultDashboardCustomization } from "./model"
import { SortableDashboard, type DashboardModuleRenderContext } from "./sortable-dashboard"
import { useDashboardCustomization } from "./use-dashboard-customization"

export interface DashboardCustomizerProps {
  renderModule: (context: DashboardModuleRenderContext) => ReactNode
  storage?: Storage | undefined
  className?: string | undefined
  /** Draws the page header, receiving this dashboard's layout buttons. */
  renderHeader?: (actions: ReactNode) => ReactNode
}

/**
 * Integration boundary for the dashboard page. Consumers own module contents;
 * this component owns the local layout, catalog controls, and accessible sorting.
 */
export function DashboardCustomizer({
  renderModule,
  storage,
  className,
  renderHeader,
}: DashboardCustomizerProps) {
  const [customization, setCustomization] = useDashboardCustomization(storage)
  const [editing, setEditing] = useState(false)
  const [catalogOpen, setCatalogOpen] = useState(false)

  const actions = (
    <>
      <Button type="button" variant="outline" onClick={() => setCatalogOpen(true)}>
        <Plus className="size-4" aria-hidden="true" />
        <span className="sr-only md:not-sr-only">Add or hide</span>
      </Button>
      <Button
        type="button"
        variant={editing ? "secondary" : "outline"}
        aria-pressed={editing}
        onClick={() => setEditing((current) => !current)}
      >
        <GripVertical className="size-4" aria-hidden="true" />
        <span className="sr-only md:not-sr-only">Rearrange</span>
      </Button>
    </>
  )

  return (
    <div className="grid grid-cols-1 gap-(--page-gap)">
      {renderHeader?.(actions)}
      {!renderHeader && <div className="flex justify-end gap-2">{actions}</div>}
      {editing && (
        <div className="sticky top-16 z-30 flex flex-wrap items-center gap-2 rounded-xl border bg-card px-3 py-2 shadow-sm">
          <output className="mr-auto text-sm font-medium">Rearranging dashboard</output>
          <Button type="button" variant="ghost" size="sm" onClick={() => setCatalogOpen(true)}>
            Add modules
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => setCustomization(defaultDashboardCustomization)}
          >
            Reset
          </Button>
          <Button type="button" size="sm" onClick={() => setEditing(false)}>
            Done
          </Button>
        </div>
      )}

      {catalogOpen && (
        <Dialog size="lg" onClose={() => setCatalogOpen(false)}>
          <div className="mb-4 flex items-start justify-between gap-4">
            <div>
              <DialogTitle asChild>
                <h2 className="text-xl font-semibold">Dashboard modules</h2>
              </DialogTitle>
              <p className="mt-1 text-sm text-muted-foreground">
                Choose what belongs on your overview.
              </p>
            </div>
            <Button
              type="button"
              size="icon"
              variant="ghost"
              aria-label="Close dashboard modules"
              onClick={() => setCatalogOpen(false)}
            >
              <X className="size-4" />
            </Button>
          </div>
          <DashboardCustomizationPanel
            customization={customization}
            onCustomizationChange={setCustomization}
            showHeading={false}
          />
        </Dialog>
      )}

      <SortableDashboard
        customization={customization}
        onCustomizationChange={setCustomization}
        renderModule={renderModule}
        editing={editing}
        className={className}
      />
    </div>
  )
}
