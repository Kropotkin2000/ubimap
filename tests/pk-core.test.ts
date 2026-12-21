import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildInputs, makeParams, simulate, type SimulationResult } from '../src/model';
import { bargain, firmCredit, ownersLeaving, plantLeaving, type PkAccount } from '../src/model/pk';
import { currencyOf, sharedCurrency } from '../src/data/currency';

const file = 'data/build/dataset.json';
const combinations = [{ ownersSpending: 0, passThrough: 0 }, { ownersSpending: 1, passThrough: 0 },
  { ownersSpending: 0, passThrough: 1 }, { ownersSpending: 1, passThrough: 1 }] as const;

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
  /** Apart by no more than an amount, where `near` allows a share. */
  const within = (x: number, y: number, most: number) => Math.abs(x - y) <= most;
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

  it('fits 2026 spending with savers spending at least the middle share of wealth and pay spent at no more than all of it', () => {
    for (const { result } of runs) for (const c of result.inputs) {
      const k = result.countries[c.iso3]![0]!.pk!;
      const all = result.inputs.map((x) => result.countries[x.iso3]![0]!.pk!.wealthSpending), least = Math.min(...all);
      expect(least).toBeGreaterThan(0);
      expect(k.wageSpending > 0 && k.wageSpending <= 1, c.iso3).toBe(true);
      // Part of pay is saved only where savers had to be given the middle country's share.
      if (k.wageSpending < 1) expect(k.wealthSpending, c.iso3).toBe(least);
      expect(k.ownCurrency).toBe(!sharedCurrency.includes(c.iso3));
    }
  });

  it('never leaves a state with its own currency short of what it owes', () => {
    for (const { result } of runs) for (const { r, c } of solved(result)) {
      if (r.pk!.ownCurrency) expect(r.serviceShortfall, `${c.iso3} ${r.year}`).toBeLessThan(1e-9 * r.gdp);
    }
  });

  it("sells all of the world's capacity until people somewhere have enough, with UBI from own-currency states filling the gap and no other UBI from them", () => {
    for (const { result } of runs) {
      let paid = 0;
      result.world.forEach((w, t) => {
        const content = result.inputs.some((c) => result.countries[c.iso3]![t]!.pk!.satisfied);
        if (!content) expect(w.utilisation, String(w.year)).toBeCloseTo(1, 9);
      });
      for (const { r, c } of solved(result)) {
        const k = r.pk!, where = `${c.iso3} ${r.year}`;
        expect(k.extraUbi, where).toBeGreaterThanOrEqual(0);
        if (!k.ownCurrency) expect(k.extraUbi, where).toBe(0);
        // Its whole UBI is the amount that fills capacity. It is nothing when sales already do.
        else expect(within(r.ubiPool - r.transfers, k.extraUbi, 1e-9 * r.gni), where).toBe(true);
        if (k.filled < 1) expect(k.extraUbi, where).toBe(0);
        paid += k.extraUbi;
      }
      expect(paid).toBeGreaterThan(0);
    }
  });

  it('keeps schedules and the workforce as in 2026 whatever UBI is paid', () => {
    for (const { result } of runs) {
      let ubi = 0;
      for (const { r, c } of solved(result)) {
        const where = `${c.iso3} ${r.year}`;
        expect(r.jobs.officeSchedule, where).toBe(1);
        expect(r.jobs.physicalSchedule, where).toBe(1);
        expect(r.jobs.inactive, where).toBe(0);
        expect(near(r.laborForce, r.jobs.potential, 1e-12), where).toBe(true);
        expect(near(r.hoursShare, 1, 1e-12), where).toBe(true);
        // The share between jobs stays at its opening value: nobody leaves work or search because of UBI.
        expect(near(r.jobs.unemployment, c.work.unemployment, 1e-9), where).toBe(true);
        ubi += r.ubiPool;
      }
      expect(ubi).toBeGreaterThan(0);
    }
  });

  it('moves people without work to the kind that is short of people, as many as are needed and no others', () => {
    for (const { result } of runs) {
      let movers = 0;
      for (const { r, c, last } of solved(result)) {
        if (!last) continue;
        const s = last.pk!.short, where = `${c.iso3} ${r.year}`;
        const moved = s.office > 0 && s.physical < 0 ? Math.min(s.office, -s.physical) :
          s.physical > 0 && s.office < 0 ? -Math.min(s.physical, -s.office) : 0;
        const office = (y: typeof r) => y.jobs.employed * y.thinkerShare / y.jobs.potential;
        const physical = (y: typeof r) => y.jobs.employed * (1 - y.thinkerShare) / y.jobs.potential;
        expect(near(office(r), office(last) + moved, 1e-9), where).toBe(true);
        expect(near(physical(r), physical(last) - moved, 1e-9), where).toBe(true);
        // After the move no kind is still short while the other still has people without work.
        expect(s.office - moved > 1e-12 && s.physical + moved < -1e-12, where).toBe(false);
        expect(s.physical + moved > 1e-12 && s.office - moved < -1e-12, where).toBe(false);
        movers += Math.abs(moved);
      }
      expect(movers).toBeGreaterThan(0);
    }
  });

  it('orders the same in 2026 whatever return or country premium an investor would ask', () => {
    const plain = run({ framework: 'pk', endYear: 2026 }).result;
    const dear = run({ framework: 'pk', endYear: 2026, riskPremiumMax: 0.5 }).result;
    for (const c of plain.inputs) {
      const a = plain.countries[c.iso3]![0]!, b = dear.countries[c.iso3]![0]!;
      expect(b.pk!.wantedInvestment, c.iso3).toBe(a.pk!.wantedInvestment);
      expect(b.projects.paid, c.iso3).toEqual(a.projects.paid);
      expect(b.energy.projectReturn, c.iso3).toBeGreaterThanOrEqual(a.energy.projectReturn);
    }
    expect(dear.inputs.some((c) => dear.countries[c.iso3]![0]!.energy.projectReturn > plain.countries[c.iso3]![0]!.energy.projectReturn)).toBe(true);
  });

  it('orders no more new power than the loads expected need beyond what exists and is on order', () => {
    for (const { result } of runs) {
      let met = 0, wanted = 0;
      for (const { r, c } of solved(result)) {
        const { needed, sited } = r.pk!.power;
        expect(needed, `${c.iso3} ${r.year}`).toBeGreaterThanOrEqual(0);
        expect(sited, `${c.iso3} ${r.year}`).toBeLessThanOrEqual(needed * (1 + 1e-9) + 1e-9);
        if (needed > 0) wanted++;
        if (needed > 0 && sited >= needed * (1 - 1e-9)) met++;
      }
      // Sites, fuel and connections can leave part of a need unmet. Most are met in full.
      expect(met).toBeGreaterThan(wanted / 2);
    }
  });

  it('values a share at its 2026 value times the profit made on it over that made in 2026', () => {
    for (const { result } of runs) for (const c of result.inputs) {
      const path = result.countries[c.iso3]!, first = path[0]!.stock;
      for (const r of path.slice(1)) {
        expect(within(r.stock.price * first.earningsPerShare, first.price * Math.max(0, r.stock.earningsPerShare), 1e-9 * first.price * first.earningsPerShare), `${c.iso3} ${r.year}`).toBe(true);
        expect(r.stock.issuance).toBe(0);
        expect(r.stock.shares).toBe(first.shares);
      }
    }
  });

  it('adds the deficit of an own-currency state to its debt and to private deposits alike', () => {
    for (const { result } of runs) for (const { r, c, last } of solved(result)) {
      const k = r.pk!, where = `${c.iso3} ${r.year}`;
      // What the state takes in less what it pays out, UBI included.
      const balance = revenue(r) - r.publicSpending + r.serviceShortfall - (r.ubiPool - r.transfers);
      // Saving is done by people and owners, by firms and by the state, and by nobody else.
      expect(within(r.savings, k.unspent + k.retained + balance, 1e-9 * r.gni), where).toBe(true);
      if (k.ownCurrency && balance < 0) {
        expect(within(r.budget.borrowed, -balance, 1e-9 * r.gni), where).toBe(true);
        expect(r.budget.repaid, where).toBe(0);
      }
      if (last) expect(near(r.budget.debt * k.priceChange, last.budget.debt + last.budget.borrowed - last.pk!.drawn - last.budget.repaid, 1e-12), where).toBe(true);
    }
  });

  it('moves bank loans and deposits exactly by their flows, and by prices, since both are fixed in money', () => {
    for (const { result } of runs) for (const c of result.inputs) {
      const path = result.countries[c.iso3]!;
      expect(path[0]!.bankLoans).toBeGreaterThanOrEqual(0);
      expect(path[0]!.deposits).toBe(path[0]!.budget.debt + path[0]!.bankLoans!);
      for (let t = 1; t < path.length; t++) {
        const last = path[t - 1]!, now = path[t]!;
        expect(now.bankLoans).toBe((last.bankLoans! + last.pk!.newLoans - last.pk!.repaid - last.pk!.lost) / now.pk!.priceChange);
        const abroad = now.pk!.abroad;
        expect(near(now.deposits!, (last.deposits! + last.pk!.unspent - last.pk!.lost - abroad) / now.pk!.priceChange + abroad, 1e-12)).toBe(true);
        expect(now.pk!.priceLevel).toBe(last.pk!.priceLevel * now.pk!.priceChange);
      }
    }
  });

  it('leaves no debt without an owner and no asset without a debtor', () => {
    for (const { result } of runs) for (const { r, c, last } of solved(result)) {
      const k = r.pk!, where = `${c.iso3} ${r.year}`, gross = r.deposits! + k.stateCash;
      expect(Math.abs(gross - r.bankLoans! - r.budget.debt - k.abroad), where).toBeLessThan(1e-9 * Math.max(gross, r.gni));
      // Firms borrow what they lack and pay out what they do not need, so no money stays idle in them.
      expect(within(k.retained + k.newLoans, r.investment + k.repaid, 1e-6 * r.gni), where).toBe(true);
      expect(Math.min(k.returned, k.newLoans), where).toBeLessThan(1e-6 * r.gni);
      if (last) expect(within(k.abroad, last.pk!.abroad + last.currentAccount, 1e-9 * r.gni), where).toBe(true);
    }
  });

  it('fills private purchases in one share where capacity is full, and in less only where foreigners lend no more', () => {
    for (const { result } of runs) {
      let rationed = 0;
      result.years.forEach((_, t) => {
        const w = result.world[t]!, rows = result.inputs.map((c) => result.countries[c.iso3]![t]!);
        const full = rows[0]!.pk!.capacityFilled;
        expect(full > 0 && full <= 1, String(w.year)).toBe(true);
        if (w.utilisation! < 1 - 1e-9) expect(full).toBe(1);
        let unfilled = 0;
        for (const r of rows) {
          const k = r.pk!, scale = 1e-9 * r.gni, filled = k.filled;
          expect(k.capacityFilled).toBe(full);
          expect(filled).toBeLessThanOrEqual(full);
          // What a country buys beyond its own earnings is lent to it. Profit foreigners earn there can stay invested.
          const beyond = Math.min(0, r.foreignIncome) - r.currentAccount;
          if (filled < full) expect(within(beyond, k.lent, 1e-6 * r.gni), `${w.year}`).toBe(true);
          if (k.extraUbi > 0) expect(beyond).toBeLessThanOrEqual(k.lent + 1e-6 * r.gni);
          expect(near(k.privateSpending, filled * k.desiredSpending, scale)).toBe(true);
          expect(near(r.investment, filled * k.wantedInvestment, scale)).toBe(true);
          // What was built and bought is what was invoiced, by asset.
          expect(near(r.uses.structures + r.uses.robots + r.uses.compute + r.uses.energy + r.uses.processing, r.investment, scale)).toBe(true);
          expect(near(r.projects.paid.structures, r.uses.structures, scale)).toBe(true);
          // Demand remembered for next year's orders is sales plus the unfilled part.
          expect(k.demand).toBeGreaterThanOrEqual(r.grossGeneralOutput * (1 - 1e-12));
          if (full === 1) expect(near(k.demand, r.grossGeneralOutput, 1e-12)).toBe(true);
          unfilled += (1 - full) * (k.desiredSpending + k.wantedInvestment);
        }
        expect(near(w.excessDemand!, unfilled, 1e-9 * w.gdp)).toBe(true);
        rationed += rows.filter((r) => r.pk!.filled < full).length;
      });
      expect(rationed).toBeGreaterThan(0);
    }
  });

  it('raises prices by what was ordered beyond what could be bought, and by nothing else while owners keep all savings', () => {
    for (const { result, passThrough } of runs) for (const { r, c, last } of solved(result)) {
      const k = r.pk!, where = `${c.iso3} ${r.year}`;
      if (!last) { expect(k.priceLevel, where).toBe(1); continue; }
      if (passThrough) continue;
      expect(k.payGain, where).toBe(1);
      if (k.ownCurrency) expect(near(k.priceChange, 1 / last.pk!.filled, 1e-12), where).toBe(true);
    }
  });

  it('pays at least last year’s UBI as far as sales cover it, never less than food, and lets the 2026 pay stand where that was lower', () => {
    for (const { result } of runs) for (const { r, c, last } of solved(result)) {
      const k = r.pk!, open = result.countries[c.iso3]![0]!, where = `${c.iso3} ${r.year}`;
      if (!last) { expect(k.floor, where).toEqual({ office: 0, physical: 0 }); continue; }
      const ubi = last.ubiPool / last.pop;
      const paid = { office: r.payThinking / r.jobs.officeSchedule, physical: r.payPhysical / r.jobs.physicalSchedule };
      const opening = { office: open.payThinking, physical: open.payPhysical };
      for (const role of ['office', 'physical'] as const) {
        expect(k.floor[role] >= ubi * (1 - 1e-12), where).toBe(true);
        expect(paid[role] >= k.least[role] * (1 - 1e-9), where).toBe(true);
        if (k.afforded === 1) expect(paid[role] >= k.floor[role] * (1 - 1e-9), where).toBe(true);
        expect(k.floor[role] <= Math.max(ubi, opening[role]) * (1 + 1e-9), where).toBe(true);
      }
    }
  });

  it('has machines do no less of the work when they are able to do more of it', () => {
    const share = (automatableMax: number) => {
      const { result } = run({ framework: 'pk', automatableMax, endYear: 2075 });
      // Shares swing from year to year with investment, so compare the mean of all years.
      const rows = result.inputs.flatMap((c) => result.countries[c.iso3]!);
      const mean = (f: (k: PkAccount) => number) => rows.reduce((s, r) => s + f(r.pk!), 0) / rows.length;
      return (['office', 'physical'] as const).map((role) => mean((k) => k.byMachine[role] / (k.byMachine[role] + k.byPeople[role])));
    };
    const some = share(0.95), all = share(0.999);
    expect(all[0]!).toBeGreaterThan(some[0]!);
    expect(all[1]!).toBeGreaterThan(some[1]!);
  }, 240_000);

  it('pays the guaranteed UBI by taxing owners for what is not paid anyway, whether they spend or save', () => {
    for (const ownersSpending of [0, 1]) for (const guaranteedUbi of [0.2, 0.4]) {
      const { result, stopped } = run({ framework: 'pk', ownersSpending, guaranteedUbi, endYear: 2060 });
      expect(stopped).toBeUndefined();
      expect(result.issues.filter((x) => x.level === 'error')).toEqual([]);
      let levied = 0;
      for (const { r, c, last } of solved(result)) {
        const k = r.pk!, where = `${c.iso3} ${r.year}`, close = 1e-6 * r.gni;
        if (!last) { expect(k.levy, where).toBe(0); continue; }
        expect(k.levy >= 0 && k.levy <= k.leviable + close, where).toBe(true);
        // Short of the guarantee only where owners have nothing left to take.
        if (r.ubiPool < k.guarantee - close) expect(within(k.levy, k.leviable, 1e-9 * r.gni), where).toBe(true);
        if (k.levy > close) expect(r.ubiPool <= k.guarantee + close, where).toBe(true);
        levied += k.levy;
      }
      expect(levied).toBeGreaterThan(0);
    }
  }, 240_000);

  it('lets owners leave a levy with their money, or build the next plants elsewhere, but moves no plant that stands', () => {
    for (const levyAtSource of [false, true]) {
      const { result, stopped } = run({ framework: 'pk', ownersSpending: 1, guaranteedUbi: 0.5, guaranteedBy: 'USA', ownersMobile: 0.5, levyAtSource, endYear: 2060 });
      expect(stopped).toBeUndefined();
      expect(result.issues.filter((x) => x.level === 'error')).toEqual([]);
      let left = 0, out = 0;
      for (const { r, c, last } of solved(result)) {
        const k = r.pk!, where = `${c.iso3} ${r.year}`;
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
        expect(k.lent, where).toBeGreaterThanOrEqual(0);
        // What stands wears out where it is, and goes no faster than that.
        if (last) expect(r.capitalStock, where).toBeGreaterThan(last.capitalStock * (1 - (c.fixedAssets?.wear ?? result.params.depreciation.structures) - 1e-9));
        left += k.left + k.moneyOut;
        out += k.plantOut;
      }
      expect(levyAtSource ? out : left).toBeGreaterThan(0);
    }
  }, 240_000);

  it('sends owners where least is taken, and new plant where it saves most on the largest market', () => {
    expect(ownersLeaving([0.5, 0.1, 0.1], 0.5)).toEqual([0.2, 0, 0]);
    const [high, middle, none] = plantLeaving([0.6, 0.3, 0], [1, 1, 3], 1);
    expect(none!.share).toBe(0);
    expect(middle!.to).toEqual([0, 0, 1]);
    expect(middle!.share).toBeCloseTo(0.3, 12);
    expect(high!.to[1]).toBeCloseTo(0.3 / 2.1, 12);
    expect(high!.share).toBeCloseTo((0.3 * 0.3 + 1.8 * 0.6) / 2.1, 12);
  });

  it('lets sales fall short, and people lose work, where states do not fill the gap', () => {
    const filled = run({ framework: 'pk', endYear: 2045 }).result;
    const u = (r: SimulationResult, t: number) => r.world[t]!.utilisation!;
    const t = 7, made = (r: SimulationResult, at: number) => r.inputs.reduce((s, c) => s + r.countries[c.iso3]![at]!.grossGeneralOutput, 0);
    const idle = (r: SimulationResult, at: number) => r.inputs.reduce((s, c) => s + r.countries[c.iso3]![at]!.jobless!, 0);
    for (const [stateUbi, stateUbiShare] of [['none', 0.3], ['fixed', 0.3]] as const) {
      const { result, stopped } = run({ framework: 'pk', stateUbi, stateUbiShare, endYear: 2045 });
      expect(stopped).toBeUndefined();
      expect(result.issues.filter((x) => x.level === 'error')).toEqual([]);
      expect(result.world.every((w) => w.solver.status === 'converged')).toBe(true);
      expect(u(result, t)).toBeLessThan(1);
      expect(u(filled, t)).toBeCloseTo(1, 6);
      expect(made(result, t)).toBeLessThan(made(filled, t));
      expect(idle(result, t)).toBeGreaterThan(idle(filled, t));
      if (stateUbi === 'none') for (const { r } of solved(result)) expect(r.pk!.extraUbi).toBe(0);
    }
  }, 240_000);

  it('stops spending at enough, and adds no UBI that would only be saved', () => {
    const { result, stopped } = run({ framework: 'pk', enough: 2, endYear: 2065 });
    expect(stopped).toBeUndefined();
    expect(result.issues.filter((x) => x.level === 'error')).toEqual([]);
    const us = result.countries.USA![0]!, most = 2 * us.pk!.privateSpending / us.pop;
    let satisfied = 0;
    for (const { r, c, last } of solved(result)) {
      if (!last) continue;
      const each = r.pk!.desiredSpending / r.pop / r.priceIndex;
      expect(each, `${c.iso3} ${r.year}`).toBeLessThanOrEqual(most * (1 + 1e-6));
      if (r.pk!.satisfied) { satisfied++; expect(near(each, most, 1e-5), `${c.iso3} ${r.year}`).toBe(true); }
    }
    expect(satisfied).toBeGreaterThan(0);
  }, 240_000);

  it('spends out of wealth in the share of 2026, and loses savers what firms cannot pay back', () => {
    let lost = 0, refused = 0;
    for (const { result } of runs) for (const { r, c } of solved(result)) {
      const k = r.pk!, first = result.countries[c.iso3]![0]!.pk!, where = `${c.iso3} ${r.year}`;
      expect(k.wealthSpending, where).toBe(first.wealthSpending);
      expect(near(k.ownersBase, k.wealthSpending * k.wealth, 1e-9), where).toBe(true);
      // Firms pay interest in full or lose part of their loans, never both.
      if (k.lost === 0) expect(near(k.loanInterest, k.rate * r.bankLoans!, 1e-9), where).toBe(true);
      else expect(k.loanInterest, where).toBeLessThan(k.rate * r.bankLoans!);
      lost += k.lost;
      refused += k.refused;
    }
    expect(lost).toBeGreaterThan(0);
    expect(refused).toBeGreaterThan(0);
  });

  it('bargains pay down with people out of work and up where people are short', () => {
    expect(bargain(1 / 3, 0, 0, 100, 20, 150)).toBe(1);
    expect(bargain(1 / 3, 0.3, 0, 100, 20, 150)).toBeCloseTo(1 - 0.08, 12);
    expect(bargain(1 / 3, 0.3, 0, 20, 20, 150)).toBe(1);
    expect(bargain(1 / 3, 0, 1, 100, 20, 160)).toBeCloseTo(1.1, 12);
  });

  it('lends to firms up to what their earnings can serve, and less at a higher rate', () => {
    // 100 of loans at 5% with a tenth repaid cost 15. Earnings of 30 can serve 200.
    const ample = firmCredit(30, 100, 0.05, 0.1);
    expect([ample.interest, ample.repaid, ample.lost]).toEqual([5, 10, 0]);
    expect(ample.room).toBeCloseTo(200 - 90, 9);
    expect(firmCredit(30, 100, 0.10, 0.1).room).toBeLessThan(ample.room);
    const short = firmCredit(7.5, 100, 0.05, 0.1);
    expect(short.lost).toBeCloseTo(50, 9);
    expect(short.interest + short.repaid).toBeCloseTo(7.5, 9);
    expect(short.room).toBeCloseTo(50 - 45, 9);
  });

  it('uses one price for all who use a currency', () => {
    for (const { result } of runs) result.years.forEach((_, t) => {
      for (const money of ['EUR', 'USD']) {
        const levels = new Set(result.inputs.filter((c) => currencyOf(c.iso3) === money).map((c) => result.countries[c.iso3]![t]!.pk!.priceLevel));
        expect(levels.size).toBe(1);
      }
    });
  });

  it('lets prices follow cost, and pay for work no machine can do gain what prices lose', () => {
    const [kept, , passed] = runs;
    for (const iso of ['USA', 'DEU', 'JPN']) {
      const a = kept!.result.countries[iso]!, b = passed!.result.countries[iso]!;
      const t = a.findIndex((r) => r.year === 2036);
      expect(b[t]!.pk!.priceLevel).toBeLessThan(a[t]!.pk!.priceLevel);
      expect(b[t]!.payThinking).toBeGreaterThan(a[t]!.payThinking);
      // What prices lose to cheaper production, money pay already agreed gains. Overspending moves both alike.
      b.slice(1).forEach((r, t) => {
        if (r.pk!.ownCurrency) expect(near(r.pk!.priceChange * r.pk!.payGain, 1 / b[t]!.pk!.filled, 1e-9), `${iso} ${r.year}`).toBe(true);
      });
    }
  });

  it('pays interest on public debt to those who hold it and buys nothing with it', () => {
    for (const { result } of runs) {
      let paid = 0;
      for (const { r, c } of solved(result)) {
        const k = r.pk!, where = `${c.iso3} ${r.year}`;
        expect(k.bondIncome <= r.budget.interest * (1 + 1e-12), where).toBe(true);
        if (k.ownCurrency) expect(k.bondIncome, where).toBe(r.budget.interest);
        // All consumption is private purchases and public services. Interest is neither.
        const services = r.publicSpending - r.budget.interest - Math.max(0, r.serviceShortfall - (r.budget.interest - k.bondIncome));
        expect(within(r.consumption, k.privateSpending + services, 1e-8 * r.gni), where).toBe(true);
        paid += k.bondIncome;
      }
      expect(paid).toBeGreaterThan(0);
    }
  });

  it('lets euro states add UBI as others do once the central bank stands behind them', () => {
    const { result, stopped } = run({ framework: 'pk', euroBacked: true });
    expect(stopped).toBeUndefined();
    expect(result.issues.filter((x) => x.level === 'error')).toEqual([]);
    expect(result.countries.DEU!.some((r) => r.pk!.extraUbi > 0)).toBe(true);
    expect(result.countries.ECU!.every((r) => r.pk!.extraUbi === 0)).toBe(true);
  }, 120_000);

  it('runs to 2100 with machines able to do 99% and 99.9% of tasks', () => {
    for (const automatableMax of [0.99, 0.999]) for (const passThrough of [0, 1]) {
      const { result, stopped } = run({ framework: 'pk', automatableMax, passThrough });
      expect(stopped).toBeUndefined();
      expect(result.issues.filter((x) => x.level === 'error').map((x) => `${x.year} ${x.iso3 ?? 'world'} ${x.code}`)).toEqual([]);
    }
  }, 240_000);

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

  it.each(combinations.map((x, j) => [x.ownersSpending, x.passThrough, j] as const))(
    "runs with owners' spending %d and savings passed on %d from 2026 to 2100 with every year solved and every book balanced", (_owners, _passed, j) => {
      const { result, stopped } = runs[j]!;
      expect(stopped).toBeUndefined();
      expect(result.years.at(-1)).toBe(2100);
      expect(result.world.filter((w) => w.solver.status !== 'converged').map((w) => w.year)).toEqual([]);
      expect(result.issues.filter((x) => x.level === 'error').map((x) => `${x.year} ${x.iso3 ?? 'world'} ${x.code}`)).toEqual([]);
    });
});
