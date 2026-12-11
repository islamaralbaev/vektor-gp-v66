/**
 * Runs the spike report over tracks × modes (2 at a time):
 *   node scripts/perf/matrix.mjs <url> <laps> <quality> <outDir> [tracks] [modes]
 */
import { spawn } from 'child_process';
import fs from 'fs';
const [url, laps, quality, outDir, tracksS, modesS] = process.argv.slice(2);
const tracks = (tracksS ?? 'lazurit,chorsu,marina_bay,chimgan,greenwood,shamolgoh,neonbay').split(',');
const modes = (modesS ?? 'timetrial,practice,race').split(',');
fs.mkdirSync(outDir, { recursive: true });
const jobs = [];
for (const m of modes) for (const t of tracks) jobs.push([t, m]);
const run = ([t, m]) => new Promise((res) => {
  const out = `${outDir}/${t}_${m}.json`;
  if (fs.existsSync(out)) return res();
  const p = spawn('node', ['scripts/perf/laps.mjs', url, t, m, laps, quality, out, '128', '72'], { env: { ...process.env, MAX_MIN: process.env.MAX_MIN ?? '25' } });
  let log = '';
  p.stdout.on('data', (d) => { log += d; }); p.stderr.on('data', (d) => { log += d; });
  p.on('close', (code) => { console.log(`[${new Date().toISOString().slice(11, 19)}] ${t} ${m} → ${code}: ${log.trim().split('\n').pop()}`); res(); });
});
const par = +(process.env.PAR ?? 2);
let k = 0;
await Promise.all(Array.from({ length: par }, async () => { while (k < jobs.length) await run(jobs[k++]); }));
console.log('DONE');
