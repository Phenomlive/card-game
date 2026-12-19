// Runs Vitest. On Windows a terminal may open the folder as d:\ while Node reports D:\ elsewhere;
// Vitest 5 then loads itself twice and every test file fails, so start it from one spelling.
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';

const cwd = process.platform === 'win32' ? process.cwd().replace(/^[a-z]:/, d => d.toUpperCase()) : process.cwd();
const bin = join(cwd, 'node_modules', 'vitest', 'vitest.mjs');
const r = spawnSync(process.execPath, [bin, ...process.argv.slice(2)], { cwd, stdio: 'inherit' });
process.exit(r.status ?? 1);
