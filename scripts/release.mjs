#!/usr/bin/env node
import { spawnSync } from "node:child_process"
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs"
import { dirname, join, resolve } from "node:path"
import { createInterface } from "node:readline/promises"
import { fileURLToPath } from "node:url"

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..")
const pluginsDir = join(root, "plugins")
const bumps = ["patch", "minor", "major", "current"]
const npm = process.platform === "win32" ? "npm.cmd" : "npm"

const args = process.argv.slice(2)
const dryRun = args.includes("--dry-run")
const bumpFlag = args.indexOf("--bump")
const bumpArg = bumpFlag === -1 ? undefined : args[bumpFlag + 1]

function fail(message) {
  console.error(`release: ${message}`)
  process.exit(1)
}

function run(name, argv, options = {}) {
  const result = spawnSync(name, argv, { cwd: root, encoding: "utf8", ...options })
  if (result.error) fail(`${name} ${argv.join(" ")}: ${result.error.message}`)
  return result
}

function must(name, argv, options = {}) {
  const result = run(name, argv, options)
  if (result.status !== 0) {
    process.stderr.write(result.stderr ?? "")
    fail(`${name} ${argv.join(" ")} failed`)
  }
  return result.stdout?.trim() ?? ""
}

function readJson(path) {
  return JSON.parse(readFileSync(path, "utf8"))
}

function writeJson(path, value) {
  writeFileSync(path, JSON.stringify(value, null, 2) + "\n")
}

function parseVersion(value) {
  const match = /^(\d+)\.(\d+)\.(\d+)$/.exec(value)
  if (!match) fail(`unsupported version: ${value}`)
  return match.slice(1).map(Number)
}

function bumpVersion(current, bump) {
  if (bump === "current") return current
  const [major, minor, patch] = parseVersion(current)
  if (bump === "patch") return `${major}.${minor}.${patch + 1}`
  if (bump === "minor") return `${major}.${minor + 1}.0`
  return `${major + 1}.0.0`
}

async function chooseBump(current) {
  if (bumpArg !== undefined) {
    if (!bumps.includes(bumpArg)) fail(`--bump must be one of: ${bumps.join(", ")}`)
    return bumpArg
  }
  if (!process.stdin.isTTY) fail(`non-interactive run needs --bump <${bumps.join("|")}>`)
  const prompt = createInterface({ input: process.stdin, output: process.stdout })
  const answer = (await prompt.question(`Bump [patch/minor/major/current] (current ${current}): `)).trim().toLowerCase()
  prompt.close()
  if (!bumps.includes(answer)) fail(`answer must be one of: ${bumps.join(", ")}`)
  return answer
}

const packages = readdirSync(pluginsDir, { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => join(pluginsDir, entry.name))
  .filter((dir) => existsSync(join(dir, "package.json")))
  .map((dir) => ({
    dir,
    jsonPath: join(dir, "package.json"),
    lockPath: join(dir, "package-lock.json"),
    pkg: readJson(join(dir, "package.json")),
  }))

if (packages.length === 0) fail("no plugin packages found")

const versions = new Set(packages.map((entry) => entry.pkg.version))
if (versions.size !== 1) {
  fail(`plugin versions differ: ${[...versions].sort().join(", ")}. Align them before releasing.`)
}
const current = [...versions][0]
const bump = await chooseBump(current)
const next = bumpVersion(current, bump)

if (dryRun) {
  console.log(`current ${current} -> ${next} (${bump})`)
  for (const entry of packages) console.log(`would publish ${entry.pkg.name}@${next}`)
  process.exit(0)
}

if (must("git", ["branch", "--show-current"]) !== "master") fail("release from master")
if (must("git", ["status", "--porcelain"]) !== "") fail("working tree is not clean")
must(npm, ["whoami"])
must("gh", ["auth", "status"])

for (const entry of packages) {
  const scripts = entry.pkg.scripts ?? {}
  if (!scripts.test && !scripts.typecheck) continue
  if (!existsSync(join(entry.dir, "node_modules"))) {
    must(npm, [existsSync(entry.lockPath) ? "ci" : "install", "--no-audit", "--no-fund"], {
      cwd: entry.dir,
      stdio: "inherit",
    })
  }
  if (scripts.test) must(npm, ["test"], { cwd: entry.dir, stdio: "inherit" })
  if (scripts.typecheck) must(npm, ["run", "typecheck"], { cwd: entry.dir, stdio: "inherit" })
}

const changedFiles = []
for (const entry of packages) {
  entry.pkg.version = next
  writeJson(entry.jsonPath, entry.pkg)
  changedFiles.push(entry.jsonPath)
  if (existsSync(entry.lockPath)) {
    const lock = readJson(entry.lockPath)
    lock.version = next
    if (lock.packages?.[""]) lock.packages[""].version = next
    writeJson(entry.lockPath, lock)
    changedFiles.push(entry.lockPath)
  }
}

const tag = `v${next}`
if (next !== current) {
  must("git", ["add", ...changedFiles])
  must("git", ["commit", "-m", `chore(release): ${tag}`])
}
if (run("git", ["rev-parse", "-q", "--verify", `refs/tags/${tag}`]).status !== 0) {
  must("git", ["tag", "-a", tag, "-m", tag])
}
must("git", ["push", "origin", "master"])
must("git", ["push", "origin", tag])

for (const entry of packages) {
  const published = run(npm, ["view", `${entry.pkg.name}@${next}`, "version"], { cwd: entry.dir })
  if (published.status === 0) {
    console.log(`skip ${entry.pkg.name}@${next}: already published`)
    continue
  }
  if (!/E404|404 Not Found/.test(published.stderr ?? "")) fail(published.stderr ?? "npm view failed")
  must(npm, ["publish", "--access", "public"], { cwd: entry.dir, stdio: "inherit" })
}

if (run("gh", ["release", "view", tag]).status === 0) {
  console.log(`skip GitHub release ${tag}: already exists`)
} else {
  const rows = packages.map((entry) => `| \`${entry.pkg.name}\` | \`${next}\` |`).join("\n")
  const notes = `Lockstep release for every \`@rozsazoltan\` plugin.\n\n| Package | Version |\n| --- | --- |\n${rows}\n`
  must("gh", ["release", "create", tag, "--title", tag, "--notes", notes])
}

console.log(`released ${tag}`)
