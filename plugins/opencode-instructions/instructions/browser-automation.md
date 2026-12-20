# Browser Automation

- Use the `browse` MCP (`browse_*` tools) for the user's real browser: authenticated sites, existing logins, cookies, extensions, and interactive handoff. `browse` is not the `browser` MCP; `browser_*` tools are denied.
- Use Playwright for automated, reproducible checks in a fresh browser: local dev pages, headless navigation, snapshots, screenshots, viewport and scroll changes, animations, console and network errors, WebKit, traces, and video.
- Prefer the Playwright CLI (`playwright-cli`) for scripted checks. Load the Playwright skill when installed; otherwise read `playwright-cli --help`. Use the Playwright MCP (`playwright_*` tools) only when an interactive MCP loop is needed.
- Choose `browse` when the task depends on the user's browser state or a site blocks plain HTTP and automation. Choose Playwright when a clean, isolated browser is acceptable and the result must be repeatable.
- Keep the tools isolated: never point Playwright at the `browse` profile, extension, cookies, or `--user-data-dir`. Run Playwright MCP with `--isolated --headless`; use headless Chromium by default and install only Playwright's own browsers.
- Close agent-owned `browse` tabs and groups when the task ends. Stop Playwright sessions with `playwright-cli close-all` and `playwright-cli kill-all`, and stop any local dev server you started.
- Never read, print, or commit secrets, tokens, or credentials.
