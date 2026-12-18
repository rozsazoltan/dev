const helpText = {
  gwtc: `gwtc - open a worktree in the current VS Code window

Usage:
  gwtc [switch options] [branch]

Runs:
  git-wt switch --no-cd <args> -x code -- --reuse-window .

With no branch, Worktrunk opens its interactive worktree picker.
The shell stays in its current directory; VS Code opens the selected worktree.
On Windows, code.cmd is used.

Options passed to git-wt switch include -c/--create and -b/--base.
  -h, --help    show this help`,
  gwtn: `gwtn - open a worktree in a new VS Code window

Usage:
  gwtn [switch options] [branch]

Runs:
  git-wt switch --no-cd <args> -x code -- --new-window .

With no branch, Worktrunk opens its interactive worktree picker.
The shell stays in its current directory; VS Code opens the selected worktree.
On Windows, code.cmd is used.

Options passed to git-wt switch include -c/--create and -b/--base.
  -h, --help    show this help`,
  gwtp: `gwtp - promote a worktree branch into the main worktree

Usage:
  gwtp [branch]

Without arguments, opens the Worktrunk picker and promotes the selected branch.
With a branch argument, runs git-wt step promote <branch>.
The shell stays in its current directory (--no-cd).
Both affected worktrees must be clean; gitignored files are swapped.
  -h, --help    show this help`,
  gwtr: `gwtr - run git-wt step promote directly

Usage:
  gwtr [args...]

Without arguments, promotes the current branch, or restores the default branch
when run from the main worktree. Arguments are passed to git-wt step promote.
  -h, --help    show this help`,
  gwtl: `gwtl - list worktrees

Usage:
  gwtl [args...]

Runs git-wt list with the given arguments.
  -h, --help    show this help`,
};

export function wantsHelp(args) {
  return args.some((arg) => arg === '-h' || arg === '--help');
}

export function printHelp(name) {
  process.stdout.write(`${helpText[name]}\n`);
  return 0;
}
