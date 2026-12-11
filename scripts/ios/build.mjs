import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { xcodePlan } from './commands.mjs';
const root = fileURLToPath(new URL('../../', import.meta.url));
try {
  const mode = process.argv[2];
  if (!process.argv.includes('--dry-run') && process.platform !== 'darwin')
    throw Error('iOS native build uchun macOS va Xcode 26+ kerak. Windows/Linux’da npm run ios:sync bilan loyiha tayyorlanadi.');
  const args = xcodePlan(mode, process.env, root);
  if (process.argv.includes('--dry-run')) { console.log(JSON.stringify({ executable: 'xcodebuild', args }, null, 2)); }
  else {
    const version = spawnSync('xcodebuild', ['-version'], { encoding: 'utf8' });
    const major = Number(version.stdout?.match(/Xcode (\d+)/)?.[1]);
    if (version.status !== 0 || major < 26 || !major) throw Error('Xcode 26+ ni tanlang: xcode-select -p va xcodebuild -version ni tekshiring.');
    if (mode === 'export' && !existsSync(process.env.VGP_EXPORT_OPTIONS)) throw Error('ExportOptions.plist topilmadi.');
    mkdirSync(new URL('../../build-ios/', import.meta.url), { recursive: true });
    const result = spawnSync('xcodebuild', args, { cwd: root, stdio: 'inherit' });
    if (result.error) throw result.error;
    process.exitCode = result.status ?? 1;
  }
} catch (error) { console.error(error.message); process.exitCode = 1; }
