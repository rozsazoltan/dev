import { createHash } from "node:crypto"
import { accessSync, constants, realpathSync, statSync } from "node:fs"
import { homedir } from "node:os"
import { delimiter, dirname, isAbsolute, join } from "node:path"

const windows = process.platform === "win32"
const pkg = "@colbymchenry/codegraph"

function executable(path: string): boolean {
  try {
    accessSync(path, constants.X_OK)
    return statSync(path).isFile()
  } catch {
    return false
  }
}

// Mirror CodeGraph's native launcher without invoking npm-shim.js, which can download a missing bundle.
function bundle(modules: string): string[] {
  const root = join(modules, `${pkg}-${process.platform}-${process.arch}`)
  const node = join(root, windows ? "node.exe" : "node")
  const entry = join(root, "lib", "dist", "bin", "codegraph.js")
  if (!executable(node) || !statSync(entry, { throwIfNoEntry: false })?.isFile()) return []
  return [node, "--liftoff-only", "--disable-warning=ExperimentalWarning", "--max-semi-space-size=16", entry]
}

export function findCodegraph(env: NodeJS.ProcessEnv = process.env): string[] {
  for (const dir of (env.PATH ?? "").split(delimiter)) {
    if (!isAbsolute(dir)) continue
    const cli = join(dir, windows ? "codegraph.exe" : "codegraph")
    if (windows) {
      if (executable(cli)) return [cli]
      if (!executable(join(dir, "codegraph.cmd"))) continue
      const command = bundle(join(dir, "node_modules"))
      if (command.length) return command
    } else if (executable(cli)) {
      const target = realpathSync(cli)
      if (!target.endsWith(`/${pkg}/npm-shim.js`)) return [cli]
      const command = bundle(dirname(dirname(dirname(target))))
      if (command.length) return command
    }
  }

  // npm exec keys the cache by the SHA-512 prefix of the requested package spec.
  const cache = env.npm_config_cache || env.NPM_CONFIG_CACHE ||
    (windows ? env.LOCALAPPDATA && join(env.LOCALAPPDATA, "npm-cache") : join(homedir(), ".npm"))
  if (!cache || !isAbsolute(cache)) return []
  const key = createHash("sha512").update(pkg).digest("hex").slice(0, 16)
  return bundle(join(cache, "_npx", key, "node_modules"))
}
