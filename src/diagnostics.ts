import type { SpawnSyncOptionsWithStringEncoding } from 'node:child_process';

const OPEN_CODE_MAX_BUFFER = 256 * 1024;

function nextJsoncToken(source: string, index: number): number {
  while (index < source.length) {
    if (/\s/.test(source[index])) {
      index++;
    } else if (source.startsWith('//', index)) {
      while (index < source.length && source[index] !== '\n' && source[index] !== '\r') index++;
    } else if (source.startsWith('/*', index)) {
      const end = source.indexOf('*/', index + 2);
      if (end < 0) return source.length;
      index = end + 2;
    } else {
      return index;
    }
  }
  return index;
}

export function parseJsonc(source: string): unknown {
  let output = '';
  let inString = false;
  let escaped = false;
  for (let index = 0; index < source.length; index++) {
    const character = source[index];
    const next = source[index + 1];
    if (inString) {
      output += character;
      if (escaped) escaped = false;
      else if (character === '\\') escaped = true;
      else if (character === '"') inString = false;
      continue;
    }
    if (character === '/' && (next === '/' || next === '*')) {
      if (next === '/') {
        while (index < source.length && source[index] !== '\n' && source[index] !== '\r') index++;
        if (source[index] === '\r') {
          output += '\r';
          if (source[index + 1] === '\n') {
            output += '\n';
            index++;
          }
        } else if (source[index] === '\n') {
          output += '\n';
        }
      } else {
        const end = source.indexOf('*/', index + 2);
        if (end < 0) throw new SyntaxError('Unterminated JSONC comment');
        for (let commentIndex = index; commentIndex < end + 2; commentIndex++) {
          const current = source[commentIndex];
          output += current === '\n' || current === '\r' ? current : ' ';
        }
        index = end + 1;
      }
      continue;
    }
    if (character === '"') {
      inString = true;
      output += character;
    } else if (character === ',') {
      const nextIndex = nextJsoncToken(source, index + 1);
      if (source[nextIndex] !== '}' && source[nextIndex] !== ']') output += character;
    } else {
      output += character;
    }
  }
  return JSON.parse(output.replace(/^\uFEFF/, ''));
}

export function openCodeSpawnOptions(configDir: string, timeout: number): SpawnSyncOptionsWithStringEncoding {
  const env: NodeJS.ProcessEnv = { ...process.env, OPENCODE_CONFIG_DIR: configDir };
  delete env.OPENCODE_CONFIG;
  delete env.OPENCODE_CONFIG_CONTENT;
  return {
    cwd: configDir,
    encoding: 'utf8',
    env,
    timeout,
    maxBuffer: OPEN_CODE_MAX_BUFFER,
    windowsHide: true,
  };
}
