# Preserve Symlinks

- Never replace a symlink with a regular file. Edit through the link so the link and its target stay one file.
- Check the path before writing: `test -L <path>` or `ls -l <path>`. If it is a link, resolve it with `readlink -f <path>` and edit the target.
- This matters most on WSL, where configuration files such as `opencode.json`, `AGENTS.md`, `settings.json` or a shared `~/.config` entry are commonly symlinked between the Windows and Linux sides. A replaced link leaves a second copy behind, and the two sides drift without any error.
- Save strategies that write a new file and rename it over the original break the link. Write through the resolved target path instead.
- Verify after every edit: `test -L <path>` is still true and `readlink <path>` is unchanged.
- If a link was broken by accident, restore it with `ln -s <target> <path>` and report what happened. Do not break a link deliberately without asking.
