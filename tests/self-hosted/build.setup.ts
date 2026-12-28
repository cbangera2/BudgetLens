import { test } from "@playwright/test"

import { buildApp } from "./harness"

// One production build for every self-hosted spec.
test("build the app the server serves", () => {
  test.setTimeout(300_000)
  buildApp()
})
