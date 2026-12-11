import * as THREE from 'three';

/** Closed surface of revolution. The profile runs from the bottom axis to the roof apex. */
export function pavilionShell(radialSegments = 72) {
  const profile: [number, number][] = [
    [0, -0.05], [0.97, -0.05], [1, 0], [1, 0.075], [0.973, 0.075],
    [0.973, 0.249], [1.024, 0.251], [1.024, 0.293], [1, 0.3],
  ];
  for (let j = 1; j <= 26; j++) {
    const a = j / 26 * Math.PI / 2;
    profile.push([j === 26 ? 0 : Math.cos(a), 0.3 + 0.7 * Math.sin(a)]);
  }
  const geo = new THREE.LatheGeometry(profile.map(([r, h]) => new THREE.Vector2(r, h)), radialSegments);
  const pos = geo.getAttribute('position');
  const uv = geo.getAttribute('uv');
  const colors: number[] = [];
  const turquoise = new THREE.Color('#36aeb8'), blue = new THREE.Color('#145a9a'), teal = new THREE.Color('#127785');
  const ring = new THREE.Color('#e3d6b5'), shadow = new THREE.Color('#34484b');
  const c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i), phi = uv.getX(i) * Math.PI * 2;
    const rays = Math.cos(phi * 12), pattern = Math.cos(phi * 24) * Math.sin(y * 112);
    if (y < 0.08) c.copy(ring).multiplyScalar(0.81);
    else if (y < 0.25) c.copy(ring).lerp(shadow, 0.18 + 0.54 * Math.max(0, rays));
    else if (y < 0.305) c.copy(blue);
    else {
      c.copy(turquoise).lerp(teal, 0.15 + 0.29 * (rays + 1) / 2);
      c.lerp(blue, Math.max(0, pattern) * 0.24 + (y > 0.88 ? 0.26 : 0));
      if ((y > 0.53 && y < 0.57) || (y > 0.78 && y < 0.82)) c.lerp(blue, 0.43);
    }
    colors.push(c.r, c.g, c.b);
  }
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  return geo;
}
