// @vitest-environment node
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { afterEach, beforeEach, describe, expect, it } from "vitest"

import { currentBuild, installBuild } from "./update.mjs"

let appDir

function staged(id) {
  const dir = join(appDir, `.staging-${id}`)
  mkdirSync(join(dir, "assets"), { recursive: true })
  writeFileSync(join(dir, "version.json"), JSON.stringify({ id }))
  writeFileSync(join(dir, "index.html"), "<html><head></head></html>")
  return dir
}

beforeEach(() => {
  appDir = mkdtempSync(join(tmpdir(), "budgetlens-update-"))
})

afterEach(() => {
  rmSync(appDir, { recursive: true, force: true })
})

describe("installBuild", () => {
  it("switches current to each new build and keeps the newest ones", () => {
    expect(currentBuild(appDir)).toBeNull()
    for (const id of ["one", "two", "three", "four"]) {
      installBuild(appDir, staged(id), 3)
      expect(currentBuild(appDir)).toBe(id)
    }
    expect(readdirSync(join(appDir, "builds")).toSorted()).toEqual(["four", "three", "two"])
    // No staging folders or temporary links are left behind.
    expect(readdirSync(appDir).toSorted()).toEqual(["builds", "current"])
  })

  it("installs the same build twice without breaking the live one", () => {
    installBuild(appDir, staged("same"))
    installBuild(appDir, staged("same"))
    expect(currentBuild(appDir)).toBe("same")
    expect(readdirSync(appDir).toSorted()).toEqual(["builds", "current"])
  })
})
