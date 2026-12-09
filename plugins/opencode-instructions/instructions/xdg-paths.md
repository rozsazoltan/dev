# Prefer XDG Paths

- Prefer the XDG base directories for user-level configuration, data, cache and state: `$XDG_CONFIG_HOME` (default `~/.config`), `$XDG_DATA_HOME` (default `~/.local/share`), `$XDG_CACHE_HOME` (default `~/.cache`) and `$XDG_STATE_HOME` (default `~/.local/state`).
- Honor each variable when it is set; fall back to the documented default only when it is unset or empty.
- Do not add a tool-specific or platform-specific location beside the XDG one, such as `%APPDATA%`, `%LOCALAPPDATA%` or a project-local config directory.
- Use the XDG location in code, documentation and setup instructions alike, and keep Windows and WSL on the same layout.
