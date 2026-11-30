import { Plugin } from "@opencode/plugin"
import { homedir } from "node:os"
import { renderReport } from "./doctor.ts"

/**
 * OpenCode V2 plugin: one read-only doctor for our plugin fleet. It answers three questions per
 * plugin — is it pinned in config, did the host load it, and are its tools in the catalog — and it
 * exposes both a `/doctor` command and a `doctor_report` tool that print the same table.
 */
export default Plugin.define({
  id: "rozsazoltan.opencode-plugin-doctor",
  async setup(ctx) {
    const projectDir = ctx.location.project?.canonical || ctx.location.directory

    const report = async (): Promise<string> => {
      const loaded = await ctx.plugin.list().catch(() => undefined)
      const tools = await ctx.tool.list().catch(() => undefined)
      return renderReport({ projectDir, home: homedir(), loaded, tools })
    }

    await ctx.tool.transform((editor) => {
      editor.add({
        name: "doctor_report",
        options: { codemode: false },
        description:
          "Report every configured plugin with its pinned version, loaded state, discoverable tools and the evidence, as a Markdown table.",
        input: { type: "object", properties: {}, additionalProperties: false },
        async execute() {
          return { content: await report() }
        },
      })
    })

    await ctx.command.transform((editor) => {
      editor.add({
        name: "doctor",
        description: "Check our OpenCode plugins: pinned version, loaded state, discoverable tools.",
        async execute(input) {
          await ctx.session.synthetic({
            sessionID: input.sessionID,
            text: await report(),
            description: "Plugin doctor",
            resume: false,
          })
        },
      })
    })
  },
})
