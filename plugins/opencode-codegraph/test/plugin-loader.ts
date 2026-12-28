import { registerHooks } from "node:module"

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "@opencode/plugin") {
      return {
        url: "data:text/javascript,export const Plugin = { define: (plugin) => plugin }",
        shortCircuit: true,
      }
    }
    return nextResolve(specifier, context)
  },
})
