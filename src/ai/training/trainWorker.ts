/// <reference lib="webworker" />
/** Web Worker of the ghost training (see engine.ts). */
import { createTrainEngine } from './engine';
import type { WorkerIn, WorkerOut } from './protocol';

const handle = createTrainEngine((m: WorkerOut, t?: Transferable[]) => (self as unknown as Worker).postMessage(m, t ?? []));
self.onmessage = (e: MessageEvent<WorkerIn>) => { void handle(e.data); };
