import type { Params } from './params';
import type { IndustryLoad } from './plant-load';
import type { TaskMix } from './tech';

/**
 * The 'pk' framework as pure functions. Output needs a fixed number of
 * office and physical tasks per unit. A machine can do a task only inside
 * the automatable share; people must do the rest. Nothing here decides how
 * much is sold: capacity is a ceiling and the engine finds sales.
 */

/** Largest output one kind of task allows with these machines and people. */
export function kindCapacity(machine: number, human: number, need: number, automatable: number) {
  return Math.min((machine + human) / need, human / ((1 - automatable) * need));
}

/** Who does one kind of task at output q. Machines take what they can do; people do the rest. */
export function kindWork(machine: number, human: number, need: number, automatable: number, q: number) {
  const tasks = need * q;
  const room = automatable * tasks;
  const byMachine = Math.min(machine, room);
  const byPeople = tasks - byMachine;
  const mix: TaskMix = {
    regime: !(byMachine > 0) ? 'humans_only' : machine < room ? 'machines_scarce' : 'machines_abundant',
    effective: tasks, machineShare: tasks > 0 ? byMachine / tasks : 0,
    marginal: machine < room ? 1 : 0,
  };
  return { tasks, byMachine, byPeople, employed: byPeople / human, mix };
}

/** Owners taxed where they live go to the country that takes least. Those who go are the share for whom
 * the tax saved is more than leaving costs. */
export function ownersLeaving(rate: number[], mobile: number) {
  const least = Math.min(...rate);
  return rate.map((x) => mobile * (x - least));
}

/** Firms taxed where they make their profit place new plant where less is taken: more of it the more
 * that saves and the larger the market is. Plant that stands cannot move. */
export function plantLeaving(rate: number[], size: number[], mobile: number) {
  return rate.map((x) => {
    const pull = rate.map((y, j) => size[j]! * Math.max(0, x - y)), all = pull.reduce((s, y) => s + y, 0);
    if (!(all > 0)) return { share: 0, to: pull };
    const to = pull.map((y) => y / all);
    // Rounding alone could take the mean saving past the whole.
    return { share: mobile * Math.min(1, to.reduce((s, w, j) => s + w * (x - rate[j]!), 0)), to };
  });
}

/** Pay for work no machine can do is bargained when a post is filled anew, a share `turnover` of posts a year.
 * Someone without work takes the post for the least they accept. A firm short of people offers what the work is worth to it. */
export function bargain(turnover: number, jobless: number, unfilled: number, pay: number, least: number, worth: number) {
  return 1 + turnover * (unfilled / (1 + unfilled) * Math.max(0, worth / pay - 1) - jobless * Math.max(0, 1 - least / pay));
}

/** What borrowers can pay their banks out of what they earn, and what banks lend them on top. Loans that cannot be served
 * are lost. Banks lend as long as what they expect borrowers to earn, less a margin of safety, covers interest and
 * repayment on all they owe. */
export function firmCredit(cash: number, loans: number, rate: number, repay: number, expected = cash, safety = 0) {
  const due = (rate + repay) * loans, able = due > 0 ? Math.min(1, Math.max(0, cash) / due) : 1;
  const lost = (1 - able) * loans, repaid = able * repay * loans;
  return { able, interest: able * rate * loans, repaid, lost,
    room: Math.max(0, Math.max(0, expected) * (1 - safety) / (rate + repay) - (loans - repaid - lost)) };
}

/** What shares are worth. Holders want more from shares than from money the larger the part of their wealth that is in them.
 * The price is where the profit they expect gives them that: profit / worth = rate change + wanted × (worth / money) / opening ratio. */
export function shareValue(profit: number, money: number, rateChange: number, wanted: number, ratio: number) {
  const a = wanted / (ratio * money);
  return (Math.sqrt(rateChange * rateChange + 4 * a * Math.max(0, profit)) - rateChange) / (2 * a);
}

/** Money and debts when a country's prices change, in goods. What is owed at home is fixed in its own money. Claims on other
 * countries and debts to them are not, so their price does not move them: people and the state hold such claims in
 * proportion to their money, and firms and the state owe such debts in proportion to all they owe. */
export function revalue(x: { deposits: number; stateCash: number; bankFunds: number; loans: number; debt: number; household: number }, abroad: number, change: number) {
  const held = Math.max(0, x.deposits) + x.stateCash, owed = x.loans + x.debt;
  const claim = held > 0 ? Math.min(1, Math.max(0, abroad) / held) : 0, foreign = owed > 0 ? Math.min(1, Math.max(0, -abroad) / owed) : 0;
  const at = (v: number, share: number) => v * ((1 - share) / change + share);
  const loans = at(x.loans, foreign), debt = at(x.debt, foreign), household = x.household / change, bankFunds = x.bankFunds / change, stateCash = at(x.stateCash, claim);
  // Every asset stays someone's debt.
  return { loans, debt, household, bankFunds, stateCash, deposits: loans + debt + household + abroad - bankFunds - stateCash };
}

/** Where a falling function crosses zero between 0, where it is above, and 1, where it is below. */
export function root(f: (x: number) => number) {
  let a = 0, b = 1, fa = f(0), fb = f(1), side = 0;
  for (let k = 0; k < 100 && b - a > Number.EPSILON; k++) {
    const x = (a * fb - b * fa) / (fb - fa), y = f(x);
    if (y === 0) return x;
    if (y > 0) { a = x; fa = y; if (side > 0) fb /= 2; side = 1; }
    else { b = x; fb = y; if (side < 0) fa /= 2; side = -1; }
    if (Math.abs(y) <= 1e-13 * Math.max(Math.abs(fa), Math.abs(fb))) break;
  }
  const x = (a * fb - b * fa) / (fb - fa);
  f(x);
  return x;
}

/** Industrial electricity against the robot fleet, with fixed proportions.
 * The plant runs at the smaller of what physical work and buildings allow.
 * Same accounts as `physicalLoad`, without the production-function exponent. */
export function fixedLoad(
  energy: IndustryLoad, makers: number, need: number, tasks: number, work: number,
  buildings: number, opening: number, p: Params,
) {
  function at(stock: number) {
    const hands = kindCapacity(work * stock, makers, need, tasks);
    const scale = Math.min(hands, buildings) / opening;
    const old = Math.min(energy.surviving, scale);
    const production = energy.efficiency * (old * energy.inherited + (scale - old) * energy.standard);
    const marginalLoad = energy.efficiency * (scale >= energy.surviving ? energy.standard : energy.inherited);
    const motors = stock * p.robotKwhPerYear / 1e9;
    const binding = hands < buildings && work * stock + makers < makers / (1 - tasks);
    const marginal = (binding ? marginalLoad * work / (need * opening) : 0) + p.robotKwhPerYear / 1e9;
    return { production, scale, motors, total: production + motors, marginal };
  }
  return at;
}

/** What 'pk' adds to a country's year. Money in general goods. */
export interface PkAccount {
  /** Tasks per unit of output this year. */
  need: { office: number; physical: number };
  /** Task units available from people, done by people and done by machines. */
  available: { office: number; physical: number };
  byPeople: { office: number; physical: number };
  byMachine: { office: number; physical: number };
  /** People working in each kind (heads) and pay for one task. */
  hired: { office: number; physical: number };
  payPerTask: { office: number; physical: number };
  /** What a full-time person's work is worth, and the fixed 2026 share of it that is paid for tasks no
   * machine can do. Pay for a task a machine can do, and the least people work for. */
  top: { office: number; physical: number };
  beside: { office: number; physical: number };
  floor: { office: number; physical: number };
  /** Pay nobody goes below: the cost of food, or the 2026 pay where that was lower. */
  least: { office: number; physical: number };
  /** How far firms raise pay to what people hold out for because of their UBI: all the way, or until sales
   * no longer cover costs. */
  afforded: number;
  share: { office: number; physical: number };
  /** Bill for AI services, and the general sector's sales less every booked cost. */
  aiBill: number;
  profit: number;
  /** Share of each private purchase that was filled, and the part of that due to full capacity. The rest
   * is the country's own: imports above what foreigners will lend push its currency down until they fit. */
  filled: number;
  capacityFilled: number;
  /** What foreigners would lend the country this year. */
  lent: number;
  /** This year's price of general output in the country's money over last year's, its level (2026 = 1), and
   * what pay for tasks no machine can do is worth over its 2026 share, through savings passed on in prices. */
  priceChange: number;
  priceLevel: number;
  payGain: number;
  /** Interest the state pays to those who hold its debt, and firms pay to their banks. */
  bondIncome: number;
  loanInterest: number;
  /** Orders for buildings and equipment that firms could pay for, before that share was applied, and those banks refused. */
  wantedInvestment: number;
  refused: number;
  /** Loans to firms that could not pay, written off at the expense of those who hold the banks' debts. */
  lost: number;
  /** Public services the state could not buy because its currency fell. */
  unbought: number;
  /** Rate firms and the state pay on what they owe. */
  rate: number;
  /** Money pay for work no machine can do, as bargained since 2026, and what it bought before this year's change in prices (2026 = 1). */
  moneyPay: number;
  realPay: number;
  /** What owners and savers hold, and the share of it they spend a year, fixed in 2026. */
  wealth: number;
  wealthSpending: number;
  /** People have enough: they would save any more they got. */
  satisfied: boolean;
  /** Demand for the country's general output: sales plus what could not be filled. */
  demand: number;
  /** What people owe their banks, what they borrowed this year to go on living as before, what they paid back and what was lost. */
  householdDebt: number;
  householdNew: number;
  householdRepaid: number;
  householdLost: number;
  householdInterest: number;
  /** Banks' own funds, and interest they kept to build them up. */
  bankFunds: number;
  bankKept: number;
  /** Share of firms' expected earnings banks do not lend against, those earnings, and the share of what was due that firms could pay. */
  safety: number;
  expectedCash: number;
  able: number;
  /** Share of buildings shut for good because the firms in them failed and the rest can make all that sells. */
  closed: number;
  /** What all shares in the country's firms are worth. */
  worth: number;
  /** What foreigners would still lend in all, and what they lost on (below zero) or had written off (above) this year:
   * all claims, those on new financing contracts, those gained since 2026, and the parts owed by the state and by firms. */
  foreignRoom: number;
  written: number;
  claimsWritten: number;
  forgiven: number;
  forgivenState: number;
  forgivenFirms: number;
  /** What buyers everywhere ordered from the country, before any of it went elsewhere for lack of capacity, and the
   * share of its own general purchases that came from abroad. */
  ordered: number;
  imports: number;
  /** What its currency is worth against the others (2026 = 1). It stands as far below par as imports have to fall to fit what foreigners lend. */
  exchange: number;
  /** Growth of demand firms expected when they ordered: the mean of recent years. */
  expectedGrowth: number;
  /** New power still needed for the loads expected, after what exists and is on order, and what
   * was found a site for (TWh a year). */
  power: { needed: number; sited: number };
  /** People each kind is short of (above zero) or has without work (below zero) for the sales firms
   * expect next year, as shares of the workforce. Those without work move where people are short. */
  short: { office: number; physical: number };
  /** Output and net value expected when leases and bids were priced. */
  expectedOutput: number;
  expectedNet: number;
  /** Whether the state issues its own money, and UBI it paid from a deficit to keep capacity in use. */
  ownCurrency: boolean;
  extraUbi: number;
  /** The UBI the state guarantees, what it levies on owners to pay the part it does not pay anyway, and
   * owners' income before the levy. The levy goes straight to UBI and never enters the budget. */
  guarantee: number;
  levy: number;
  leviable: number;
  /** Share of owners living where the levy does not reach them, and the money that went abroad with them this year. */
  left: number;
  moneyOut: number;
  /** Buildings ordered in other countries this year to escape the levy, less those ordered here by firms that left others. */
  plantOut: number;
  /** People counted as going to work when home and travel energy were set. */
  atWork: number;
  /** Share of take-home pay spent, owners' spending that does not follow this year's profit,
   * their paid-out income after tax, and what households and owners wanted to spend. */
  wageSpending: number;
  ownersBase: number;
  ownersIncome: number;
  desiredSpending: number;
  privateSpending: number;
  /** Unspent income of households and owners: the year's addition to deposits. */
  unspent: number;
  /** Profit kept in firms plus depreciation, new bank loans and repayments. */
  retained: number;
  newLoans: number;
  repaid: number;
  /** Paid to owners beyond the 2026 share of profit, because firms needed it for neither orders nor repayments. */
  returned: number;
  /** Money the state holds at the start of the year: surpluses left once it owed nothing. It is spent before anything is borrowed. */
  stateCash: number;
  /** What the state takes from its money this year instead of borrowing it. */
  drawn: number;
  /** Claims on other countries gained since 2026, less those lost. Every other asset here is owed by
   * someone in the country: savings + the state's money = loans + public debt + these claims. */
  abroad: number;
}
