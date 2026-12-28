// The built app the server serves. Builds live in `<app>/builds/<id>` and
// `<app>/current` is a symlink switched atomically by the update script, so a
// request never sees a half-written build. Older builds stay reachable for the
// hashed assets an already-open tab may still load.

import { existsSync, readdirSync, readFileSync, realpathSync, statSync } from "node:fs"
import { join, normalize, sep } from "node:path"

export interface Build {
  root: string
  id: string
  /** `index.html` with the server-mode marker. */
  shell: string
  /** Every file of the build, relative and with forward slashes. */
  files: string[]
}

const MARKER = '<meta name="budgetlens-server" content="1" />'

function listFiles(root: string, prefix = ""): string[] {
  const files: string[] = []
  for (const entry of readdirSync(join(root, prefix), { withFileTypes: true })) {
    const relative = prefix ? `${prefix}/${entry.name}` : entry.name
    if (entry.isDirectory()) files.push(...listFiles(root, relative))
    else if (entry.isFile()) files.push(relative)
  }
  return files
}

function loadBuild(root: string): Build {
  const version: unknown = JSON.parse(readFileSync(join(root, "version.json"), "utf8"))
  const id =
    typeof version === "object" && version !== null && "id" in version ? String(version.id) : ""
  if (!id) throw new Error(`${root}: version.json has no build id`)
  const html = readFileSync(join(root, "index.html"), "utf8")
  if (!html.includes("<head>")) throw new Error(`${root}: index.html has no <head>`)
  return {
    root,
    id,
    shell: html.replace("<head>", `<head>\n    ${MARKER}`),
    files: listFiles(root),
  }
}

export class AppFiles {
  private readonly cache = new Map<string, Build>()
  private readonly appDir: string
  private readonly fixed: boolean

  /** `fixed`: serve `appDir` itself as the only build (tests, one-off runs). */
  constructor(appDir: string, fixed = false) {
    this.appDir = appDir
    this.fixed = fixed
  }

  private build(root: string): Build {
    const known = this.cache.get(root)
    if (known) return known
    const build = loadBuild(root)
    this.cache.set(root, build)
    return build
  }

  current(): Build {
    const root = realpathSync(this.fixed ? this.appDir : join(this.appDir, "current"))
    return this.build(root)
  }

  /** Previous builds, newest first, for hashed assets an old tab asks for. */
  private previous(current: string): string[] {
    if (this.fixed) return []
    const builds = join(this.appDir, "builds")
    if (!existsSync(builds)) return []
    return readdirSync(builds)
      .map((name) => join(builds, name))
      .filter((path) => path !== current && statSync(path).isDirectory())
      .toSorted((left, right) => statSync(right).mtimeMs - statSync(left).mtimeMs)
  }

  /** The file for a URL path, or null. Never leaves the build directories. */
  resolve(urlPath: string): string | null {
    let decoded: string
    try {
      decoded = decodeURIComponent(urlPath)
    } catch {
      return null
    }
    if (decoded.includes("\0")) return null
    const relative = normalize(decoded).replace(/^[/\\]+/, "")
    if (relative === "" || relative.startsWith("..") || relative.includes(`${sep}..`)) return null
    const current = this.current().root
    const roots = relative.startsWith(`assets${sep}`)
      ? [current, ...this.previous(current)]
      : [current]
    for (const root of roots) {
      const path = join(root, relative)
      if (!path.startsWith(root + sep)) continue
      try {
        if (statSync(path).isFile()) return path
      } catch {
        // Not in this build.
      }
    }
    return null
  }
}
