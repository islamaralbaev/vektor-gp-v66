// Build the scenery-only variant. Pass a JSON export produced by the track upgrades test.
import { readFile } from 'node:fs/promises';
import { NodeIO } from '@gltf-transform/core';
import { KHRMaterialsSpecular } from '@gltf-transform/extensions';
import { dedup, prune } from '@gltf-transform/functions';
import { Box3, Matrix4, Vector3 } from 'three';

const samplesPath = process.argv[2];
if (!samplesPath) throw new Error('Pass a BuiltTrack sample export JSON.');
const { points, clearance } = JSON.parse(await readFile(samplesPath, 'utf8'));
const io = new NodeIO().registerExtensions([KHRMaterialsSpecular]);
const doc = await io.read('public/models/tracks/marina_bay_named.glb');
const root = doc.getRoot();
const categories = new Set(['building', 'grandstand', 'scenery']);
let kept = 0;
for (const node of root.listNodes()) {
  const mesh = node.getMesh();
  if (!mesh) continue;
  if (!categories.has(node.getExtras().category)) {
    node.dispose();
    continue;
  }
  const box = new Box3(), transform = new Matrix4().fromArray(node.getWorldMatrix());
  const vertex = new Vector3();
  for (const primitive of mesh.listPrimitives()) {
    const positions = primitive.getAttribute('POSITION')?.getArray();
    if (positions) for (let i = 0; i < positions.length; i += 3) {
      box.expandByPoint(vertex.fromArray(positions, i).applyMatrix4(transform));
    }
  }
  const overlaps = points.some(([x, z], i) => {
    const dx = Math.max(0, box.min.x - x, x - box.max.x);
    const dz = Math.max(0, box.min.z - z, z - box.max.z);
    return Math.hypot(dx, dz) < clearance[i];
  });
  if (overlaps || box.isEmpty()) node.dispose();
  else kept++;
}
await doc.transform(prune(), dedup());
await io.write('public/models/tracks/moonlit_landmarks.glb', doc);
console.log(`Kept ${kept} landmark nodes and ${root.listTextures().length} textures.`);
