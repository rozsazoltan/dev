import { spawn } from "node:child_process"

export interface CommandResult {
  code: number
  /** Combined tail of stdout and stderr; bounded so a chatty command cannot fill memory. */
  output: string
}

export interface RunOptions {
  cwd: string
  timeoutMs: number
  signal?: AbortSignal
}

const OUTPUT_LIMIT = 8192

/**
 * Runs one command without a shell. It is killed on timeout or abort, because an indexer that
 * outlives the caller would keep writing into an index nobody is waiting for.
 */
export function runCommand(command: string[], options: RunOptions): Promise<CommandResult> {
  const [file, ...args] = command
  if (!file) return Promise.reject(new Error("Empty CodeGraph command"))

  return new Promise((resolve, reject) => {
    // windowsHide: a console window per init would flash on every worktree; no shell means no .cmd shim.
    const child = spawn(file, args, { cwd: options.cwd, stdio: ["ignore", "pipe", "pipe"], env: process.env, windowsHide: true })
    let output = ""
    let timedOut = false
    let settled = false
    const append = (chunk: Buffer) => {
      output = (output + chunk.toString()).slice(-OUTPUT_LIMIT)
    }
    child.stdout?.on("data", append)
    child.stderr?.on("data", append)

    const stop = () => {
      child.kill("SIGKILL")
    }
    const timer = setTimeout(() => {
      timedOut = true
      stop()
    }, options.timeoutMs)
    const onAbort = () => stop()
    options.signal?.addEventListener("abort", onAbort, { once: true })

    const finish = (settle: () => void) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      options.signal?.removeEventListener("abort", onAbort)
      settle()
    }

    child.on("error", (error) => finish(() => reject(error)))
    child.on("close", (code, signal) => {
      finish(() => {
        if (timedOut) return reject(new Error(`CodeGraph command timed out after ${options.timeoutMs} ms`))
        if (options.signal?.aborted) return reject(new Error("CodeGraph command aborted"))
        resolve({ code: code ?? (signal ? 1 : 0), output })
      })
    })
  })
}
