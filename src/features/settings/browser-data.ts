// Everything BudgetLens keeps outside the finance tables: preferences the user
// authored (backed up and restored) and the rest of this device's traces (wiped
// by "Delete everything").

import { ASSISTANT_PRESETS } from "@/features/assistant/provider"
import { assistantDb } from "@/features/assistant/thread-store"
import {
  ONBOARDING_STORAGE_KEY,
  recordOnboardingChoice,
} from "@/features/onboarding/onboarding-storage"
import { sha256HexBytes } from "@/features/receipts/hash"
import { readReceiptSidecar } from "@/features/receipts/sidecar"
import {
  blobToBase64,
  clearReceiptBlobStorage,
  deleteReceiptBlob,
  loadReceiptBlob,
  saveReceiptBlob,
} from "@/features/receipts/storage"
import { syncConfirmedTransfers } from "@/features/transfers/store"
import { clearAssistantKey } from "@/lib/apiKeyStore"
import { deleteStagedDataFiles } from "@/lib/native"
import { notifyPreferencesChanged } from "@/lib/preference"

import { BACKED_UP_SETTING_KEYS } from "./setting-keys"

export { BACKED_UP_SETTING_KEYS }

// Device preferences with no financial content survive a wipe.
const KEPT_ON_WIPE = new Set(["budgetlens-theme"])

export interface BackedUpReceipt {
  hash: string
  type: string
  base64: string
}

export function readUserSettings(storage: Storage = localStorage): Record<string, string> {
  const settings: Record<string, string> = {}
  for (const key of BACKED_UP_SETTING_KEYS) {
    const value = storage.getItem(key)
    if (value !== null) settings[key] = value
  }
  return settings
}

/** Replace the backed-up settings, so ones absent from the backup are removed. */
export function restoreUserSettings(
  settings: Readonly<Record<string, string>>,
  storage: Storage = localStorage,
): void {
  for (const key of BACKED_UP_SETTING_KEYS) {
    const value = settings[key]
    if (value === undefined) storage.removeItem(key)
    else storage.setItem(key, value)
  }
  syncConfirmedTransfers()
  notifyPreferencesChanged()
}

function referencedHashes(): string[] {
  return [
    ...new Set(Object.values(readReceiptSidecar()).flatMap((refs) => refs.map((ref) => ref.hash))),
  ]
}

export async function readReceiptImages(): Promise<BackedUpReceipt[]> {
  const images = await Promise.all(
    referencedHashes().map(async (hash) => {
      const blob = await loadReceiptBlob(hash)
      return blob ? { hash, type: blob.type, base64: await blobToBase64(blob) } : null
    }),
  )
  return images.filter((image) => image !== null)
}

export async function restoreReceiptImages(images: readonly BackedUpReceipt[]): Promise<void> {
  for (const image of images) {
    const bytes = Uint8Array.from(atob(image.base64), (character) => character.charCodeAt(0))
    // Images are content-addressed; skip any whose bytes do not match their name.
    // oxlint-disable-next-line no-await-in-loop -- Sequential writes keep storage pressure low.
    if ((await sha256HexBytes(bytes)) !== image.hash) continue
    // oxlint-disable-next-line no-await-in-loop -- Sequential writes keep storage pressure low.
    await saveReceiptBlob(image.hash, new Blob([bytes], { type: image.type }))
  }
}

/**
 * Remove receipt images, assistant chats, saved API keys, native copies and
 * every BudgetLens setting. The finance tables are cleared separately.
 */
export async function wipeBrowserData(storage: Storage = localStorage): Promise<void> {
  await Promise.allSettled(referencedHashes().map((hash) => deleteReceiptBlob(hash)))
  await Promise.all([
    clearReceiptBlobStorage(),
    assistantDb.messages.clear(),
    assistantDb.threads.clear(),
    ...ASSISTANT_PRESETS.map((preset) => clearAssistantKey(preset.id)),
    deleteStagedDataFiles(),
  ])
  const keys = Array.from({ length: storage.length }, (_, index) => storage.key(index))
  for (const key of keys) {
    if (key && /^budgetlens[.:_-]/.test(key) && !KEPT_ON_WIPE.has(key)) storage.removeItem(key)
  }
  // Tab-scoped secrets, such as the Claude Code pairing token.
  for (const key of Object.keys(window.sessionStorage)) {
    if (/^budgetlens[.:_-]/.test(key)) window.sessionStorage.removeItem(key)
  }
  // Without this the welcome choice is asked again, and "demo" would reseed data.
  if (storage.getItem(ONBOARDING_STORAGE_KEY) === null) recordOnboardingChoice(storage, "empty")
  syncConfirmedTransfers()
  notifyPreferencesChanged()
}
