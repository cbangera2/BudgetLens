import { MoreHorizontal } from "lucide-react"
import { DropdownMenu } from "radix-ui"
import type { ReactNode } from "react"

import { Button } from "@/components/ui/button"
import { cn } from "@/lib/cn"

const ITEM =
  "flex min-h-9 cursor-default items-center gap-2 rounded-md px-2 text-sm outline-none select-none data-[disabled]:pointer-events-none data-[disabled]:opacity-50 data-[highlighted]:bg-accent data-[highlighted]:text-accent-foreground pointer-coarse:min-h-11 [&_svg]:size-4 [&_svg]:text-muted-foreground"

/** The `⋯` menu: secondary actions that should not compete with the content. */
export function ActionMenu({
  label,
  children,
  trigger,
  className,
}: {
  label: string
  children: ReactNode
  trigger?: ReactNode
  className?: string
}) {
  return (
    <DropdownMenu.Root modal={false}>
      <DropdownMenu.Trigger asChild>
        {trigger ?? (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label={label}
            title={label}
            className={cn("shrink-0", className)}
          >
            <MoreHorizontal className="size-4" aria-hidden="true" />
          </Button>
        )}
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          align="end"
          sideOffset={4}
          className="z-50 max-h-(--radix-dropdown-menu-content-available-height) min-w-48 overflow-y-auto rounded-lg border bg-card p-1 text-card-foreground shadow-lg"
        >
          {children}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  )
}

export function MenuItem({
  children,
  onSelect,
  disabled,
  asChild,
}: {
  children: ReactNode
  onSelect?: () => void
  disabled?: boolean
  asChild?: boolean
}) {
  return (
    <DropdownMenu.Item
      className={ITEM}
      {...(onSelect ? { onSelect } : {})}
      {...(disabled === undefined ? {} : { disabled })}
      {...(asChild ? { asChild } : {})}
    >
      {children}
    </DropdownMenu.Item>
  )
}

export function MenuCheckboxItem({
  children,
  checked,
  disabled,
  onCheckedChange,
}: {
  children: ReactNode
  checked: boolean
  disabled?: boolean
  onCheckedChange: (checked: boolean) => void
}) {
  return (
    <DropdownMenu.CheckboxItem
      className={cn(ITEM, "justify-between")}
      checked={checked}
      {...(disabled === undefined ? {} : { disabled })}
      onCheckedChange={onCheckedChange}
      // Stay open so several choices can be made at once.
      onSelect={(event) => event.preventDefault()}
    >
      {children}
      <span aria-hidden="true">{checked ? "✓" : ""}</span>
    </DropdownMenu.CheckboxItem>
  )
}
