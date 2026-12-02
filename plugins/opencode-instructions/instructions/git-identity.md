# Git Identity and Credentials

- Never override the commit identity or any credential with a flag, an environment variable or an ad-hoc config value: no `git -c user.name=`, `-c user.email=`, `--author=`, `--config-env`, `GIT_AUTHOR_*`, `GIT_COMMITTER_*`, `GIT_ASKPASS`, `credential.helper=`, `http.extraHeader`, or `url.*.insteadOf`.
- `gitconfig` is the only place for identity and credentials. Change `user.name`, `user.email`, `credential.*`, signing or remote authentication there, then verify with `git config --get` or `git config --list --show-origin`.
- Do not edit `~/.gitconfig` or `.git/config` without an explicit request. Report the current value and the proposed change instead.
- Before committing, confirm that the configured identity is the intended one (`git config --get user.name`, `git config --get user.email`). Never silently substitute a different author or committer.
- When a command fails because of a missing or rejected identity or credential, stop and report the exact command and its error. Do not invent a value and do not retry with an override.
- Read-only inspection is always allowed: `git config --get user.email`, `git log -1 --format='%an <%ae>'`, `git var GIT_COMMITTER_IDENT`.
