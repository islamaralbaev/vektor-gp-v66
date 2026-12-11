import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';

/** Open only after the HTTP server is listening. Keep the successful discrete-GPU setup. */
export function openGameBrowser(url) {
  if (process.platform !== 'win32') {
    console.log(`Brauzerda oching: ${url}`);
    return;
  }
  const bases = [process.env.PROGRAMFILES, process.env['PROGRAMFILES(X86)'], process.env.LOCALAPPDATA].filter(Boolean);
  const chrome = bases.map((base) => path.join(base, 'Google', 'Chrome', 'Application', 'chrome.exe')).find((p) => fs.existsSync(p));
  if (!chrome) {
    console.log(`Chrome topilmadi. Brauzerda oching: ${url}`);
    return;
  }
  // Separate persistent profile prevents an already running AMD Chrome process from taking over.
  const profileBase = process.env.LOCALAPPDATA || process.env.TEMP;
  if (!profileBase) { console.log(`Brauzerda oching: ${url}`); return; }
  const profile = path.join(profileBase, 'VektorGP', 'Chrome');
  const child = spawn(chrome, [`--user-data-dir=${profile}`, '--force-high-performance-gpu', url], {
    detached: true, stdio: 'ignore', shell: false,
  });
  child.on('error', (err) => console.error(`Chrome ochilmadi: ${err.message}. Manzil: ${url}`));
  child.unref();
}
