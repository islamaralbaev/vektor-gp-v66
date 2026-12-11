import { writeFileSync } from 'node:fs';
import { TRACKS } from '../../src/data/tracks';
import { buildTrack } from '../../src/tracks/buildTrack';
import { hashTrack } from '../../src/game/ghost';

const catalog = TRACKS.map((data) => {
  const built = buildTrack(data);
  return { data, length: built.length, hash: hashTrack(data), gridSize: built.grid.length,
    times: data.timesOfDay?.map((time) => time.id) ?? ['default'] };
});
writeFileSync('server/tracks.json', JSON.stringify(catalog));
console.log('LAN track catalog:', catalog.length, 'tracks');
