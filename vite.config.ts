import { execSync } from "node:child_process"
import path from "node:path"
import { fileURLToPath } from "node:url"

import tailwindcss from "@tailwindcss/vite"
import react from "@vitejs/plugin-react"
import { defineConfig } from "vitest/config"

import { assistantHarnessPlugin } from "./server/assistant-harness"

const rootDirectory = path.dirname(fileURLToPath(import.meta.url))

function gitCommit(): string {
  try {
    return execSync("git rev-parse HEAD", {
      cwd: rootDirectory,
      stdio: ["ignore", "pipe", "ignore"],
    })
      .toString()
      .trim()
  } catch {
    return ""
  }
}

const buildSha = process.env.GITHUB_SHA || gitCommit()
const buildId = buildSha || String(Date.now())

/** Lets an open page find out that the site has been rebuilt. */
const versionFile = {
  name: "budgetlens-version",
  apply: "build" as const,
  generateBundle(this: { emitFile: (file: object) => void }) {
    this.emitFile({
      type: "asset",
      fileName: "version.json",
      source: JSON.stringify({ id: buildId }),
    })
  },
}

// The Pages site uses a custom domain at the origin root. VITE_BASE remains an
// override for project-page or other deployments that need a subpath.
export default defineConfig(({ command }) => {
  const buildBase = process.env.VITE_BASE ?? (process.env.GITHUB_ACTIONS ? "/BudgetLens/" : "/")

  return {
    base: command === "build" ? buildBase : "/",
    plugins: [react(), tailwindcss(), assistantHarnessPlugin(), versionFile],
    define: {
      __BUILD_ID__: JSON.stringify(buildId),
      __BUILD_SHA__: JSON.stringify(buildSha),
    },
    // Pinned for `tauri dev` (devUrl). host stays default; TAURI_DEV_HOST
    // only matters for LAN device testing.
    server: {
      port: 5173,
      strictPort: true,
    },
    resolve: {
      alias: {
        "@": path.resolve(rootDirectory, "src"),
      },
    },
    test: {
      include: [
        "src/**/*.{test,spec}.{ts,tsx}",
        "scripts/**/*.test.mjs",
        "server/self-hosted/**/*.test.ts",
      ],
      environment: "jsdom",
      environmentOptions: {
        jsdom: { url: "http://localhost/" },
      },
      globals: true,
      setupFiles: ["./src/test/setup.ts"],
      coverage: {
        provider: "v8",
        reporter: ["text", "html"],
        include: ["src/**/*.{ts,tsx}"],
        exclude: ["src/main.tsx", "src/test/**", "src/components/ui/**"],
      },
    },
  }
})
