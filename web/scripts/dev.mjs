#!/usr/bin/env node
/**
 * Development: the API on :3001 (restarting on change) and Vite on :5173,
 * which proxies /api to it. Open http://localhost:5173.
 */
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const web = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
const procs = [
  spawn(npm, ['run', 'dev', '-w', 'server'], { cwd: web, stdio: 'inherit' }),
  spawn(npm, ['run', 'dev', '-w', 'client'], { cwd: web, stdio: 'inherit' })
];
const stop = () => { for (const p of procs) p.kill('SIGTERM'); process.exit(0); };
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
for (const p of procs) p.on('exit', (code) => { if (code) stop(); });
