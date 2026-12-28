const helpText = {
  gwt: `gwt - Worktrunk helper commands

Usage:
  gwt [worktrunk args...]
  gwt init <bash|zsh|powershell>
  gwt --help, -h
  gwt --version, -V

To enable directory changes, add the matching line to your shell profile:
  PowerShell: gwt init powershell | Out-String | Invoke-Expression
  Bash:       eval "$(gwt init bash)"
  Zsh:        eval "$(gwt init zsh)"

Helpers:
  gwts [switch options] [branch]    you go to the worktree (gwt switch)
  gwtc [switch options] [branch]    open a worktree in the current VS Code window
  gwtn [switch options] [branch]    open a worktree in a new VS Code window
  gwtp [branch]                     the branch comes to you in the main worktree
  gwtr [args...]                    run git-wt step promote directly
  gwtl [args...]                    list worktrees

Run '<helper> --help' for helper usage.
  -h, --help       show this help and Worktrunk help
  -V, --version    show @rozsazoltan/gwt and Worktrunk versions`,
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
Treat the original linked directory as read-only after promotion.
It now holds the previous main branch. Permissions do not change.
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

export function wantsHelp(args: string[]): boolean {
  return args.some((arg) => arg === '-h' || arg === '--help');
}

export function printHelp(name: string): number {
  const text = helpText[name as keyof typeof helpText];
  process.stdout.write(`${text}\n`);
  return 0;
}
