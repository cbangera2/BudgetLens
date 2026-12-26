import { useCallback, useEffect, useState } from "react"

import { setConfirmedTransfers } from "@/domain/spending"

export const TRANSFER_FLAGS_STORAGE_KEY = "budgetlens.transfers.v1"

export type TransferFlag = "confirmed" | "dismissed"
export type TransferFlags = Record<string, TransferFlag>

function isFlags(value: unknown): value is TransferFlags {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false
  for (const flag of Object.values(value)) {
    if (flag !== "confirmed" && flag !== "dismissed") return false
  }
  return true
}

export function readTransferFlags(storage: Pick<Storage, "getItem"> = localStorage): TransferFlags {
  try {
    const raw = storage.getItem(TRANSFER_FLAGS_STORAGE_KEY)
    if (!raw) return {}
    const parsed: unknown = JSON.parse(raw)
    if (isFlags(parsed)) return { ...parsed }
    if (typeof parsed === "object" && parsed !== null && "confirmed" in parsed) {
      const legacy: unknown = parsed.confirmed
      if (Array.isArray(legacy)) {
        const next: TransferFlags = {}
        for (const id of legacy) {
          if (typeof id === "string" && id) next[id] = "confirmed"
        }
        return next
      }
    }
    return {}
  } catch {
    return {}
  }
}

export function writeTransferFlags(
  flags: TransferFlags,
  storage: Pick<Storage, "setItem" | "removeItem"> = localStorage,
): void {
  setConfirmedTransfers(confirmedTransferIds(flags))
  try {
    if (Object.keys(flags).length === 0) storage.removeItem(TRANSFER_FLAGS_STORAGE_KEY)
    else storage.setItem(TRANSFER_FLAGS_STORAGE_KEY, JSON.stringify(flags))
  } catch {
    // Local storage may be unavailable (private mode, quota); flags stay in memory.
  }
}

export function confirmedTransferIds(flags: TransferFlags): Set<string> {
  return new Set(
    Object.entries(flags)
      .filter(([, flag]) => flag === "confirmed")
      .map(([id]) => id),
  )
}

export function dismissedTransferIds(flags: TransferFlags): Set<string> {
  return new Set(
    Object.entries(flags)
      .filter(([, flag]) => flag === "dismissed")
      .map(([id]) => id),
  )
}

export function isConfirmedTransfer(id: string, flags: TransferFlags): boolean {
  return flags[id] === "confirmed"
}

export interface TransferPairRef {
  expenseId: string
  incomeId: string
}

export interface TransferFlagActions {
  flags: TransferFlags
  confirmedIds: Set<string>
  dismissedIds: Set<string>
  confirmPair: (expenseId: string, incomeId: string) => void
  dismissPair: (expenseId: string, incomeId: string) => void
  dismissPairs: (pairs: readonly TransferPairRef[]) => void
  restoreTransferFlags: (snapshot: TransferFlags, ids: readonly string[]) => void
  clearFlag: (id: string) => void
}

/** Re-read persisted flags into the spending calculations (load, restore, wipe). */
export function syncConfirmedTransfers(): void {
  setConfirmedTransfers(confirmedTransferIds(readTransferFlags()))
}

syncConfirmedTransfers()

export function useTransferFlags(): TransferFlagActions {
  const [flags, setFlags] = useState<TransferFlags>(() => readTransferFlags())

  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key !== TRANSFER_FLAGS_STORAGE_KEY) return
      syncConfirmedTransfers()
      setFlags(readTransferFlags())
    }
    window.addEventListener("storage", onStorage)
    return () => window.removeEventListener("storage", onStorage)
  }, [])

  const update = useCallback((mutate: (next: TransferFlags) => void) => {
    // Re-read persisted flags at action time so flags set in another tab (or a
    // not-yet-processed storage event) are merged instead of overwritten.
    setFlags((previous) => {
      const next: TransferFlags = { ...readTransferFlags(), ...previous }
      mutate(next)
      writeTransferFlags(next)
      return next
    })
  }, [])

  const confirmPair = useCallback(
    (expenseId: string, incomeId: string) => {
      update((next) => {
        next[expenseId] = "confirmed"
        next[incomeId] = "confirmed"
      })
    },
    [update],
  )

  const dismissPair = useCallback(
    (expenseId: string, incomeId: string) => {
      update((next) => {
        next[expenseId] = "dismissed"
        next[incomeId] = "dismissed"
      })
    },
    [update],
  )

  const dismissPairs = useCallback(
    (pairs: readonly TransferPairRef[]) => {
      if (pairs.length === 0) return
      update((next) => {
        for (const pair of pairs) {
          next[pair.expenseId] = "dismissed"
          next[pair.incomeId] = "dismissed"
        }
      })
    },
    [update],
  )

  /**
   * Restore flags previously captured in `snapshot` for exactly `ids`,
   * deleting ids that were unflagged. Powers session undo for bulk dismiss:
   * same storage key as single dismiss, scoped to the dismissed batch so a
   * stale Undo can never clobber unrelated flags.
   */
  const restoreTransferFlags = useCallback(
    (snapshot: TransferFlags, ids: readonly string[]) => {
      if (ids.length === 0) return
      update((next) => {
        for (const id of ids) {
          const prior = snapshot[id]
          if (prior === undefined) delete next[id]
          else next[id] = prior
        }
      })
    },
    [update],
  )

  const clearFlag = useCallback(
    (id: string) => {
      update((next) => {
        delete next[id]
      })
    },
    [update],
  )

  return {
    flags,
    confirmedIds: confirmedTransferIds(flags),
    dismissedIds: dismissedTransferIds(flags),
    confirmPair,
    dismissPair,
    dismissPairs,
    restoreTransferFlags,
    clearFlag,
  }
}
