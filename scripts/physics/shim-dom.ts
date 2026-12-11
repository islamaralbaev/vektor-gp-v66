// Minimal browser globals for running the game's session code under Node (tests only).
const mem = new Map<string, string>();
const g = globalThis as Record<string, unknown>;
g.localStorage ??= { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => { mem.set(k, String(v)); }, removeItem: (k: string) => { mem.delete(k); }, clear: () => mem.clear(), key: () => null, length: 0 };
g.window ??= globalThis;
g.matchMedia ??= () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
g.addEventListener ??= () => {};
g.removeEventListener ??= () => {};
g.requestAnimationFrame ??= (f: () => void) => setTimeout(f, 16);
