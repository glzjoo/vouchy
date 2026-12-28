// Runs typecheck, lint and tests at the same time, then prints each result.
import { spawn } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { join } from 'node:path';

// On Windows, a terminal opened at "c:\" instead of "C:\" makes Vitest load itself twice and fail.
// Asking Windows for the real path gives the same drive letter every time.
const root = realpathSync.native(join(import.meta.dirname, '..'));

const steps = [
  ['Typecheck', 'typescript/bin/tsc'],
  ['Lint', 'eslint/bin/eslint.js', '.'],
  // A slow or busy computer can need more than Vitest's usual 5 seconds for a whole attack.
  ['Tests', 'vitest/vitest.mjs', 'run', '--testTimeout=30000'],
];

function run([name, script, ...args]) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [join(root, 'node_modules', script), ...args], { cwd: root });
    let output = '';
    child.stdout.on('data', (text) => (output += text));
    child.stderr.on('data', (text) => (output += text));
    child.on('close', (code) => resolve({ name, passed: code === 0, output: output.trim() }));
  });
}

const results = await Promise.all(steps.map(run));
for (const { name, passed, output } of results) {
  console.log(`${passed ? 'PASSED' : 'FAILED'}  ${name}${output ? `\n${output}\n` : ''}`);
}
process.exitCode = results.every((result) => result.passed) ? 0 : 1;
