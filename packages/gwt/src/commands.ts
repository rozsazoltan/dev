import { runGitWt } from './run.ts';

export function switchWithCode(windowFlag: string, args: string[]): Promise<number> {
  const code = process.platform === 'win32' ? 'code.cmd' : 'code';
  return runGitWt(['switch', '--no-cd', ...args, '-x', code, '--', windowFlag, '.']);
}

export function promote(args: string[]): Promise<number> {
  if (args.length === 0) {
    return runGitWt(['switch', '--no-cd', '-x', 'git', '--', 'wt', 'step', 'promote']);
  }
  return runGitWt(['step', 'promote', ...args]);
}

export function promoteCurrent(args: string[]): Promise<number> {
  return runGitWt(['step', 'promote', ...args]);
}

export function list(args: string[]): Promise<number> {
  return runGitWt(['list', ...args]);
}
