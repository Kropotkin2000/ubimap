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
  /** The most a full-time person is worth, and the fixed 2026 share of it that is paid. */
  top: { office: number; physical: number };
  share: { office: number; physical: number };
  /** Bill for AI services, and the general sector's sales less every booked cost. */
  aiBill: number;
  profit: number;
  /** Share of each private purchase that was filled: one when capacity was not full. */
  filled: number;
  /** Orders for buildings and equipment before that share was applied. */
  wantedInvestment: number;
  /** Demand for the country's general output: sales plus what could not be filled. */
  demand: number;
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
}
