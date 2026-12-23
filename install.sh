#!/usr/bin/env bash
set -euo pipefail

usage() {
    cat <<'EOF'
Usage: ./install.sh [--dry-run] [--win-home PATH]

Link this WSL OpenCode setup to the Windows OpenCode configuration.

Run install.ps1 on Windows first so the Windows config directory exists.

Options:
  --dry-run        Preview changes without writing anything.
  --win-home PATH  Windows home as a WSL path (default: DEV_WIN_HOME or %USERPROFILE%).
  -h, --help       Show this help.

Environment:
  OPENCODE_CONFIG_DIR  Override the WSL OpenCode config directory.
  DEV_WIN_HOME         Override the Windows home path.
EOF
}

dry_run=0
win_home_arg=''
while (($#)); do
    case "$1" in
        --dry-run) dry_run=1 ;;
        --win-home)
            if (($# < 2)); then
                echo "Missing value for --win-home" >&2
                exit 2
            fi
            win_home_arg="$2"
            shift
            ;;
        -h|--help) usage; exit 0 ;;
        *) echo "Unknown option: $1" >&2; usage >&2; exit 2 ;;
    esac
    shift
done

root="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)"
target="${OPENCODE_CONFIG_DIR:-$HOME/.config/opencode}"

if [[ -n "$win_home_arg" ]]; then
    win_home="$win_home_arg"
elif [[ -n "${DEV_WIN_HOME:-}" ]]; then
    win_home="$DEV_WIN_HOME"
elif command -v cmd.exe >/dev/null 2>&1 && command -v wslpath >/dev/null 2>&1; then
    raw_home="$(cmd.exe /C 'echo %USERPROFILE%' 2>/dev/null | tr -d '\r' || true)"
    if [[ -z "$raw_home" ]]; then
        echo "Could not read Windows USERPROFILE. Set DEV_WIN_HOME or pass --win-home." >&2
        exit 1
    fi
    win_home="$(wslpath -u "$raw_home")"
else
    echo "WSL interop is unavailable. Set DEV_WIN_HOME or pass --win-home." >&2
    exit 1
fi

if [[ ! -d "$win_home" ]]; then
    echo "Windows home not found: $win_home" >&2
    exit 1
fi

win_config="$win_home/.config/opencode"
win_wsl_config="$win_config/opencode-wsl.jsonc"
if [[ ! -f "$win_wsl_config" ]]; then
    echo "Windows config not found: $win_wsl_config" >&2
    echo "Run install.ps1 on Windows first, or pass the correct --win-home." >&2
    exit 1
fi

stamp="$(date +%Y%m%d-%H%M%S)"
backup_root="$target/.install-backups/$stamp"
added=0
updated=0
unchanged=0
backed_up=0
skipped=0

log_action() {
    if ((dry_run)); then
        printf '[dry-run] %s: %s\n' "$1" "$2"
    else
        printf '%s: %s\n' "$1" "$2"
    fi
}

ensure_backup_dir() {
    if ((!dry_run)); then
        mkdir -p -- "$backup_root"
    fi
}

link_item() {
    local name="$1"
    local source="$2"
    local link="$target/$name"

    if [[ ! -e "$source" && ! -L "$source" ]]; then
        printf 'skip: source not found: %s\n' "$source"
        skipped=$((skipped + 1))
        return
    fi

    if [[ -L "$link" ]]; then
        if [[ "$(readlink -- "$link")" == "$source" ]]; then
            unchanged=$((unchanged + 1))
            return
        fi
    fi

    if [[ -e "$link" || -L "$link" ]]; then
        local backup="$backup_root/$name"
        log_action backup "$backup"
        if ((!dry_run)); then
            ensure_backup_dir
            mkdir -p -- "$(dirname -- "$backup")"
            mv -- "$link" "$backup"
        fi
        backed_up=$((backed_up + 1))
        updated=$((updated + 1))
    else
        added=$((added + 1))
    fi

    log_action link "$link -> $source"
    if ((!dry_run)); then
        mkdir -p -- "$target"
        ln -s -- "$source" "$link"
    fi
}

# The WSL config itself comes from the Windows-specific template.
link_item opencode.jsonc "$win_wsl_config"

# Share common configuration with the Windows config directory when present.
for name in \
    AGENTS.md \
    dcp.jsonc \
    oh-my-opencode-slim.jsonc \
    oh-my-opencode-slim \
    prompts \
    plugins \
    commands \
    agents \
    themes \
    tools \
    modes \
    codegraph-launch.js \
    .secrets
do
    source="$win_config/$name"
    if [[ -e "$source" || -L "$source" ]]; then
        link_item "$name" "$source"
    fi
done

if ((dry_run)); then
    printf 'Would update %s from %s\n' "$target" "$win_config"
else
    mkdir -p -- "$target"
    printf 'Linked %s to %s\n' "$target" "$win_config"
fi
printf 'Summary: %d added, %d updated, %d unchanged, %d backups, %d skipped\n' "$added" "$updated" "$unchanged" "$backed_up" "$skipped"
