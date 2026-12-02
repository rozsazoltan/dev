import assert from "node:assert/strict"
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test } from "node:test"
import { resolveLauncher } from "../src/launcher.ts"

const execPath = "/usr/bin/node"
const defaultCommand = ["npx", "-y", "@colbymchenry/codegraph"]

test("a command that is not a package runner is returned unchanged", () => {
  const command = ["/usr/local/bin/codegraph"]
  assert.deepEqual(resolveLauncher(command, { execPath, resolve: () => "/nope" }), command)
})

test("a runner naming another package is returned unchanged", () => {
  const command = ["npx", "-y", "@someone/other"]
  assert.deepEqual(resolveLauncher(command, { execPath, resolve: () => "/nope" }), command)
})

test("the bundled CLI replaces an npx prefix", () => {
  assert.deepEqual(
    resolveLauncher(defaultCommand, {
      execPath,
      resolve: (specifier) => {
        assert.equal(specifier, "@colbymchenry/codegraph/npm-shim.js")
        return "/repo/node_modules/@colbymchenry/codegraph/npm-shim.js"
      },
    }),
    [execPath, "/repo/node_modules/@colbymchenry/codegraph/npm-shim.js"],
  )
})

test("a restricted exports map falls back to the bin field", () => {
  const root = mkdtempSync(join(tmpdir(), "codegraph-launcher-"))
  mkdirSync(join(root, "dist"), { recursive: true })
  writeFileSync(join(root, "package.json"), JSON.stringify({ name: "@colbymchenry/codegraph", bin: { codegraph: "dist/cli.js" } }))
  const result = resolveLauncher(["npm", "exec", "--", "@colbymchenry/codegraph"], {
    execPath,
    resolve: (specifier) => {
      if (specifier.endsWith("package.json")) return join(root, "package.json")
      throw new Error("ERR_PACKAGE_PATH_NOT_EXPORTED")
    },
  })
  assert.deepEqual(result, [execPath, join(root, "dist/cli.js")])
})

test("an unresolvable CLI leaves the configured command in place", () => {
  assert.deepEqual(
    resolveLauncher(defaultCommand, {
      execPath,
      resolve: () => {
        throw new Error("MODULE_NOT_FOUND")
      },
    }),
    defaultCommand,
  )
})
