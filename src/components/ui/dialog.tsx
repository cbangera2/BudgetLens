import { Dialog as DialogPrimitive } from "radix-ui"
import { useState, type ReactNode } from "react"

import { cn } from "@/lib/cn"

/** Wrap the dialog's own heading so it names the dialog. */
export const DialogTitle = DialogPrimitive.Title
/** Wrap the explanation of a confirmation so it describes the dialog. */
export const DialogDescription = DialogPrimitive.Description

const SIZES = {
  sm: "max-w-md",
  md: "sm:max-w-3xl",
  lg: "sm:max-w-5xl",
} as const

export interface DialogProps {
  onClose: () => void
  children: ReactNode
  /**
   * `sm` is a small centred card at every width. Larger sizes become a
   * full-height sheet on phones.
   */
  size?: keyof typeof SIZES
  /** A confirmation that interrupts; described by its DialogDescription. */
  alert?: boolean
  /** Names the dialog when its content has no heading to wrap. */
  label?: string
  className?: string
}

/**
 * The one modal: focus trap, Escape, outside press, scroll lock and focus
 * return. Render it while open.
 */
export function Dialog({
  onClose,
  children,
  size = "md",
  alert = false,
  label,
  className,
}: DialogProps) {
  // Opened from state rather than a trigger, so remember where focus was.
  const [opener] = useState(() =>
    document.activeElement instanceof HTMLElement ? document.activeElement : null,
  )
  return (
    <DialogPrimitive.Root
      open
      onOpenChange={(open) => {
        if (!open) onClose()
      }}
    >
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-foreground/35 backdrop-blur-[2px]" />
        <DialogPrimitive.Content
          {...(alert ? { role: "alertdialog" } : { "aria-describedby": undefined })}
          onCloseAutoFocus={(event) => {
            event.preventDefault()
            if (opener?.isConnected) opener.focus()
          }}
          className={cn(
            "fixed z-50 overflow-y-auto overscroll-contain border bg-background text-foreground shadow-2xl outline-none",
            size === "sm"
              ? "top-1/2 left-1/2 max-h-[calc(100svh-2rem)] w-[calc(100%-2rem)] -translate-x-1/2 -translate-y-1/2 rounded-xl"
              : "inset-0 w-full pb-[env(safe-area-inset-bottom)] sm:inset-auto sm:top-1/2 sm:left-1/2 sm:max-h-[calc(100svh-2rem)] sm:w-[calc(100%-2rem)] sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-xl",
            SIZES[size],
            className,
          )}
        >
          {label ? (
            <DialogPrimitive.Title className="sr-only">{label}</DialogPrimitive.Title>
          ) : null}
          {children}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  )
}
