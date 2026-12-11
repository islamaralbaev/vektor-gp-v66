/**
 * Genetic algorithm of the ghost training. A generation = every bot's flying lap (GhostRun). Then:
 *  - elitism: the best few genomes (by lap time + penalties) go on unchanged;
 *  - the slowest ones are replaced by "best-sector mixes": for every sector, the genes of the bot that was fastest
 *    in it (+ a small mutation);
 *  - everyone else: per-sector crossover (each sector's genes from one of the fastest bots in THAT sector, picked by
 *    tournament) + mutation (probability p per gene, Gaussian step = sigma × the gene's range).
 * Sigma anneals from 15 % to 3 % of the range. All randomness from one seeded generator: the same seed gives the
 * same training.
 */
import { clampGene, gauss, mulberry, randomGenome, type GenomeLayout } from '../genome';
import type { BotResult } from './ghostRun';

export interface GaOptions {
  bots: number;
  seed: number;
  elite: number;
  /** replaced by best-sector mixes each generation */
  replace: number;
  /** tournament pool: the fastest K bots per sector */
  poolK: number;
  mutP: number;
  sigma0: number;
  sigmaMin: number;
  sigmaDecay: number;
}
export const GA_DEFAULTS: GaOptions = { bots: 100, seed: 1, elite: 5, replace: 20, poolK: 12, mutP: 0.2, sigma0: 0.15, sigmaMin: 0.03, sigmaDecay: 0.97 };

export interface GenStats {
  gen: number;
  /** fastest lap (s) among bots whose lap was clean */
  bestClean: number;
  /** best fitness (lap + penalties) */
  best: number;
  /** average fitness of the finishers (DNFs excluded, counted in dnf) */
  avg: number;
  clean: number;
  dnf: number;
  /** fastest sector times seen this generation (clean sector: no penalty in it) */
  bestSectors: number[];
}

export class GA {
  readonly opt: GaOptions;
  readonly rnd: () => number;
  pop: Float32Array[];
  gen = 0;
  /** best clean genome so far (all generations) */
  best: { genes: Float32Array; lap: number; sectors: number[]; corners: number[]; gen: number } | null = null;
  bestSectors = [Infinity, Infinity, Infinity];
  history: GenStats[] = [];

  constructor(readonly L: GenomeLayout, opt: Partial<GaOptions> = {}, start?: ArrayLike<number> | null) {
    this.opt = { ...GA_DEFAULTS, ...opt };
    this.rnd = mulberry(this.opt.seed * 2654435761 + 12345);
    // generation 0: the untrained AI (and a saved result, if continuing) + random variations around it
    this.pop = [Float32Array.from(L.neutral)];
    if (start && start.length === L.size) this.pop.push(Float32Array.from(start));
    while (this.pop.length < this.opt.bots) {
      const from = this.pop.length % 2 === 0 || !start ? null : start;
      const g = randomGenome(L, this.rnd, this.opt.sigma0 * 0.7);
      if (from) for (let q = 0; q < L.size; q++) g[q] = clampGene(L, q, from[q] + (g[q] - L.neutral[q]));
      this.pop.push(g);
    }
  }

  get sigma() { return Math.max(this.opt.sigmaMin, this.opt.sigma0 * this.opt.sigmaDecay ** this.gen); }

  /** results[k] is pop[k]'s lap; builds the next population */
  evolve(results: BotResult[], tWall = 0): GenStats {
    const { L, opt, rnd } = this;
    const N = this.pop.length;
    const idx = [...Array(N).keys()];
    // statistics
    const finishers = results.filter((r) => isFinite(r.lap));
    const cleanRs = results.map((r, k) => ({ r, k })).filter((x) => x.r.clean);
    const st: GenStats = {
      gen: this.gen,
      best: Math.min(...results.map((r) => r.fitLap)),
      bestClean: cleanRs.length ? Math.min(...cleanRs.map((x) => x.r.lap)) : Infinity,
      avg: finishers.length ? finishers.reduce((a, r) => a + r.fitLap, 0) / finishers.length : Infinity,
      clean: cleanRs.length, dnf: N - finishers.length,
      bestSectors: [0, 1, 2].map((s) => Math.min(...results.map((r) => (r.fit[s] === r.sectors[s] ? r.sectors[s] : Infinity)))),
    };
    void tWall;
    st.bestSectors.forEach((v, s) => { if (v < this.bestSectors[s]) this.bestSectors[s] = v; });
    for (const { r, k } of cleanRs) {
      if (!this.best || r.lap < this.best.lap) this.best = { genes: Float32Array.from(this.pop[k]), lap: r.lap, sectors: r.sectors.slice(), corners: r.corners.slice(), gen: this.gen };
    }
    this.history.push(st);

    // selection
    const byLap = idx.slice().sort((a, b) => results[a].fitLap - results[b].fitLap);
    const bySector = [0, 1, 2].map((s) => idx.slice().sort((a, b) => results[a].fit[s] - results[b].fit[s]));
    const pick = (s: number) => {
      // tournament of 2 among the K fastest in sector s
      const K = Math.min(opt.poolK, N);
      const a = bySector[s][Math.floor(rnd() * K)], b = bySector[s][Math.floor(rnd() * K)];
      return results[a].fit[s] <= results[b].fit[s] ? a : b;
    };
    const sigma = this.sigma;
    const mutate = (g: Float32Array, p: number, sd: number) => {
      for (let q = 0; q < L.size; q++) if (rnd() < p) g[q] = clampGene(L, q, g[q] + gauss(rnd) * sd * (L.max[q] - L.min[q]));
      return g;
    };
    const fromSectors = (parents: number[]) => {
      const g = new Float32Array(L.size);
      for (let q = 0; q < L.size; q++) g[q] = this.pop[parents[L.sectorOf[q]]][q];
      return g;
    };

    const next: Float32Array[] = [];
    // 1. elites (the all-time best clean genome first, so it is never lost)
    if (this.best) next.push(Float32Array.from(this.best.genes));
    for (const k of byLap) { if (next.length >= opt.elite) break; if (isFinite(results[k].lap)) next.push(Float32Array.from(this.pop[k])); }
    // 2. per-sector crossover + mutation
    const nCross = N - opt.replace;
    while (next.length < nCross) next.push(mutate(fromSectors([pick(0), pick(1), pick(2)]), opt.mutP, sigma));
    // 3. the slowest are replaced by mixes of the best sectors (+ small mutation)
    const best3 = [0, 1, 2].map((s) => bySector[s][0]);
    next.push(fromSectors(best3));
    while (next.length < N) next.push(mutate(fromSectors(best3), opt.mutP * 0.5, sigma * 0.5));
    this.pop = next;
    this.gen++;
    return st;
  }
}
