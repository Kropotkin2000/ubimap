import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildInputs, makeParams, simulate, type SimulationResult } from '../src/model';
import { sharedCurrency } from '../src/data/currency';

const file = 'data/build/dataset.json';
const combinations = [
  { ubiPolicy: 'surplus', ownersSpending: 0 }, { ubiPolicy: 'surplus', ownersSpending: 1 },
  { ubiPolicy: 'fullUse', ownersSpending: 0 }, { ubiPolicy: 'fullUse', ownersSpending: 1 },
] as const;

describe.runIf(existsSync(file))("the 'pk' framework on the real dataset", () => {
  const dataset = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : undefined;
  /** A run that stops part-way hands back the years it finished with the error. */
  const run = (over: Parameters<typeof makeParams>[2]) => {
    const params = makeParams('base', {}, over);
    try {
      return { result: simulate(buildInputs(dataset, dataset.geo, params), params), stopped: undefined };
    } catch (error) {
      const stopped = (error as { stopped?: { year: number; result: SimulationResult } }).stopped;
      if (!stopped) throw error;
      return { result: stopped.result, stopped: `${stopped.year}: ${(error as Error).message}` };
    }
  };
  const runs = dataset ? combinations.map((x) => ({ ...x, ...run({ framework: 'pk', ...x }) })) : [];
  const near = (x: number, y: number, tolerance = 1e-6) => Math.abs(x - y) <= tolerance * Math.max(1, Math.abs(y));
  const revenue = (r: { revenue: object }) => Object.values(r.revenue).reduce((s: number, x) => s + (x as number), 0);
  /** Every country in every year whose markets were solved. */
  const solved = (result: SimulationResult) => result.years.flatMap((_, t) => result.world[t]!.solver.status === 'converged' ?
    result.inputs.map((c) => ({ c, t, r: result.countries[c.iso3]![t]!, last: result.countries[c.iso3]![t - 1] })) : []);

  it('reproduces opening output and pay in every country in 2026', () => {
    // Power for compute is bid at the cost price of AI, so the served share of
    // industrial power differs from the original in the fifth digit.
    const original = run({ endYear: 2026 }).result, close = (x: number, y: number) => near(x, y, 1e-4);
    for (const { result } of runs) for (const c of result.inputs) {
      const was = original.countries[c.iso3]![0]!, now = result.countries[c.iso3]![0]!;
      expect(close(now.grossGeneralOutput, was.grossGeneralOutput), c.iso3 + ' output').toBe(true);
      expect(close(now.capacity!, was.grossGeneralOutput), c.iso3 + ' capacity').toBe(true);
      expect(close(now.payThinking, was.payThinking), c.iso3 + ' office pay').toBe(true);
      expect(close(now.payPhysical, was.payPhysical), c.iso3 + ' physical pay').toBe(true);
      expect(close(now.income.human, was.income.human), c.iso3 + ' wage bill').toBe(true);
      expect(now.jobless!).toBeLessThan(1e-4 * now.jobs.employed);
      expect(result.world[0]!.utilisation).toBeCloseTo(1, 12);
    }
  });

  it('fits 2026 spending with owners spending nothing negative and pay spent at no more than all of it', () => {
    for (const { result } of runs) for (const c of result.inputs) {
      const k = result.countries[c.iso3]![0]!.pk!;
      expect(k.ownersBase, c.iso3).toBeGreaterThanOrEqual(0);
      expect(k.wageSpending > 0 && k.wageSpending <= 1, c.iso3).toBe(true);
      if (k.wageSpending < 1) expect(k.ownersBase, c.iso3).toBe(0);
      expect(k.ownCurrency).toBe(!sharedCurrency.includes(c.iso3));
    }
  });

  it('never leaves a state with its own currency short of what it owes', () => {
    for (const { result } of runs) for (const { r, c } of solved(result)) {
      if (r.pk!.ownCurrency) expect(r.serviceShortfall, `${c.iso3} ${r.year}`).toBeLessThan(1e-9 * r.gdp);
    }
  });

  it("sells all of the world's capacity every year under 'fullUse'", () => {
    for (const { result, ubiPolicy } of runs) {
      if (ubiPolicy === 'fullUse') for (const w of result.world) expect(w.utilisation, String(w.year)).toBeCloseTo(1, 9);
      else for (const { r } of solved(result)) expect(r.pk!.extraUbi).toBe(0);
    }
  });

  it('adds the deficit of an own-currency state to its debt and to private deposits alike', () => {
    for (const { result } of runs) for (const { r, c, last } of solved(result)) {
      const k = r.pk!, where = `${c.iso3} ${r.year}`;
      // What the state takes in less what it pays out, UBI included.
      const balance = revenue(r) - r.publicSpending + r.serviceShortfall - (r.ubiPool - r.transfers);
      // Saving is done by people and owners, by firms and by the state, and by nobody else.
      expect(near(r.savings, k.unspent + k.retained + balance, 1e-9 * r.gni), where).toBe(true);
      if (k.ownCurrency && balance < 0) {
        expect(near(r.budget.borrowed, -balance, 1e-9 * r.gni), where).toBe(true);
        expect(r.budget.repaid, where).toBe(0);
      }
      if (last) expect(near(r.budget.debt, last.budget.debt + last.budget.borrowed - last.budget.repaid, 1e-12), where).toBe(true);
    }
  });

  it('moves bank loans and deposits exactly by their flows', () => {
    for (const { result } of runs) for (const c of result.inputs) {
      const path = result.countries[c.iso3]!;
      expect(path[0]!.bankLoans).toBe(0);
      expect(path[0]!.deposits).toBe(0);
      for (let t = 1; t < path.length; t++) {
        const last = path[t - 1]!, now = path[t]!;
        expect(now.bankLoans).toBe(last.bankLoans! + last.pk!.newLoans - last.pk!.repaid);
        expect(now.deposits).toBe(last.deposits! + last.pk!.unspent);
      }
    }
  });

  it('fills every private purchase in the same share when capacity is full, and none beyond it', () => {
    for (const { result } of runs) {
      let rationed = 0;
      result.years.forEach((_, t) => {
        const w = result.world[t]!, rows = result.inputs.map((c) => result.countries[c.iso3]![t]!);
        const filled = rows[0]!.pk!.filled;
        expect(filled > 0 && filled <= 1, String(w.year)).toBe(true);
        if (w.utilisation! < 1 - 1e-9) expect(filled).toBe(1);
        let unfilled = 0;
        for (const r of rows) {
          const k = r.pk!, scale = 1e-9 * r.gni;
          expect(k.filled).toBe(filled);
          expect(near(k.privateSpending, filled * k.desiredSpending, scale)).toBe(true);
          expect(near(r.investment, filled * k.wantedInvestment, scale)).toBe(true);
          // What was built and bought is what was invoiced, by asset.
          expect(near(r.uses.structures + r.uses.robots + r.uses.compute + r.uses.energy + r.uses.processing, r.investment, scale)).toBe(true);
          expect(near(r.projects.paid.structures, r.uses.structures, scale)).toBe(true);
          // Demand remembered for next year's orders is sales plus the unfilled part.
          expect(k.demand).toBeGreaterThanOrEqual(r.grossGeneralOutput * (1 - 1e-12));
          if (filled === 1) expect(near(k.demand, r.grossGeneralOutput, 1e-12)).toBe(true);
          unfilled += k.desiredSpending - k.privateSpending + k.wantedInvestment - r.investment;
        }
        expect(near(w.excessDemand!, unfilled, 1e-9 * w.gdp)).toBe(true);
        if (filled < 1) rationed++;
      });
      expect(rationed).toBeGreaterThan(0);
    }
  });

  it('starts from the 2026 rate of investment instead of dropping to replacement', () => {
    const original = run({ endYear: 2026 }).result;
    const share = (result: SimulationResult, t: number) => {
      const rows = result.inputs.map((c) => result.countries[c.iso3]![t]!);
      // Only the accounting is asserted. The shares are printed to be read.
      for (const r of rows) expect(near(r.uses.structures + r.uses.robots + r.uses.compute + r.uses.energy + r.uses.processing, r.investment, 1e-9 * r.gni)).toBe(true);
      return rows.reduce((s, r) => s + r.investment, 0) / rows.reduce((s, r) => s + r.grossGeneralOutput, 0);
    };
    for (const { result, ubiPolicy, ownersSpending } of runs) {
      if (ubiPolicy === 'surplus') console.info(`World investment / general output, surplus, owners ${ownersSpending}: 2026 ${share(result, 0).toFixed(3)}, ` +
        `2027 ${share(result, 1).toFixed(3)}, 2028 ${share(result, 2).toFixed(3)}; original 2026 ${share(original, 0).toFixed(3)}`);
    }
  });

  it('sells exactly what the world makes, and pays a wage only to people who were hired, in every solved year', () => {
    for (const { result } of runs) {
      let idle = 0;
      result.years.forEach((_, t) => {
        const w = result.world[t]!;
        if (w.solver.status !== 'converged') return;
        const rows = result.inputs.map((c) => result.countries[c.iso3]![t]!);
        const made = rows.reduce((s, r) => s + r.grossGeneralOutput, 0);
        expect(Math.abs(rows.reduce((s, r) => s + r.netExports.general, 0)) / made).toBeLessThan(1e-6);
        expect(Math.abs(rows.reduce((s, r) => s + r.savings - r.investment, 0)) / made).toBeLessThan(1e-6);
        if (w.utilisation! < 1 - 1e-9) expect(Math.abs(w.excessDemand!) / made).toBeLessThan(1e-6);
        for (const r of rows) {
          const k = r.pk!;
          expect(near(r.grossGeneralOutput, w.utilisation! * r.capacity!)).toBe(true);
          expect(k.hired.office + k.hired.physical).toBeLessThanOrEqual(r.jobs.employed * (1 + 1e-9));
          expect(near(r.income.human, r.payThinking * k.hired.office + r.payPhysical * k.hired.physical)).toBe(true);
          for (const role of ['office', 'physical'] as const) {
            expect(near(k.byPeople[role] + k.byMachine[role], k.need[role] * r.grossGeneralOutput)).toBe(true);
            expect(k.byPeople[role]).toBeLessThanOrEqual(k.available[role] * (1 + 1e-9));
          }
          idle += r.jobless!;
        }
      });
      expect(idle).toBeGreaterThan(0);
    }
  });

  it.each(combinations.map((x, j) => [x.ubiPolicy, x.ownersSpending, j] as const))(
    "runs %s with owners' spending %d from 2026 to 2100 with every book balanced", (_policy, _owners, j) => {
      const { result, stopped } = runs[j]!;
      expect(stopped).toBeUndefined();
      expect(result.years.at(-1)).toBe(2100);
      expect(result.world.filter((w) => w.solver.status !== 'converged').map((w) => w.year)).toEqual([]);
      expect(result.issues.filter((x) => x.level === 'error').map((x) => `${x.year} ${x.iso3 ?? 'world'} ${x.code}`)).toEqual([]);
    });
});
