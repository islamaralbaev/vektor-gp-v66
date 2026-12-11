/** Test-only mounting of the real overlays without loading a driving scene. */
import { createRoot, type Root } from 'react-dom/client';
import { PauseMenu } from '../../src/ui/PauseMenu';
import { MpResults } from '../../src/ui/Multiplayer';
import type { RoomView } from '../../src/net/protocol';
let root: Root | undefined;
let node: HTMLDivElement | undefined;
export function showOverlay(kind: 'pause' | 'results') {
  hideOverlay();
  node = document.createElement('div'); document.body.appendChild(node); root = createRoot(node);
  const room = { code: '0047', hostId: 'fixture', settings: { trackName: 'Chorsu V2 — Chorsu–G‘afur G‘ulom', laps: 10 },
    results: Array.from({ length: 20 }, (_, i) => ({ netId: `p${i}`, owner: `p${i}`, pos: i + 1,
      name: `Haydovchi ${i + 1}`, color: '#2fd4ff', kind: 'player', time: 90 + i, gap: i,
      laps: 10, best: 90, dnf: false, flags: 0 })) } as RoomView;
  root.render(kind === 'pause' ? <PauseMenu onExit={() => hideOverlay()} /> : <MpResults room={room} />);
}
export function hideOverlay() { root?.unmount(); node?.remove(); root = undefined; node = undefined; }
