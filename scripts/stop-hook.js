// Claude Code runs this whenever Claude is about to stop (see .claude/settings.json).
// If the check fails, Claude is sent back once to fix it. If it still fails after that,
// the person is told instead, so the two can't go round in circles.
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const { stop_hook_active: alreadySentBack } = JSON.parse(readFileSync(0, 'utf8') || '{}');
const check = spawnSync(process.execPath, [join(import.meta.dirname, 'check.js')], { encoding: 'utf8' });

if (check.status !== 0 && alreadySentBack) {
  console.log(JSON.stringify({ systemMessage: 'npm run check is still failing.' }));
} else if (check.status !== 0) {
  console.error(`npm run check failed. Fix it before stopping.\n\n${check.stdout}`);
  process.exitCode = 2; // 2 means "don't stop yet"
}
