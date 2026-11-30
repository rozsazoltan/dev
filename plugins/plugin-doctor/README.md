# Plugin doctor

One read-only answer to "did it actually load?": a `/doctor` command and a `doctor_report` tool that
print the same Markdown table for every plugin in the global and project configuration.

```md
| plugin | betöltve | felfedezhető | verzió/pin | bizonyíték |
| --- | --- | --- | --- | --- |
| orchestration-core | igen | igen | 697af6a · betöltve 697af6a | global pin; plugin.list active; tools: orchestration_status, orchestration_context |
```

## Columns

- **plugin** — the `path:plugins/<x>` segment, else the package name without scope or version.
- **betöltve** — a `ctx.plugin.list()` entry whose source target matches the label (`igen`), a failed
  entry (`hiba`), or nothing (`nem`).
- **felfedezhető** — are the plugin's tool ids in `ctx.tool.list()`? Known prefixes
  (`memory_auditor_`, `orchestration_`, `doctor_`) answer `igen`/`nem`; unknown plugins answer `n/a`
  unless their name appears in a tool id, because guessing a prefix would be a false signal.
- **verzió/pin** — the commit or version pinned in the config, plus the loaded version and an
  `(elavult)` marker when the host reports the package as outdated.
- **bizonyíték** — where each cell came from: config origin, `plugin.list` state or error, tool ids.

A plugin that is loaded but absent from the config still gets a row (`csak plugin.list; nincs config pin`).

## Where the data comes from

- Global config: `$XDG_CONFIG_HOME/opencode/opencode.{json,jsonc}`, else `~/.config/opencode/…`.
- Project config: `<project>/opencode.{json,jsonc}` and `<project>/.opencode/opencode.{json,jsonc}`.
- JSONC is read leniently (comments and trailing commas), and a project entry replaces a global one
  with the same label.

## Use

```sh
/doctor            # posts the table into the session
```

or call the `doctor_report` tool directly. Both are read-only: no file writes, no network, no config
changes.

## Limits

- `ctx.plugin.list()` reports what the host loaded, not which commit file was on disk, and on some hosts
  it may not include every plugin; a missing entry is reported as `nem`, not proven absent.
- Tool prefixes are a heuristic. A plugin without our naming convention shows `n/a` even when loaded.
- The table does not test plugin behaviour, only presence, pin and tool registration.
