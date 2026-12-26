import { readPreference, usePreference, writePreference } from "@/lib/preference"

export const PRIVACY_KEY = "budgetlens.privacy.v1"

export function isPrivacyOn(): boolean {
  return readPreference(PRIVACY_KEY) === "on"
}

/** Every displayed money value passes through here so privacy mode can hide it. */
export function maskMoney(formatted: string): string {
  return isPrivacyOn() ? "$•••" : formatted
}

/** Re-renders the caller when privacy mode is switched. */
export function usePrivacy() {
  const hidden = usePreference(PRIVACY_KEY) === "on"
  return { hidden, toggle: () => writePreference(PRIVACY_KEY, hidden ? null : "on") }
}
