import { afterEach, describe, expect, it } from "vitest"

import { database } from "@/db/database"
import { FINANCE_TABLES } from "@/db/schema"

import { currentMode, MODE_MARKER_KEY, setModeForTests, stashKey, switchStorageMode } from "./mode"

const RULES = "budgetlens.transaction-rules.v1"
const ONBOARDING = "budgetlens.onboarding.v1"
const DEVICE = "budgetlens.sidebar.v1"

afterEach(() => {
  localStorage.clear()
  document.head.innerHTML = ""
  setModeForTests(null)
})

describe("mode detection", () => {
  it("is browser mode unless the server marks the page", () => {
    expect(currentMode()).toBe("browser")
  })

  it("leaves the browser-mode database exactly as before", () => {
    expect(database.name).toBe("budgetlens")
    expect(database.tables.map((table) => table.name).toSorted()).toEqual(
      [...FINANCE_TABLES].toSorted(),
    )
  })
})

describe("switchStorageMode", () => {
  it("does nothing in browser mode on an origin that never ran server mode", () => {
    localStorage.setItem(RULES, "browser rules")
    expect(switchStorageMode(localStorage, "browser")).toBe(false)
    expect(localStorage.getItem(RULES)).toBe("browser rules")
    expect(localStorage.getItem(MODE_MARKER_KEY)).toBeNull()
  })

  it("sets browser settings aside, and brings them back when server mode is off", () => {
    localStorage.setItem(RULES, "browser rules")
    localStorage.setItem(ONBOARDING, "browser onboarding")
    localStorage.setItem(DEVICE, "device")

    expect(switchStorageMode(localStorage, "server")).toBe(true)
    expect(localStorage.getItem(RULES)).toBeNull()
    expect(localStorage.getItem(ONBOARDING)).toBeNull()
    expect(localStorage.getItem(DEVICE)).toBe("device")
    localStorage.setItem(RULES, "server rules")

    expect(switchStorageMode(localStorage, "browser")).toBe(true)
    expect(localStorage.getItem(RULES)).toBe("browser rules")
    expect(localStorage.getItem(ONBOARDING)).toBe("browser onboarding")

    expect(switchStorageMode(localStorage, "server")).toBe(true)
    expect(localStorage.getItem(RULES)).toBe("server rules")
    expect(localStorage.getItem(ONBOARDING)).toBeNull()
    expect(switchStorageMode(localStorage, "server")).toBe(false)
  })

  it("finishes a swap that was cut short without losing either side", () => {
    localStorage.setItem(RULES, "browser rules")
    switchStorageMode(localStorage, "server")
    localStorage.setItem(RULES, "server rules")

    // Simulate a crash in step 3 of a swap back to browser mode: the stash for
    // server mode is written, the marker says `to:browser`, keys half moved.
    localStorage.setItem(stashKey("server"), JSON.stringify({ [RULES]: "server rules" }))
    localStorage.setItem(MODE_MARKER_KEY, "to:browser")
    localStorage.removeItem(RULES)

    // The next start is in server mode again (the swap never completed).
    switchStorageMode(localStorage, "server")
    expect(localStorage.getItem(RULES)).toBe("server rules")
    switchStorageMode(localStorage, "browser")
    expect(localStorage.getItem(RULES)).toBe("browser rules")
  })

  it("completes an interrupted swap toward the same mode", () => {
    localStorage.setItem(stashKey("server"), JSON.stringify({ [RULES]: "server rules" }))
    localStorage.setItem(MODE_MARKER_KEY, "to:server")
    localStorage.setItem(RULES, "half")
    switchStorageMode(localStorage, "server")
    expect(localStorage.getItem(RULES)).toBe("server rules")
    expect(localStorage.getItem(MODE_MARKER_KEY)).toBe("server")
  })
})
