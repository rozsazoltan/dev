# Browser Automation

- Use the `browse` MCP (`browse_*` tools) for the user's real browser: authenticated sites, existing logins, cookies, extensions, and interactive handoff. `browse` is not the `browser` MCP; `browser_*` tools are denied.
- Use Playwright for automated, reproducible checks in a fresh browser: local dev pages, headless navigation, snapshots, screenshots, viewport and scroll changes, animations, console and network errors, WebKit, traces, and video.
- Prefer `playwright-cli` for scripted checks. Use Playwright MCP for interactive checks or when the CLI is unavailable. If neither supports the check, report what is missing. Leave installation and MCP configuration to the user.
- Default to headless Chromium. Require `--isolated --headless` for Playwright MCP. Never reuse the `browse` profile, extension, cookies, or user data directory.
- Give each CLI task a unique session name. Use `-s=<name>` on every command and finish with `playwright-cli -s=<name> close`. Never use `close-all` or `kill-all` for routine cleanup.
- Close only resources you opened: `browse` tabs, dedicated Playwright MCP browsers (`browser_close`), and local dev servers.
- Never read, print, or commit secrets, tokens, or credentials.
