import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const target = process.argv[2];
const task = { apk: 'assembleDebug', aab: 'bundleRelease' }[target];
if (!task) {
  console.error('Usage: node scripts/android/build.mjs apk|aab');
  process.exit(2);
}
const flags = ['--no-daemon'];
const cwd = fileURLToPath(new URL('../../android/', import.meta.url));
const windows = process.platform === 'win32';
const executable = windows ? (process.env.ComSpec || 'cmd.exe') : './gradlew';
const args = windows ? ['/d', '/c', 'gradlew.bat', task, ...flags] : [task, ...flags];
const result = spawnSync(executable, args, { cwd, stdio: 'inherit' });
if (result.error) console.error(result.error.message);
process.exitCode = result.status ?? 1;
