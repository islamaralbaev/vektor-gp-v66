// Fails when two files in one folder differ only in letter case (Windows / macOS treat them as the same file).
import fs from 'node:fs';
import path from 'node:path';
const roots = ['src', 'public', 'scripts'];
let bad = 0;
const walk = (dir) => {
  const seen = new Map();
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === 'node_modules' || e.name === '.work') continue;
    const k = e.name.toLowerCase();
    if (seen.has(k)) { console.error(`Faqat harf katta-kichikligi bilan farq qiladi: ${path.join(dir, seen.get(k))}  <->  ${path.join(dir, e.name)}`); bad++; }
    else seen.set(k, e.name);
    if (e.isDirectory()) walk(path.join(dir, e.name));
  }
};
for (const r of roots) if (fs.existsSync(r)) walk(r);
if (bad) { console.error(`${bad} ta to'qnashuv: fayllardan birini boshqa nomga o'zgartiring.`); process.exit(1); }
