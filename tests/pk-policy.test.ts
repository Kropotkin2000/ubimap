import { describe, expect, it } from 'vitest';
import type { PkAccount } from '../src/model/pk';
import { dataset, faults, near, run, solved, within } from './pk-run';

describe.runIf(dataset)("policies in the 'pk' framework", () => {
  it('pays the guaranteed UBI by taxing owners for what is not paid anyway, whether they spend or save', () => {
    for (const ownersSpending of [0, 1]) for (const guaranteedUbi of [0.2, 0.4]) {
      const done = run({ ownersSpending, guaranteedUbi, endYear: 2045 });
      expect(faults(done)).toEqual([]);
      let levied = 0;
      for (const { r, last, where } of solved(done.result)) {
        const k = r.pk!, close = 1e-6 * r.gni;
        if (!last) { expect(k.levy, where).toBe(0); continue; }
        expect(k.levy >= 0 && k.levy <= k.leviable + close, where).toBe(true);
        // Short of the guarantee only where owners have nothing left to take.
        if (r.ubiPool < k.guarantee - close) expect(within(k.levy, k.leviable, 1e-9 * r.gni), where).toBe(true);
        if (k.levy > close) expect(r.ubiPool <= k.guarantee + close, where).toBe(true);
        levied += k.levy;
      }
      expect(levied).toBeGreaterThan(0);
    }
  }, 600_000);

  it('lets owners leave a levy with their money, or build the next plants elsewhere, but moves no plant that stands', () => {
    for (const levyAtSource of [false, true]) {
      const done = run({ ownersSpending: 1, guaranteedUbi: 0.5, guaranteedBy: 'USA', ownersMobile: 0.5, levyAtSource, endYear: 2045 });
      const { result } = done;
      expect(faults(done)).toEqual([]);
      let left = 0, out = 0;
      for (const { r, c, last, where } of solved(result)) {
        const k = r.pk!;
        if (c.iso3 !== 'USA') {
          expect(k.levy, where).toBe(0);
          expect(k.left, where).toBe(0);
          // Others gain what the US loses, and give it back when it returns.
          const home = result.countries.USA![r.year - 2026]!.pk!.moneyOut;
          expect(k.moneyOut * home <= 0 && k.plantOut <= 0, where).toBe(true);
          continue;
        }
        const rate = last && last.pk!.leviable > 0 ? last.pk!.levy / last.pk!.leviable : 0;
        expect(near(k.left, levyAtSource ? 0 : 0.5 * rate, 1e-12), where).toBe(true);
        if (levyAtSource) expect(k.moneyOut, where).toBe(0); else expect(k.plantOut, where).toBe(0);
        // What stands wears out where it is, or is shut where its firm failed, and goes no faster than that.
        const wear = c.fixedAssets?.wear ?? result.params.depreciation.structures;
        if (last) expect(r.capitalStock, where).toBeGreaterThan(last.capitalStock * (1 - wear) * (1 - last.pk!.closed) * (1 - 1e-9));
        left += k.left + k.moneyOut;
        out += k.plantOut;
      }
      expect(levyAtSource ? out : left).toBeGreaterThan(0);
    }
  }, 600_000);

  it('stops spending at enough, and adds no UBI that would only be saved', () => {
    const done = run({ stateUbi: 'fill', enough: 1.5, endYear: 2060 }), { result } = done;
    expect(faults(done)).toEqual([]);
    const us = result.countries.USA![0]!, most = 1.5 * us.pk!.privateSpending / us.pop;
    let satisfied = 0;
    for (const { r, last, where } of solved(result)) {
      if (!last) continue;
      const each = r.pk!.desiredSpending / r.pop / r.priceIndex;
      expect(each, where).toBeLessThanOrEqual(most * (1 + 1e-5));
      if (r.pk!.satisfied) { satisfied++; expect(near(each, most, 1e-5), where).toBe(true); }
    }
    expect(satisfied).toBeGreaterThan(0);
  }, 600_000);

  it('lets euro states add UBI as others do once the central bank stands behind them', () => {
    const done = run({ stateUbi: 'fill', euroBacked: true, endYear: 2045 });
    expect(faults(done)).toEqual([]);
    expect(done.result.countries.DEU!.some((r) => r.pk!.extraUbi > 0)).toBe(true);
    expect(done.result.countries.ECU!.every((r) => r.pk!.extraUbi === 0)).toBe(true);
  }, 600_000);

  it('has machines do more of the work, and people less, when they are able to do more of it', () => {
    const share = (automatableMax: number) => {
      const done = run({ stateUbi: 'fill', automatableMax, endYear: 2060 });
      expect(faults(done)).toEqual([]);
      const rows = done.result.inputs.flatMap((c) => done.result.countries[c.iso3]!);
      const mean = (f: (k: PkAccount) => number) => rows.reduce((s, r) => s + f(r.pk!), 0) / rows.length;
      return (['office', 'physical'] as const).map((role) => mean((k) => k.byMachine[role] / (k.byMachine[role] + k.byPeople[role])));
    };
    const some = share(0.95), all = share(0.999);
    expect(all[0]!).toBeGreaterThan(some[0]!);
    expect(all[1]!).toBeGreaterThan(some[1]!);
  }, 600_000);
});
