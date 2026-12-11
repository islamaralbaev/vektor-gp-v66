/**
 * v56 deferred scenery: things the first seconds of a session do not need (far grandstands, trees, daytime street
 * lamps) are built only after the loading curtain has lifted — the session starts sooner. When they come, their
 * shaders are compiled in parallel (compileAsync) and their buffers uploaded while still hidden, then they appear —
 * no stall in a driving frame. Without a session (track editor, previews) they are built at once.
 */
import { useRef, useState, type ReactNode } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import type * as THREE from 'three';
import { getSession } from '../../game/session';
import { warmUp } from '../../game/warmup';

export function AfterStart({ children, delay = 0.6 }: { children: ReactNode; delay?: number }) {
  const [on, setOn] = useState(() => !getSession());
  const t = useRef(-1);
  useFrame((st) => {
    if (on) return;
    const s = getSession();
    if (!s) { setOn(true); return; }
    if (!s.ready) return;
    if (t.current < 0) t.current = st.clock.elapsedTime;
    if (st.clock.elapsedTime - t.current >= delay) setOn(true);
  });
  return on ? <Reveal>{children}</Reveal> : null;
}

function Reveal({ children }: { children: ReactNode }) {
  const g = useRef<THREE.Group>(null);
  const { gl, camera, scene } = useThree();
  const st = useRef<'new' | 'compiling' | 'shown'>('new');
  useFrame(() => {
    const grp = g.current;
    if (!grp || st.current === 'shown') return;
    if (!getSession()) { grp.visible = true; st.current = 'shown'; return; }
    if (st.current === 'new') {
      st.current = 'compiling';
      warmUp(gl, grp, camera, scene).finally(() => { grp.visible = true; st.current = 'shown'; });
    }
  });
  return <group ref={g} visible={!getSession()}>{children}</group>;
}
