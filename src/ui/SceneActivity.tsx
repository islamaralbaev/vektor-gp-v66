import { useEffect } from 'react';
import { useThree } from '@react-three/fiber';

/** Stop menu/studio rendering when covered, off screen, or when the app is backgrounded. */
export function SceneActivity({ covered = false }: { covered?: boolean }) {
  const { gl, setFrameloop, invalidate } = useThree();
  useEffect(() => {
    let intersects = true;
    const update = () => {
      const active = !covered && !document.hidden && intersects;
      setFrameloop(active ? 'always' : 'never');
      if (active) invalidate();
    };
    const observer = new IntersectionObserver(([entry]) => { intersects = entry.isIntersecting; update(); });
    observer.observe(gl.domElement);
    document.addEventListener('visibilitychange', update);
    update();
    return () => { observer.disconnect(); document.removeEventListener('visibilitychange', update); };
  }, [gl, setFrameloop, invalidate, covered]);
  return null;
}
