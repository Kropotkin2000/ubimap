import { existsSync, readFileSync } from 'node:fs';
import { buildInputs, makeParams, simulate, type SimulationResult } from '../src/model';

const file = 'data/build/dataset.json';
export const dataset = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : undefined;

/** A run of the 'pk' framework. One that stops part-way hands back the years it finished with the error. */
export function run(over: Parameters<typeof makeParams>[2]) {
  const params = makeParams('base', {}, { framework: 'pk', ...over });
  try {
    return { result: simulate(buildInputs(dataset, dataset.geo, params), params), stopped: undefined };
  } catch (error) {
    const stopped = (error as { stopped?: { year: number; result: SimulationResult } }).stopped;
    if (!stopped) throw error;
    return { result: stopped.result, stopped: `${stopped.year}: ${(error as Error).message}` };
  }
}

export const near = (x: number, y: number, tolerance = 1e-6) => Math.abs(x - y) <= tolerance * Math.max(1, Math.abs(y));
/** Apart by no more than an amount, where `near` allows a share. */
export const within = (x: number, y: number, most: number) => Math.abs(x - y) <= most;
export const revenue = (r: { revenue: object }) => Object.values(r.revenue).reduce((s: number, x) => s + (x as number), 0);

/** Every country in every year whose markets were solved. */
export const solved = (result: SimulationResult) => result.years.flatMap((_, t) => result.world[t]!.solver.status === 'converged' ?
  result.inputs.map((c) => ({ c, t, where: `${c.iso3} ${result.years[t]}`, r: result.countries[c.iso3]![t]!, last: result.countries[c.iso3]![t - 1] })) : []);

/** What went wrong in a run: it stopped, a year was left unsolved or a book did not balance. */
export const faults = ({ result, stopped }: ReturnType<typeof run>) => [
  ...(stopped ? [stopped] : []),
  ...result.world.filter((w) => w.solver.status !== 'converged').map((w) => `${w.year} unsolved`),
  ...result.issues.filter((x) => x.level === 'error').map((x) => `${x.year} ${x.iso3 ?? 'world'} ${x.code}`),
];
