import { spawn } from 'node:child_process';

const signalExitCodes = {
  SIGINT: 130,
  SIGTERM: 143,
};

export function runGitWt(args) {
  const binary = process.env.GIT_WT_BIN || process.env.WORKTRUNK_BIN || 'git-wt';

  return new Promise((resolve) => {
    const child = spawn(binary, args, { stdio: 'inherit' });

    child.on('error', (error) => {
      if (error.code === 'ENOENT') {
        console.error('gwt: Worktrunk (git-wt) not found on PATH.');
      } else {
        console.error(`gwt: failed to run ${binary}: ${error.message}`);
      }
      resolve(127);
    });

    child.on('exit', (code, signal) => {
      resolve(signal ? (signalExitCodes[signal] ?? 1) : (code ?? 1));
    });
  });
}
