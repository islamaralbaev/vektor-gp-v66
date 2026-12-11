/**
 * v61 (stutter pass): three.js recomputes the local and world matrix of EVERY object in the scene each frame, visible
 * or not — the hidden LOD versions of the 20 cars (3 per car, ~240 nodes each) were ~4,700 matrix updates a frame for
 * objects nobody sees. An object marked here skips its whole subtree's update while it is hidden; when it shows
 * again its world matrix (and, forced, its children's) is rebuilt in that same frame before it is drawn.
 *
 * (getWorldPosition / updateWorldMatrix — the anchors read for lights and halos — are a separate path: unaffected)
 */
import * as THREE from 'three';

const base = THREE.Object3D.prototype.updateMatrixWorld;

function updateIfShown(this: THREE.Object3D, force?: boolean) {
  if (!this.visible) { this.matrixWorldNeedsUpdate = true; return; }
  base.call(this, force);
}

export function skipWhenHidden(o: THREE.Object3D | null | undefined) {
  if (o) o.updateMatrixWorld = updateIfShown;
}
