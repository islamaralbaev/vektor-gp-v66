// Size of each asset group in the app build (dist) — raw, and deflated as it sits inside the APK / AAB.
import fs from 'fs'; import path from 'path'; import zlib from 'zlib';
const root = process.argv[2] || 'dist';
const groups = new Map();
const group = (rel) => {
  if (rel.startsWith('models/tracks/')) return 'Trassa modeli (Oydin Ko‘rfaz GLB)';
  if (rel.startsWith('models/cars/')) return 'Bolid modellari (v2, 3 LOD)';
  if (rel.startsWith('draco/')) return 'Draco dekoder';
  if (/\.(woff2?|ttf)$/.test(rel)) return 'Shriftlar';
  if (/\.wasm$/.test(rel)) return 'WASM (Rapier fizika)';
  if (/\.(js|css|html)$/.test(rel)) return 'O‘yin kodi (JS/CSS/HTML)';
  if (/\.(png|jpe?g|webp|ktx2)$/.test(rel)) return 'Rasmlar';
  if (/\.(mp3|ogg|wav)$/.test(rel)) return 'Ovozlar';
  return 'Boshqa';
};
const walk = (d) => { for (const f of fs.readdirSync(d)) { const p = path.join(d, f); const st = fs.statSync(p); if (st.isDirectory()) walk(p); else {
  const rel = path.relative(root, p).split(path.sep).join('/'); const g = group(rel); const buf = fs.readFileSync(p);
  const z = /\.(png|jpe?g|webp|woff2|ktx2)$/.test(rel) ? buf.length : zlib.deflateRawSync(buf, { level: 9 }).length;
  const e = groups.get(g) ?? { raw: 0, apk: 0, files: 0 }; e.raw += buf.length; e.apk += z; e.files++; groups.set(g, e); } } };
walk(root);
const mb = (n) => (n / 1048576).toFixed(2).padStart(7) + ' MB';
let tr = 0, ta = 0;
console.log('Guruh'.padEnd(36), 'fayl', '      xom', '    APK ichida');
for (const [g, e] of [...groups].sort((a, b) => b[1].raw - a[1].raw)) { tr += e.raw; ta += e.apk; console.log(g.padEnd(36), String(e.files).padStart(4), mb(e.raw), mb(e.apk)); }
console.log('JAMI'.padEnd(36), '    ', mb(tr), mb(ta));
