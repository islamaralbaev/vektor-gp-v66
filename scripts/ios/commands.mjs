import { resolve } from 'node:path';

/** Shared by the local Mac build and command-plan tests. No credentials are stored in this project. */
export function xcodePlan(mode, env = {}, root = process.cwd()) {
  const output = resolve(root, 'build-ios');
  const archive = resolve(output, 'VektorGP.xcarchive');
  if (mode === 'export') {
    if (!env.VGP_EXPORT_OPTIONS) throw Error('VGP_EXPORT_OPTIONS: Xcode eksportida yaratilgan ExportOptions.plist yo‘lini bering.');
    return ['-exportArchive', '-archivePath', archive, '-exportPath', resolve(output, 'export'),
      '-exportOptionsPlist', resolve(env.VGP_EXPORT_OPTIONS)];
  }
  if (!['simulator', 'archive'].includes(mode)) throw Error('Usage: build.mjs simulator|archive|export [--dry-run]');
  const common = ['-project', resolve(root, 'ios/App/App.xcodeproj'), '-scheme', 'App',
    '-derivedDataPath', resolve(output, 'DerivedData')];
  if (mode === 'simulator') return [...common, '-configuration', 'Debug', '-sdk', 'iphonesimulator',
    '-destination', 'generic/platform=iOS Simulator', 'CODE_SIGNING_ALLOWED=NO', 'build'];
  const team = env.VGP_APPLE_TEAM_ID;
  const unsigned = env.VGP_IOS_UNSIGNED === '1';
  if (!unsigned && (!team || !/^[A-Z0-9]{10}$/.test(team)))
    throw Error('VGP_APPLE_TEAM_ID: 10 belgili Apple Team ID kerak. Imzosiz tekshiruv uchun VGP_IOS_UNSIGNED=1.');
  return [...common, '-configuration', 'Release', '-destination', 'generic/platform=iOS', '-archivePath', archive,
    ...(unsigned ? ['CODE_SIGNING_ALLOWED=NO'] : [`DEVELOPMENT_TEAM=${team}`, 'CODE_SIGN_STYLE=Automatic', '-allowProvisioningUpdates']), 'archive'];
}
