import { Plugin } from "@opencode/plugin"
import { setupGuard } from "./guard.ts"

export { findGuardedClient, setupGuard } from "./guard.ts"

export default Plugin.define({
  id: "opencode-mariadb",
  setup: setupGuard,
})
