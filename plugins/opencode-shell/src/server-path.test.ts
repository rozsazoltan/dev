import { describe, expect, it } from "vitest"
import { prepareServerPath, prependToolDirs } from "./server-path"

const shimPath = "C:\\Windows;C:\\Users\\dev\\AppData\\Local\\Microsoft\\WindowsApps;D:\\program\\mise\\shims;C:\\Tail"
const git = "D:\\program\\mise\\data\\installs\\git\\latest\\cmd\\git.exe"
const rtk = "D:\\program\\mise\\data\\installs\\rtk\\latest\\rtk.exe"
const node = "D:\\program\\mise\\data\\installs\\node\\26.14.0\\node.exe"

function resolver(paths: Record<string, string | undefined>) {
  return async (tool: string) => paths[tool]
}

describe("prependToolDirs", () => {
  it("puts resolved tool directories before the inherited PATH", () => {
    expect(prependToolDirs(shimPath, [git, rtk, node])).toBe(
      "D:\\program\\mise\\data\\installs\\git\\latest\\cmd;D:\\program\\mise\\data\\installs\\rtk\\latest;D:\\program\\mise\\data\\installs\\node\\26.14.0;C:\\Windows;C:\\Users\\dev\\AppData\\Local\\Microsoft\\WindowsApps;D:\\program\\mise\\shims;C:\\Tail",
    )
  })

  it("drops case-insensitive duplicates and empty entries", () => {
    expect(prependToolDirs("C:\\Windows;;c:\\windows;D:\\program\\mise\\shims", ["C:\\Windows\\System32\\git.exe"])).toBe(
      "C:\\Windows\\System32;C:\\Windows;D:\\program\\mise\\shims",
    )
  })
})

describe("prepareServerPath", () => {
  it("prepends the real tools and keeps the shims for everything else", async () => {
    const env = { Path: shimPath }
    expect(await prepareServerPath(env, "win32", resolver({ git, rtk, node }))).toBe(true)
    expect(env.Path.startsWith("D:\\program\\mise\\data\\installs\\git\\latest\\cmd;D:\\program\\mise\\data\\installs\\rtk\\latest;D:\\program\\mise\\data\\installs\\node\\26.14.0;")).toBe(true)
    expect(env.Path).toContain("D:\\program\\mise\\shims")
  })

  it("leaves a PATH without shims untouched", async () => {
    const env = { Path: "C:\\Windows;C:\\Tools" }
    expect(await prepareServerPath(env, "win32", resolver({ git, rtk }))).toBe(false)
    expect(env.Path).toBe("C:\\Windows;C:\\Tools")
  })

  it("ignores a resolver that returns nothing, a relative path or another shim", async () => {
    const env = { Path: shimPath }
    expect(await prepareServerPath(env, "win32", resolver({ git: "git", rtk: "D:\\program\\mise\\shims\\rtk.exe" }))).toBe(false)
    expect(env.Path).toBe(shimPath)
  })

  it("does nothing outside Windows", async () => {
    const env = { Path: "/usr/bin:/home/dev/.local/share/mise/shims" }
    expect(await prepareServerPath(env, "linux", resolver({ git: "/usr/bin/git", rtk: "/home/dev/.local/bin/rtk" }))).toBe(false)
    expect(env.Path).toBe("/usr/bin:/home/dev/.local/share/mise/shims")
  })
})
