import { runGitWt } from './run.mjs';

export function switchWithCode(windowFlag, args) {
  const code = process.platform === 'win32' ? 'code.cmd' : 'code';
  return runGitWt(['switch', '--no-cd', ...args, '-x', code, '--', windowFlag, '.']);
}

export function promote(args) {
  if (args.length === 0) {
    return runGitWt(['switch', '--no-cd', '-x', 'git', '--', 'wt', 'step', 'promote']);
  }
  return runGitWt(['step', 'promote', ...args]);
}

export function promoteCurrent(args) {
  return runGitWt(['step', 'promote', ...args]);
}

export function list(args) {
  return runGitWt(['list', ...args]);
}
