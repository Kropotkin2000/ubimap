import { describe, expect, it } from 'vitest';
import { dataset, faults, run } from './pk-run';

describe.runIf(dataset)("the 'pk' framework to 2100", () => {
  it.each(['none', 'fixed', 'fill'] as const)('solves every year and balances every book where states pay: %s', (stateUbi) => {
    const done = run({ stateUbi });
    expect(faults(done)).toEqual([]);
    expect(done.result.years.at(-1)).toBe(2100);
  }, 600_000);
});
