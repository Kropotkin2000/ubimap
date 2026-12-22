import { describe, expect, it } from 'vitest';
import { bargain, firmCredit, ownersLeaving, plantLeaving, revalue, shareValue } from '../src/model/pk';
import { currencyOf, sharedCurrency } from '../src/data/currency';
import { dataset, faults, near, revenue, run, solved, within } from './pk-run';

const roles = ['office', 'physical'] as const;

describe('the rules of the \'pk\' framework', () => {
  it('sends owners where least is taken, and new plant where it saves most on the largest market', () => {
    expect(ownersLeaving([0.5, 0.1, 0.1], 0.5)).toEqual([0.2, 0, 0]);
    const [high, middle, none] = plantLeaving([0.6, 0.3, 0], [1, 1, 3], 1);
    expect(none!.share).toBe(0);
    expect(middle!.to).toEqual([0, 0, 1]);
    expect(middle!.share).toBeCloseTo(0.3, 12);
    expect(high!.to[1]).toBeCloseTo(0.3 / 2.1, 12);
    expect(high!.share).toBeCloseTo((0.3 * 0.3 + 1.8 * 0.6) / 2.1, 12);
  });

  it('bargains pay down with people out of work and up where people are short', () => {
    expect(bargain(1 / 3, 0, 0, 100, 20, 150)).toBe(1);
    expect(bargain(1 / 3, 0.3, 0, 100, 20, 150)).toBeCloseTo(1 - 0.08, 12);
    expect(bargain(1 / 3, 0.3, 0, 20, 20, 150)).toBe(1);
    expect(bargain(1 / 3, 0, 1, 100, 20, 160)).toBeCloseTo(1.1, 12);
  });

  it('lends up to what earnings can serve, less at a higher rate, on worse expectations or with a wider margin of safety', () => {
    // 100 of loans at 5% with a tenth repaid cost 15. Earnings of 30 can serve 200.
    const ample = firmCredit(30, 100, 0.05, 0.1);
    expect([ample.interest, ample.repaid, ample.lost]).toEqual([5, 10, 0]);
    expect(ample.room).toBeCloseTo(200 - 90, 9);
    expect(firmCredit(30, 100, 0.10, 0.1).room).toBeLessThan(ample.room);
    expect(firmCredit(30, 100, 0.05, 0.1, 24).room).toBeCloseTo(160 - 90, 9);
    expect(firmCredit(30, 100, 0.05, 0.1, 30, 0.2).room).toBeCloseTo(160 - 90, 9);
    const short = firmCredit(7.5, 100, 0.05, 0.1);
    expect(short.lost).toBeCloseTo(50, 9);
    expect(short.interest + short.repaid).toBeCloseTo(7.5, 9);
    expect(short.room).toBeCloseTo(50 - 45, 9);
  });

  it('prices shares up with profit and with money looking for a home, and down with the interest rate', () => {
    const at = (profit: number, money: number, rate = 0) => shareValue(profit, money, rate, 0.06, 2);
    expect(at(12, 100)).toBeCloseTo(200, 9);
    expect(at(24, 100)).toBeGreaterThan(at(12, 100));
    expect(at(12, 200)).toBeGreaterThan(at(12, 100));
    expect(at(12, 100, 0.02)).toBeLessThan(at(12, 100));
    expect(at(0, 100)).toBe(0);
  });

  it('makes debts heavier when prices fall, and keeps every asset someone\'s debt', () => {
    const x = { deposits: 150, stateCash: 10, bankFunds: 10, loans: 100, debt: 80, household: 20 };
    const y = revalue(x, -30, 0.8);
    // A sixth of what firms and the state owe is owed abroad, in other money.
    expect(y.loans).toBeCloseTo(100 * (150 / 180 / 0.8 + 30 / 180), 9);
    expect(y.household).toBeCloseTo(25, 9);
    expect(y.deposits + y.stateCash + y.bankFunds).toBeCloseTo(y.loans + y.debt + y.household - 30, 9);
  });
});

describe.runIf(dataset)("the 'pk' framework on the real dataset", () => {
  const endYear = 2050;
  type Run = ReturnType<typeof run>;
  const runs = dataset ? ([{}, { stateUbi: 'fixed' }, { stateUbi: 'fill' }, { stateUbi: 'fill', ownersSpending: 1, passThrough: 0 }] as const)
    .map((x) => ({ policy: 'stateUbi' in x ? x.stateUbi : 'none', kept: 'passThrough' in x, ...run({ endYear, ...x }) })) : [];
  const [none, , fill] = runs;

  it('solves every year and balances every book, and by default no state adds money', () => {
    expect(runs.map(faults)).toEqual(runs.map(() => []));
    expect(none!.result.params.stateUbi).toBe('none');
  });

  it('opens on the output of 2026 with everyone at work, paid no more than they were measured to be', () => {
    const original = run({ framework: 'original', endYear: 2026 }).result;
    for (const { result } of runs) for (const c of result.inputs) {
      const was = original.countries[c.iso3]![0]!, now = result.countries[c.iso3]![0]!;
      expect(near(now.grossGeneralOutput, was.grossGeneralOutput, 1e-4), c.iso3).toBe(true);
      expect(near(now.capacity!, now.grossGeneralOutput, 1e-9), c.iso3).toBe(true);
      expect(now.jobless!, c.iso3).toBeLessThan(1e-4 * now.jobs.employed);
      expect(now.income.human, c.iso3).toBeLessThanOrEqual(c.pay.mean * c.laborForce * (1 - c.work.unemployment) * (1 + 1e-4));
      expect(now.pk!.wageSpending > 0 && now.pk!.wageSpending <= 1, c.iso3).toBe(true);
      expect(now.pk!.ownCurrency).toBe(!sharedCurrency.includes(c.iso3));
    }
  });

  it('makes in each country what was ordered from it and no more, and passes on only what it cannot make', () => {
    for (const { result } of runs) {
      let idle = 0, full = 0;
      result.years.forEach((_, t) => {
        const rows = result.inputs.map((c) => result.countries[c.iso3]![t]!);
        const made = rows.reduce((s, r) => s + r.grossGeneralOutput, 0);
        expect(Math.abs(rows.reduce((s, r) => s + r.netExports.general, 0)) / made).toBeLessThan(1e-6);
        if (!t) return;
        // Orders no country could make are cut before they are counted, so all that are left are made somewhere.
        expect(within(rows.reduce((s, r) => s + r.pk!.ordered, 0), made, 1e-6 * made)).toBe(true);
        for (const r of rows) {
          expect(r.grossGeneralOutput).toBeLessThanOrEqual(r.capacity! * (1 + 1e-9));
          if (r.grossGeneralOutput < r.capacity! * (1 - 1e-6)) { idle++; expect(r.grossGeneralOutput).toBeGreaterThanOrEqual(r.pk!.ordered * (1 - 1e-5)); } else full++;
        }
      });
      // Slack is a country's own: some run full while others stand idle.
      expect(idle).toBeGreaterThan(0);
      expect(full).toBeGreaterThan(0);
    }
  });

  it('sells less and leaves more without work where states add nothing than where they fill the gap', () => {
    const sum = (r: Run | undefined, year: number, f: (x: NonNullable<typeof none>['result']['countries'][string][number]) => number) =>
      r!.result.inputs.reduce((s, c) => s + f(r!.result.countries[c.iso3]![year - 2026]!), 0);
    // Year by year the two are at different points of their own booms and slumps, so compare all the years.
    let sold = 0, idle = 0;
    for (let year = 2030; year <= endYear; year++) {
      sold += sum(fill, year, (r) => r.grossGeneralOutput) / sum(none, year, (r) => r.grossGeneralOutput) - 1;
      idle += sum(fill, year, (r) => r.jobless! / 1e6) - sum(none, year, (r) => r.jobless! / 1e6);
    }
    expect(sold).toBeGreaterThan(0);
    expect(idle).toBeLessThan(0);
  });

  it('adds new money only from states that issue it, and only by the policy chosen', () => {
    for (const { result, policy } of runs) {
      let paid = 0, fixed = 0;
      for (const { r, last, where } of solved(result)) {
        const k = r.pk!;
        if (k.ownCurrency) {
          expect(r.serviceShortfall, where).toBeLessThan(1e-9 * r.gdp);
          expect(within(r.ubiPool - r.transfers, k.extraUbi + k.levy, 1e-9 * r.gni), where).toBe(true);
        }
        if (!k.ownCurrency || policy === 'none') expect(k.extraUbi, where).toBe(0);
        // It is phased in as machines take over work, and is then paid every year.
        if (policy === 'fixed' && k.ownCurrency && last?.pk!.extraUbi) { fixed++; expect(k.extraUbi, where).toBeGreaterThan(0); }
        // More money cannot buy more where people have enough.
        if (policy === 'fill' && last && k.ownCurrency && !k.satisfied && r.grossGeneralOutput < r.capacity! * (1 - 1e-5))
          expect(within(Math.min(0, r.foreignIncome) - r.currentAccount, k.lent, 1e-5 * r.gni), where).toBe(true);
        paid += k.extraUbi;
      }
      if (policy !== 'none') expect(paid).toBeGreaterThan(0);
      if (policy === 'fixed') expect(fixed).toBeGreaterThan(0);
    }
  });

  it('keeps schedules and the workforce as in 2026 whatever UBI is paid', () => {
    for (const { result } of runs) for (const { r, c, where } of solved(result)) {
      expect([r.jobs.officeSchedule, r.jobs.physicalSchedule, r.jobs.inactive], where).toEqual([1, 1, 0]);
      expect(near(r.laborForce, r.jobs.potential, 1e-12), where).toBe(true);
      // Nobody leaves work or search because of UBI.
      expect(near(r.jobs.unemployment, c.work.unemployment, 1e-9), where).toBe(true);
    }
  });

  it('pays a wage only to people who were hired, for what machines did not do', () => {
    for (const { result } of runs) for (const { r, where } of solved(result)) {
      const k = r.pk!;
      expect(k.hired.office + k.hired.physical, where).toBeLessThanOrEqual(r.jobs.employed * (1 + 1e-9));
      expect(near(r.income.human, r.payThinking * k.hired.office + r.payPhysical * k.hired.physical), where).toBe(true);
      for (const role of roles) expect(near(k.byPeople[role] + k.byMachine[role], k.need[role] * r.grossGeneralOutput), where).toBe(true);
    }
  });

  it('moves people without work to the kind that is short of people, as many as are needed and no others', () => {
    for (const { result } of runs) {
      let movers = 0;
      for (const { r, last, where } of solved(result)) {
        if (!last) continue;
        const s = last.pk!.short;
        const moved = s.office > 0 && s.physical < 0 ? Math.min(s.office, -s.physical) :
          s.physical > 0 && s.office < 0 ? -Math.min(s.physical, -s.office) : 0;
        const office = (y: typeof r) => y.jobs.employed * y.thinkerShare / y.jobs.potential;
        expect(near(office(r), office(last) + moved, 1e-9), where).toBe(true);
        movers += Math.abs(moved);
      }
      expect(movers).toBeGreaterThan(0);
    }
  });

  it('orders no more new power than the loads expected need beyond what exists and is on order', () => {
    for (const { result } of runs) for (const { r, where } of solved(result)) {
      const { needed, sited } = r.pk!.power;
      expect(needed, where).toBeGreaterThanOrEqual(0);
      expect(sited, where).toBeLessThanOrEqual(needed * (1 + 1e-9) + 1e-9);
    }
  });

  it('makes work more productive where more is sold', () => {
    // Each task takes less of it the more a country's sales have grown, and not where that teaches nothing.
    const at = (productivityFromSales: number, stateUbi: 'none' | 'fill') => run({ productivityFromSales, stateUbi, endYear: 2045 }).result;
    const [taught, busier, untaught] = [at(0.48, 'none'), at(0.48, 'fill'), at(0, 'none')];
    const grown = (r: typeof taught, iso: string, f: 'productivity' | 'peak') => {
      const path = r.countries[iso]!;
      return f === 'productivity' ? path.at(-1)!.productivity / path[0]!.productivity : Math.max(...path.map((x) => x.grossGeneralOutput)) / path[0]!.grossGeneralOutput;
    };
    let agree = 0, differ = 0;
    for (const c of taught.inputs) {
      const sales = Math.log(grown(busier, c.iso3, 'peak') / grown(taught, c.iso3, 'peak'));
      if (Math.abs(sales) < 0.05) continue;
      if (Math.sign(Math.log(grown(busier, c.iso3, 'productivity') / grown(taught, c.iso3, 'productivity'))) === Math.sign(sales)) agree++; else differ++;
    }
    expect(agree).toBeGreaterThan(3 * differ);
    expect(grown(untaught, 'USA', 'productivity')).not.toBe(grown(taught, 'USA', 'productivity'));
  }, 600_000);

  it('moves loans, savings and debts by their flows, their losses and by prices', () => {
    // The invariants check each stock against its flows every year. Here: nothing is lent or lost without a counterpart.
    for (const { result } of runs) for (const { r, where } of solved(result)) {
      const k = r.pk!, held = r.deposits! + k.stateCash + k.bankFunds, owed = r.bankLoans! + r.budget.debt + k.householdDebt + k.abroad;
      const scale = Math.max(r.gni, Math.abs(held));
      expect(within(held, owed, 1e-8 * scale), where).toBe(true);
      const balance = revenue(r) - r.publicSpending + r.serviceShortfall - (r.ubiPool - r.transfers - k.levy);
      expect(within(k.unspent + k.retained + k.bankKept + balance, r.investment + r.currentAccount, 1e-6 * scale), where).toBe(true);
    }
  });

  it('spends the share of wealth spent in 2026, with shares in that wealth at a price that moves', () => {
    for (const { result } of runs) {
      let up = 0, down = 0;
      for (const { r, c, last, where } of solved(result)) {
        const k = r.pk!, first = result.countries[c.iso3]![0]!.pk!;
        expect(k.wealthSpending, where).toBe(first.wealthSpending);
        expect(near(k.wealth, Math.max(0, k.worth + r.deposits! + k.bankFunds), 1e-9), where).toBe(true);
        expect(k.ownersBase, where).toBeLessThanOrEqual(k.wealthSpending * k.wealth * (1 + 1e-9));
        if (last && k.worth > last.pk!.worth) up++; else if (last && k.worth < last.pk!.worth) down++;
      }
      expect(up).toBeGreaterThan(0);
      expect(down).toBeGreaterThan(0);
    }
  });

  it('lets banks lose money, lend less for it, and ask for wider margins after earnings disappoint', () => {
    for (const { result, kept } of runs) {
      let lost = 0, refused = 0, people = 0, wider = 0;
      for (const { r, last, where } of solved(result)) {
        const k = r.pk!;
        if (k.lost === 0) expect(near(k.loanInterest, k.rate * r.bankLoans!, 1e-9), where).toBe(true);
        else expect(k.loanInterest, where).toBeLessThan(k.rate * r.bankLoans!);
        lost += k.lost; refused += k.refused; people += k.householdNew;
        if (last && k.safety > last.pk!.safety) wider++;
      }
      // Firms that keep what machines save as margin can always pay.
      if (!kept) expect(lost).toBeGreaterThan(0);
      expect(refused).toBeGreaterThan(0);
      expect(people).toBeGreaterThan(0);
      expect(wider).toBeGreaterThan(0);
    }
  });

  it('shuts plant for good where firms fail, and only what is not needed for what sells', () => {
    let closed = 0;
    for (const { result } of runs) for (const { r, where } of solved(result)) {
      const k = r.pk!;
      expect(within(k.closed, k.able < 1 ? (1 - k.able) * (1 - r.grossGeneralOutput / r.capacity!) : 0, 1e-9), where).toBe(true);
      closed += k.closed;
    }
    expect(closed).toBeGreaterThan(0);
  });

  it('writes off what countries owe abroad beyond what exports can serve, at the cost of those who lent, and never the United States', () => {
    let off = 0;
    for (const { result } of runs) result.years.forEach((_, t) => {
      const rows = result.inputs.map((c) => ({ iso: c.iso3, k: result.countries[c.iso3]![t]!.pk! }));
      const gained = rows.reduce((s, x) => s + Math.max(0, x.k.written), 0);
      expect(within(rows.reduce((s, x) => s + x.k.written, 0), 0, 1e-9 * Math.max(1, gained))).toBe(true);
      expect(rows.find((x) => x.iso === 'USA')!.k.written).toBeLessThanOrEqual(0);
      off += gained;
    });
    expect(off).toBeGreaterThan(0);
  });

  it('uses one price for all who use a currency, which follows cost where firms pass it on', () => {
    for (const { result, kept } of runs) result.years.forEach((year, t) => {
      for (const money of ['EUR', 'USD']) {
        const levels = new Set(result.inputs.filter((c) => currencyOf(c.iso3) === money).map((c) => result.countries[c.iso3]![t]!.pk!.priceLevel));
        expect(levels.size).toBe(1);
      }
      const us = result.countries.USA![t]!.pk!;
      // What prices lose to cheaper production, money pay already agreed gains.
      if (t) expect(near(us.priceChange * us.payGain, 1, 1e-12)).toBe(true);
      if (year === endYear) { if (kept) expect(us.priceLevel).toBeGreaterThan(0.5); else expect(us.priceLevel).toBeLessThan(0.5); }
    });
  });

  it('turns buyers to the supplier whose price has fallen', () => {
    // With no response to price, each country keeps the share of the market it had.
    const [fixed, moves] = [run({ tradeElasticity: 0, endYear: 2036 }), run({ endYear: 2036 })];
    expect([faults(fixed), faults(moves)]).toEqual([[], []]);
    const gain = (iso: string) => moves.result.countries[iso]!.at(-1)!.pk!, rows = moves.result.inputs.map((c) => gain(c.iso3));
    const price = (k: typeof rows[number]) => k.priceLevel * k.exchange, by = [...rows].sort((a, b) => price(a) - price(b));
    const own = (r: Run, k: typeof rows[number]) => 1 - r.result.countries[moves.result.inputs[rows.indexOf(k)]!.iso3]!.at(-1)!.pk!.imports;
    // The cheapest sell more of what they make at home, the dearest less.
    expect(own(moves, by[0]!)).toBeGreaterThan(own(fixed, by[0]!));
    expect(own(moves, by.at(-1)!)).toBeLessThan(own(fixed, by.at(-1)!));
  }, 600_000);
});
