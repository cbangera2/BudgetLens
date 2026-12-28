#!/usr/bin/env node
// Update the app a self-hosted BudgetLens server serves, without ever touching
// the build it is serving:
//
//   node scripts/self-hosted/update.mjs [--data <dir>] [--no-pull] [--keep 3]
//
// --data defaults to ~/Library/Application Support/BudgetLens-Server.
//
// 1. git pull and pnpm install (skipped with --no-pull);
// 2. type-check, then build into <data>/app/.staging-* (never into dist/);
// 3. move the build to <data>/app/builds/<build id>;
// 4. point <data>/app/current at it with an atomic symlink rename;
// 5. keep the newest builds (old tabs may still load their hashed files).
//
// The server resolves `current` on every request, so it switches builds
// without a restart. Server code changes still need a restart.

import { execFileSync } from "node:child_process"
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  renameSync,
  rmSync,
  statSync,
  symlinkSync,
} from "node:fs"
import { homedir } from "node:os"
import { basename, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { parseArgs } from "node:util"

const REPO = resolve(import.meta.dirname, "../..")

function buildId(dir) {
  const version = JSON.parse(readFileSync(join(dir, "version.json"), "utf8"))
  if (typeof version?.id !== "string" || !/^[\w.-]+$/.test(version.id)) {
    throw new Error(`${dir}: version.json has no usable build id`)
  }
  return version.id
}

/** The build `current` points at, or null. */
export function currentBuild(appDir) {
  const link = join(appDir, "current")
  if (!existsSync(link) || !lstatSync(link).isSymbolicLink()) return null
  return basename(readlinkSync(link))
}

/**
 * Move a finished build into place and switch `current` to it atomically.
 * `staging` must be inside `appDir` so the move is a rename on one disk.
 */
export function installBuild(appDir, staging, keep = 3) {
  const builds = join(appDir, "builds")
  mkdirSync(builds, { recursive: true, mode: 0o700 })
  const id = buildId(staging)
  const target = join(builds, id)
  if (existsSync(target)) rmSync(staging, { recursive: true, force: true })
  else renameSync(staging, target)

  const temporary = join(appDir, `.current-${process.pid}-${Date.now()}`)
  symlinkSync(join("builds", id), temporary)
  // rename(2) replaces the old link in one step: no request sees a gap.
  renameSync(temporary, join(appDir, "current"))

  const kept = new Set([id])
  const others = readdirSync(builds)
    .filter((name) => name !== id)
    .map((name) => ({ name, time: statSync(join(builds, name)).mtimeMs }))
    .toSorted((left, right) => right.time - left.time)
  for (const { name } of others.slice(0, Math.max(0, keep - 1))) kept.add(name)
  for (const { name } of others) {
    if (!kept.has(name)) rmSync(join(builds, name), { recursive: true, force: true })
  }
  return id
}

function run(command, args) {
  execFileSync(command, args, {
    cwd: REPO,
    stdio: "inherit",
    env: { ...process.env, VITE_BASE: "/" },
  })
}

function main() {
  const { values } = parseArgs({
    options: {
      data: { type: "string" },
      "no-pull": { type: "boolean" },
      keep: { type: "string" },
    },
  })
  const data = values.data ?? join(homedir(), "Library", "Application Support", "BudgetLens-Server")
  const appDir = join(resolve(data), "app")
  mkdirSync(appDir, { recursive: true, mode: 0o700 })
  const before = currentBuild(appDir)

  if (!values["no-pull"]) {
    run("git", ["pull", "--ff-only"])
    run("pnpm", ["install", "--frozen-lockfile"])
  }
  const staging = join(appDir, `.staging-${process.pid}-${Date.now()}`)
  try {
    run("pnpm", ["exec", "tsc", "-b"])
    run("pnpm", [
      "exec",
      "vite",
      "build",
      "--outDir",
      staging,
      "--emptyOutDir",
      "--base=/",
      "--logLevel",
      "warn",
    ])
    const id = installBuild(appDir, staging, Number(values.keep ?? "3"))
    console.log(
      before === id
        ? `Already serving build ${id.slice(0, 12)}.`
        : `Now serving build ${id.slice(0, 12)}${before ? ` (was ${before.slice(0, 12)})` : ""}.`,
    )
    console.log(
      "If the server code changed, restart the server " +
        "(launchctl kickstart -k gui/$(id -u)/com.budgetlens.server, or stop and start it).",
    )
  } finally {
    rmSync(staging, { recursive: true, force: true })
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main()
