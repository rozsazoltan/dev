import assert from "node:assert/strict"
import { afterEach, beforeEach, describe, it } from "node:test"
import {
  blockReason,
  guardDisabled,
  SYSTEM_PROMPT_RULE,
} from "../vendor/cli-guard.ts"
import { findGuardedClient, setupGuard } from "../guard.ts"

const ALLOW_ENV = "MARIADB_PLUGIN_ALLOW_CLI"
let previousAllow

beforeEach(() => {
  previousAllow = process.env[ALLOW_ENV]
  delete process.env[ALLOW_ENV]
})

afterEach(() => {
  if (previousAllow === undefined) delete process.env[ALLOW_ENV]
  else process.env[ALLOW_ENV] = previousAllow
})

function pluginContext() {
  let permissionHook
  let contextHook
  const registrations = []
  const ctx = {
    permission: {
      async hook(name, callback) {
        registrations.push(`permission:${name}`)
        permissionHook = callback
      },
    },
    session: {
      async hook(name, callback) {
        registrations.push(`session:${name}`)
        contextHook = callback
      },
    },
  }
  return {
    ctx,
    registrations,
    permissionHook: () => permissionHook,
    contextHook: () => contextHook,
  }
}

describe("MariaDB CLI Guard", () => {
  it("blocks covered SQL client commands", () => {
    assert.equal(findGuardedClient("mariadb -e 'select 1'")?.client, "mariadb")
    assert.equal(findGuardedClient("mysql -e 'select 1'")?.client, "mysql")
  })

  it("recognizes the package shell command as MariaDB Shell", () => {
    assert.equal(
      findGuardedClient("  opencode-mariadb shell --sql -e 'select 1'")?.client,
      "mariadb-shell",
    )
  })

  it("recognizes the package Node CLI path", () => {
    assert.equal(
      findGuardedClient('  node "/workspace/opencode-mariadb/cli.mjs" shell --sql -e "select 1"')?.client,
      "mariadb-shell",
    )
  })

  it("recognizes the documented package-directory environment variable", () => {
    assert.equal(
      findGuardedClient('node "$OPENCODE_MARIADB_DIR/cli.mjs" shell --sql -e "select 1"')?.client,
      "mariadb-shell",
    )
    assert.equal(
      findGuardedClient('node "$env:OPENCODE_MARIADB_DIR/cli.mjs" shell --sql -e "select 1"')?.client,
      "mariadb-shell",
    )
  })

  it("recognizes a relative CLI path only from the package directory", () => {
    assert.equal(
      findGuardedClient("  node ./cli.mjs shell", "/workspace/plugins/opencode-mariadb")?.client,
      "mariadb-shell",
    )
    assert.equal(findGuardedClient("node ./cli.mjs shell", "/workspace"), null)
  })

  it("does not block uncovered shell APIs or quoted examples", () => {
    assert.equal(findGuardedClient("opencode-mariadb shell -- mcp setup"), null)
    assert.equal(
      findGuardedClient(`echo 'opencode-mariadb shell --sql -e "select 1"'`),
      null,
    )
  })

  it("denies guarded shell permissions and preserves unrelated allows", async () => {
    const plugin = pluginContext()
    await setupGuard(plugin.ctx)
    assert.deepEqual(plugin.registrations, ["permission:evaluate", "session:context"])
    const evaluate = plugin.permissionHook()
    const guarded = {
      action: "shell",
      resources: ["mariadb -e 'select 1'"],
      effect: "allow",
    }
    evaluate(guarded)
    assert.equal(guarded.effect, "deny")
    assert.equal(
      guarded.message,
      blockReason({
        client: "mariadb",
        use: "run the SQL with db.connect and db.execute_sql, or db.execute_sql_script (it takes a file_path for a .sql file), instead",
      }),
    )

    const metadataCommand = {
      action: "shell",
      resources: ["echo ok"],
      metadata: {
        command: 'node "/workspace/opencode-mariadb/cli.mjs" shell',
      },
      effect: "allow",
    }
    evaluate(metadataCommand)
    assert.equal(metadataCommand.effect, "deny")
    assert.equal(
      metadataCommand.message,
      blockReason(findGuardedClient(metadataCommand.metadata.command)),
    )
    assert.equal(metadataCommand.metadata.command, 'node "/workspace/opencode-mariadb/cli.mjs" shell')

    const unrelated = { action: "shell", resources: ["git status"], effect: "allow" }
    evaluate(unrelated)
    assert.equal(unrelated.effect, "allow")
  })

  it("adds the upstream system prompt through the V2 context hook", async () => {
    const plugin = pluginContext()
    await setupGuard(plugin.ctx)
    const event = { system: [] }
    await plugin.contextHook()(event)
    assert.deepEqual(event.system, [{ type: "text", text: SYSTEM_PROMPT_RULE }])
  })

  it("registers no hooks when the documented bypass is set", async () => {
    process.env[ALLOW_ENV] = "1"
    const plugin = pluginContext()
    await setupGuard(plugin.ctx)
    assert.equal(guardDisabled(), true)
    assert.deepEqual(plugin.registrations, [])
  })
})
