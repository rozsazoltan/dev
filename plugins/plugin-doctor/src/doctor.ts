import { existsSync, readFileSync } from "node:fs"
import { basename, join } from "node:path"

export interface PluginEntry {
  target: string
  origin: "global" | "project"
  options: Record<string, unknown>
}

export interface LoadedPlugin {
  target?: string
  version?: string
  outdated?: boolean
  status?: string
  error?: string
}

const CONFIG_NAMES = ["opencode.json", "opencode.jsonc"]

/** Tool prefixes we know by name; anything else is guessed from the plugin label. */
const KNOWN_PREFIXES: Record<string, string> = {
  "hindsight-memory-auditor": "memory_auditor_",
  "orchestration-core": "orchestration_",
  "plugin-doctor": "doctor_",
}

function stripJsonc(text: string): string {
  return text
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:])\/\/[^\n]*/g, "$1")
    .replace(/,(\s*[}\]])/g, "$1")
}

function readPlugins(file: string): Array<{ target: string; options: Record<string, unknown> }> {
  if (!existsSync(file)) return []
  let parsed: unknown
  try {
    parsed = JSON.parse(stripJsonc(readFileSync(file, "utf8")))
  } catch {
    return []
  }
  const list = (parsed as { plugins?: unknown } | null)?.plugins
  if (!Array.isArray(list)) return []
  const out: Array<{ target: string; options: Record<string, unknown> }> = []
  for (const item of list) {
    if (typeof item === "string") {
      out.push({ target: item, options: {} })
      continue
    }
    if (!item || typeof item !== "object") continue
    const record = item as Record<string, unknown>
    const target = [record.package, record.path, record.target].find((value): value is string => typeof value === "string" && value.trim().length > 0)
    if (!target) continue
    const options = record.options && typeof record.options === "object" ? (record.options as Record<string, unknown>) : {}
    out.push({ target, options })
  }
  return out
}

/**
 * Reads the global and project plugin lists. A project entry replaces a global entry with the same
 * label, because OpenCode merges the project document last.
 */
export function readPluginEntries(projectDir: string, home: string): { entries: PluginEntry[]; files: string[] } {
  const globalDir = process.env.XDG_CONFIG_HOME ? join(process.env.XDG_CONFIG_HOME, "opencode") : join(home, ".config", "opencode")
  const sources: Array<[string, "global" | "project"]> = []
  for (const name of CONFIG_NAMES) sources.push([join(globalDir, name), "global"])
  for (const name of CONFIG_NAMES) {
    sources.push([join(projectDir, name), "project"])
    sources.push([join(projectDir, ".opencode", name), "project"])
  }
  const byLabel = new Map<string, PluginEntry>()
  const files: string[] = []
  for (const [file, origin] of sources) {
    const found = readPlugins(file)
    if (!found.length) continue
    files.push(file)
    for (const plugin of found) {
      const label = labelOf(plugin.target)
      byLabel.delete(label)
      byLabel.set(label, { target: plugin.target, origin, options: plugin.options })
    }
  }
  return { entries: [...byLabel.values()], files }
}

/** Stable human label: the `path:plugins/<x>` segment, else the package name without version. */
export function labelOf(target: string): string {
  const pathPart = target.match(/path:([^::]+)/)?.[1]
  if (pathPart) return basename(pathPart.replace(/\/+$/, ""))
  if (target.startsWith(".") || target.startsWith("/")) return basename(target.replace(/\/+$/, ""))
  return target
    .split("::")[0]
    .split("#")[0]
    .replace(/@[\d.]+$/, "")
    .replace(/^@[^/]+\//, "")
    .replace(/^github:[^/]+\//, "")
}

/** The pinned commit or version inside a plugin target, when it carries one. */
export function pinOf(target: string): string | undefined {
  const sha = target.match(/#([0-9a-f]{7,40})/i)?.[1]
  if (sha) return sha
  return target.match(/@([\d][\w.\-]*)$/)?.[1]
}

function asArray(value: unknown): unknown[] {
  if (Array.isArray(value)) return value
  const data = (value as { data?: unknown } | null)?.data
  return Array.isArray(data) ? data : []
}

export function normalizeLoaded(value: unknown): LoadedPlugin[] {
  const out: LoadedPlugin[] = []
  for (const item of asArray(value)) {
    if (!item || typeof item !== "object") continue
    const record = item as Record<string, unknown>
    const source = (record.source ?? {}) as Record<string, unknown>
    const state = (record.state ?? {}) as Record<string, unknown>
    out.push({
      target: typeof source.target === "string" ? source.target : typeof source.path === "string" ? source.path : undefined,
      version: typeof source.version === "string" ? source.version : undefined,
      outdated: source.outdated === true,
      status: typeof state.status === "string" ? state.status : undefined,
      error: typeof state.error === "string" ? state.error : undefined,
    })
  }
  return out
}

export function normalizeTools(value: unknown): string[] {
  const ids: string[] = []
  for (const item of asArray(value)) {
    if (typeof item === "string") {
      ids.push(item)
      continue
    }
    if (!item || typeof item !== "object") continue
    const record = item as Record<string, unknown>
    const id = [record.id, record.name].find((v): v is string => typeof v === "string")
    if (id) ids.push(id)
  }
  return ids
}

function discover(label: string, tools: string[]): { cell: string; note: string } {
  const known = Object.entries(KNOWN_PREFIXES).find(([key]) => label.includes(key))?.[1]
  if (known) {
    const found = tools.filter((id) => id.startsWith(known))
    return found.length
      ? { cell: "igen", note: `tools: ${found.slice(0, 3).join(", ")}` }
      : { cell: "nem", note: `nincs ${known}* tool` }
  }
  // Unknown plugin: search for its name anywhere in the tool ids and say so honestly.
  const token = label.replace(/^opencode-/, "").replace(/^oc-/, "").split(/[-_.]/)[0]
  if (token.length < 4) return { cell: "n/a", note: "nincs ismert tool-prefix" }
  const found = tools.filter((id) => id.toLowerCase().includes(token.toLowerCase()))
  return found.length
    ? { cell: "igen", note: `tools: ${found.slice(0, 3).join(", ")}` }
    : { cell: "n/a", note: `nincs ${token}* tool (prefix nem ismert)` }
}

function isLoaded(entry: PluginEntry, loaded: LoadedPlugin[]): LoadedPlugin | undefined {
  const label = labelOf(entry.target).toLowerCase()
  const pathPart = entry.target.match(/path:([^:]+)/)?.[1]?.toLowerCase()
  return loaded.find((plugin) => {
    if (!plugin.target) return false
    const target = plugin.target.toLowerCase()
    return target.includes(label) || (pathPart ? target.includes(pathPart) : false)
  })
}

export interface ReportInput {
  projectDir: string
  home: string
  loaded: unknown
  tools: unknown
}

/** One compact Markdown table: pinned version, loaded state, discoverable tools, and the evidence. */
export function renderReport(input: ReportInput): string {
  const { entries, files } = readPluginEntries(input.projectDir, input.home)
  const loaded = normalizeLoaded(input.loaded)
  const tools = normalizeTools(input.tools)
  const rows: string[] = []
  const covered = new Set<LoadedPlugin>()

  for (const entry of entries) {
    const label = labelOf(entry.target)
    const pin = pinOf(entry.target) ?? "—"
    const match = isLoaded(entry, loaded)
    if (match) covered.add(match)
    const loadedCell = match ? (match.status === "failed" ? "hiba" : "igen") : "nem"
    const { cell: discovered, note: discoveryNote } = discover(label, tools)
    const version = match?.version ? `${pin} · betöltve ${match.version}${match.outdated ? " (elavult)" : ""}` : pin
    const evidence: string[] = [`${entry.origin} pin`]
    if (match) evidence.push(match.error ? `plugin.list failed: ${match.error.slice(0, 80)}` : `plugin.list ${match.status ?? "active"}`)
    else evidence.push("nincs plugin.list bejegyzés")
    evidence.push(discoveryNote)
    rows.push(`| ${label} | ${loadedCell} | ${discovered} | ${version} | ${evidence.join("; ")} |`)
  }

  for (const plugin of loaded) {
    if (covered.has(plugin)) continue
    const label = plugin.target ? labelOf(plugin.target) : "(ismeretlen)"
    rows.push(`| ${label} | ${plugin.status === "failed" ? "hiba" : "igen"} | ? nincs tool | ${plugin.version ?? "—"} | csak plugin.list; nincs config pin |`)
  }

  const header = ["| plugin | betöltve | felfedezhető | verzió/pin | bizonyíték |", "| --- | --- | --- | --- | --- |"]
  return [
    "# Plugin doctor",
    `project: ${input.projectDir}`,
    `config: ${files.length ? files.join(", ") : "nincs plugin lista"}`,
    `pinned: ${entries.length}, loaded: ${loaded.length}, tools: ${tools.length}`,
    "",
    ...header,
    ...rows,
  ].join("\n")
}
