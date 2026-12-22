import { district, farmArea, openPlots, renewalYears, terminalArea } from './premises';
import { SiteLedger, referenceDensity, signLines, siteAccount, siteMarket, type SiteTerms } from './siting';
import { expectedElectricity, retrofitCurve } from './retrofits';
import { WindFleet, fundedWind, windSurplus } from './wind';
import { seasonalSupply } from './seasonal';
import { InfeasibleTrial, LevelSearch, MarketSolver } from './equilibrium';
import { noPower } from './power-dates';
import { leaseConnections, productionServed, physicalLoad, robotPerformance, supportedShare, type IndustryLoad } from './plant-load';
import { fixedLoad, bargain, firmCredit, kindCapacity, kindWork, ownersLeaving, plantLeaving, revalue, root, shareValue, type PkAccount } from './pk';
import { currencyOf, ownCurrency } from '../data/currency';
import { inheritedGrid, noProjects } from './inherited';
import { borrowingPath } from './borrowing';
import { assumptionsFor, closeMarket, marketWeights, reprice } from './equities';
import { fuels, perFuel, fuelTotal } from '../data/fuels';
import { closeFuels, extractFuels, initialDrilling, openingFuels, planFields, replacementDemand } from './fuel';
import { openingBook, operatingAccount, retirement, rollBook } from './capital';
import { careerPaths } from './career';
import { countryBands, globalBands } from './pay-bands';
import { payrollBasis, payroll, realPay } from './payroll';
import { officeWeight, employeeEarnings, taskUnits } from './earnings';
/**
 * The simulation engine.
 *
 * The world is a closed economy of countries that make one general good
 * (everything machines and people can produce: the numeraire, one unit is
 * what a 2026 dollar bought) plus food, fuel, minerals, unique places and
 * housing. What is physical is counted physically: workers, robots, gigawatts
 * of AI compute, terawatt-hours, square kilometres of solar farm, and the
 * metal that hardware is made of.
 *
 * Each year, with stocks fixed:
 *   1. energy: what homes, production, robots and compute need against what
 *      the country can supply; machines idle when there is not enough;
 *   2. AI: the world's compute is rented out to whoever values it most;
 *   3. production: buildings, people, AI workers and robots make output;
 *   4. plans: each country wants more buildings, robots, compute and energy
 *      as long as they pay for themselves after tax; robots and chips are
 *      rationed by price while the world cannot build enough;
 *   5. markets: prices of food, fuel, minerals and unique places clear,
 *      savings fund the plans (or are consumed if there are not enough
 *      plans), governments tax and pay UBI.
 * `invariants.ts` then re-derives the books independently.
 */
import { warehouse, type Lots } from './warehouses';
import { fuelWindfall, normalPrices, replacementCosts, resourceSaving, type ResourceSaving } from './windfall';
import { allocateIncome, financingLimit, moneyRate, settleBudget } from './budget';
import { emptyRating, materialKinds, scalableKinds, scaledRating } from './line-metals';
import { buildingPlan, capitalDelay, commitProjects, emptyProjects, leadTime, Projects, timeFactor, type BuildKind, type Quantities } from './construction';
import { fields, drillingCost, reserveFields } from './geothermal';
import { connectionValue, powerSites, generationMenu, siteGrid, type ConnectionPrice, type GridState } from './grid';
import { transmission, Interconnectors, lineOrders, type LineBill } from './interconnect';
import { allocateProjects, productive, type Equipment, type Valuations } from './portfolio';
import { clearWorkshops, updateQuote, gridOutput, mainConstraint, robotGaps, scaleOrder, type BuildReport, type GridConstraint, type RobotConstraint } from './workshops';
import {
  openingBatteries, baseLithium, allocateLithium, batteryAvailability, clearLithium, deliverBatteries,
  packInputs, priceCollectors, recycle, summarizeBatteries,
} from './batteries';
import { blendBatteries, cellBaskets, cellQuotes, clearCollectors, splitBatteries } from './cell-metals';
import { developLithium, lithiumProjects, lithiumWork } from './lithium';
import { lithiumBenchmark, lithiumMwh } from '../data/lithium';
import { sales } from '../data/partners';
import { openingInvestments, investorBase } from './finance';
import { foreignDepth, fundingMix } from '../data/external';
import { closeClaims, position, settlePosition, type Position } from './claims';
import { fundingEstimate, matchSaving, prospects } from './international';
import { climateEffects, heatAccounts } from './climate';
import { minePipeline } from './mining';
import { MineBook, oreContracts } from './mine-projects';
import { minePower } from './mine-power';
import { usdPerTonne } from '../data/metals';
import { openingIndustry, existingMines, openingMetalStock } from './extraction';
import {
  conventionalMix, unitCost, openingInventory, scrapByMetal, closeInventory,
  byAsset, invoice, inventoryRecipe, materialOrders, metalOffers, ordinaryRecipe, priceMix, metalSalesByType, value,
} from './metal-mix';
import {
  clearMetal, componentMetal, equipmentDesign, equipmentEnergy, materialBid, metalContent, metalTotal,
  type OreDemand, processingCapital, productionMetal, settleOrder,
} from './materials';
import { clearCompute, demandCurve } from './compute';
import { powerMarket, storageGwhPerTwh } from './energy';
import { remainingTrend } from './growth';
import { capability, technology, researchGain } from './technology';
import { populationPath } from './population';
import { householdEnergy } from './work';
import { advanceLabor, initialLabor, jobAccount, moveToWork } from './employment';
import { makeParams, checkParams, type Params } from './params';
import type { CountryInput, CountryYear, EnergyAccount, Good, IncomeBySource, RevenueBySource, SimulationResult, WorldYear } from './types';
import { NO_PROGRAM, stepUbiProgram, ubiPayoutFraction, type UbiProgram, type UbiRule } from './ubi-program';
import { checkInvariants } from './invariants';
import { checkInputs, referenceSites } from './inputs';
import {
  allocateWithCaps, combineTasks, combineWork, lerp, solarGwPerTwh, solarLandPerTwh, wrightCost,
  type TaskMix,
} from './tech';

import { foodProjects, clearPlants, type FoodOutlook } from './food-plants';
import { clearFood, foodAccount, foodBid, foodQuantity, foodReference } from './food-demand';
import { foodSource, openingPrice } from '../data/food';
import { householdPrice, MIN_GENERAL_BUDGET_SHARE } from './consumption';

export { allocateWithCaps } from './tech';

const EXPERIENCE_REF_INCOME = 20_000;
const SOLVER_TOLERANCE = 1e-10;
/** UBI of this many times all a country can make is beyond every lending limit. Only the solver's path depends on it. */
const EXHAUSTED = 10;
const SOLVER_MAX_ITERATIONS = 800;

interface Shares {
  general: number;
  food: number;
  experience: number;
  shelter: number;
}

export function simulate(
  inputs: CountryInput[], params: Params, onYearComplete?: (year: number) => void,
): SimulationResult {
  checkParams(params);
  checkInputs(inputs);
  // One common opening recipe. Letting each scenario deduct its own
  // orders at fixed prices could make the rest of the economy consume
  // negative metal. Infer the unobserved residual from the base year,
  // then let counterfactual orders move every price, even in year one.
  const reference = makeParams('base', {}, { endYear: params.startYear });
  const benchmark = runWorld(inputs.map(c => referenceSites(c, reference)), reference, { phase: 'benchmark' });
  return runWorld(inputs, params, { phase: 'forecast', ...benchmark.opening }, onYearComplete).result;
}

type Opening = {
  scale: number; mix: number[]; order: number[];
  household: number[]; farmProductivity: number[];
};
type Run = { phase: 'benchmark' } | ({ phase: 'forecast' } & Opening);

function runWorld(inputs: CountryInput[], params: Params, run: Run, onYearComplete?: (year: number) => void) {
  const measuring = run.phase === 'benchmark';
  const n = inputs.length;
  const P = params;
  const a = P.capitalShare;
  const years: number[] = [];
  for (let y = P.startYear; y <= P.endYear; y++) years.push(y);
  const each = <T>(f: (c: CountryInput, i: number) => T): T[] => inputs.map(f);
  const total = (xs: number[]) => xs.reduce((s, x) => s + x, 0);
  const at = <T>(xs: T[], i: number) => xs[i] as T;
  const annualWear = each((c) => c.fixedAssets?.wear ?? P.depreciation.structures);
  const ubiRule: UbiRule = { triggerDisplacement: P.ubiTriggerDisplacement, phaseInYears: P.ubiPhaseInYears };
  const pk = P.framework === 'pk';

  // ── Things that never change ────────────────────────────────────────────
  const demographics = each((c) => populationPath(c, years, P));
  // Trading partners also transmit technical know-how. Use fixed, observed
  // exposures here, independent of the fitted flows used for visualization.
  const exposures = each((c) => {
    const amounts = each((partner) => sales(partner.iso3, c.iso3) + sales(c.iso3, partner.iso3));
    const sum = total(amounts);
    return amounts.map((x) => sum > 0 ? x / sum : 0);
  });
  const payrollWeight = each(officeWeight);
  /** Imported hardware and AI cost more local output where local prices are low. */
  const importCost = each((c) => Math.min(4, Math.max(0.8, Math.pow(c.priceLevel, -P.importCostExponent))));
  const baseHurdle = each((c) => P.requiredReturn + P.riskPremiumMax * Math.pow(1 - c.fiscalCapacity, 1.5));
  const popGrowth0 = each((c) => c.birthRate - c.deathRate + c.netMigration / c.pop);
  // 'pk': output needs people and buildings in fixed proportions, so what a worker makes grows as fast as
  // productivity does. No part of it is owed to more buildings per worker.
  const trendProductivity = each((c, i) => (pk ? 1 : 1 - a) * (c.ordinaryGrowth ?? (c.growth - at(popGrowth0, i))));
  const homeEnergy0 = each((c) => c.energyTwh * P.homeEnergyShare);
  // Measure the full data-centre load, removing it once from the starting
  // industrial total. Nameplate capacity need not run at 100% in small grids.
  const computeLoad = each((c) => c.computeGw > 0
    ? Math.min(P.computeTwhPerGw, 0.8 * (1 - P.homeEnergyShare) * c.energyTwh / c.computeGw)
    : P.computeTwhPerGw);
  const industrialEnergy0 = each((c, i) => c.energyTwh - at(homeEnergy0, i) - c.computeGw * at(computeLoad, i));
  const fossilCapacity0 = each((c) => c.energyTwh - c.cleanEnergyTwh);

  const worldBase = {
    food: total(each((c) => c.base.food)),
    fuel: total(each((c) => c.base.fuel)),
    mineral: total(each((c) => c.base.mineral)),
    experience: total(each((c) => c.base.experience)),
    gdp: total(each((c) => c.gdp)),
  };
  // Fuel is bought to run the fossil part of the energy system; ordinary
  // minerals go into everything made. Both are inputs to general output.
  const fuelSystem = openingFuels(inputs);
  const baseFuelUse = fuelSystem.baseUse;
  let sought = perFuel(() => 0);
  const initialLi = baseLithium(inputs, P);
  // Lithium sales were part of the general sector in the broad accounts.
  // Split out the domestic producer and add intermediate purchases back.
  const grossBase = each((c, i) => c.base.general + at(baseFuelUse, i) +
    (initialLi.ordinary[i]! - (c.lithium?.production ?? 0)) * lithiumBenchmark.reference);
  const mineralRatio = worldBase.mineral / total(grossBase);
  const mineralPerOutput = mineralRatio / (1 + mineralRatio);
  const grossOutput0 = grossBase.map((x) => x / (1 - mineralPerOutput));
  const units = taskUnits(inputs, grossOutput0, pk ? 0 : a);
  const thinkers0 = units.office.map((u) => u.initial);
  const makers0 = units.physical.map((u) => u.initial);
  /** Model mineral units per market dollar of industrial metal. */
  const metalUnit = worldBase.mineral / P.worldMetalSales;
  const metalStock = grossOutput0.map((v) => openingMetalStock(mineralPerOutput * v / metalUnit, P));
  const industry = each((c, i) => {
    const lithium = c.lithium ? (c.lithium.production ?? 0) * lithiumMwh(c.lithium, P.electricEquivalent) / 1e6 : 0;
    return openingIndustry(c, Math.max(0, at(industrialEnergy0, i) - lithium), metalUnit, at(metalStock, i), P);
  });
  const productionEnergy0 = industry.map((x) => x.productionTwh);
  const standardIntensity = total(productionEnergy0) / total(grossOutput0);
  const inventory = each((c, i) => openingInventory(c, at(metalStock, i), P));
  const recipes = cellBaskets(P);
  const referenceHardware = recipes.map(() => 1);
  let ordinaryMix = measuring ? P.metalMix.equipment : run.mix;
  let componentPrices = ordinaryMix.map(() => 1);
  let equipmentEstimates = [...referenceHardware];
  let mixShare = measuring ? recipes.map(() => 0) : run.order;
  const fabricationKwh = total(industrialEnergy0) * 1e9 / Math.max(1, total(each((c) => c.manufacturing)));
  let designPrice = 1;
  const oldExtraction = each(() => usdPerTonne.map(() => 0));
  const pipeline = each((c) => minePipeline(c, P));
  const constructionSpeed = each(() => 1);

  // Calibrate total receipts once. Current sovereign fund income, rents and
  // foreign taxes are already part of reported public revenues.
  const openingReturns = openingInvestments(inputs, P.foreignYield);
  // 'pk': pay in 2026 is what people were paid: measured pay for everyone at work. Where pay surveyed among
  // employees is more than output can bear, those who work for themselves earn less, and firms are left with
  // the interest on their plant.
  const openingWages = each((c, i) => {
    if (!pk) return (1 - a) * at(grossOutput0, i);
    const book = openingBook(c, 0, P), plant = total(Object.values(book.operating)), wear = retirement(book, P, c.fixedAssets?.wear);
    return Math.min(c.pay.mean * c.laborForce * (1 - c.work.unemployment), at(grossOutput0, i) * (1 - mineralPerOutput) - at(baseFuelUse, i) -
      wear.business - wear.machines - plant * moneyRate(c, 0, P));
  });
  let ownership: { phase: 'inception' } | { phase: 'trading'; investors: ReturnType<typeof investorBase> } = { phase: 'inception' };
  const businessRate = each((c) => c.corporateRate * c.fiscalCapacity);
  const payBasis = each((c, i) => {
    const rents = P.rentShare.food * c.base.food + P.rentShare.fuel * c.base.fuel + P.rentShare.mineral * c.base.mineral;
    const rentTax = c.fiscalCapacity * P.tax.resourceRent * rents;
    const fund = at(openingReturns.sovereign, i);
    const foreignTax = c.fiscalCapacity * P.tax.foreignIncome * Math.max(0, at(openingReturns.income, i) - fund);
    const structureIncome = at(grossOutput0, i) - at(openingWages, i) - at(baseFuelUse, i) - mineralPerOutput * at(grossOutput0, i);
    const wear = retirement(openingBook(c, 0, P), P, c.fixedAssets?.wear);
    const businessTax = at(businessRate, i) * Math.max(0, structureIncome - wear.business);
    const residual = c.revenueShare * c.gdp - rentTax - fund - foreignTax - businessTax;
    return payrollBasis(c, at(openingWages, i), c.gdp - rents - structureIncome, residual);
  });
  const machineRate = each((c, i) => c.fiscalCapacity * P.tax.machines);

  // ── Households: calibrated so 2026 markets clear at price 1 ─────────────
  const luxury = (e: number) => Math.pow(Math.max(e, 1) / EXPERIENCE_REF_INCOME, P.experienceIncomePower);
  const foreign0 = openingReturns.income;
  const baseConsumption = each((c, i) => (1 - c.savingsRate) * (c.gdp + at(foreign0, i) / (1 - P.shelterShare * (1 - c.savingsRate))));
  const baseRealPc = each((c, i) => at(baseConsumption, i) / c.pop);
  // Match opening local purchases to output less observed sales abroad
  // plus imports. Lock the reference to the common benchmark so an
  // immediate scenario shock still moves spending, output and price.
  const farmProductivity = measuring ? each(() => 1) : run.farmProductivity;
  const foodBase = each((c, i) => {
    const { sold, bought } = c.farmTrade ?? { sold: 0, bought: 0 };
    const home = c.base.food - sold;
    return foodReference(c.iso3, at(measuring ? baseRealPc : run.household, i),
      (home + bought) / c.pop, home > 0 ? sold * bought / (home * home) : 0);
  });
  const experienceWeight = worldBase.experience / total(each((_, i) => at(baseConsumption, i) * luxury(at(baseRealPc, i))));
  const budgetShares = (food: number, experience: number, shelter = P.shelterShare): Shares => {
    const cap = 1 - shelter - MIN_GENERAL_BUDGET_SHARE;
    if (food + experience > cap) {
      const k = cap / (food + experience);
      food *= k;
      experience *= k;
    }
    return { food, experience, shelter, general: 1 - shelter - food - experience };
  };

  // ── State ───────────────────────────────────────────────────────────────
  const existingClean = each((c) => c.cleanEnergyTwh);
  const storage = each(() => 0);
  const mines = each(() => new MineBook());
  const foodPlants = each(() => 0);
  const retrofits = each(() => 0);
  let cumulativeEmissions = 0;
  const storageRequired = storageGwhPerTwh(P);
  const wearFactor = 1 - P.energyWear;
  const structures = each((c) => c.capitalStock);
  const renewals = each(() => 0);
  const projects = each((c, i) => {
    const queue = new Projects();
    const flow = c.fixedAssets ? c.gdp * c.fixedAssets.formation :
      c.capitalStock * Math.max(0, c.growth + at(annualWear, i)) / (1 + c.growth);
    queue.inherit(flow, leadTime('structures', P.construction.timeScale, P));
    const replacing = initialDrilling(at(fuelSystem.fields, i), P);
    for (const k of fuels) queue.inherit(replacing[k], leadTime(k, P.construction.timeScale, P), k);
    return queue;
  });
  const preexisting = each((c) => inheritedGrid(c, P));
  const books = each((c, i) => openingBook(c, at(projects, i).pending.structures, P, at(preexisting, i).pending + at(pipeline, i).book, at(projects, i).pending));
  const routes = transmission(inputs, P);
  const network = new Interconnectors(inputs);
  const robots = each(() => 0);
  const compute = each((c) => c.computeGw);
  const solar = each(() => 0);
  const wind = each(() => 0);
  const referenceActivity = referenceDensity(inputs);
  const localLeases = each(() => new SiteLedger());
  const turbines = each((c) => new WindFleet(c.windSites?.sites ?? []));
  const fusion = each(() => 0);
  const geothermal = each(() => 0);
  const heat = each((c) => fields(c, P));
  const survivingHeat = 1 - 1 / P.geothermal.lifetime;
  let drilledGw = 0;
  /** Plant that burns fuel. */
  const fossilCapacity = [...fossilCapacity0];
  const assets = each((c) => c.netForeignAssets);
  let claims: Position[] = each(() => ({ phase: 'clear' as const }));
  const equityFinancing = each((c) => fundingMix(c.iso3).equity);
  const externalDepth = each((c) => foreignDepth(c.iso3).share * P.externalScale);
  const productivity = each(() => 1);
  const programs: UbiProgram[] = each(() => NO_PROGRAM);
  const blocPrograms = new Map<string, UbiProgram>();
  const priceIndex = each(() => 1);
  const realPc = [...baseRealPc];
  const machineShare = each(() => 0);
  /** Share of workers in thinking work; people move toward whichever kind of work pays more. */
  const labor = each(initialLabor);
  const startingEmployment = each((c) => c.laborForce * (1 - c.work.unemployment));
  const physicalBefore = each(() => 0);
  let efficiency = 1;
  let cumulativeRobots = P.robotCostRefUnits;
  let cumulativeSolarGw = P.solar.cumulativeGw;
  let lithiumStocks = each((c, i) => ({ ...openingBatteries(c), capacity: at(pipeline, i).lithiumStart }));
  // Track the actual chemistry of each financed storage cohort.
  const lithiumQueue = each(() => new Projects());
  /** The lines each country last bought, which say what its imported power takes to build. */
  let lastLines: LineBill[] = each(() => ({ sent: 1, panelsGw: 0, cableCost: 0 }));
  let factoryDeliveries = each(() => ({ robots: 0, infrastructure: 0 }));
  let priorMarkup = 1;
  let previousLithium = lithiumBenchmark.reference;
  let previousCells = initialLi.grid;
  let previousOther = total(initialLi.ordinary) * P.lithium.competing;
  let storedMetals: Lots | undefined;
  let oreDemand: OreDemand = { ordinary: P.worldMetalSales, equipment: 0, bill: 0, credit: 0, scrap: 0, conventional: P.worldMetalSales };
  /** Share of each country's normal saving that finds something to fund. */
  let placed = each(() => 1);
  /** Matched financing for each portfolio of paid contracts. */
  let matchedCredit = each(() => 1);
  let primaryPerPerson: number[] | undefined;
  const debt = each((c) => c.publicDebtShare * c.gdp);
  const initialBorrowing = each((c, i) => Math.min(Math.max(0, -c.budgetBalanceShare) * c.gdp,
    financingLimit(c, at(debt, i), c.gdp, 0, P).limit));
  // National saving is already net of the initial public deficit. Add the
  // bond-financed part back once, then subtract actual issuance each year.
  const grossSavingRate = each((c, i) => c.savingsRate + at(initialBorrowing, i) / c.gdp);
  let ordinaryScale = measuring ? 1 : run.scale;
  let prevShares: Shares[] | undefined;
  let prevPrices = { food: 1, fuel: 1, mineral: 1, experience: 1 };
  const prevShelterPrice = each(() => 1);
  let shelterBase: number[] | undefined;

  const countries: Record<string, CountryYear[]> = {};
  for (const c of inputs) countries[c.iso3] = [];
  const world: WorldYear[] = [];
  const weights = marketWeights(inputs);
  const creditPath = borrowingPath(P.rates, years, P.publicFinance.refinancingHalfLife);
  const baseValuations = inputs.map((c) => assumptionsFor(c, P.equity));
  const dollar = inputs.findIndex((c) => c.iso3 === 'USA');
  const histories = each((c) => countries[c.iso3]!);

  // ── 'pk' framework: fixed task needs, 2026 shares and two money stocks ──
  const need0 = {
    office: thinkers0.map((x, i) => x / at(grossOutput0, i)), physical: makers0.map((x, i) => x / at(grossOutput0, i)),
  };
  const payoutRatio = baseValuations.map((v) => Math.min(1, v.pe * v.yield));
  /** Private orders worldwide over what all countries together can fill, once every country is at capacity. One while
   * any has capacity to spare. In 2026 it scales the opening private spending instead. */
  let pressure = 1;
  /** Share of its capacity each country sold, which its own customers decide, and the UBI its state would need to
   * pay for all of it to sell, as a share of capacity. */
  let using = each(() => 1), asked = each(() => 0);
  /** Who each country buys general output from (buyer, then seller), as in 2026. */
  let suppliers: number[][] | undefined;
  /** What each currency is worth against the others, at 2026 prices. 2026 = 1. */
  const exchange = each(() => 1);
  /** Share of each country's general purchases that came from abroad last year. */
  const importShare = each(() => 0);
  /** Travel wanted over what unique places can take. */
  let travelUse = 1;
  const wageShare = { office: each(() => 0), physical: each(() => 0) };
  const openingPay = { office: each(() => 0), physical: each(() => 0) };
  /** A year of the cheapest healthy diet, before this year's retail price. Without a survey: the middle country's. */
  const diets = inputs.map((c) => foodSource(c.iso3).basket?.value);
  const middleDiet = diets.filter((x) => x !== undefined).sort((x, y) => x - y)[Math.floor(diets.filter((x) => x !== undefined).length / 2)] ?? 0;
  const dietCost = diets.map((x) => (x ?? middleDiet) * 365 * openingPrice);
  /** Share of take-home pay spent, share of their wealth that owners and savers spend a year, both as in 2026, and
   * what was paid out to owners in 2026. */
  const wageSpending = each(() => 1);
  const wealthSpending = each(() => 0);
  /** What shares in a country's firms are worth, and in 2026 expected profit for each dollar in them, their size
   * against money held, and the interest rate. */
  const shareWorth = each(() => 0);
  const shareTerms = each(() => ({ wanted: 0, ratio: 1, rate: 0 }));
  /** Banks' own funds, what people owe them, and the share of expected earnings banks do not lend against. */
  const bankFunds = each(() => 0), householdDebt = each(() => 0), safety = each(() => 0), cashForecast = each(() => 0);
  /** What people without property spent per head in the years remembered. They borrow before they give it up. */
  const living: number[][] = each(() => []);
  /** Pay for work no machine can do in the years remembered, in goods. People bargain to get back what they had. */
  const payPast: number[][] = each(() => []);
  /** What foreigners will let each country owe in all, and how far beyond what exports can serve they already went in 2026. */
  const foreignRoom = each(() => Infinity), foreignNorm = each(() => 1);
  /** What each country's exports could serve last year, and the share of it foreigners do not lend against. Like banks at
   * home, they ask for a margin as wide as they were let down in the years they remember. */
  const servedBefore = each(() => 0), foreignSafety = each(() => 0);
  /** What owners and savers hold: shares, money, and their banks. */
  const wealthNow = (i: number) => Math.max(0, at(shareWorth, i) + at(deposits, i) + at(bankFunds, i));
  /** Private spending per person that is enough, in 2026 purchasing power. */
  let enough = Infinity;
  /** Money pay for work no machine can do, as bargained since 2026, and what it buys. 2026 = 1. */
  const moneyPay = each(() => 1), goodsPay = each(() => 1);
  const owners0 = each(() => 0);
  /** States that issue their own money always pay their obligations. */
  const issuer = each((c) => pk && (ownCurrency(c.iso3) || P.euroBacked && currencyOf(c.iso3) === 'EUR'));
  /** Share of people with a job who had work last year. */
  const hiredShare = each(() => 1);
  const bankLoans = each(() => 0);
  const deposits = each((_, i) => at(debt, i));
  /** Money kept by states that owe nothing. */
  const stateCash = each(() => 0);
  /** States with their own money pay whatever UBI lets all output be sold. Otherwise sales can fall short. */
  const filling = P.stateUbi === 'fill' && issuer.some((x) => x);
  /** What banks and debtors abroad fail to pay is lost to all who hold money, people and the state alike. */
  const loseSavings = (i: number, lost: number) => {
    const own = Math.max(0, at(deposits, i)), all = own + at(stateCash, i), share = all > 0 ? own / all : 1;
    deposits[i] = at(deposits, i) - share * lost;
    stateCash[i] = at(stateCash, i) - (1 - share) * lost;
  };
  /** Claims on other countries from before 2026, which are in nobody's accounts here, and those gained since. */
  const before2026 = each((c) => c.netForeignAssets);
  const abroadNow = (i: number) => at(assets, i) - at(before2026, i);
  // Money. Each currency has one price for general output. Nobody can undercut
  // people at work no machine can do, so their money pay moves only with what
  // they make. Pay a machine can match, and machines, cost what goods cost.
  // Prices are therefore anchored by the money pay of the first kind of work.
  const currency = inputs.map((c) => currencyOf(c.iso3));
  const priceLevel = each(() => 1);
  /** Buyers turn to suppliers whose price has fallen against others', and slowly. */
  const suppliersNow = () => suppliers!.map((row) => {
    const pull = row.map((s, i) => s * (at(priceLevel, i) * at(exchange, i)) ** -P.tradeElasticity), all = total(pull);
    return pull.map((x) => x / all);
  });
  /** Last year's cost of a unit of output at full use, metal bought per unit, and how far the currency fell. */
  const normalCost = each(() => 1);
  const metalPerUnit = each(() => 0);
  const slipped = each(() => 1);
  /** Share of capacity sold last year. */
  const lastUse = each(() => 1);
  /** Demand for each country's general output in the years firms remember, oldest first.
   * They remember as long as job seekers do. Before 2026 it follows the opening trend. */
  const memory = Math.round(P.offerYears);
  const meanGrowth = (past: number[]) => past.slice(1).reduce((s, x, k) => s + x / at(past, k) - 1, 0) / memory;
  const demandPast = each((c, i) => Array.from({ length: memory + 1 }, (_, k) => at(grossOutput0, i) / (1 + c.growth) ** (memory + 1 - k)));
  /** The most made in a year up to each of those years. Regaining what was made before teaches nothing new. */
  const madePast = demandPast.map((x) => [...x]);
  /** The highest demand up to each of those years. Sales regained after a slump need no plant beyond what the last peak needed. */
  const peaks = demandPast.map((x) => [...x]);
  /** Share of owners' income the levy took last year, and money that owners who left have taken abroad. */
  const levyRate = each(() => 0), moneyAway = each(() => 0);
  /** Sales that go with plant moved between countries, until that plant is built and shows in what is sold. */
  let moving: { left: number; sales: number }[][] = each(() => []);
  /** Last year's pay for one task, and what an office task would pay with no machine to compare. */
  let lastPay: { office: number[]; physical: number[]; officeAlone: number[] } | undefined;

  for (const year of years) {
    const dt = year - P.startYear;
    try {
    const borrowing = creditPath[dt]!;
    const extraCost = borrowing.treasury + borrowing.spread;
    const lending = extraCost ? baseHurdle.map((r) => r + extraCost) : baseHurdle;
    // 'pk': no order has to earn more than the interest on it.
    const loanRate = each((c, i) => moneyRate(c, dt, P, borrowing.coupon, at(issuer, i)));
    const requiredReturn = pk ? total(loanRate.map((r, i) => r * inputs[i]!.gdp)) / total(inputs.map((c) => c.gdp)) : P.requiredReturn + extraCost;
    const hurdle = pk ? loanRate : lending;
    const incrementalClaims = claims.map(position);
    const foreignBids = prospects(histories.map((r) => r.at(-1)), incrementalClaims, lending, P.requiredReturn, externalDepth);
    const valuations = borrowing.valuation ? baseValuations.map((v) => reprice(v, borrowing.valuation)) : baseValuations;
    const { circuits, imported, domestic, transmitted, hosted, remoteSource, foreign: abroad, loss,
      plannedExports, plannedRemote, plannedLoss } = network.opening();
    const mineStarts = pipeline.map((x) => x.at(dt));
    const inherited = preexisting.map((x) => x.schedule.get(year + 1) ?? noProjects);
    const pending = projects.map((q) => ({ ...q.pending }));
    const thinkingTasks = each((c) => capability('office', year, c.readiness, P));
    const thinkingTasksNext = each((c) => capability('office', year + 1, c.readiness, P));
    const physicalTasks = each((c) => capability('physical', year, c.readiness, P));
    const frontier = capability('physical', year, 1, P);
    const { kwPerAiWorker, kwNext, computeCost, windCost, fusionCostPerWatt } = technology(P, dt);
    const robotWork = robotPerformance(year, P);
    const design = equipmentDesign(designPrice, priorMarkup, fabricationKwh * efficiency, P);
    const assemblyCharge = design.adjustment * metalUnit;
    const standardRobot = wrightCost(P.robotCost, P.robotCostRefUnits, cumulativeRobots, P.robotLearning, P.robotCostFloor);
    const robotCost = standardRobot + P.robotMetal * assemblyCharge;
    const chipCostAtOne = computeCost + 1e6 * P.computeMetalPerKw * assemblyCharge;
    const premiumsAt = (prices: number[]) => byAsset(prices.map((x, k) => (x - 1) * metalUnit * (k < scalableKinds.length ? design.intensity : 1)));
    const panelCost = wrightCost(P.solar.costPerWatt, P.solar.cumulativeGw, cumulativeSolarGw, P.solar.learning, P.solar.floor);
    const storageCost = Math.max(P.storage.floor, P.storage.costPerKwh * Math.pow(1 - P.storage.decline, dt));
    const fusionOn = each((c) => P.toggles.fusion && year >= P.fusion.year + P.physicalLagMax * (1 - c.readiness));
    const ipShare = lerp(P.aiIpShareStart, P.aiIpShareEnd, dt / Math.max(1, P.aiIpShareEndYear - P.startYear));
    const carbonWarming = P.climate.tcre * cumulativeEmissions / 1000;
    const previousHeat = world.at(-1)?.heat;
    const warming = carbonWarming + (previousHeat?.nextSurface ?? 0);
    const climate = each((c, i) => climateEffects(c, warming, P, histories[i]!.at(-1)?.heat.nextLocal));
    const lastMetalPrices = componentPrices.map((p) => p * prevPrices.mineral);
    const conventional = industry.map((sector, i) =>
      existingMines(sector, at(oldExtraction, i), lastMetalPrices, P, at(mineStarts, i).copperReady));
    const legacyMix = conventional.map((o, i) => o.production > 0
      ? o.volumes.map((x) => x / o.production) : conventionalMix(at(inputs, i)));
    const legacyRel = legacyMix.map((mix) => value(mix, componentPrices));
    const scrap = inventory.map((x) => scrapByMetal(x, P));
    const recyclingPower = scrap.map((s, i) => s.lots.reduce((twh, x, j) =>
      twh + x.available * at(industry, i).recycling[j]! / 1e9, 0));
    const benchmark = normalPrices(world, P.windfall.years);
    if (storedMetals) oreDemand.inventory = {
      stock: value(storedMetals.available, componentPrices), price: unitCost(ordinaryMix, benchmark.metals, P.metalMix.substitution),
    };
    const mining = oreContracts(each((c, i) => {
      const previous = histories[i]!.at(-1);
      const tariff = (previous?.energy.newSupplyCostPerMwh ?? 0) / 1e3;
      const charge = at(hurdle, i);
      const mineTime = leadTime('mines', P.construction.timeScale / at(constructionSpeed, i), P);
      const miningCapital = priorMarkup * (1 + at(importCost, i)) / 2 * P.processing.mineCapital;
      const newGeneration = previous?.energy.newSupplyCapitalPerKwh ?? 0;
      const cash = pk ? Infinity :
        fundingEstimate(at(foreignBids, i), previous?.gni ?? c.gdp, previous?.windfall.rate ?? c.savingsRate, previous);
      const recent = histories[i]!.slice(-Math.ceil(P.construction.years.mines));
      const proposed = recent.reduce((s, r) => s + r.materials.mineRequests, 0);
      const started = recent.reduce((s, r) => s + r.projects.paid.mines, 0);
      return {
        country: c, position: at(mines, i).opening, productivity: at(constructionSpeed, i),
        cash, plant: miningCapital, gridPerKwh: newGeneration, tariff: tariff / metalUnit,
        annualPlant: miningCapital * (charge + P.processing.wear) * capitalDelay(mineTime, charge) / metalUnit,
        fill: proposed > 0 ? Math.min(1, started / proposed) : 1,
        power: previous?.energy.powered.expansion ?? 1,
      };
    }), componentPrices, oreDemand, P);
    const miningWanted = mining.map((x) => x.run);
    const activeMix = mining.map((x) => x.running);
    const grade = mining.map((x) => x.grade);
    const newRel = activeMix.map((mix) => value(mix, componentPrices));

    // ── People ────────────────────────────────────────────────────────────
    const population = each((_, i) => at(at(demographics, i), dt));
    const pop = population.map((d) => d.pop);
    // Before electricity is allocated, operating plants compete against
    // last year's harvest updated for known population and trend growth.
    // Income and local power costs are the latest observable values.
    const foodBudgets = each((_, i) => at(pop, i) * at(realPc, i) * at(priceIndex, i));
    const foodForecast = {
      bids: each((_, i) => foodBid(at(foodBase, i), at(pop, i), at(foodBudgets, i))),
      income: foodBudgets, travel: each((_, i) => prevShares?.[i]?.experience ?? 0),
      shelter: pk && prevShares ? prevShares.map((x) => x.shelter) : P.shelterShare, elasticity: P.supplyElasticity.food, prior: prevPrices.food,
    };
    const syntheticWanted = !foodPlants.some(q => q > 0) ? foodPlants : clearPlants({
      ...foodForecast, harvest: total(histories.map((h) => {
        const last = h.at(-1)!;
        return last.food.production - last.materials.syntheticFood;
      })) * (1 + P.foodTrendGrowth) / prevPrices.food ** P.supplyElasticity.food, committed: 0,
    }, foodPlants.map((capacity, i) => ({ capacity, cost: histories[i]!.at(-1)!.foodProject.power })));
    const potential = population.map((d) => d.laborForce);
    const serviceIndex = each((_, i) => {
      const age = (1 + P.olderServicePremium * at(population, i).olderShare) /
        (1 + P.olderServicePremium * at(at(demographics, i), 0).olderShare);
      return age * Math.pow(Math.max(1, at(realPc, i) / (countries[inputs[i]!.iso3]![0]?.realConsumptionPerPerson ?? at(baseRealPc, i))), P.serviceIncomeElasticity);
    });
    // 'pk': a person does the same tasks in a year whichever kind they came from and however new they are.
    const jobs = each((c, i) => jobAccount(c, at(labor, i), at(potential, i), pk ? Infinity : P.jobChoice, pk ? 0 : P.trainingExposure));
    const laborForce = jobs.map((x) => x.potential - x.inactive);
    const employed = jobs.map((x) => x.employed);
    const thinkerShare = labor.map(({ people }) => people.office / (people.office + people.physical));
    const officePeople = each((_, i) => at(thinkerShare, i) * at(employed, i) * at(jobs, i).officeSchedule);
    const physicalPeople = each((_, i) => (1 - at(thinkerShare, i)) * at(employed, i) * at(jobs, i).physicalSchedule);
    const humanWork = each((_, i) => at(officePeople, i) + at(physicalPeople, i));
    const hoursShare = jobs.map((x, i) => x.physicalSchedule + at(thinkerShare, i) * (x.officeSchedule - x.physicalSchedule));
    const thinkers = units.office.map((u, i) => u.perPerson * at(officePeople, i) * at(jobs, i).officeFit);
    const makers = units.physical.map((u, i) => u.perPerson * at(physicalPeople, i) * at(jobs, i).physicalFit);

    // ── 1. Energy: can the machines run? ──────────────────────────────────
    const liWork = lithiumWork(inputs, lithiumStocks, previousCells, previousOther, P, dt === 0);
    const robotEnergy = each((_, i) => (at(robots, i) * P.robotKwhPerYear) / 1e9);
    // Only the opening equipment uses the calibrated baseline load factor.
    const computeEnergy = each((c, i) => at(compute, i) * P.computeTwhPerGw
      - c.computeGw * (1 - P.depreciation.compute) ** dt * (P.computeTwhPerGw - at(computeLoad, i)));
    const robotBuildEnergy = factoryDeliveries.map((x) => x.robots);
    // 'pk': those with no work stay home. This year's hiring is not known
    // before power is dispatched, so last year's share is used.
    const atWork = each((_, i) => at(employed, i) * at(hiredShare, i));
    const homeEnergy = each((c, i) => householdEnergy(at(homeEnergy0, i), at(pop, i) / c.pop,
      at(atWork, i) / at(startingEmployment, i), at(hoursShare, i), at(realPc, i) / at(baseRealPc, i), efficiency, at(climate, i).coolingLoad, P));
    const physicalMix = (i: number, u: number): TaskMix => combineTasks(robotWork * at(robots, i) * u, at(makers, i), at(physicalTasks, i));
    const districts = each((c, i) => {
      const currentFarms = Math.max(0, at(solar, i) - at(localLeases, i).opening().roofs) + at(hosted, i);
      const connected = at(transmitted, i) + at(loss, i);
      return district(c, at(structures, i), at(renewals, i), farmArea(c, currentFarms), terminalArea(connected, P), P, at(fusion, i));
    });
    const nameplateScale = each((c, i) => at(grossOutput0, i) * at(productivity, i) * Math.pow(at(districts, i).productive / c.capitalStock, a));
    // 'pk': each unit of output needs a fixed number of tasks of each kind
    // and a fixed amount of building. Productivity lowers all three alike.
    // Heat changes what an hour of work and a building yield, so it moves
    // all three with productivity. It cannot ask for more people than there are.
    const yieldNow = each((_, i) => at(productivity, i) * lerp(at(climate, i).humanProductivity, 1, at(physicalBefore, i)));
    const needOffice = each((_, i) => at(need0.office, i) / at(yieldNow, i));
    const needPhysical = each((_, i) => at(need0.physical, i) / at(yieldNow, i));
    const buildings = each((c, i) => at(grossOutput0, i) * at(yieldNow, i) * at(districts, i).productive / c.capitalStock);
    const plantLoad = (site: IndustryLoad, i: number, tasks: number, work: number, roofed: number, classical: number) => pk
      ? fixedLoad(site, at(makers, i), at(needPhysical, i), tasks, work, roofed, at(grossOutput0, i), P)
      : physicalLoad(site, classical, at(makers, i), at(makers0, i), tasks, work, P);
    const mineralNeed = (i: number, q: number) => {
      const populationScale = at(pop, i) / inputs[i]!.pop;
      const realGrowth = q / at(grossOutput0, i) / populationScale;
      return ordinaryScale * mineralPerOutput * at(grossOutput0, i) * populationScale * Math.pow(realGrowth, P.materialOutputElasticity);
    };
    const unmodified = each((_, i) => ({
      inherited: at(productionEnergy0, i),
      standard: standardIntensity * at(grossOutput0, i),
      surviving: (1 - at(annualWear, i)) ** dt,
      efficiency: 1,
    }));
    // Size drives and heat recovery for the physical plant on site. A
    // paid order only changes this schedule after commissioning.
    const retrofit = each((_, i) => {
      const site = at(unmodified, i);
      const full = plantLoad(site, i, at(physicalTasks, i), robotWork, at(buildings, i),
        at(nameplateScale, i) / at(grossOutput0, i))(at(robots, i));
      const curve = retrofitCurve(full.production, P);
      const intensity = curve.intensity(at(retrofits, i));
      return { curve, intensity, price: expectedElectricity(at(histories, i), P) };
    });
    const industryLoad = unmodified.map((site, i) => ({ ...site, efficiency: efficiency * at(retrofit, i).intensity }));
    const physicalLoads = each((_, i) => plantLoad(at(industryLoad, i), i, at(physicalTasks, i), robotWork,
      at(buildings, i), at(nameplateScale, i) / at(grossOutput0, i)));
    const windFleet = turbines.map((fleet) => fleet.opening());
    const variableCapacity = each((_, i) => at(solar, i) + at(wind, i) + at(transmitted, i));
    const storageCoverage = each((_, i) => {
      const need = (at(variableCapacity, i) + at(loss, i)) * storageRequired;
      return need > 0 ? Math.min(1, at(storage, i) / need) : 1;
    });
    const cleanCapacity = each((_, i) => at(existingClean, i) + at(fusion, i) + at(geothermal, i) + at(variableCapacity, i) * at(storageCoverage, i));
    // Quote the value of a full shift using known capacity and tasks.
    // These are bids. The rental market is settled below on powered hours.
    const allHands = each((_, i) => physicalMix(i, 1).effective / at(makers0, i));
    // 'pk': a machine's yearly cost for one task: capital charge, wear and
    // electricity. An AI worker sells at that cost plus the model owner's
    // share, and for no more than the person it replaces would be paid.
    const earlyPremium = premiumsAt(equipmentEstimates);
    const robotTaskCost = each((_, i) => ((priorMarkup * (standardRobot * at(importCost, i) + P.robotMetal * assemblyCharge) +
      earlyPremium.robots * P.robotMetal) * (at(hurdle, i) + P.depreciation.robots) + P.robotKwhPerYear * at(retrofit, i).price) / robotWork);
    const chipQuote = priorMarkup * chipCostAtOne + earlyPremium.compute * 1e6 * P.computeMetalPerKw;
    const aiUnitCost = each((_, i) => kwPerAiWorker / 1e6 * (chipQuote * (at(hurdle, i) + P.depreciation.compute) +
      P.computeTwhPerGw * 1e9 * at(retrofit, i).price));
    const installedCompute = total(computeEnergy);
    const aiCostPrice = installedCompute > 0
      ? total(each((_, i) => at(computeEnergy, i) * at(aiUnitCost, i))) / installedCompute / (1 - ipShare) : 0;
    const officeMarket = each((_, i) => at(thinkers, i) * at(thinkingTasks, i));
    const aiCeiling = lastPay && total(officeMarket) > 0
      ? total(each((_, i) => at(officeMarket, i) * lastPay!.officeAlone[i]! / at(importCost, i))) / total(officeMarket) : Infinity;
    const pkAiPrice = Math.min(aiCostPrice, aiCeiling);
    // Capacity: machines and people fill each kind of task in fixed
    // proportions. The world's AI goes where office tasks can use it.
    const capacityAt = (running: (i: number) => number, supply: number) => {
      const robotTasks = each((_, i) => robotWork * at(robots, i) * running(i));
      const hands = each((_, i) => kindCapacity(at(robotTasks, i), at(makers, i), at(needPhysical, i), at(physicalTasks, i)));
      const wanted = each((_, i) => at(thinkingTasks, i) * at(needOffice, i) * Math.min(at(hands, i), at(buildings, i)));
      const ai = allocateWithCaps(supply, wanted, wanted);
      const ceiling = each((_, i) => Math.min(
        kindCapacity(at(ai, i), at(thinkers, i), at(needOffice, i), at(thinkingTasks, i)), at(hands, i), at(buildings, i)));
      return { robotTasks, ai, ceiling };
    };
    const fullSupply = total(computeEnergy) * 1e6 / P.computeTwhPerGw / kwPerAiWorker;
    const fullShift = pk ? capacityAt(() => 1, fullSupply) : undefined;
    const fullCompute = fullShift ? { price: pkAiPrice, workers: fullShift.ai } : clearCompute(each((_, i) => demandCurve(
      at(thinkers, i), at(thinkers0, i), at(allHands, i), at(nameplateScale, i),
      at(payrollWeight, i), P.taskSubstitution, a, at(thinkingTasks, i), at(importCost, i),
    )), fullSupply);
    // 'pk': a kWh of computing is worth the output its office tasks let through,
    // the same measure as a kWh of ordinary production.
    const computeValue = fullShift ? (installedCompute > 0 ? total(each((_, i) => at(fullShift.ai, i) / at(needOffice, i))) / installedCompute : 0) :
      fullCompute.price * (1 - ipShare) * 1e6 / P.computeTwhPerGw / kwPerAiWorker;
    const offerVolume = each((_, i) => ({
      primary: at(conventional, i).production * at(legacyRel, i),
      expansion: at(miningWanted, i) * at(newRel, i),
      recycling: at(scrap, i).lots.reduce((s, x, j) => s + x.available * componentPrices[j]!, 0),
    }));
    const loadAtFull = each((c, i) => {
      const minds = combineTasks(at(fullCompute.workers, i), at(thinkers, i), at(thinkingTasks, i));
      const bundle = combineWork(minds.effective / at(thinkers0, i), at(allHands, i), at(payrollWeight, i), P.taskSubstitution);
      const receipts = fullShift ? at(fullShift.ceiling, i) : at(nameplateScale, i) * bundle.total ** (1 - a);
      const aiBill = fullCompute.price * at(fullCompute.workers, i) * at(importCost, i);
      const mine = at(conventional, i);
      const unit = metalUnit * prevPrices.mineral;
      const offer = at(offerVolume, i);
      return powerMarket({
        homes: at(homeEnergy, i).homes, robots: at(robotEnergy, i),
        robotBuilding: at(robotBuildEnergy, i), infrastructure: at(factoryDeliveries, i).infrastructure,
        productionAt: (u) => at(physicalLoads, i)(u * at(robots, i)).production,
        outputAt: (u, twh) => productionServed(at(industryLoad, i), at(physicalLoads, i)(u * at(robots, i)).scale, twh),
        industryRevenue: receipts - aiBill,
        compute: { twh: at(computeEnergy, i), revenue: at(computeEnergy, i) * computeValue },
        food: { twh: at(syntheticWanted, i) * P.foodKwhPerDollar / 1e9, revenue: at(syntheticWanted, i) * prevPrices.food },
        lithium: { twh: at(liWork, i).twh, revenue: at(liWork, i).quantity * previousLithium },
        primary: { twh: mine.twh, revenue: unit * offer.primary },
        expansion: {
          twh: at(mining, i).runningKwh / 1e9,
          revenue: unit * offer.expansion,
        },
        recycling: { twh: at(recyclingPower, i), revenue: unit * offer.recycling },
        essentialIndustry: at(pop, i) / c.pop * at(industryLoad, i).efficiency * at(productionEnergy0, i) * P.essential.industry,
        essentialHomes: at(pop, i) / c.pop * efficiency * at(homeEnergy0, i) * P.essential.homes,
      });
    });
    const seasons = loadAtFull.map((x, i) => seasonalSupply(x, inputs, i, at(circuits, i),
      at(solar, i), at(cleanCapacity, i), at(storageCoverage, i), at(fossilCapacity, i), P,
      windSurplus(at(inputs, i).windSites, at(windFleet, i).capacity, at(storageCoverage, i), P)));
    const requestedFuel = seasons.map((x) => x.fuel);
    const priorityFuel = seasons.map((x) => x.priority);
    const fuelRun = extractFuels(fuelSystem, requestedFuel, P, priorityFuel);
    const installed = cleanCapacity.map((x, i) => x + at(seasons, i).additional + at(fuelRun.used, i));
    const { energyUse, price: powerBidPrice } = minePower(seasons, fuelRun.used, offerVolume, oreDemand,
      prevPrices.mineral, mining[0]!.operatingPrice, P, dt === 0);
    const recovery = energyUse.map((e) => e.powered.recycling);
    const utilisation = energyUse.map((e) => e.utilisation);
    const scale = each((_, i) => at(nameplateScale, i) * at(energyUse, i).industry *
      lerp(at(climate, i).humanProductivity, 1, at(physicalBefore, i)));
    const syntheticFood = each((_, i) => at(syntheticWanted, i) * at(energyUse, i).powered.food);
    const secondary = each((_, i) => at(miningWanted, i) * at(energyUse, i).powered.expansion);
    const recovered = scrap.map((x, i) => x.available * at(recovery, i));
    const fossilUse = fuelRun.used;
    const emissions = each((c, i) => {
      // Preserve the reported national baseline and adjust the emissions
      // factor as the fuel mix changes. Process emissions are included.
      const carbon = (oil: number, gas: number, coal: number) => 73.3 * oil + 56.1 * gas + 94.6 * coal;
      const initial = at(fuelSystem.basePlants, i);
      const base = carbon(initial.oil, initial.gas, initial.coal);
      const row = at(fuelRun.country, i);
      const intensity = base > 0 ? c.emissionsMt / base : 0.0036 / P.electricEquivalent;
      return intensity * carbon(row.oil.used, row.gas.used, row.coal.used);
    });
    const emissionsGt = total(emissions) / 1000;
    // Hosts are paid for every MWh their farms deliver abroad.
    const exportUse = each((_, i) => at(cleanCapacity, i) > 0 ? at(storageCoverage, i) *
      Math.min(1, at(energyUse, i).total / at(cleanCapacity, i)) : 0);

    // ── 2. AI: the world's compute goes to whoever values it most ─────────
    const computeRunning = each((_, i) => at(computeEnergy, i) / P.computeTwhPerGw * at(energyUse, i).powered.compute);
    const activeCompute = total(computeRunning);
    const aiSupply = (activeCompute * 1e6) / kwPerAiWorker;
    // 'pk': capacity is a ceiling. What is made is what is sold: one world
    // rate of use, found with the markets below. Bids and leases set before
    // then use last year's rate of use on this year's capacity.
    const plant = pk ? capacityAt((i) => at(utilisation, i), aiSupply) : undefined;
    const capacity = each((_, i) => plant ? at(plant.ceiling, i) * at(energyUse, i).industry : 0);
    const workAt = (use: (i: number) => number) => each((_, i) => {
      const q = use(i) * at(capacity, i);
      const office = kindWork(at(plant!.ai, i), at(thinkers, i), at(needOffice, i), at(thinkingTasks, i), q);
      const hands = kindWork(at(plant!.robotTasks, i), at(makers, i), at(needPhysical, i), at(physicalTasks, i), q);
      return { q, office, hands, aiBill: pkAiPrice * at(importCost, i) * office.byMachine };
    });
    const expectedWork = plant ? workAt((i) => at(lastUse, i)) : undefined;
    const physical = each((_, i) => expectedWork ? at(expectedWork, i).hands.mix : physicalMix(i, at(utilisation, i)));
    const physicalWork = each((_, i) => at(physical, i).effective / at(makers0, i));
    const produce = (i: number, aiWorkers: number, tasks: number) => {
      const c = inputs[i] as CountryInput;
      const thinking = combineTasks(aiWorkers, at(thinkers, i), tasks);
      const work = combineWork(thinking.effective / at(thinkers0, i), at(physicalWork, i), at(payrollWeight, i), P.taskSubstitution);
      return { thinking, work, output: at(scale, i) * Math.pow(work.total, 1 - a) };
    };
    const curves = (tasks: number[]) => each((c, i) => demandCurve(
      at(thinkers, i), at(thinkers0, i), at(physicalWork, i), at(scale, i),
      at(payrollWeight, i), P.taskSubstitution, a, at(tasks, i), at(importCost, i),
    ));
    const nextCurves = pk ? [] : curves(thinkingTasksNext);
    const { price: aiPrice, workers: aiWorkers } = expectedWork
      ? { price: pkAiPrice, workers: expectedWork.map((w) => w.office.byMachine) }
      : clearCompute(curves(thinkingTasks), aiSupply);
    const aiRevenue = aiPrice * total(aiWorkers);
    const hostShare = each((_, i) => (activeCompute > 0 ? at(computeRunning, i) / activeCompute : 0));
    const aiIncome = each((c, i) => aiRevenue * ((1 - ipShare) * at(hostShare, i) + ipShare * c.aiModelShare));

    // ── 3. Production ─────────────────────────────────────────────────────
    const made = each((_, i): ReturnType<typeof produce> => expectedWork ? {
      thinking: at(expectedWork, i).office.mix, output: at(expectedWork, i).q,
      work: { total: at(expectedWork, i).q / (at(grossOutput0, i) * at(productivity, i)), thinkingShare: at(payrollWeight, i) },
    } : produce(i, at(aiWorkers, i), at(thinkingTasks, i)));
    const output = each((_, i) => at(made, i).output);
    const aiCost = each((_, i) => aiPrice * at(importCost, i) * at(aiWorkers, i));
    // Value a firm block against domestic production after paying for
    // compute. Idle installations cannot earn a second share of output
    // already supporting the occupied part of the same fleet.
    const powerBasis = each((_, i) => Math.max(at(energyUse, i).total, at(variableCapacity, i)));
    const valuePerTwh = each((_, i) => (at(output, i) - at(aiCost, i)) / at(powerBasis, i));
    const activeSites = localLeases.map((s, i) => s.opening(at(valuePerTwh, i)));
    const { royalties, links, rents: lineRents } = network.settle(exportUse, P, seasons.map((x) => x.sales), valuePerTwh);
    // Electricity site leases are a cost of the whole production chain.
    // Once the externally priced compute service is settled, workers,
    // robots and physical capital divide the remaining value added.
    const currentLeases = each((_, i) => {
      const current = at(activeSites, i), line = at(lineRents, i);
      return siteAccount(current, { roofs: 0, solar: 0, wind: 0, offshore: 0 }, line.hosted, line.imported, line.remote, at(valuePerTwh, i));
    });
    const retained = each((_, i) => 1 - at(currentLeases, i).paid / (at(output, i) - at(aiCost, i)));
    const gridServices = each((_, i) => at(royalties, i) - at(lineRents, i).hosted + at(lineRents, i).imported);
    // 'pk' pay. A full-time person is paid a fixed share of what the work is
    // worth, which is what the output it makes sells for after site leases.
    // Slack moves money wages and prices together, so it does not move this.
    // Nobody works for less than food costs, or the 2026 pay where that was
    // lower, nor for less than the chosen share of the UBI they get anyway.
    const floor = each((_, i) => {
      const last = countries[inputs[i]!.iso3]!.at(-1);
      if (!pk || !last) return { ubi: 0, office: 0, physical: 0 };
      const food = at(dietCost, i) * last.food.retail;
      return { ubi: P.payAgainstUbi * last.ubiPool / last.pop, office: Math.min(food, at(openingPay.office, i)), physical: Math.min(food, at(openingPay.physical, i)) };
    });
    const tasksPerOffice = each((_, i) => at(units.office, i).perPerson * at(jobs, i).officeFit);
    const tasksPerHand = each((_, i) => at(units.physical, i).perPerson * at(jobs, i).physicalFit);
    const worth = (i: number, q: number) => {
      const net = 1 - at(currentLeases, i).paid / q;
      return { net, office: at(tasksPerOffice, i) * net / at(needOffice, i), physical: at(tasksPerHand, i) * net / at(needPhysical, i) };
    };
    // A task a machine can do pays no more than the machine costs. A task
    // no machine can do keeps its pay. The pay of a kind is the average
    // over the tasks its people do, and at least what they work for.
    type Work = ReturnType<typeof workAt>[number];
    const payGain = each(() => 1);
    const contestedShare = (k: Work['office'], tasks: number) => k.byPeople > 0 ? (tasks * k.tasks - k.byMachine) / k.byPeople : 0;
    const machinePay = each((_, i) => ({
      office: installedCompute > 0 ? at(tasksPerOffice, i) * pkAiPrice * at(importCost, i) : Infinity,
      physical: at(tasksPerHand, i) * at(robotTaskCost, i),
    }));
    const kindPay = (i: number, role: 'office' | 'physical', k: Work['office'], value: number) => {
      const contested = contestedShare(k, at(role === 'office' ? thinkingTasks : physicalTasks, i));
      const normal = at(wageShare[role], i) * at(goodsPay, i) * value, beside = Math.min(normal, at(machinePay, i)[role]);
      const safe = (1 - contested) * normal;
      // Savings competition passes on lower prices, which raises what the pay
      // for tasks no machine can do is worth. A price on the rest is a price in goods.
      const least = at(floor, i), pay = Math.max(contested * beside + safe * at(payGain, i), least[role]);
      return { pay, held: Math.max(0, least.ubi - pay), safe, beside };
    };
    if (plant && !dt) {
      // Fix each kind's share once, so 2026 pay is the opening pay.
      workAt(() => 1).forEach((w, i) => {
        const value = worth(i, w.q), labour = at(openingWages, i);
        const share = (role: 'office' | 'physical', k: Work['office'], tasks: number, paid: number) => {
          const contested = contestedShare(k, tasks), machine = at(machinePay, i)[role];
          openingPay[role][i] = paid;
          wageShare[role][i] = (paid <= machine ? paid : (paid - contested * machine) / (1 - contested)) / value[role];
        };
        share('office', w.office, at(thinkingTasks, i), labour * at(payrollWeight, i) / at(officePeople, i));
        share('physical', w.hands, at(physicalTasks, i), labour * (1 - at(payrollWeight, i)) / at(physicalPeople, i));
      });
    }
    /** This year's price of general output over last year's. */
    const priceChange = each(() => 1);
    const payAt = (work: ReturnType<typeof workAt>) => {
      const revenue = pkAiPrice * total(work.map((w) => w.office.byMachine));
      return each((c, i) => {
        const w = at(work, i), value = worth(i, w.q), schedule = at(jobs, i);
        const office = kindPay(i, 'office', w.office, value.office), hands = kindPay(i, 'physical', w.hands, value.physical);
        const officeAlone = at(wageShare.office, i) * at(goodsPay, i) * value.office * at(payGain, i);
        const officeYears = w.office.employed * at(officePeople, i), handYears = w.hands.employed * at(physicalPeople, i);
        // People hold out for as much as their UBI. Firms cannot pay beyond what sales leave after every other cost.
        const more = office.held * officeYears + hands.held * handYears;
        const left = more > 0 ? w.q - office.pay * officeYears - hands.pay * handYears - w.aiBill - at(currentLeases, i).paid + Math.min(0, at(gridServices, i)) -
          at(fuelRun.purchases, i) - at(retirements, i).business - at(retirements, i).wear.robots - at(metalPerUnit, i) * w.q : 0;
        const afforded = more > 0 ? Math.min(1, Math.max(0, left) / more) : 1;
        const payOffice = office.pay + afforded * office.held, payHands = hands.pay + afforded * hands.held;
        const hired = { office: officeYears / schedule.officeSchedule, physical: handYears / schedule.physicalSchedule };
        const wages = payOffice * officeYears + payHands * handYears;
        const gross = employeeEarnings(c, hired.office / (hired.office + hired.physical), payOffice * schedule.officeSchedule,
          payHands * schedule.physicalSchedule, countries[c.iso3]![0]?.payPhysical ?? payHands, 1);
        const tax = payroll(c, at(payBasis, i), gross, hired.office, hired.physical, payOffice * officeYears, payHands * handYears);
        const proceeds = w.q - wages - w.aiBill - at(currentLeases, i).paid + Math.min(0, at(gridServices, i));
        return {
          top: { office: value.office, physical: value.physical }, beside: { office: office.beside, physical: hands.beside }, payOffice, payHands, officeAlone, hired, wages, afforded,
          safe: office.safe * officeYears + hands.safe * handYears, gross, tax, proceeds,
          bid: materialBid(mineralNeed(i, w.q), proceeds - at(fuelRun.purchases, i)),
          aiIncome: revenue * ((1 - ipShare) * at(hostShare, i) + ipShare * c.aiModelShare),
        };
      });
    };
    const retirements = books.map((b, i) => retirement(b, P, at(annualWear, i)));
    // Cost of all that could be made, before metal: pay, AI services, leases, fuel, upkeep and wear.
    const fullWork = plant ? workAt(() => 1) : undefined, normalPay = fullWork ? payAt(fullWork) : undefined;
    const costBeforeMetal = (pay: ReturnType<typeof payAt>) => pay.map((x, i) =>
      at(fullWork!, i).q - x.proceeds + at(fuelRun.purchases, i) + at(retirements, i).business + at(retirements, i).wear.robots);
    const unitCostsAt = (pay: ReturnType<typeof payAt>) => costBeforeMetal(pay).map((x, i) => x / at(fullWork!, i).q + at(metalPerUnit, i));
    if (fullWork && normalPay && dt) {
      const unitCosts = unitCostsAt(normalPay);
      for (const money of new Set(currency)) {
        const members = inputs.flatMap((_, i) => currency[i] === money ? [i] : []);
        // Firms add a margin to what a unit costs at last year's prices, so prices move with that cost. It is counted at
        // full use, so slack alone moves no price. What firms do not pass on widens the margin. One price holds wherever the money is used.
        const made = total(members.map((i) => at(fullWork, i).q));
        const costChange = total(members.map((i) => at(fullWork, i).q * at(unitCosts, i) / at(normalCost, i))) / made;
        const passed = 1 + P.passThrough * (costChange - 1);
        // Orders that could not be filled wait. They raise no price by themselves. A currency that fell makes imports dearer. The issuer's stands for all who use its money.
        const issuing = members.find((i) => at(issuer, i)) ?? members[0]!;
        for (const i of members) {
          // Money pay for work no machine can do is agreed already, so it buys more when prices follow cost down.
          // Dearer imports raise prices ahead of money pay. People have to bargain for what they lose.
          priceChange[i] = passed * (1 + at(importShare, issuing) * (at(slipped, issuing) - 1));
          payGain[i] = 1 / at(priceChange, i);
          priceLevel[i] = at(priceLevel, i) * at(priceChange, i);
          const x = revalue({ deposits: at(deposits, i), stateCash: at(stateCash, i), bankFunds: at(bankFunds, i), loans: at(bankLoans, i), debt: at(debt, i), household: at(householdDebt, i) }, abroadNow(i), at(priceChange, i));
          debt[i] = x.debt;
          bankLoans[i] = x.loans;
          householdDebt[i] = x.household;
          bankFunds[i] = x.bankFunds;
          deposits[i] = x.deposits;
          stateCash[i] = x.stateCash;
        }
      }
      unitCostsAt(payAt(fullWork)).forEach((x, i) => { normalCost[i] = x; });
    }
    // The central bank sets the money rate. Lenders gain when prices fall and lose when they rise.
    const limits = each((c, i) => financingLimit(c, at(debt, i), countries[c.iso3]!.at(-1)?.gdp ?? c.gdp, dt, P, borrowing.coupon, at(issuer, i)));
    const expectedPay = expectedWork ? payAt(expectedWork) : undefined;
    const thinkingPay = each((_, i) => (1 - a) * at(output, i) * (made[i] as (typeof made)[number]).work.thinkingShare);
    const physicalPay = each((_, i) => ((1 - a) * at(output, i) - at(thinkingPay, i)) * at(retained, i));
    const robotPay = each((_, i) => pk ? 0 : at(physicalPay, i) * at(physical, i).machineShare);
    const payThinking = each((_, i) => expectedPay ? at(expectedPay, i).payOffice :
      Math.max(0, at(thinkingPay, i) - at(aiCost, i)) * at(retained, i) / at(officePeople, i));
    const payPhysical = each((_, i) => expectedPay ? at(expectedPay, i).payHands :
      (at(physicalPay, i) - at(robotPay, i)) / at(physicalPeople, i));
    const wages = each((_, i) => expectedPay ? at(expectedPay, i).wages :
      at(payThinking, i) * at(officePeople, i) + at(payPhysical, i) * at(physicalPeople, i));
    const employeeGross = each((c, i) => expectedPay ? at(expectedPay, i).gross :
      employeeEarnings(c, at(thinkerShare, i), at(payThinking, i) * at(jobs, i).officeSchedule,
        at(payPhysical, i) * at(jobs, i).physicalSchedule, countries[c.iso3]![0]?.payPhysical ?? at(payPhysical, i), 1));
    const directTax = each((c, i) => expectedPay ? at(expectedPay, i).tax : payroll(c, at(payBasis, i), at(employeeGross, i),
      at(thinkerShare, i) * at(employed, i), (1 - at(thinkerShare, i)) * at(employed, i),
      at(payThinking, i) * at(officePeople, i), at(payPhysical, i) * at(physicalPeople, i)));
    const displacement = each(
      (c, i) => c.cognitiveShare * (made[i] as (typeof made)[number]).thinking.machineShare + (1 - c.cognitiveShare) * at(physical, i).machineShare,
    );

    // UBI programmes react to this year's displacement
    const blocDisplacement = new Map<string, { pop: number; displaced: number }>();
    for (let i = 0; i < n; i++) {
      const c = inputs[i] as CountryInput;
      programs[i] = stepUbiProgram(programs[i] as UbiProgram, year, at(displacement, i), ubiRule);
      for (const bloc of c.blocs) {
        const b = blocDisplacement.get(bloc) ?? { pop: 0, displaced: 0 };
        b.pop += at(pop, i);
        b.displaced += at(pop, i) * at(displacement, i);
        blocDisplacement.set(bloc, b);
      }
    }
    if (P.toggles.blocPooling) {
      for (const [bloc, b] of blocDisplacement) blocPrograms.set(bloc, stepUbiProgram(blocPrograms.get(bloc) ?? NO_PROGRAM, year, b.displaced / b.pop, ubiRule));
    }
    const pooledBloc = each((c) => (P.toggles.blocPooling ? c.blocs[0] : undefined));
    const payout = each((_, i) => {
      const bloc = pooledBloc[i];
      return ubiPayoutFraction(bloc ? (blocPrograms.get(bloc) as UbiProgram) : (programs[i] as UbiProgram), ubiRule);
    });

    // A prototype at the frontier doesn't work on a farm. Automated
    // capacity depends on machines actually employed, plus local expertise.
    const deployed = each((_, i) =>
      (0.25 * at(made, i).thinking.machineShare + 0.75 * at(physical, i).machineShare) / P.automatableMax);
    // Scarce-goods capacity
    const foodCapacity = each((c, i) => {
      const productivity = at(climate, i).cropYield * (1 + P.foodAutomationGain * at(deployed, i)) *
        Math.sqrt(at(energyUse, i).industry);
      if (measuring && productivity > 0) farmProductivity[i] = productivity;
      return c.base.food * (1 + P.foodTrendGrowth) ** dt * productivity / at(farmProductivity, i);
    });
    const { receipts: fuelReceipts, purchases: fuelCosts, price: fuelPrice } = fuelRun;
    const mineralCapacity = conventional.map((o, i) => o.production * metalUnit * at(energyUse, i).powered.primary);
    const experienceCapacity = each(
      (c, i) => (c.base.experience * (1 + P.experienceAutomationGain * at(deployed, i)) + c.experienceLatent * at(deployed, i)) * Math.pow(1 + P.experienceGrowth, dt),
    );
    // Consumption shifts towards less material-intensive services as real
    // output per person increases. Do not apply that discount to hardware.
    const ordinaryMineralNeed = each((_, i) => mineralNeed(i, at(output, i)));

    const capitalProceeds = each((_, i) => expectedPay ? at(expectedPay, i).proceeds :
      a * at(output, i) * at(retained, i) + Math.min(0, at(gridServices, i)));
    const materialBids = each((_, i) => materialBid(at(ordinaryMineralNeed, i), at(capitalProceeds, i) - at(fuelCosts, i)));
    const depreciationAllowance = retirements.map((b) => b.machines);

    // ── 4. Bid for projects ───────────────────────────────────────────────
    // Size plant against current productive work. An existing paid order
    // counts in the pipeline, but does not work before it is commissioned.
    const crew = each((c, i) => (pk ? at(capacity, i) / (at(grossOutput0, i) * at(productivity, i)) : at(made, i).work.total) /
      (at(humanWork, i) / at(startingEmployment, i)));
    const factors = crew.map((x) => timeFactor(x, P));
    const trendFactor = remainingTrend(dt, P.trendHalfLife);
    // 'pk': firms expect last year's demand to grow as it has on average
    // over the years they remember.
    const rebound = demandPast.map(meanGrowth), peakGrowth = peaks.map(meanGrowth);
    const salesGrowth = rebound.map((g, i) => Math.min(g, at(peakGrowth, i)));
    /** How far holders of shares expect profits to have grown as many years ahead as they look back. */
    const profitAhead = (i: number) => (1 + at(salesGrowth, i)) ** memory;
    const salesMoving = (i: number, years: number) => at(moving, i).reduce((s, x) => x.left - 1 <= years ? s + x.sales : s, 0);
    const salesNext = (i: number, years: number) => salesIn(i, 1, years);
    // Machines are ordered for the sales expected when they arrive, and for what will have worn out by then.
    // Below their last peak sales can recover up to it. Beyond it they grow only as peaks have.
    const salesIn = (i: number, wait: number, moved = wait) => Math.max(0, Math.min(at(demandPast, i).at(-1)! * (1 + at(rebound, i)) ** wait,
      at(peaks, i).at(-1)! * (1 + at(peakGrowth, i)) ** wait) + salesMoving(i, moved));
    // Only what is delivered by then counts towards that, not all that is on order.
    const arriving = (kind: BuildKind, i: number, years: number) => at(projects, i).arriving(kind, years);
    // Electricity a year for building machines and power plants: replacing what wears out, and growing as
    // firms expect sales to grow. This year's own building is over before a plant ordered now can run.
    const futureBuilding = (i: number) => {
      const growth = Math.max(0, at(salesGrowth, i)), power = growth + P.energyWear;
      return equipmentEnergy(inputs[i]!, P, { ...emptyProjects(),
        robots: (growth + P.depreciation.robots) * at(robots, i), compute: (growth + P.depreciation.compute) * at(compute, i),
        solar: power * at(solar, i), wind: power * at(wind, i), transmitted: power * at(transmitted, i), fusion: power * at(fusion, i),
        thermal: power * at(fuelRun.country, i).gas.plant, coalPlant: power * at(fuelRun.country, i).coal.plant,
        geothermal: (growth + 1 - survivingHeat) * at(geothermal, i), storage: (growth + P.storage.wear) * at(storage, i),
      }, at(grade, i), design, at(lastLines, i)).total;
    };
    const homePlan = each((c, i) => {
      // Buildings for those sales, ordered as his builders already order, with no return required.
      if (pk) return buildingPlan(at(structures, i), at(pending, i).structures,
        at(structures, i) * salesNext(i, Infinity) / at(buildings, i), at(salesGrowth, i),
        leadTime('structures', at(factors, i), P), { ...P, requiredReturn: 0 }, at(annualWear, i));
      // The starting capital pipeline reflects observed historical growth.
      // Later builders can observe the change in labor supply to date.
      const working = at(demographics, i);
      const trend = !dt || c.ordinaryGrowth === undefined ? c.growth * trendFactor :
        Math.exp(c.ordinaryGrowth * trendFactor) * at(working, dt).laborForce / at(working, dt - 1).laborForce - 1;
      // Preserve the opening marginal product. For a given output the
      // optimal capital stock is inversely proportional to its user cost.
      const time = leadTime('structures', at(factors, i), P);
      const baseTime = leadTime('structures', P.construction.timeScale, P);
      const cost = (at(hurdle, i) + at(annualWear, i)) * capitalDelay(time, at(hurdle, i));
      const demand = (at(baseHurdle, i) + at(annualWear, i)) * capitalDelay(baseTime, at(baseHurdle, i)) / cost;
      return buildingPlan(at(structures, i), at(pending, i).structures,
        c.capitalStock * at(output, i) / at(grossOutput0, i) * demand, trend, time, P, at(annualWear, i));
    });
    // Owners look at what the levy took last year. Plants and data centres that stand never move: firms
    // choose only where to put the next ones, which need land and power there and take years to build.
    const leaving = P.levyAtSource ? each(() => 0) : ownersLeaving(levyRate, P.ownersMobile);
    const marketSize = demandPast.map((x) => x.at(-1)!);
    const relocation = plantLeaving(levyRate, marketSize, P.levyAtSource ? P.ownersMobile : 0);
    const relocate = (orders: number[]) => orders.map((x, i) => x * (1 - at(relocation, i).share) +
      total(orders.map((y, j) => y * at(relocation, j).share * at(at(relocation, j).to, i))));
    const structuresPlan = relocate(homePlan), soldPerBuilding = each((_, i) => at(buildings, i) / at(structures, i));
    // Owners who left hold their savings in the money of the country they went to. Someone there has to take
    // the money they give up, and that uses up what foreigners will lend. What nobody takes stays.
    // Foreigners lend so much a year, and in all no more than exports can serve.
    const willLend = each((_, i) => Math.min(at(externalDepth, i) * at(capacity, i) * at(lastUse, i), at(foreignRoom, i)));
    const taken = each((_, i) => P.levyAtSource ? 0 : Math.max(-at(moneyAway, i), Math.min(at(willLend, i), at(leaving, i) * Math.max(0, at(deposits, i)) - at(moneyAway, i))));
    const least = Math.min(...levyRate), havens = each((_, i) => at(levyRate, i) === least ? at(marketSize, i) : 0);
    const moneyOut = each((_, i) => at(taken, i) - total(taken) * at(havens, i) / total(havens));
    const workshop = each((c, i) => pk ? c.manufacturing * at(capacity, i) / at(grossOutput0, i) :
      c.manufacturing * Math.pow(at(physicalWork, i), 1 - a) * at(scale, i) / at(grossOutput0, i));

    // Guarantee the embodied energy of accepted orders even if every other
    // new project is delayed. Use surviving capacity after retirement,
    // declining fuel supply and cell wear. Basic services take priority.
    const upstream = planFields(fuelSystem, fuelRun, pending, inherited,
      sought, factors, hurdle, importCost.map((x) => priorMarkup * (1 + x) / 2), { ...P, requiredReturn });
    const { thermalRoom } = upstream;
    const powerRoom = each((c, i) => {
      const batteryNeed = (at(variableCapacity, i) + at(loss, i)) * wearFactor * storageRequired;
      const renewable = batteryNeed > 0 ? at(variableCapacity, i) * wearFactor *
        Math.min(1, at(storage, i) * (1 - P.storage.wear) / batteryNeed) : 0;
      const sure = renewable + survivingHeat * at(geothermal, i) + wearFactor * (at(existingClean, i) + at(fusion, i)) + at(upstream.firm, i);
      const basic = at(pop, i) / c.pop * efficiency * (at(homeEnergy0, i) * P.essential.homes + at(productionEnergy0, i) * P.essential.industry * at(retrofit, i).intensity);
      return Math.max(0, sure - basic);
    });
    // Prior commitments, including projects still being built, retain
    // their sites after this year's retirements. The remaining area can
    // host local panels, export farms, fusion plants or new receiving terminals.
    const committed = each((c, i) => {
      const q = at(pending, i);
      const roofs = at(localLeases, i).reservedRoofs(wearFactor);
      const local = Math.max(0, wearFactor * at(solar, i) + q.solar - roofs);
      const farms = local + at(hosted, i) * wearFactor + at(plannedExports, i);
      const lines = (at(transmitted, i) + at(loss, i)) * wearFactor + q.transmitted + at(plannedLoss, i);
      const capital = at(structures, i) * (1 - at(annualWear, i)) + q.structures;
      const years = at(renewals, i) + renewalYears(q.structures, at(structures, i), at(annualWear, i));
      return district(c, capital, years, farmArea(c, farms), terminalArea(lines, P), P, wearFactor * at(fusion, i) + q.fusion);
    });
    const grid: GridState[] = each((c, i) => {
      const q = at(pending, i);
      return {
        plots: openPlots(c, at(committed, i), P),
        roofs: at(localLeases, i).reservedRoofs(wearFactor),
        solar: at(solar, i) * wearFactor + q.solar, wind: at(wind, i) * wearFactor + q.wind + q.offshore,
        thermal: at(fuelRun.country, i).gas.plant * wearFactor + q.thermal + at(inherited, i).thermal,
        coalPlant: at(fuelRun.country, i).coal.plant * wearFactor + q.coalPlant + at(inherited, i).coalPlant, fusion: at(fusion, i) * wearFactor + q.fusion,
        geothermal: survivingHeat * at(geothermal, i) + q.geothermal,
        hosted: at(hosted, i) * wearFactor + at(plannedExports, i),
        remoteSource: at(remoteSource, i) * wearFactor + at(plannedRemote, i),
        transmitted: at(transmitted, i) * wearFactor + q.transmitted, storage: at(storage, i) * (1 - P.storage.wear) + q.storage,
      };
    });
    const lithiumLots = each((c, i) => {
      const field = at(lithiumStocks, i), run = at(liWork, i), power = at(energyUse, i).powered.lithium;
      const extracted = run.quantity * power;
      const recycled = recycle(field, P);
      const residents = at(pop, i) / c.pop;
      const growth = at(output, i) / at(grossOutput0, i) / residents;
      const wanted = initialLi.ordinary[i]! * P.lithium.competing * residents * Math.pow(growth, P.materialOutputElasticity);
      return { extracted, recycled, wanted, miningTwh: run.twh * power,
        primary: extracted + field.primaryStock, reclaimed: recycled + field.recoveredStock };
    });
    const feedstock = batteryAvailability(lithiumLots);
    const basePack = packInputs(storageCost, P);
    const expectedCells = cellQuotes(equipmentEstimates);
    const pack = priceCollectors(basePack, expectedCells, metalUnit, design.intensity, P);
    const prefersSodium = previousLithium > pack.switchPrice || pack.relative < 0;
    const chemicalQuote = prefersSodium ? pack.alternate : previousLithium * P.lithium.tonnesPerGwh / 1e6;
    const localCost = importCost.map((x) => 0.5 + 0.5 * x);
    const savedFuel = replacementDemand(fuelSystem, fuelRun, dt, P);
    const mineralPremium = premiumsAt(equipmentEstimates);
    if (prefersSodium) mineralPremium.storage = (expectedCells.sodium - 1) * metalUnit * design.intensity;
    const menuPremium = byAsset(materialKinds.map((k, j) => mineralPremium[k] + (j < scalableKinds.length ? priorMarkup * assemblyCharge : 0)));
    const spareSites = inputs.flatMap((c, i) => powerSites(c, at(grid, i)));
    const drilling = drillingCost(drilledGw, P);
    const openings = turbines.map((s) => s.offers(P.energyWear));
    const activity = each((c, i) => at(output, i) / c.landKm2 / referenceActivity);
    const menus = (terms: SiteTerms[]) => each((c, i) => generationMenu(c, at(grid, i), {
      time: at(factors, i), hostTimes: factors,
      panel: panelCost, wind: windCost, cell: pack.assembly + chemicalQuote / (at(localCost, i) * priorMarkup), fusion: fusionCostPerWatt, fuel: upstream.offered.gas, coal: upstream.offered.coal,
      metalPremium: menuPremium, workshop: priorMarkup, imports: at(importCost, i), charge: at(hurdle, i),
    }, at(fusionOn, i), P, at(routes, i), spareSites, at(heat, i), drilling, at(openings, i),
      { local: at(terms, i), all: terms }));
    const survivingRobots = each((_, i) => (1 - P.depreciation.robots) * at(robots, i) + at(pending, i).robots);
    const survivingCompute = each((_, i) => (1 - P.depreciation.compute) * at(compute, i) + at(pending, i).compute);
    // National bids reserve funds for a whole working project, including
    // new power to run it. Budget estimates do not create cash. Actual
    // settlement at current prices is below, with unfunded bids cancelled.
    const trendSaving = each((_, i) => {
      const rate = at(grossSavingRate, i);
      return lerp(rate, Math.max(P.machineSavingsRate, rate), at(machineShare, i));
    });
    const credit = each((c, i) => {
      // 'pk': finance never limits an order. Retained profit, then bank loans.
      if (pk) return Infinity;
      const previous = histories[i]!.at(-1);
      // A mineral exporter can invest the proceeds from last year's
      // sales. General output alone misses much of its taxable income.
      const gross = previous ? Math.max(at(output, i), previous.gni + at(output, i) - previous.grossGeneralOutput) : c.gdp;
      const share = previous?.windfall.rate ?? at(trendSaving, i);
      return fundingEstimate(at(foreignBids, i), gross, share, previous);
    });
    const processingMetal = (q: Quantities, i: number) => processingCapital(q, at(grade, i), P) * P.processPlant.metal;
    const machineCost = (q: Quantities, i: number) => ({
      robots: q.robots * (standardRobot * at(importCost, i) + P.robotMetal * assemblyCharge),
      compute: q.compute * (computeCost * (0.3 + 0.7 * at(importCost, i)) + 1e6 * P.computeMetalPerKw * assemblyCharge),
      processing: at(localCost, i) * processingCapital(q, at(grade, i), P) + processingMetal(q, i) * assemblyCharge,
    });
    const machineMetal = (q: Quantities, i: number) =>
      q.robots * P.robotMetal + q.compute * P.computeMetalPerKw * 1e6 + processingMetal(q, i);
    const machineBid = (q: Quantities, i: number) => priorMarkup * total(Object.values(machineCost(q, i))) +
      mineralPremium.robots * q.robots * P.robotMetal + mineralPremium.compute * q.compute * P.computeMetalPerKw * 1e6 +
      mineralPremium.mines * processingMetal(q, i);
    const upgrades = retrofit.map(({ curve, price }, i) => {
      const unit = emptyProjects();
      unit.retrofit = 1;
      const carry = capitalDelay(leadTime('retrofit', at(factors, i), P), at(hurdle, i));
      return curve.bid(at(retrofits, i), at(pending, i).retrofit, price, efficiency, machineBid(unit, i) * carry, at(hurdle, i));
    });
    const availableGrid = grid.map((g, i) => wearFactor * at(existingClean, i) + at(inherited, i).clean + g.solar + g.wind + g.transmitted + g.fusion + g.geothermal + at(upstream.planned, i));
    const pricePerGw = priorMarkup * chipCostAtOne + mineralPremium.compute * 1e6 * P.computeMetalPerKw;
    const installedAi = total(survivingCompute) * 1e6 / kwNext;
    const valueNextAi = pk ? pkAiPrice : installedAi > 0 ? clearCompute(nextCurves, installedAi).price :
      Math.max(...nextCurves.map((x) => x.maxPrice));

    // A customer can leave the connection unbuilt. Value the average kWh
    // across the customer's whole load, including motors, computing and
    // fabrication. The cost of buying out a particular industrial shift
    // below still uses its narrower production margin.
    // 'pk': a kWh is worth to a firm what it lets it sell, less every other cost of making that.
    const powerBid = valuePerTwh.map((x, i) => (expectedPay ? Math.max(0, at(expectedPay, i).proceeds + at(currentLeases, i).paid -
      at(fuelRun.purchases, i) - at(retirements, i).business - at(retirements, i).wear.robots - at(metalPerUnit, i) * at(output, i)) / at(powerBasis, i) : x) / 1e9);
    const powerValue = each((_, i) => at(output, i) / Math.max(1, at(energyUse, i).demand.production * 1e9));
    const outlook: FoodOutlook = {
      ...foodForecast, harvest: total(foodCapacity) * (1 + P.foodTrendGrowth),
      committed: total(syntheticFood) * (1 - P.processing.wear) + total(pending.map(q => q.food)),
    };
    const plantQuote = each((_, i) => machineBid({ ...emptyProjects(), food: 1 }, i));
    const procurement = (energyQuote: ConnectionPrice[], energySources: ReturnType<typeof menus>) => {
      const firmPrice = energyQuote.map((q) => Math.max(0, q.yearly));
      const lead = (kind: 'robots' | 'compute' | 'food' | 'lithium', i: number) => {
        const gridLead = at(energyQuote, i).years ?? leadTime(at(energyQuote, i).key, at(factors, i), P);
        return Math.max(leadTime(kind, at(factors, i), P), gridLead);
      };
      // Buyers price an order at its expected delivery date. A new task
      // can activate the existing fleet too, so count those motors and the
      // extra production they enable before promising power to a new one.
      const throughput = each((c, i) => {
        const delay = lead('robots', i);
        // A connection must remain useful over the life of a machine.
        // The discounted mean age follows from survival and the local
        // hurdle rate. The forecast commits no future tax or income.
        const meanAge = (1 - P.depreciation.robots) / (at(hurdle, i) + P.depreciation.robots);
        const tasks = capability('physical', year + delay + meanAge, c.readiness, P);
        const work = robotPerformance(year + delay + meanAge, P);
        const capital = at(committed, i).productive;
        const scale = at(productivity, i) * Math.pow(capital / c.capitalStock, a);
        const load = plantLoad(at(industryLoad, i), i, tasks, work,
          at(grossOutput0, i) * (pk ? at(yieldNow, i) : at(productivity, i)) * capital / c.capitalStock, scale);
        const stock = at(survivingRobots, i);
        const baseline = load(stock);
        return { work, now: baseline.total, perRobot: baseline.marginal,
          unserved: baseline.total - load(Math.min(stock, at(robots, i) * at(utilisation, i))).total,
          extra: (q: number) => load(stock + q).total - baseline.total };
      });
      // The same CES marginal product used for AI rentals also values
      // physical workers. Capital replaces a task only when its work pays.
      const robotCapital = each((_, i) =>
        (priorMarkup * (standardRobot * at(importCost, i) + assemblyCharge * P.robotMetal) + mineralPremium.robots * P.robotMetal) *
        ((at(hurdle, i) + P.depreciation.robots) * capitalDelay(lead('robots', i), at(hurdle, i)) -
          P.depreciation.robots * at(machineRate, i)));
      const robotBids = each((_, i) => {
        // Buyers will underwrite tasks a prototype can already perform.
        // Higher capability before delivery still enters their power bill.
        const tasks = at(physicalTasks, i);
        const work = at(throughput, i).work;
        const net = 1 - at(machineRate, i);
        if (tasks <= 0 || net <= 0) return { order: 0, first: 0, cost: at(robotCapital, i) };
        if (pk) {
          // Robots for the automatable tasks at expected sales: all of them
          // once a robot costs less than last year's pay for the task,
          // otherwise only the tasks there are no people for.
          const wait = lead('robots', i), needed = at(needPhysical, i) * salesIn(i, wait);
          const left = (1 - P.depreciation.robots) ** wait * at(robots, i) + arriving('robots', i, wait);
          const cheaper = lastPay !== undefined && at(robotTaskCost, i) < lastPay.physical[i]!;
          const wanted = cheaper ? tasks * needed : Math.min(tasks * needed, Math.max(0, needed - at(makers, i)));
          return { order: Math.max(0, wanted / work - left), first: (lastPay?.physical[i] ?? 0) * work,
            cost: at(robotCapital, i) + at(throughput, i).perRobot * 1e9 * at(firmPrice, i) };
        }
        const curve = demandCurve(at(makers, i), at(makers0, i), at(made, i).thinking.effective / at(thinkers0, i),
          at(scale, i) * at(retained, i), 1 - at(payrollWeight, i), P.taskSubstitution, a, tasks, 1);
        const annualCost = at(robotCapital, i)
          + at(throughput, i).perRobot * 1e9 * at(firmPrice, i);
        const fleet = at(survivingRobots, i);
        const quantityAtPremium = (extra: number) =>
          Math.max(0, curve.demand((annualCost + extra) / (work * net)).workers / work - fleet);
        return { order: quantityAtPremium(0), quantityAtPremium,
          first: work * net * curve.marginal(fleet * work), cost: annualCost };
      });
      const robotWant = robotBids.map((x) => x.order);

      // Compute is sold globally. Include the price of powering a new
      // facility, the model owner's license, and any market-power premium.
      // When grids are full, a data centre can lease an existing industrial
      // connection. Its bid must cover the value of the work it displaces.
      const contestedPrice = each((_, i) => {
        const use = at(energyUse, i);
        const variable = use.demand.production + use.demand.compute + use.demand.robots;
        const unused = Math.max(0, at(installed, i) - use.total);
        // 'pk': with fixed proportions the work a kWh carries is all the output it lets through.
        const cost = at(output, i) * (pk ? 1 : 1 - a) / (Math.max(1e-9, variable) * 1e9);
        const contested = use.unserved / Math.max(1e-9, use.unserved + unused + variable);
        return at(firmPrice, i) + cost * contested;
      });
      const computeCharge = each((_, i) => (at(hurdle, i) + P.depreciation.compute) *
        capitalDelay(lead('compute', i), at(hurdle, i)));
      const computeAppeal = each((c, i) => {
        const capital = at(computeCharge, i);
        const cost = computeCost * capital * at(importCost, i) + at(contestedPrice, i) * P.computeTwhPerGw * 1e9;
        return at(output, i) * c.readiness * (1 - at(machineRate, i)) / cost;
      });
      const hosting = total(computeAppeal);
      const computeMix = computeAppeal.map((x) => hosting > 0 ? x / hosting : 0);
      const computePowerPrice = total(each((_, i) => at(computeMix, i) * at(contestedPrice, i)));
      const computeYearly = pricePerGw * total(each((_, i) => at(computeMix, i) * at(computeCharge, i))) + P.computeTwhPerGw * 1e9 * computePowerPrice;
      const breakEven = computeYearly * kwNext / 1e6 / (1 - ipShare) * (P.toggles.aiPremium ? 1 + P.aiPricePremium : 1);
      const computeWait = total(each((_, i) => at(computeMix, i) * lead('compute', i)));
      const computeTarget = pk ? total(each((c, i) => {
        const needed = at(needOffice, i) * salesIn(i, computeWait), tasks = capability('office', year + computeWait, c.readiness, P);
        const cheaper = lastPay !== undefined && breakEven * at(importCost, i) < lastPay.office[i]!;
        return cheaper ? tasks * needed : Math.min(tasks * needed, Math.max(0, needed - at(thinkers, i)));
      })) * technology(P, dt + computeWait - 1).kwNext / 1e6 : total(nextCurves.map((c) => c.demand(breakEven).workers)) * kwNext / 1e6;
      const computeLeft = pk ? total(each((_, i) => (1 - P.depreciation.compute) ** computeWait * at(compute, i) + arriving('compute', i, computeWait))) : total(survivingCompute);
      const computeGrowth = Math.max(0, computeTarget - computeLeft);
      const computeWant = relocate(computeMix.map((f) => f * computeGrowth));

      // Forward orders see measured reserves, equipment already funded
      // and the electricity price offered to this particular operation.
      const unitLi = { ...emptyProjects(), lithium: 1 };
      const lithium = lithiumProjects(each((c, i) => ({
        deposit: c.lithium, opening: at(lithiumStocks, i), pending: at(pending, i).lithium + at(mineStarts, i).committed,
        mined: at(lithiumLots, i).extracted, price: machineBid(unitLi, i) * capitalDelay(lead('lithium', i), at(hurdle, i)),
        powerPerKwh: at(contestedPrice, i), hurdle: at(hurdle, i),
      })), feedstock.competing, previousCells / P.lithium.tonnesPerGwh, feedstock.recycled, pack, P);
      const foodOffers = foodProjects(outlook, each((_, i) => {
        const rate = at(hurdle, i);
        const price = at(plantQuote, i);
        return {
          equipment: price * (P.processing.wear + rate) * capitalDelay(lead('food', i), rate),
          power: at(contestedPrice, i) * P.foodKwhPerDollar,
          // 'pk': no plant can sell more than all that households spend.
          affordable: pk ? total(foodBudgets) :
            at(credit, i) / (price + at(energyQuote, i).purchase * P.foodKwhPerDollar * P.energyMargin),
        };
      }), P.toggles.energyToCalories);
      const requested = each((c, i) => {
        const q = emptyProjects();
        q.robots = at(robotWant, i);
        q.compute = at(computeWant, i);
        q.food = at(foodOffers, i).order;
        q.mines = at(mining, i).order;
        q.lithium = at(lithium, i).order;
        q.retrofit = at(upgrades, i).order;
        for (const k of fuels) q[k] = at(upstream.proposals, i)[k].order;
        return q;
      });
      const incremental = (q: Equipment, i: number, fraction = 1) => at(throughput, i).extra(q.robots * fraction)
        + fraction * (q.lithium * at(lithium, i).twh + q.compute * P.computeTwhPerGw + (q.food * P.foodKwhPerDollar + q.mines * at(mining, i).orderKwh) / 1e9);
      const coreLoad = each((_, i) => at(homeEnergy, i).homes + at(throughput, i).now
        + at(survivingCompute, i) * P.computeTwhPerGw
        + at(conventional, i).twh + at(recyclingPower, i) + at(liWork, i).twh
        + (at(mining, i).runningKwh + at(mining, i).pendingKwh + at(syntheticWanted, i) * P.foodKwhPerDollar) / 1e9
        + incremental({ ...at(pending, i), robots: 0, compute: 0, lithium: 0, mines: 0 }, i) + at(lithium, i).pendingTwh
        + (pk ? futureBuilding(i) : at(factoryDeliveries, i).robots + at(factoryDeliveries, i).infrastructure));
      const generation = energyQuote.map(x => x.purchase * P.energyMargin);
      const projects = each((_, i): Valuations => {
        const quote = at(generation, i) * 1e9;
        const price = (key: keyof Equipment, first: number, cost: number, twh: number) => {
          const unit = emptyProjects();
          unit[key] = 1;
          return { first, cost, twh, cash: machineBid(unit, i) + twh * quote };
        };
        const robot = at(robotBids, i), leg = at(throughput, i);
        const robotTwh = robot.order > 0 ? leg.extra(robot.order) / robot.order : leg.perRobot;
        const mine = at(mining, i);
        const chip = (1 - ipShare) * 1e6 / kwNext;
        return {
          ...perFuel((k) => {
            const field = at(upstream.proposals, i)[k];
            return price(k, field.first, field.cost, 0);
          }),
          retrofit: price('retrofit', at(upgrades, i).first, at(upgrades, i).cost, 0),
          robots: { ...price('robots', robot.first, robot.cost, robotTwh || leg.perRobot),
            ...(robot.quantityAtPremium ? { quantityAtPremium: robot.quantityAtPremium } : {}) },
          compute: price('compute', valueNextAi * chip, breakEven * chip, P.computeTwhPerGw),
          lithium: price('lithium', at(lithium, i).first, at(lithium, i).cost, at(lithium, i).twh),
          mines: { ...price('mines', mine.forward * metalUnit, mine.marginalCost * metalUnit, mine.orderKwh / 1e9),
            quantityAtPremium: extra => mine.quantityAtPremium(extra / metalUnit) },
          food: price('food', at(foodOffers, i).first, at(foodOffers, i).equipment + at(foodOffers, i).power, P.foodKwhPerDollar / 1e9),
        };
      });
      const growthNeed: number[] = [];
      const retirementNeed: number[] = [];
      const proposals = each((_, i) => {
        const order = at(requested, i);
        const values = at(projects, i);
        // Smaller awards cover the most productive uses first. Estimate
        // electricity for this actual batch at every budget trial. Scaling
        // down the average load of the full proposal would underprice it.
        const unit = machineBid({ ...emptyProjects(), robots: 1 }, i);
        const running = at(throughput, i);
        const connection = at(generation, i) * 1e9;
        const upfront = (x: Equipment) => x.robots * unit + running.extra(x.robots) * connection + x.compute * values.compute.cash +
          x.lithium * values.lithium.cash + x.retrofit * values.retrofit.cash + x.mines * values.mines.cash + x.food * values.food.cash +
          x.oil * values.oil.cash + x.gas * values.gas.cash + x.coal * values.coal.cash;
        const feasible = allocateProjects(order, values, 'cash', at(credit, i), upfront);
        const q = { ...order, ...feasible };
        const futureLoad = at(coreLoad, i) + incremental(q, i);
        const margin = (P.energyMargin - 1) * Math.max(0, futureLoad - inputs[i]!.energyTwh);
        const needed = Math.max(0, futureLoad + margin - at(availableGrid, i));
        growthNeed.push(needed);
        retirementNeed.push(Math.max(0, Math.min(at(fossilUse, i), at(grid, i).thermal + at(grid, i).coalPlant + at(fuelRun.country, i).oil.plant * wearFactor) - needed));
        return q;
      });
      const award = siteGrid(inputs, energySources, grid, proposals, growthNeed, retirementNeed, thermalRoom, savedFuel,
        // Power that is needed is ordered, cheapest first, unless it would cost more than it lets firms sell.
        powerBid);
      return { robotWant, foodOffers, award, growthNeed, proposals, throughput, incremental, coreLoad, robotCapital, lithium, values: projects, generation };
    };
    const startingMenu = menus(siteMarket(inputs, grid, openings, P, activity));
    const enquiry = procurement(startingMenu.map((menu) => menu[0]!), startingMenu);
    // Price the entire block being sought. The second round can switch
    // locations or technologies. Only paid orders eventually sign leases.
    const expectedTerms = siteMarket(inputs, grid, openings, P, activity, {
      solar: enquiry.proposals, lines: enquiry.award.lines, links: enquiry.award.links, turbines: enquiry.award.turbines,
    });
    // Replacement machines can reuse connections released by retiring
    // stock. Quote the plant price first, then price the remaining gap
    // against the marginal industrial customer in the power auction.
    const { robotWant, foodOffers, award, proposals, throughput, incremental, coreLoad, robotCapital, lithium, values, growthNeed, generation } =
      procurement(enquiry.award.prices, menus(expectedTerms));
    const market = award.prices.map((q, i) => connectionValue(q, at(growthNeed, i), at(award.forGrowth, i),
      at(powerValue, i)));
    const { forGrowth, desiredGrid, lines } = award;
    sought = {
      oil: 0,
      gas: Math.max(0, award.fuelRequests.gas - total(proposals.map((q) => q.thermal))),
      coal: Math.max(0, award.fuelRequests.coal - total(proposals.map((q) => q.coalPlant))),
    };
    const replacement = each((_, i) => {
      const g = at(grid, i);
      return Math.max(0, (g.solar + g.wind + g.transmitted + at(loss, i) * wearFactor + at(plannedLoss, i)) * storageRequired - g.storage);
    });
    const costsOf = (q: Quantities, i: number) => {
      const hardware = machineCost(q, i);
      const power = at(award.capital, i) * 1e9;
      // Site bids included the expected chemistry cost for the paired
      // storage. The chemical itself clears separately on paid quantities.
      const storageCharge = 1e6 * (pack.assembly * at(localCost, i) * at(replacement, i) -
        (q.storage - at(replacement, i)) * chemicalQuote / priorMarkup);
      const gridMetal = metalContent(inputs[i]!, P, q, at(grade, i), at(lines, i)) - machineMetal(q, i);
      return { ...hardware, energy: power + storageCharge + gridMetal * assemblyCharge };
    };

    // Metal offered this year comes from operating extraction and actual
    // retirements. Higher prices attract orders for future capacity.
    const offers = metalOffers(inputs, mineralCapacity.map((x) => x / metalUnit), secondary, scrap, recovery, legacyMix, activeMix);
    const metalSales = total(offers.available) * metalUnit;
    const fuelGain = fuelRun.country.map((x) => fuelWindfall(x, benchmark.fuel, fuelSystem.prices));
    const depot = warehouse(offers, storedMetals, benchmark.metals, P.metalStockDays);
    const grossMetal = depot.gross.available.map((q) => q * metalUnit);

    const metalFactor = metalUnit * design.intensity;
    const sparePower = each((_, i) => {
      const load = at(energyUse, i);
      const running = load.wanted - load.demand.robotBuilding - load.demand.infrastructure;
      return Math.min(at(powerRoom, i), Math.max(0, wearFactor * at(installed, i) - running));
    });
    const sites = each((_, i) => ({
      output: at(workshop, i), availableTwh: at(powerRoom, i), unusedTwh: at(sparePower, i),
      opportunityCost: at(output, i) * (pk ? 1 : 1 - a),
    }));

    // Indicative and binding quotes use identical prices and capacity
    // curves. Only purchases from the latter enter anyone's accounts.
    const bidsFor = (proposals: Quantities[]) => {
      const costs = proposals.map(costsOf);
      const bidFraction = costs.map((bill, i) => {
        const ask = priorMarkup * total(Object.values(bill)) + chemicalQuote * 1e6 * at(proposals, i).storage +
          invoice(componentMetal(inputs[i]!, P, at(proposals, i), at(grade, i), at(lines, i)), mineralPremium);
        return ask > 0 ? Math.min(1, at(credit, i) / ask) : 1;
      });
      const bids = proposals.map((q, i) => scaleOrder(q, at(bidFraction, i)));
      const spendBids = total(costs.map((bill, i) => total(Object.values(bill)) * at(bidFraction, i)));
      const requestedTwh = total(each((c, i) => equipmentEnergy(c, P, at(bids, i), at(grade, i), design, at(lines, i)).total));
      const { auction, shares: makerShares } = clearWorkshops(spendBids, requestedTwh, sites, P.construction.entryElasticity, priorMarkup);
      const quote = auction.multiplier;
      // 'pk': where workshops cannot build everything, buyers of computing outbid the rest while a dollar of it
      // saves more pay than a dollar of robots. The other orders share what is left. The total built is the same.
      if (pk && lastPay && auction.volume < 1) {
        const chips = total(costs.map((bill, i) => bill.compute * at(bidFraction, i)));
        const saves = (pay: number[], cost: (i: number) => number, tasks: number[]) => total(tasks.map((x, i) => x * pay[i]!)) / total(tasks.map((x, i) => x * cost(i)));
        const office = saves(lastPay.office, (i) => pkAiPrice * at(importCost, i), officeMarket);
        const hands = saves(lastPay.physical, (i) => at(robotTaskCost, i), each((_, i) => at(makers, i) * at(physicalTasks, i)));
        if (office > hands && chips < auction.volume * spendBids) {
          auction.computing = 1;
          auction.others = (auction.volume * spendBids - chips) / (spendBids - chips);
        }
      }
      const others = auction.others ?? auction.volume, computing = auction.computing ?? auction.volume;
      const plans = bids.map((q) => ({ ...scaleOrder(q, others), compute: q.compute * computing }));
      const planCost = costs.map((cost, i) => {
        const f = at(bidFraction, i) * others * quote;
        return { structures: at(structuresPlan, i), robots: cost.robots * f,
          compute: cost.compute * at(bidFraction, i) * computing * quote, processing: cost.processing * f, energy: cost.energy * f };
      });
      const machinesPlan = planCost.map((plan) => plan.robots + plan.compute + plan.energy + plan.processing);
      // At the calibration date current manufacturing income is already
      // included in measured output and taxes.
      const premium = dt > 0 ? (quote - 1) / quote : 0;
      const chipRentsPerOrder = planCost.map((plan) => premium * plan.compute);
      const workshopRentsPerOrder = planCost.map((plan, i) => premium * (at(machinesPlan, i) - plan.compute));
      const bills = each((c, i) => componentMetal(c, P, at(plans, i), at(grade, i), at(lines, i)));
      const hardwareMinerals = bills.map((q) => metalUnit * metalTotal(q, design.intensity));
      const expectedBids = each((_, i) => at(machinesPlan, i) + at(plans, i).storage * chemicalQuote * 1e6);
      const machineBidCeiling = bills.map((q, i) => at(expectedBids, i) + invoice(q, mineralPremium));
      return { auction, quote, bids, plans, bidFraction, planCost, machinesPlan, makerShares, bills, hardwareMinerals,
        expectedBids, machineBidCeiling, workshopRentsPerOrder, chipRentsPerOrder };
    };
    proposals.forEach((q, i) => {
      q.storage = at(replacement, i) + storageRequired * (q.solar + q.wind + q.offshore + q.transmitted * at(lines, i).sent);
    });
    // Before reserving electricity, price the uncurtailed proposals in
    // today's workshops and the available metal stock. Buyers know the
    // previous relative prices, the available tonnage and their credit
    // lines, but not final incomes, alloy choices or the loans they win.
    const offer = bidsFor(proposals);
    const unit = materialKinds.map((_, j) => unitCost(recipes[j]!, componentPrices, P.metalMix.substitution));
    const priorRates = byAsset(unit);
    if (prefersSodium) priorRates.storage = unitCost(recipes.at(-1)!, componentPrices, P.metalMix.substitution);
    const hardware = offer.bills.map((q, i) => offer.hardwareMinerals[i]! > 0 ?
      metalUnit * invoice(q, priorRates, design.intensity) / offer.hardwareMinerals[i]! : 1);
    const estimate = !dt ? 1 : clearMetal({
      ordinary: materialBids, tonnesAtReferencePrices: offer.hardwareMinerals, hardware,
      buildings: structuresPlan, bids: offer.machineBidCeiling, fabrication: offer.expectedBids,
      supply: metalSales, elasticity: P.demandElasticity.mineral,
      warehouses: { gross: grossMetal, strike: depot.strike, relative: componentPrices },
    }, credit, powerBidPrice);
    const forecast = each((_, i) => {
      const expected = settleOrder(offer.expectedBids[i]!, offer.hardwareMinerals[i]!, structuresPlan[i]!,
        offer.machineBidCeiling[i]!, estimate * hardware[i]!);
      const invest = expected.cost > 0 ? Math.min(1, credit[i]! / expected.cost) : 1;
      const ask = machineBid(proposals[i]!, i) + award.purchase[i]! * 1e9;
      const creditOnly = ask > 0 ? Math.min(1, credit[i]! / ask) : 1;
      const fill = offer.bidFraction[i]! * (offer.auction.others ?? offer.auction.volume) * expected.fraction * invest;
      const requested = gridOutput(proposals[i]!);
      return { fill, grid: { requested, creditOnly: requested * creditOnly, expected: requested * fill } };
    });
    const tenderCapacity = (all: Quantities[]) => total(all.map((q, i) => at(mining, i).capacity(q.mines)));
    const affordableMines = tenderCapacity(proposals);
    const priority = proposals.map(noPower);
    const affordableRobots = proposals.map(q => q.robots);
    proposals.forEach((q, i) => {
      // Clear any existing power deficit first. New projects and their
      // power contracts scale together when finance or factories are tight.
      const load = incremental(q, i);
      const surplus = at(availableGrid, i) - at(coreLoad, i);
      const supply = Math.min(at(forGrowth, i), gridOutput(q));
      const expectedFill = forecast[i]!.fill;
      const room = surplus + supply * expectedFill;
      // 'pk': where power is short it goes first to computing, if an AI worker does a task
      // on less energy than a robot: running plants give way to it, as they do when power is
      // shared out. Every other order that needs power is cut in the same share.
      const supported = pk ? scaleOrder(q, 1) : allocateProjects(q, at(values, i), 'twh', room, (x) => incremental(x, i, expectedFill));
      if (pk) {
        const first = kwNext * P.computeTwhPerGw * 1000 < P.robotKwhPerYear / robotWork ? q.compute : 0;
        const rest = { ...q, compute: q.compute - first };
        const share = supportedShare((f) => incremental(rest, i, f * expectedFill), room - first * P.computeTwhPerGw * expectedFill);
        for (const key of productive) if (at(values, i)[key].twh > 0) supported[key] = q[key] * share;
        supported.compute = first + rest.compute * share;
      }
      const existing = at(energyUse, i).demand;
      const basicIndustry = at(productionEnergy0, i) * at(pop, i) / inputs[i]!.pop * at(industryLoad, i).efficiency * P.essential.industry;
      const exchangeable = Math.max(0, existing.production - basicIndustry);
      const full = { ...q };
      for (const key of productive) q[key] = supported[key];
      if (!pk && exchangeable > 0 && load > 0 && productive.some((k) => q[k] < full[k]) && at(utilisation, i) > 0) {
        const hours = at(utilisation, i), powered = at(energyUse, i).powered;
        const net = 1 - at(machineRate, i);
        const fleet = at(physical, i), load = at(throughput, i);
        const value = pk ? (lastPay?.physical[i] ?? 0) * load.work * net :
          at(physicalPay, i) * fleet.marginal / fleet.effective * load.work * net;
        const revenue = aiPrice * (1 - ipShare) * 1e6 / kwNext * net;
        const chipCost = pricePerGw * ((P.depreciation.compute + at(hurdle, i)) *
          capitalDelay(leadTime('compute', at(factors, i), P), at(hurdle, i)) - P.depreciation.compute * at(machineRate, i));
        const repay = (k: 'food' | 'lithium' | 'mines') => (P.processing.wear + at(hurdle, i)) *
          capitalDelay(leadTime(k, at(factors, i), P), at(hurdle, i));
        const extraction = at(mining, i).orderKwh;
        // A more expensive connection first brings existing idle units
        // online. A new owner cannot outbid an identical sunk asset at
        // the same location just by submitting another order.
        const idle = {
          robots: load.unserved,
          compute: Math.max(0, at(survivingCompute, i) * P.computeTwhPerGw - existing.compute),
          lithium: at(liWork, i).twh * (1 - powered.lithium) + at(lithium, i).pendingTwh,
          mines: Math.max(0, (at(mining, i).runningKwh * (1 - powered.expansion) + at(mining, i).pendingKwh) / 1e9),
          food: Math.max(0, (at(syntheticWanted, i) * (1 - powered.food) + at(pending, i).food) * P.foodKwhPerDollar / 1e9),
        };
        const robotBase = load.extra(q.robots);
        const lithiumBid = at(values, i).lithium;
        // The extra line has to buy out the lost throughput. When an
        // industrial kWh is binding, cutting one kWh costs a proportional
        // amount of output. Counting just its fuel would invite a loop
        // where factories were displaced to supply their own expansion.
        const forgone = at(output, i) / (existing.production * 1e9);
        const trades = leaseConnections(exchangeable, at(award.prices, i).yearly + forgone, forgone, [
          { kind: 'compute', twh: idle.compute + (full.compute - q.compute) * P.computeTwhPerGw,
            value: (revenue - chipCost / powered.compute) / (P.computeTwhPerGw * 1e9) },
          { kind: 'robots', twh: idle.robots + load.extra(full.robots) - robotBase,
            value: (value - at(robotCapital, i) / hours) / (load.perRobot * 1e9) },
          { kind: 'lithium', twh: idle.lithium + (full.lithium - q.lithium) * lithiumBid.twh,
            value: lithiumBid.twh && powered.lithium ? (lithiumBid.first - machineBid({ ...emptyProjects(), lithium: 1 }, i) *
              repay('lithium') / powered.lithium) / (lithiumBid.twh * 1e9) : 0 },
          { kind: 'mines', twh: idle.mines + (full.mines - q.mines) * extraction / 1e9,
            value: (at(mining, i).forward * metalUnit - P.processing.mineCapital * at(grade, i) * repay('mines') / powered.expansion) / extraction },
          { kind: 'food', twh: idle.food + (full.food - q.food) * P.foodKwhPerDollar / 1e9,
            value: powered.food > 0 ? (at(foodOffers, i).first - at(plantQuote, i) * repay('food') / powered.food) / P.foodKwhPerDollar : 0 },
        ]);
        for (const key of ['compute', 'robots', 'food', 'mines', 'lithium'] as const) {
          trades[key] = Math.max(0, trades[key] - idle[key]);
        }
        priority[i] = trades;
        if (trades.robots > 0) q.robots = full.robots * supportedShare((x) => load.extra(full.robots * x), robotBase + trades.robots);
        q.compute += trades.compute / P.computeTwhPerGw;
        if (lithiumBid.twh > 0) q.lithium += trades.lithium / lithiumBid.twh;
        q.mines += trades.mines * 1e9 / extraction;
        q.food += trades.food * 1e9 / P.foodKwhPerDollar;
      }
    });
    const { auction, quote, bids, plans, planCost, machinesPlan, makerShares, bills, hardwareMinerals,
      machineBidCeiling, workshopRentsPerOrder, chipRentsPerOrder } = bidsFor(proposals);
    const metalMarket = {
      ordinary: materialBids, tonnesAtReferencePrices: hardwareMinerals,
      buildings: structuresPlan, bids: machineBidCeiling, elasticity: P.demandElasticity.mineral,
    };

    // ── 5. Markets ────────────────────────────────────────────────────────
    // Solve the current cost of living and transfers together with budgets
    // and prices so that housing and services use actual local expenditure.
    const buildingSupply = each((c, i) => {
      const stock = at(districts, i).productive / c.capitalStock;
      const developedLand = Math.pow(Math.max(1, stock), P.landUnlock * at(physicalBefore, i));
      return Math.pow(stock, 1 - c.landShare) * Math.pow(developedLand, c.landShare);
    });
    const returns = ownership.phase === 'inception' ? undefined : ownership.investors.annual(
      claims, baseValuations.map((v) => Math.min(1, v.pe * v.yield)),
      histories.map((rows) => rows.at(-1)!.stock.shares),
    );
    let currentIndex = [...priceIndex];
    let pooling = each(() => 0);
    const settleEquipment = (credit: number[], pm: number, raw = referenceHardware) => {
      const collectors = cellQuotes(raw);
      const spotPack = priceCollectors(basePack, { lfp: pm * collectors.lfp, sodium: pm * collectors.sodium },
        metalUnit, design.intensity, P);
      const uses = byAsset(raw);
      // Express a whole order in the first design's units until the
      // switch has cleared. At indifference both designs cost the same.
      const metals = bills.map((q) => metalUnit * invoice(q, uses, design.intensity));
      const rate = hardwareMinerals.map((q, i) => pm * metals[i]! - q);
      const volume = (chemical: number) => {
        let gwh = 0;
        for (let i = 0; i < n; i++) {
          const storage = plans[i]!.storage;
          if (!storage || !credit[i]) continue;
          const full = machinesPlan[i]! + storage * chemical * 1e6 + rate[i]!;
          const fraction = full > 0 ? Math.min(full, machineBidCeiling[i]!) / full : 1;
          gwh += storage * credit[i]! * fraction;
        }
        return gwh;
      };
      const cells = clearLithium(feedstock, volume, spotPack, P);
      const delta = metalFactor * (1 - cells.lithiumShare) * (collectors.sodium - collectors.lfp);
      const buyerCost = bills.map((q, i) => hardwareMinerals[i]! > 0
        ? (metals[i]! + delta * q.storage) / hardwareMinerals[i]! : 1);
      const fabrication = each((_, i) => at(machinesPlan, i) + at(plans, i).storage * cells.chemical * 1e6);
      const commitments = each((_, i) => settleOrder(at(fabrication, i), at(hardwareMinerals, i),
        at(structuresPlan, i), at(machineBidCeiling, i), pm * buyerCost[i]!));
      const fund = commitments.map((x, i) => x.fraction * credit[i]!);
      return { cells, fabrication, commitments, fund, buyerCost, spotPack };
    };
    /** Robots and chips made for sale, and who makes them. */
    const factoryOrders = (fund: number[], made: number[]) => {
      const robotFabrication = each((_, i) => at(fund, i) * at(plans, i).robots * Math.max(0, robotCost - metalUnit * design.intensity * P.robotMetal));
      const chipFabrication = each((_, i) => at(fund, i) * at(plans, i).compute * Math.max(0, chipCostAtOne - metalUnit * design.intensity * P.computeMetalPerKw * 1e6));
      const room = workshop.map((x, i) => Math.min(x, at(made, i)));
      const robotSales = allocateWithCaps(total(robotFabrication), makerShares, room);
      const chipSales = allocateWithCaps(total(chipFabrication), inputs.map((c) => c.chipShare), room.map((x, i) => x - at(robotSales, i)));
      // Include any domestic assembly beyond internationally tradable capacity in the general good on both sides.
      return { robotFabrication, chipFabrication, robotSales, chipSales,
        robotTrade: total(robotSales) / Math.max(1, total(robotFabrication)), chipTrade: total(chipSales) / Math.max(1, total(chipFabrication)) };
    };
    const buying = pk && dt ? suppliersNow() : undefined;
    // 'pk': rents are set per building and follow prices, not what tenants earn. Tenants who cannot pay in full pay what
    // food, travel and the least of everything else left them last year.
    const rentBill = each((_, i) => pk && shelterBase ? at(shelterBase, i) * at(buildingSupply, i) : 0);
    const rentMost = each((_, i) => prevShares ? 1 - MIN_GENERAL_BUDGET_SHARE - at(prevShares, i).food - at(prevShares, i).experience : P.shelterShare);
    const evaluate = (price: typeof prevPrices, placedNow: number[], credit: number[], level: number) => {
      // 'pk': each country makes what is ordered from it, up to capacity. When every country is at capacity,
      // level is above one and private spending is cut back in proportion.
      // In 2026 output is the opening output, and level instead scales the
      // opening private spending that owners' propensities are fitted to.
      const sold = plant ? workAt((i) => dt ? Math.min(1, at(using, i)) : 1) : undefined;
      const extraUbi = each((c, i) => !dt || !at(issuer, i) ? 0 : filling ? at(asked, i) * at(capacity, i) :
        P.stateUbi === 'fixed' ? P.stateUbiShare * at(payout, i) * c.gdp / c.pop * at(pop, i) * at(currentIndex, i) : 0);
      const bankShare = each(() => 1);
      const paidNow = sold ? payAt(sold) : undefined;
      const ration = dt ? Math.min(1, 1 / level) : 1;
      const metalBids = paidNow ? paidNow.map((x) => x.bid) : materialBids;
      const aiEarned = paidNow ? paidNow.map((x) => x.aiIncome) : aiIncome;
      const allowance = pk ? retirements.map((x) => x.wear.compute) : depreciationAllowance;
      const rations = each(() => ration);
      const levies = each(() => 0);
      const accounts: { able: number; cash: number; expected: number; profit: number; kept: number; householdNew: number; householdRepaid: number; householdLost: number; householdInterest: number; living: number; unbought: number; lost: number; wealth: number; takeHome: number; satisfied: boolean; bondIncome: number; loanInterest: number; guarantee: number; leviable: number; ownersBase: number; ownersIncome: number; desired: number; privateSpending: number; unspent: number; retained: number; repaid: number; returned: number }[] = [];
      const pf = price.food;
      const pm = price.mineral;
      // 'pk': travel costs what other services cost. Unique places take as many as want to come, and turn the rest away when full.
      const visits = price.experience, px = pk ? 1 : visits;
      const mineralResponse = Math.pow(pm, 1 - P.demandElasticity.mineral);
      const foodSupply = each((_, i) => at(foodCapacity, i) * Math.pow(pf, P.supplyElasticity.food) + at(syntheticFood, i));
      const experienceSupply = each((_, i) => at(experienceCapacity, i) * (pk ? Math.min(1, visits) : Math.pow(px, P.supplyElasticity.experience)));
      // Only the benchmark pass infers demand from measured throughput
      // at reference prices. All projected purchases must clear.
      const openingOrders = measuring ? settleEquipment(credit, 1) : undefined;
      if (openingOrders) {
        const equipment = splitBatteries(materialOrders(bills, openingOrders.fund, 1, design.intensity), openingOrders.cells.lithiumShare);
        ordinaryScale = (metalSales - total(equipment) * metalUnit) / total(ordinaryMineralNeed);
        ordinaryMix = ordinaryRecipe(offers.available, recipes, equipment);
        mixShare = equipment.map((q) => q * metalUnit / metalSales);
        if (!(ordinaryScale > 0)) throw new RangeError('2026 hardware would exhaust all measured metal production');
      }
      const ordinaryMineral = measuring ? ordinaryMineralNeed.map((x) => x * ordinaryScale) :
        metalBids.map((bid) => productionMetal(bid, pm, mineralResponse));

      const priceMaterials = (weights: number[]) => priceMix(depot.gross.available, ordinaryMix, recipes, weights,
        P.metalMix.substitution, { level: pm, strike: depot.strike });
      const { rawMix, order } = openingOrders ? { rawMix: priceMaterials(mixShare), order: openingOrders } :
        clearCollectors(mixShare, P.metalMix.substitution, priceMaterials, (raw) => settleEquipment(credit, pm, raw));
      const { cells, fabrication, commitments, fund, buyerCost, spotPack } = order;
      const mix = blendBatteries(rawMix, cells.lithiumShare);
      const normalCosts = replacementCosts(mix.ordinary, mix.recipes, benchmark);
      const mineralSupply = depot.gross.supply.map((row) => value(row, mix.receipts) * metalUnit);
      const secondaryMetal = depot.gross.processing.map((row) => value(row, mix.receipts) * metalUnit);
      const normalReceipts = benchmark.metals.map((q, j) => q * mix.release[j]!);
      const revalued = depot.gross.supply.map((q) => value(q, normalReceipts) * metalUnit);

      // Premiums paid to robot and chip makers on what actually gets funded
      const robotRents = total(each((_, i) => at(fund, i) * at(workshopRentsPerOrder, i)));
      const chipRents = total(each((_, i) => at(fund, i) * at(chipRentsPerOrder, i)));

      const li = lithiumLots.map((x, i) => allocateLithium(x, feedstock, cells, plans[i]!.storage * fund[i]!, P));
      const processingSales = each((_, i) => pf * at(syntheticFood, i) + pm * at(secondaryMetal, i) +
        at(li, i).recoveredSold * cells.price);
      const rents = each((_, i) => P.rentShare.food * pf * (at(foodSupply, i) - at(syntheticFood, i)) +
        at(currentLeases, i).received + P.rentShare.fuel * (at(fuelReceipts, i) + Math.max(0, at(gridServices, i))) +
        P.rentShare.mineral * (pm * (at(mineralSupply, i) - at(secondaryMetal, i)) + at(li, i).primarySold * cells.price));
      // 'pk': profit is what is left of sales after wages, the AI bill,
      // leases, fuel and metal. Robots earn nothing apart from it.
      const structureIncome = each((_, i) => (paidNow ? at(paidNow, i).proceeds : at(capitalProceeds, i)) - at(fuelCosts, i) - pm * at(ordinaryMineral, i) - at(li, i).other * cells.price);
      const operating = each((_, i) => at(structureIncome, i) + at(processingSales, i) - at(retirements, i).business -
        (pk ? at(retirements, i).wear.robots : 0));
      const foreign = !returns ? openingReturns : returns(each((c, i) => {
        const net = at(operating, i);
        const owners = at(robotPay, i) + at(aiEarned, i) + at(makerShares, i) * robotRents + c.chipShare * chipRents;
        const machines = owners - at(allowance, i);
        return net - at(businessRate, i) * Math.max(0, net) + machines
          - at(machineRate, i) * Math.max(0, machines) + at(rents, i) * (1 - c.fiscalCapacity * P.tax.resourceRent);
      }));
      const sovereignIncome = foreign.sovereign;
      const income: IncomeBySource[] = [];
      const revenue: RevenueBySource[] = [];
      const gni: number[] = [];
      const consumption: number[] = [];
      const borrowed: number[] = [];
      const windfall: ResourceSaving[] = [];
      const savings: number[] = [];
      const publicSpending: number[] = [];
      const potential: number[] = [];
      const cannotPay = each(() => false);
      for (let i = 0; i < n; i++) {
        const c = inputs[i] as CountryInput;
        const inc: IncomeBySource = {
          human: paidNow ? at(paidNow, i).wages : at(wages, i),
          structures: at(structureIncome, i),
          robots: at(robotPay, i),
          ai: at(aiEarned, i),
          makers: at(makerShares, i) * robotRents + c.chipShare * chipRents,
          food: pf * at(foodSupply, i),
          fuel: at(fuelReceipts, i) + Math.max(0, at(gridServices, i)),
          sites: at(currentLeases, i).received,
          mineral: pm * at(mineralSupply, i) + at(li, i).sales,
          experience: px * at(experienceSupply, i),
          shelter: 0,
          foreign: at(foreign.income, i),
        };
        const exShelter = inc.human + inc.structures + inc.robots + inc.ai + inc.makers + inc.food + inc.fuel + inc.sites + inc.mineral + inc.experience + inc.foreign;
        const natural = at(rents, i);
        const tauO = at(payBasis, i).ordinary;
        const wagesTax = paidNow ? at(paidNow, i).tax : at(directTax, i);
        const rev: RevenueBySource = {
          ordinary: wagesTax.personal + tauO * (inc.human - wagesTax.covered + inc.food + inc.fuel +
            inc.sites + inc.mineral - natural - at(processingSales, i) + inc.experience),
          business: at(businessRate, i) * Math.max(0, at(operating, i)),
          machines: at(machineRate, i) * Math.max(0, inc.robots + inc.ai + inc.makers - at(allowance, i)),
          resourceRent: c.fiscalCapacity * P.tax.resourceRent * natural,
          foreignIncome: c.fiscalCapacity * P.tax.foreignIncome * Math.max(0, inc.foreign - at(sovereignIncome, i)),
          sovereignFund: at(sovereignIncome, i),
        };
        const fixedRent = pk && dt > 0 && !cannotPay[i], rentPaid = fixedRent ? at(rentBill, i) : 0;
        rev.ordinary += tauO * rentPaid;
        const fixedRevenue = rev.ordinary + rev.business + rev.machines + rev.resourceRent + rev.foreignIncome + rev.sovereignFund;

        const h = fixedRent ? 0 : pk && dt ? at(rentMost, i) : P.shelterShare;
        const limit = at(limits, i);
        const netLi = at(li, i).sales - at(li, i).purchases;
        const netMetal = netLi + pm * (at(mineralSupply, i) - at(ordinaryMineral, i) - at(buyerCost, i) * at(hardwareMinerals, i) * at(fund, i));
        const normalMetal = (dt && cells.price > 0 ? netLi * previousLithium / cells.price : netLi) + at(revalued, i) - at(ordinaryMineral, i) * normalCosts.ordinary -
          invoice(at(bills, i), normalCosts.equipment, design.intensity) * metalUnit * at(fund, i);
        const plan = resourceSaving(netMetal, normalMetal, at(fuelGain, i),
          exShelter, at(trendSaving, i), P.windfall.saving);
        windfall.push(plan);
        const savingRate = plan.rate;
        let obligations: number, opening = 0;
        if (primaryPerPerson) {
          obligations = at(primaryPerPerson, i) * at(pop, i) * at(currentIndex, i) * at(serviceIndex, i) + limit.interest;
        } else {
          // Reproduce the observed balance at the start without declaring
          // every country balanced by construction.
          const propensity = 1 - at(placedNow, i) * savingRate;
          const openingConsumption = (propensity * exShelter + at(placedNow, i) * at(initialBorrowing, i)) / (1 - propensity * h);
          obligations = fixedRevenue + tauO * h * openingConsumption - c.budgetBalanceShare * c.gdp;
          opening = openingConsumption;
        }
        let allocation: { consumption: number; borrowed: number };
        if (paidNow) {
          // UBI and the public budget are spent in full, take-home pay at a
          // fixed share. Owners spend what they spent per head in 2026, and
          // a share of any rise since then in what is paid out to them.
          // A state with its own money pays UBI by one rule, the one above. The others share out a surplus.
          const own = at(issuer, i), room = own ? Infinity : limit.limit + at(stateCash, i);
          const tau = tauO * h, keep = h * (1 - tauO), rate = own ? 0 : at(payout, i) * P.ubiShareOfSurplus;
          const takeHome = inc.human - wagesTax.personal - tauO * (inc.human - wagesTax.covered);
          const wear = at(retirements, i).machines + at(retirements, i).business;
          const earnings = inc.structures + inc.robots + inc.ai + inc.makers + natural + at(processingSales, i) -
            rev.machines - rev.business - rev.resourceRent - wear;
          const abroad = inc.foreign - rev.foreignIncome - rev.sovereignFund;
          // Firms pay their banks what the state pays its lenders. Banks belong to owners.
          // Loans are repaid as the assets they bought wear out. Those firms cannot serve are lost.
          const plantValue = total(Object.values(at(books, i).operating)), wearing = total(Object.values(at(retirements, i).wear)) / plantValue;
          const orders = at(commitments, i).cost, cash = earnings + abroad + wear;
          if (!dt) {
            // The share of this year's orders that firms borrow for is the share they borrowed for all their plant.
            const kept = cash - at(payoutRatio, i) * Math.max(0, earnings + abroad);
            // They also owe the month's pay that they put up before they sell.
            bankLoans[i] = (orders > 0 ? Math.max(0, 1 - Math.max(0, kept) / orders) * plantValue : 0) + inc.human / 12;
            // Banks start with the funds they need for what they have lent and for a year of firms' orders.
            bankFunds[i] = P.bankCapital * (at(bankLoans, i) + orders);
            deposits[i] = at(debt, i) + at(bankLoans, i) - at(bankFunds, i);
          }
          const expected = cash * (1 + at(salesGrowth, i));
          const { able, interest: loanInterest, repaid, lost, room: firmRoom } = firmCredit(cash, at(bankLoans, i), at(loanRate, i), wearing, expected, at(safety, i));
          const usual = at(payoutRatio, i) * Math.max(0, earnings + abroad - loanInterest) + loanInterest;
          if (!dt) {
            const profit = earnings + abroad - loanInterest;
            shareWorth[i] = profit > 0 ? at(baseValuations, i).pe * profit : Math.max(0, plantValue - at(bankLoans, i));
            shareTerms[i] = { wanted: profit > 0 ? profit * profitAhead(i) / at(shareWorth, i) : at(loanRate, i), ratio: at(shareWorth, i) / at(deposits, i), rate: at(loanRate, i) };
          }
          // People borrow to go on living as they did in the years they remember, for as long as banks think that what
          // they get beyond the price of food can serve the debt.
          const last = histories[i]!.at(-1), people = at(pop, i);
          const beyondFood = last ? Math.max(0, takeHome + last.ubiPool - at(dietCost, i) * last.food.retail * people) : 0;
          const home = firmCredit(beyondFood, at(householdDebt, i), at(loanRate, i), 1 / P.offerYears);
          const spendable = at(wageSpending, i) * takeHome - home.interest - home.repaid;
          const wantedLoan = last ? Math.min(home.room, Math.max(0, Math.max(...at(living, i)) * people - spendable - last.ubiPool)) : 0;
          // Banks lend as much as their own funds allow, and keep interest back to build them up when they need more.
          const lentNow = at(bankLoans, i) - repaid - lost + at(householdDebt, i) - home.repaid - home.lost;
          const wantedCredit = Math.min(firmRoom, Math.max(0, orders - (cash - usual - repaid)));
          const funds = Math.max(0, at(bankFunds, i) - lost - home.lost);
          const kept = dt ? Math.min(loanInterest + home.interest, Math.max(0, P.bankCapital * (lentNow + wantedCredit + wantedLoan) - funds)) : 0;
          const allowed = dt && wantedCredit + wantedLoan > 0 ? Math.min(1, Math.max(0, (funds + kept) / P.bankCapital - lentNow) / (wantedCredit + wantedLoan)) : 1;
          const lendable = allowed < 1 ? allowed * wantedCredit : firmRoom, householdNew = allowed * wantedLoan;
          /** What people spend out of pay and new loans, after paying their banks. */
          const fromPay = dt ? spendable + householdNew : at(wageSpending, i) * takeHome;
          // Firms order for as much as they keep and banks lend.
          const payable = dt ? Math.max(0, cash - usual - repaid + lendable) : Infinity;
          // When the currency falls, the money firms have for plant buys less, as everyone's does.
          const filledHere = at(rations, i);
          const invested = (filled: number) => Math.min(filled * orders, dt ? payable * filled / filledHere : payable);
          // Firms pay out the 2026 share of their profit, and whatever they keep beyond that and need for
          // neither this year's orders nor repayments.
          const returnedAt = (filled: number) => Math.max(0, cash - usual - repaid - invested(filled));
          let ration = at(rations, i), returned = returnedAt(ration), distributed = usual + returned - kept + home.interest;
          // Interest on public debt is income to those who hold it. It buys nothing by itself.
          const bond = limit.interest, wantedServices = obligations - bond;
          let services = wantedServices;
          const other = bond + (inc.food + inc.fuel + inc.sites + inc.mineral - natural - at(processingSales, i) + inc.experience + rentPaid) * (1 - tauO);
          if (!dt) {
            // Fit 2026 to the opening spending. Investment is no longer cut
            // to fit saving, so one world factor on private spending lets
            // all of 2026 output be sold. What take-home pay does not cover
            // is owners' spending. Where pay exceeds it, part of pay is kept.
            const paid = (spent: number) => Math.min(obligations, fixedRevenue + tau * spent + room) - bond;
            const aim = paid(opening) + (opening - paid(opening)) / level;
            const handout = rate * Math.max(0, fixedRevenue + tau * aim - obligations) + at(pooling, i);
            const rest = aim - paid(aim) - handout - takeHome;
            wageSpending[i] = rest >= 0 ? 1 : (aim - paid(aim) - handout) / takeHome;
            wealthSpending[i] = Math.max(0, rest) / wealthNow(i);
            owners0[i] = distributed + other + keep * aim;
          }
          let extra = at(extraUbi, i), levy = 0;
          // The UBI the state guarantees. What it does not pay out anyway is levied on owners' income, up to all of it.
          const guarantee = dt && (!P.guaranteedBy || P.guaranteedBy === c.iso3) ? P.guaranteedUbi * at(payout, i) * exShelter : 0;
          let leviable = 0, reached = 0, gain = 0;
          // Owners and savers spend the share of what they hold that they spent in 2026.
          const wealth = wealthNow(i);
          let base = at(wealthSpending, i) * wealth;
          const most = enough * at(pop, i) * at(currentIndex, i);
          const spendAt = (k: number) => {
            const due = bond + services + extra;
            // A levy beyond what owners get above their 2026 spending cuts that spending.
            // Whoever owes more this year than they get pays it from savings.
            const all = at(pooling, i) + extra + levy + (dt ? fromPay : at(wageSpending, i) * takeHome) + Math.max(0, base - Math.max(0, levy - Math.max(0, leviable - base))) + k * (gain - levy), slope = ration * k * keep;
            const fixed = dt ? Math.max(0, all) : all;
            let consumption = (services + ration * (fixed + rate * (fixedRevenue - due))) / (1 - ration * rate * tau - slope);
            let borrowed = 0;
            if (fixedRevenue + tau * consumption < due) {
              consumption = (services + ration * fixed) / (1 - slope);
              borrowed = Math.max(0, due - fixedRevenue - tau * consumption);
              if (borrowed > room) {
                borrowed = room;
                consumption = (fixedRevenue + borrowed - bond + ration * fixed) / (1 - tau - slope);
                // A state without the cash to pay its interest pays what it has.
                const missing = (spent: number) => bond - fixedRevenue - borrowed - tau * spent;
                if (missing(consumption) > 0) {
                  consumption = ration * (fixed - k * missing(0)) / (1 - slope - ration * k * tau);
                  if (missing(consumption) > bond) consumption = ration * (fixed - k * bond) / (1 - slope);
                }
              }
            }
            // People who have enough save the rest.
            const wanted = (consumption - Math.min(services, Math.max(0, fixedRevenue + tau * consumption + borrowed - extra - bond))) / (ration || 1);
            if (wanted > most) {
              consumption = services + ration * most;
              borrowed = Math.max(0, due - fixedRevenue - tau * consumption);
              if (borrowed > room) {
                borrowed = room;
                consumption = Math.max(ration * most, (fixedRevenue + borrowed - extra - bond + ration * most) / (1 - tau));
              }
            }
            return { consumption, borrowed, wanted };
          };
          const surplusUbi = (consumption: number) => rate * Math.max(0, fixedRevenue + tau * consumption - bond - services - extra);
          const spendAll = () => {
            const still = spendAt(0);
            return P.ownersSpending > 0 && gain - levy + keep * still.consumption > 0 ? spendAt(P.ownersSpending) : still;
          };
          const spendWith = (rent: number) => {
            returned = returnedAt(ration);
            distributed = usual + returned - kept + home.interest;
            leviable = Math.max(0, distributed + other + rent);
            // Shares buy nothing by themselves. Owners spend what they are paid and the money they hold, and no more.
            if (dt) base = Math.min(at(wealthSpending, i) * wealth, leviable + Math.max(0, at(deposits, i)));
            reached = leviable * (1 - at(leaving, i));
            gain = distributed + other - at(owners0, i);
            levy = 0;
            if (!(guarantee > 0)) return spendAll();
            const top = Math.min(reached, Math.max(0, guarantee - extra - at(pooling, i)));
            const short = (x: number) => { levy = x * top; return guarantee - extra - at(pooling, i) - surplusUbi(spendAll().consumption) - levy; };
            if (rate > 0 && top > 0 && short(1) < 0) { if (short(0) > 0) root(short); else levy = 0; } else levy = top;
            return spendAll();
          };
          const spend = () => {
            let rent = 0, settled = spendWith(0);
            // Where tenants pay a share of what they spend, that rent is part of what owners can spend.
            if (dt && keep > 0) for (let k = 0; k < 100; k++) {
              const next = keep * settled.consumption;
              if (Math.abs(next - rent) <= 1e-14 * Math.abs(next)) break;
              rent = next;
              settled = spendWith(rent);
            }
            return settled;
          };
          let settled = spend();
          if (dt) {
            // UBI that people would only save sells nothing, so a state that fills the gap stops there.
            if (filling && extra > 0 && settled.wanted > most) {
              const all = extra;
              const spareWants = (x: number) => { extra = x * all; settled = spend(); return most - settled.wanted; };
              if (spareWants(0) > 0) root(spareWants); else extra = 0;
            }
            // The rest of the world lends a country so much a year for what it buys
            // beyond what it sells and earns abroad. Profit foreigners earn there
            // can stay invested. A state stops adding UBI at that limit. If private orders alone go beyond it the currency
            // falls, and what people and firms have buys less until imports fit.
            const lent = at(willLend, i) - at(moneyOut, i);
            // A currency that falls makes imports dearer for the state as for everyone else.
            const spare = () => {
              services = wantedServices * ration / at(rations, i);
              settled = spend();
              return exShelter + rentPaid + at(pooling, i) - (1 - h) * settled.consumption - invested(ration) - Math.min(0, inc.foreign) + lent;
            };
            // A UBI of a fixed size is paid all the same, and the currency falls until imports fit.
            if (spare() < 0 && extra > 0 && filling) {
              const all = extra;
              extra = 0;
              if (spare() > 0) root((x) => { extra = x * all; return spare(); });
            }
            if ((extra === 0 || !filling) && spare() < 0) {
              const all = ration;
              ration = 0;
              if (spare() > 0) root((x) => { ration = x * all; return spare(); });
            }
            if (fixedRent && rentPaid > at(rentMost, i) * settled.consumption) {
              // The rent is more than tenants can pay. Work the year out again with all they can.
              cannotPay[i] = true;
              windfall.pop();
              i--;
              continue;
            }
            extraUbi[i] = extra;
            rations[i] = ration;
            levies[i] = levy;
            bankShare[i] = ration * orders > 0 ? invested(ration) / (ration * orders) : 1;
          }
          obligations = bond + services;
          allocation = settled;
          const { consumption, borrowed } = allocation;
          const treasury = fixedRevenue + tau * consumption + borrowed - extra;
          const bondPaid = Math.min(bond, treasury), state = Math.min(services, treasury - bondPaid);
          const ubi = surplusUbi(consumption) + extra + levy;
          const ownersIncome = distributed + other + bondPaid - bond + keep * consumption - levy;
          accounts.push({
            able, cash, expected, profit: earnings + abroad - loanInterest, kept, householdNew, householdRepaid: home.repaid, householdLost: home.lost, householdInterest: home.interest,
            living: (fromPay + ubi + at(pooling, i)) / people,
            unbought: wantedServices - services, lost, wealth, takeHome, satisfied: settled.wanted >= most * (1 - 1e-6),
            bondIncome: bondPaid, loanInterest, guarantee, leviable: reached,
            ownersBase: base, ownersIncome, desired: ration > 0 ? (consumption - state) / ration : 0, privateSpending: consumption - state,
            unspent: takeHome - home.interest + ubi + at(pooling, i) + ownersIncome - (consumption - state),
            retained: earnings + abroad - usual - returned + wear, repaid, returned,
          });
        } else allocation = allocateIncome({
          income: exShelter, revenue: fixedRevenue, housingShare: h, ordinaryTax: tauO, obligations,
          borrowingLimit: limit.limit, savingRate, placed: at(placedNow, i), payoutRate: at(payout, i) * P.ubiShareOfSurplus,
          transfer: at(pooling, i),
        });
        const cons = allocation.consumption;
        if (!(cons > 0) || !Number.isFinite(cons)) throw new InfeasibleTrial(`Insufficient consumption in ${c.iso3} for ${year} at metal price ${pm.toPrecision(4)}`);
        inc.shelter = rentPaid + h * cons;
        rev.ordinary += tauO * h * cons;
        const y = exShelter + inc.shelter;
        const surplus = Math.max(0, fixedRevenue + tauO * h * cons - obligations - at(extraUbi, i));
        income.push(inc);
        revenue.push(rev);
        gni.push(y);
        consumption.push(cons);
        borrowed.push(allocation.borrowed);
        savings.push(pk ? y + at(pooling, i) - cons : Math.max(0, y + at(pooling, i) - cons));
        publicSpending.push(obligations);
        potential.push(at(issuer, i) ? 0 : P.ubiShareOfSurplus * surplus);
      }

      // UBI: each country's own, or one amount per person across a pooling bloc
      const ubiPool = each((_, i) => at(potential, i) * at(payout, i));
      const ubiPotential = [...potential];
      const transfers = each(() => 0);
      if (P.toggles.blocPooling) {
        const blocs = new Map<string, { pop: number; potential: number }>();
        for (let i = 0; i < n; i++) {
          const bloc = pooledBloc[i];
          if (!bloc) continue;
          const b = blocs.get(bloc) ?? { pop: 0, potential: 0 };
          b.pop += at(pop, i);
          b.potential += at(potential, i);
          blocs.set(bloc, b);
        }
        for (let i = 0; i < n; i++) {
          const bloc = pooledBloc[i];
          if (!bloc) continue;
          const b = blocs.get(bloc) as { pop: number; potential: number };
          const share = (b.potential * at(pop, i)) / b.pop;
          ubiPotential[i] = share;
          transfers[i] = (share - at(potential, i)) * at(payout, i);
          ubiPool[i] = share * at(payout, i);
        }
      }

      for (let i = 0; i < n; i++) ubiPool[i] = at(ubiPool, i) + at(extraUbi, i) + at(levies, i);

      // Issue final contracts against actual saving only. A high-return
      // destination can attract investment even when every country has
      // more proposals than its own savers could finance.
      const cost = commitments.map((x) => x.cost);
      const domestic = each((_, i) => Math.max(0, at(gni, i) - at(foreign.income, i)));
      // 'pk': banks finance every order that firms' earnings and the banks' own funds can bear, and create the money.
      // What saving does not cover is the current account.
      const { investment, scarcity, sought } = pk
        ? { investment: cost.map((x, i) => at(rations, i) * at(bankShare, i) * x), scarcity: 0, sought: cost.map((x, i) => Math.max(0, at(rations, i) * at(bankShare, i) * x - at(savings, i))) }
        : matchSaving(foreignBids, domestic, cost, savings);
      // Sales of the general good equal its output when the world's
      // investment equals the world's saving. Move the level by the gap.
      let levelTarget = sold && !dt ? level * (1 + (total(investment) - total(savings)) / total(sold.map((w) => w.q))) : 1;
      if (!(levelTarget > 0)) throw new InfeasibleTrial('Saving exceeds all output in ' + year);
      const wanted = total(sought);
      const financed = each((_, i) => at(cost, i) > 0 ? at(investment, i) / at(cost, i) : 1);
      const fundNow = commitments.map((x, i) => x.fraction * at(financed, i));
      const normalSaving = each((_, i) => {
        if (pk) return at(savings, i);
        const rate = at(windfall, i).rate;
        const retained = at(gni, i) - at(potential, i) * at(payout, i);
        return Math.max(0, rate * retained - at(borrowed, i));
      });
      const spareNormal = each((_, i) => Math.max(0, at(normalSaving, i) - at(cost, i)));
      const lendable = total(spareNormal);
      const lendShare = lendable > 0 ? Math.min(1, wanted / lendable) : 1;
      const placedTarget = each((_, i) => {
        if (pk) return 1;
        const normal = at(normalSaving, i);
        return normal > 0 ? 1 - at(spareNormal, i) / normal * (1 - lendShare) : 1;
      });

      const realNow = each((_, i) => at(consumption, i) / (at(pop, i) * at(currentIndex, i)));
      const foodBids = each((_, i) => measuring
        ? { factor: at(foodBase, i).farmSpend * at(pop, i), fixed: 1, variable: 0 }
        : foodBid(at(foodBase, i), at(pop, i), at(consumption, i)));
      const foodShares = foodBids.map((bid, i) => foodQuantity(bid, pf) * pf / consumption[i]!);
      const travelWeight = realNow.map((x) => experienceWeight * luxury(x));
      const admitted = pk ? Math.min(1, 1 / visits) : 1;
      const travelShares = travelWeight.map((w) => w * px ** (1 - P.experienceSubstitution) * admitted);
      const rentShares = each((_, i) => pk && dt ? at(income, i).shelter / at(consumption, i) : P.shelterShare);
      const shares = each((_, i) => budgetShares(at(foodShares, i), at(travelShares, i), at(rentShares, i)));
      const shelterPrices = income.map((inc, i) => shelterBase ? inc.shelter / (at(shelterBase, i) * at(buildingSupply, i)) : 1);
      const costTarget = shares.map((sh, i) => {
        if (!prevShares) return 1;
        const before = at(prevShares, i);
        const dlog =
          0.5 * (sh.food + before.food) * Math.log(pf / prevPrices.food) +
          0.5 * (sh.experience + before.experience) * (pk ? 0 : Math.log(px / prevPrices.experience)) +
          0.5 * (sh.shelter + before.shelter) * Math.log(at(shelterPrices, i) / at(prevShelterPrice, i));
        return at(priceIndex, i) * Math.exp(dlog);
      });
      const foodDemand = each((_, i) => (at(consumption, i) * (shares[i] as Shares).food) / pf);
      const experienceDemand = each((_, i) => (at(consumption, i) * (shares[i] as Shares).experience) / px);
      const hardwareMineral = each((_, i) => at(fundNow, i) * at(hardwareMinerals, i));
      const mineralDemand = each((_, i) => at(ordinaryMineral, i) + at(buyerCost, i) * at(hardwareMineral, i));
      const orders = materialOrders(bills, fundNow, metalUnit, design.intensity);
      const mixTarget = mix.weight(total(ordinaryMineral), orders);

      // 'pk': what each country buys for general use, from whom, and so what each is asked to make.
      let bought: number[] = [], ordered: number[] = [], usingTarget = using, askedTarget = asked;
      if (sold) {
        const factory = factoryOrders(fundNow, capacity);
        bought = each((_, i) => {
          const sh = at(shares, i), w = at(sold, i);
          return at(consumption, i) * (1 - sh.food - sh.experience) - at(income, i).shelter +
            at(investment, i) - pm * at(buyerCost, i) * at(fundNow, i) * at(hardwareMinerals, i) - at(li, i).grid * cells.price +
            pkAiPrice * (at(importCost, i) - 1) * w.office.byMachine - factory.robotTrade * at(factory.robotFabrication, i) -
            factory.chipTrade * at(factory.chipFabrication, i) - at(fundNow, i) * (at(workshopRentsPerOrder, i) + at(chipRentsPerOrder, i));
        });
        if (buying) {
          ordered = each((_, i) => at(factory.robotSales, i) + at(factory.chipSales, i));
          buying.forEach((row, j) => { const x = at(bought, j); for (let i = 0; i < n; i++) ordered[i] = ordered[i]! + row[i]! * x; });
          const all = total(ordered), most = total(capacity);
          // Orders a country has no capacity for go to those that have some to spare.
          const makes = allocateWithCaps(Math.min(all, most), ordered, capacity);
          usingTarget = makes.map((q, i) => q / at(capacity, i));
          levelTarget = Math.max(1, level * all / most);
          if (filling) askedTarget = each((_, i) => {
            const room = at(capacity, i), gap = (room - Math.max(at(ordered, i), at(makes, i))) / room;
            // A state at the limit of what foreigners lend, or whose people have enough, pays less than it asks for.
            // It asks for what it could pay and what would fill the gap that is left, no more.
            return at(issuer, i) ? Math.max(0, at(extraUbi, i) / room + gap) : at(asked, i);
          });
        }
      }

      return {
        bought, ordered, usingTarget, askedTarget,
        foreign, mix, rawHardware: rawMix.hardware, orders, buyerCost, mixTarget, cells, spotPack, li, fabrication, processingSales, rents, foodSupply, mineralSupply, experienceSupply, ordinaryMineral, mineralDemand, income, revenue, gni,
        consumption, savings, windfall, borrowed, publicSpending, costTarget, cost, scarcity, sought, shelterPrices, ubiPool, ubiPotential, transfers, investment, fundNow, financed, placedTarget, normalSaving, realNow, shares, foodDemand, foodBids, foodShares, travelWeight, travelShares,
        experienceDemand, metalBids, sold, paidNow, ration, rations, bankShare, accounts, levelTarget, extraUbi, levies,
      };
    };

    // Prices that would clear each market on its own, holding incomes fixed
    const clearingPrices = (price: typeof prevPrices, ev: ReturnType<typeof evaluate>) => {
      const food = clearFood(ev.foodBids, ev.consumption, ev.travelShares, ev.shares.map((x) => x.shelter),
        total(foodCapacity), P.supplyElasticity.food, total(syntheticFood), price.food);
      const experience = pk ? total(each((_, i) => at(ev.shares, i).experience * at(ev.consumption, i))) * Math.max(1, price.experience) / total(experienceCapacity) : householdPrice(ev.consumption, P.shelterShare, ev.travelWeight, ev.foodShares, 1,
        P.experienceSubstitution, P.supplyElasticity.experience, total(experienceCapacity));
      const fuel = fuelPrice;
      const mineral = measuring ? 1 : clearMetal({
        ...metalMarket, ordinary: ev.metalBids, fabrication: ev.fabrication, hardware: ev.buyerCost, supply: ev.mix.value * metalUnit,
        warehouses: { gross: grossMetal, strike: depot.strike, relative: ev.mix.relative },
      }, ev.investment, price.mineral);
      return { food, fuel, mineral, experience };
    };

    let solver = new MarketSolver(), settling = 0, run = 40;

    const pool = P.toggles.blocPooling;
    const transferScale = histories.map((h, i) => h.at(-1)?.gni ?? inputs[i]!.gdp);
    const own = 3 + (pool ? 4 : 3) * n;
    const vector = (prices: typeof prevPrices, saving: number[], cost: number[], orders: number[], transfer: number[], mix: number[], level: number, use: number[], ask: number[]) => {
      const v = new Float64Array(own + mix.length + (pk ? 1 + (filling ? 2 : 1) * n : 0));
      v.set(mix, v.length - mix.length);
      if (pk) {
        v[v.length - mix.length - 1] = Math.log(level);
        v.set(use, own);
        if (filling) v.set(ask, own + n);
      }
      v[0] = Math.log(prices.food);
      v[1] = Math.log(prices.mineral);
      v[2] = Math.log(prices.experience);
      for (let i = 0; i < n; i++) {
        v[3 + i] = saving[i]!;
        v[3 + n + i] = Math.log(cost[i]!);
        v[3 + 2 * n + i] = orders[i]!;
        if (pool) v[3 + 3 * n + i] = transfer[i]! / transferScale[i]!;
      }
      return v;
    };
    let price = { ...prevPrices, fuel: fuelPrice };
    const tryPoint = (v: Float64Array) => {
      mixShare = recipes.map((_, k) => Math.max(0, v[v.length - recipes.length + k]!));
      // An extrapolated trial may leave the unit simplex. Preserve a
      // positive ordinary basket while the solver moves back inside.
      const all = total(mixShare);
      if (all >= 1) mixShare = mixShare.map((x) => x / (all + 1e-10));
      price = { food: Math.exp(v[0]!), fuel: fuelPrice, mineral: Math.exp(v[1]!), experience: Math.exp(v[2]!) };
      for (let i = 0; i < n; i++) {
        placed[i] = Math.min(1, Math.max(0, v[3 + i]!));
        currentIndex[i] = Math.exp(v[3 + n + i]!);
        matchedCredit[i] = Math.min(1, Math.max(0, v[3 + 2 * n + i]!));
        if (pool) pooling[i] = v[3 + 3 * n + i]! * transferScale[i]!;
      }
      if (pk) {
        pressure = Math.exp(v[v.length - recipes.length - 1]!);
        if (dt) pressure = Math.max(1, pressure);
        using = each((_, i) => Math.min(1, Math.max(0, v[own + i]!)));
        if (filling) asked = each((_, i) => Math.max(0, v[own + n + i]!));
      }
      return evaluate(price, placed, matchedCredit, pressure);
    };
    if (pk) price.experience = travelUse;
    let ev = evaluate(price, placed, matchedCredit, pressure);
    let iterations = 0;
    let residual = Infinity;
    for (; iterations < SOLVER_MAX_ITERATIONS * (pk ? 4 : 1); iterations++) {
      const target = clearingPrices(price, ev);
      let gap = 0;
      for (let i = 0; i < n; i++) {
        gap = Math.max(
          gap,
          Math.abs(at(ev.financed, i) - at(matchedCredit, i)),
          Math.abs(at(ev.placedTarget, i) - at(placed, i)),
          Math.abs(at(ev.costTarget, i) / at(currentIndex, i) - 1),
          Math.abs(at(ev.transfers, i) - at(pooling, i)) / at(ev.gni, i),
        );
      }
      const rest = Math.max(
        Math.abs(Math.log(target.food / price.food)),
        Math.abs(Math.log(target.mineral / price.mineral)), ...mixShare.map((x, k) => Math.abs(ev.mixTarget[k]! - x)),
        Math.abs(Math.log(target.experience / price.experience)),
        gap,
      );
      residual = Math.max(rest, pk ? Math.abs(Math.log(ev.levelTarget / pressure)) : 0,
        ...(pk && dt ? each((_, i) => Math.max(Math.abs(at(ev.usingTarget, i) - at(using, i)), Math.abs(at(ev.askedTarget, i) - at(asked, i)))) : []));
      if (residual < SOLVER_TOLERANCE) break;
      const point = vector(price, placed, currentIndex, matchedCredit, pooling, mixShare, pressure, using, asked);
      const delta = vector(target, ev.placedTarget, ev.costTarget, ev.financed, ev.transfers, ev.mixTarget, ev.levelTarget, ev.usingTarget, ev.askedTarget);
      for (let i = 0; i < delta.length; i++) delta[i] = delta[i]! - point[i]!;
      // Where a limit switches on and off between trials, short plain steps settle what long ones overshoot. Each run of
      // them is twice as long as the one before, since where more work lets people borrow and buy more the way up is slow.
      if (settling >= 2 * run) { settling = 0; run *= 2; }
      if (pk && iterations >= SOLVER_MAX_ITERATIONS / 4 && settling++ >= run) {
        solver = new MarketSolver();
        ev = solver.damp(point, delta, 0.25, tryPoint);
      } else ev = solver.step(point, delta, residual, tryPoint);
    }
    const converged = residual < 1e-7;
    // The iterate is a price-solver estimate. Only the final matched
    // financing is an invoice. In particular a buyer with zero cash
    // must commission exactly zero equipment, even at sub-cent residuals.
    matchedCredit = ev.financed;
    const funded = ev.fundNow;
    const soldNow = ev.sold, paidNow = ev.paidNow;
    if (pk) { travelUse = price.experience; price.experience = 1; }
    if (soldNow && !dt) {
      // Fit who buys from whom in 2026 to what each country sold and bought, starting from recorded trade.
      const factory = factoryOrders(funded, capacity);
      const sells = each((_, i) => Math.max(0, at(soldNow, i).q - at(factory.robotSales, i) - at(factory.chipSales, i))), buys = ev.bought.map((x) => Math.max(0, x));
      suppliers = inputs.map((buyer, j) => inputs.map((seller, i) => {
        if (i !== j) return sales(seller.iso3, buyer.iso3);
        const out = total(inputs.map((x) => sales(seller.iso3, x.iso3))), into = total(inputs.map((x) => sales(x.iso3, buyer.iso3)));
        // A country that re-exports sells more abroad than it makes. Its own purchases at home are then what imports leave.
        return sells[i]! > out ? sells[i]! - out : sells[i]! * buys[i]! / (buys[i]! + into || 1);
      }));
      for (let k = 0, gap = Infinity; k < 2000 && gap > 1e-13; k++) {
        const made = each((_, i) => suppliers!.reduce((s, row, j) => s + row[i]! * (k ? buys[j]! : 1), 0));
        gap = 0;
        suppliers = suppliers.map((row) => {
          const next = row.map((x, i) => made[i]! > 0 ? x * sells[i]! / made[i]! : 0), all = total(next);
          return next.map((x, i) => { const y = all > 0 ? x / all : 0; if (k) gap = Math.max(gap, Math.abs(y - row[i]!)); return y; });
        });
      }
    }
    if (soldNow && !dt) {
      // The accounts show only what pay cannot have covered. Where that is less than savers spend out of wealth in
      // the middle country, people and savers there are taken to spend as they do in it, all of pay and that share, each less in the same proportion.
      const shares = [...wealthSpending].sort((x, y) => x - y), middle = shares[Math.floor(shares.length / 2)]!;
      ev.accounts.forEach((x, i) => {
        if (at(wealthSpending, i) >= middle) return;
        const spent = at(wageSpending, i) * x.takeHome + at(wealthSpending, i) * x.wealth;
        const share = spent / (x.takeHome + middle * x.wealth);
        wealthSpending[i] = middle * share;
        wageSpending[i] = share;
        x.ownersBase = at(wealthSpending, i) * x.wealth;
      });
    }
    if (soldNow && paidNow) {
      // The year's accounts record what was sold, not what was expected.
      soldNow.forEach((w, i) => {
        const pay = at(paidNow, i), c = inputs[i]!;
        output[i] = w.q;
        aiWorkers[i] = w.office.byMachine;
        aiCost[i] = w.aiBill;
        aiIncome[i] = pay.aiIncome;
        physical[i] = w.hands.mix;
        made[i] = {
          thinking: w.office.mix, output: w.q,
          work: { total: w.q / (at(grossOutput0, i) * at(productivity, i)), thinkingShare: at(payrollWeight, i) },
        };
        displacement[i] = c.cognitiveShare * w.office.mix.machineShare + (1 - c.cognitiveShare) * w.hands.mix.machineShare;
        wages[i] = pay.wages;
        payThinking[i] = pay.payOffice;
        payPhysical[i] = pay.payHands;
        employeeGross[i] = pay.gross;
        directTax[i] = pay.tax;
        retained[i] = 1 - at(currentLeases, i).paid / (w.q - w.aiBill);
      });
    }
    // Demand for general output is what was sold plus the private orders
    // for it that could not be filled. Public purchases were all filled.
    const demanded = each((_, i) => soldNow ? Math.max(at(soldNow, i).q, ev.ordered[i] ?? 0) : 0);
    const publicGeneral = total(each((_, i) => ev.accounts[i] ? (at(ev.consumption, i) - at(ev.accounts, i).privateSpending) * at(ev.shares, i).general : 0));
    const demandFactor = soldNow ? 1 + (1 / ev.ration - 1) * (1 - publicGeneral / total(soldNow.map((w) => w.q))) : 1;
    const closedMetals = depot.close(ev.mix.release);
    storedMetals = closedMetals;
    componentPrices = ev.mix.relative;
    const lastEquipmentPrices = ev.mix.hardware.map((x) => x * price.mineral);
    const machineryPrice = total(ev.orders) > 0 ? value(ev.orders, lastEquipmentPrices) / total(ev.orders) : price.mineral;
    const paidPremium = premiumsAt(lastEquipmentPrices);
    const retiredMix = inventoryRecipe(ev.mix);
    const useMass = byAsset(ev.mix.equipmentMass);
    const robotPrice = robotCost * quote + P.robotMetal * paidPremium.robots;

    const foodSales = total(ev.foodSupply);
    const farmOnlyPrice = total(syntheticFood) === 0 ? price.food : clearFood(ev.foodBids, ev.consumption,
      ev.travelShares, ev.shares.map((x) => x.shelter), total(foodCapacity), P.supplyElasticity.food, 0, price.food);

    if (!shelterBase) shelterBase = each((_, i) => (ev.income[i] as IncomeBySource).shelter);
    if (!primaryPerPerson) primaryPerPerson = each((_, i) =>
      Math.max(0, at(ev.publicSpending, i) - at(limits, i).interest) / at(pop, i));

    // Separate the factory-gate transactions from the general good.
    // Count only fabrication here. Minerals are already in the metals
    // account, installation and the local import wedge remain domestic.
    const { robotFabrication, chipFabrication, robotSales, chipSales, robotTrade, chipTrade } = factoryOrders(funded, pk ? capacity : output);
    // Each invoice is final before the order enters the construction queue.
    const paid = each((_, i) => {
      const q = scaleOrder(at(plans, i), at(funded, i));
      if (!(at(funded, i) >= 0 && at(funded, i) <= 1 + 1e-8)) throw new Error(`Invalid project funding for ${inputs[i]!.iso3} in ${year}`);
      q.structures = at(ev.financed, i) * at(structuresPlan, i);
      return q;
    });
    // Each winning fraction pays for the same equipment and connection
    // as originally bid. Higher-grade blocks yield more tonnes per dollar.
    const signedMines = paid.map((q, i) => {
      const tender = at(mining, i);
      const project = tender.settle(q.mines);
      const twh = q.mines * tender.orderKwh / 1e9;
      grade[i] = project.grade;
      q.mines = project.capacity;
      return { twh, mix: project.mix };
    });
    const purchases = lineOrders(award.links, paid, factors, P);
    const windOrders = each((c, i) => fundedWind(c.windSites, at(award.turbines, i), at(paid, i)));
    const signedSites = siteMarket(inputs, grid, openings, P, activity, { solar: paid, lines, links: purchases, turbines: windOrders });
    signLines(signedSites, purchases);
    const storageBuilt = total(paid.map((q) => q.storage));
    const finalCells = clearLithium(feedstock, storageBuilt, ev.spotPack, P);
    const ledger = each((_, i) => {
      const q = at(paid, i);
      const robotPower = (x: number) => at(throughput, i).extra(q.robots * x);
      const demand = {
        robots: robotPower(1), compute: q.compute * P.computeTwhPerGw, food: q.food * P.foodKwhPerDollar / 1e9,
        mines: at(signedMines, i).twh, lithium: q.lithium * at(lithium, i).twh,
      };
      const connection = { demand, reserved: at(priority, i), surplus: at(availableGrid, i) - at(coreLoad, i),
        gas: upstream.expected.gas, coal: upstream.expected.coal, robotPower };
      return commitProjects(at(projects, i), q, at(factors, i), at(purchases, i), connection, storageRequired, P,
        (gwh, delay) => at(lithiumQueue, i).schedule('storage', gwh * P.lithium.tonnesPerGwh * finalCells.lithiumShare, delay),
        (capacity, delay) => at(mines, i).schedule(capacity, delay, at(signedMines, i).mix));
    });
    const deliveries = ledger.map((x) => x.completed);
    const mineLots = each((_, i) => at(mines, i).close(at(mining, i).proposed,
      at(activeMix, i).map(share => share * at(secondary, i)), P.processing.wear));
    const lithiumYears = each((c, i) => {
      const field = at(lithiumStocks, i), lot = at(lithiumLots, i);
      const sold = allocateLithium(lot, feedstock, finalCells, at(paid, i).storage, P);
      const start = at(mineStarts, i).commission.lithium * (c.lithium?.cost ?? 0);
      const addition = developLithium(c.lithium, field, lot.extracted, at(deliveries, i).lithium + start, P);
      const delivered = at(lithiumQueue, i).advance().storage;
      return { ...field, ...sold, ...addition, delivered, extracted: lot.extracted,
        recycled: lot.recycled, miningTwh: lot.miningTwh };
    });
    const connected = network.advance(purchases, wearFactor, valuePerTwh);

    // ── Books for the year ────────────────────────────────────────────────
    const yearRows: Omit<CountryYear, 'stock' | 'issuer' | 'heat'>[] = [];
    for (let i = 0; i < n; i++) {
      const c = inputs[i] as CountryInput;
      const inc = ev.income[i] as IncomeBySource;
      const sh = ev.shares[i] as Shares;
      const cons = at(ev.consumption, i);
      const gni = at(ev.gni, i);
      const paidShare = at(funded, i);
      const plan = at(planCost, i);
      const use = at(energyUse, i);

      // Spending on hardware splits into general output and metal bought at the mineral price
      const hardwareMetal = paidShare * at(hardwareMinerals, i);
      const investmentTotal = at(ev.investment, i);
      const li = at(ev.li, i);
      const investmentGeneral = investmentTotal - price.mineral * at(ev.buyerCost, i) * hardwareMetal - li.grid * ev.cells.price;
      const foodDemand = at(ev.foodDemand, i);
      const mineralDemand = at(ev.mineralDemand, i);
      const generalConsumption = cons * (1 - sh.food - sh.experience) - inc.shelter;
      // An AI worker costs `importCost` units of local output but only one reaches the seller.
      const aiWedge = aiPrice * (at(importCost, i) - 1) * at(aiWorkers, i);
      const generalUses = generalConsumption + investmentGeneral + aiWedge;
      const hardwareSales = at(robotSales, i) + at(chipSales, i) + inc.makers;
      const hardwarePurchases = robotTrade * at(robotFabrication, i) + chipTrade * at(chipFabrication, i) +
        paidShare * (at(workshopRentsPerOrder, i) + at(chipRentsPerOrder, i));
      const hardware = hardwareSales - hardwarePurchases;
      const netExports: Record<Good, number> = {
        general: at(output, i) + inc.makers - generalUses - hardware,
        hardware,
        power: at(royalties, i),
        food: price.food * (at(ev.foodSupply, i) - foodDemand),
        fuel: at(fuelReceipts, i) - at(fuelCosts, i),
        mineral: price.mineral * (at(ev.mineralSupply, i) - mineralDemand) + li.sales - li.purchases,
        experience: price.experience * (at(ev.experienceSupply, i) - at(ev.experienceDemand, i)),
        ai: inc.ai - aiPrice * at(aiWorkers, i),
      };
      // In a closed market, the final solver tolerance is not a
      // tradable financial asset. Keep the two sides identical.
      const settledSaving = P.externalScale || pk ? at(ev.savings, i) : investmentTotal;
      const currentAccount = settledSaving - investmentTotal;
      const machineSpend = investmentTotal - at(paid, i).structures;
      // Charge each buyer for the actual metal embodied in that product.
      // Sharing that bill by nominal cost wrongly puts most of a solar
      // farm's metal scarcity premium on expensive neighboring computers.
      const robotSpend = paidShare * plan.robots + at(paid, i).robots * P.robotMetal * paidPremium.robots;
      const computing = paidShare * plan.compute + at(paid, i).compute * 1e6 * P.computeMetalPerKw * paidPremium.compute;
      const processing = paidShare * plan.processing + processingMetal(at(paid, i), i) * paidPremium.mines;

      // UBI paid from a deficit is owed like any other outlay, and is not a share of a surplus.
      const fiscal = settleBudget(at(debt, i), at(limits, i).interest, at(ev.publicSpending, i) + at(ev.extraUbi, i), total(Object.values(at(ev.revenue, i))),
        at(ev.borrowed, i), at(ev.ubiPool, i) - at(ev.transfers, i) - at(ev.extraUbi, i) - at(ev.levies, i));
      const shelterPrice = at(ev.shelterPrices, i);
      priceIndex[i] = at(currentIndex, i);
      const deflator = at(pop, i) * at(priceIndex, i);
      const realConsumption = cons / deflator;

      // Energy: clean sources are used first, in proportion; fossil covers the rest
      const cleanUsed = Math.min(use.total, at(cleanCapacity, i));
      const cleanShare = at(cleanCapacity, i) > 0 ? cleanUsed / at(cleanCapacity, i) : 0;
      const landPerTwh = solarLandPerTwh(c.solarCapacityFactor, c.solarOverbuild, c.solarDensity);
      const addition = at(deliveries, i);
      const plantBill = processingCapital(at(paid, i), at(grade, i), P);
      const upgradeSpending = plantBill ? processing * (at(paid, i).retrofit / plantBill) : 0;
      const upgrade = at(retrofit, i);
      const energy: EnergyAccount = {
        retrofit: {
          stock: at(retrofits, i), referenceTwh: upgrade.curve.referenceTwh, intensity: upgrade.intensity,
          avoidedTwh: use.demand.production * (1 / upgrade.intensity - 1), investment: upgradeSpending,
          expectedPerMwh: upgrade.price * 1000,
        },
        demand: use.demand,
        regime: use.regime,
        season: use.season,
        unservedTwh: use.unserved,
        essentialTwh: at(loadAtFull, i).firm,
        powered: use.powered,
        essentialShortfallTwh: use.shortfall,
        travelSavedTwh: at(homeEnergy, i).saved,
        travelPausedTwh: at(homeEnergy0, i) * efficiency * P.workEnergyShare * at(jobs, i).inactive / c.laborForce,
        industrialUtilisation: use.industry,
        storageCoverage: at(storageCoverage, i),
        turbines: { ...at(windFleet, i), starts: at(windOrders, i) },
        geothermalRemaining: at(heat, i).reduce((s, f) => s + f.remaining, 0),
        fusionStarted: at(paid, i).fusion,
        fusionUnderConstruction: at(pending, i).fusion,
        storageGwh: at(storage, i),
        storageBuiltGwh: at(paid, i).storage,
        inherited: at(inherited, i),
        additions: {
          existingClean: at(inherited, i).clean, solar: addition.solar, wind: addition.wind + addition.offshore, remote: at(connected.domestic, i), imported: at(connected.imported, i),
          fusion: addition.fusion, geothermal: addition.geothermal, fossil: addition.thermal + addition.coalPlant + at(inherited, i).thermal + at(inherited, i).coalPlant,
        },
        supply: {
          existingClean: at(existingClean, i) * cleanShare, solar: at(solar, i) * at(storageCoverage, i) * cleanShare + use.season.direct,
          wind: at(wind, i) * at(storageCoverage, i) * cleanShare + use.season.windDay + use.season.windNight, fusion: at(fusion, i) * cleanShare, geothermal: at(geothermal, i) * cleanShare,
          remote: at(domestic, i) * at(storageCoverage, i) * cleanShare + use.season.remote,
          imported: at(imported, i) * at(storageCoverage, i) * cleanShare + use.season.imported, fossil: at(fossilUse, i),
        },
        capacity: { existingClean: at(existingClean, i), solar: at(solar, i), wind: at(wind, i), fusion: at(fusion, i), geothermal: at(geothermal, i), remote: at(domestic, i), imported: at(imported, i), fossil: at(fossilCapacity, i) },
        hostedTwh: at(abroad, i), remoteSourceTwh: at(remoteSource, i), links: at(links, i),
        lineOrders: scaledRating(at(lines, i).rating ?? emptyRating(), at(paid, i).transmitted),
        lineStarts: at(purchases, i).map(({ route, delivered, years, rent }) => ({ from: inputs[route.host]!.iso3, remote: route.remote, delivered, years, rent: rent ?? 0 })),
        sites: { ...at(currentLeases, i), signed: at(signedSites, i).order },
        energyRoyalties: at(royalties, i),
        machineUtilisation: at(utilisation, i),
        solarLandKm2: (Math.max(0, at(solar, i) - at(activeSites, i).roofs) + at(hosted, i) + at(remoteSource, i)) * landPerTwh,
        newSupplyCostPerMwh: at(market, i).yearly * 1000,
        gridOrders: at(forecast, i).grid,
        newSupplyYears: at(market, i).years ?? 1,
        newSupplyCarryPerMwh: (at(market, i).carry ?? 0) * 1000,
        projectReturn: at(lending, i),
        scarcityPerMwh: at(market, i).scarcity * 1000,
        newSupplyCapitalPerKwh: at(market, i).purchase,
      };

      const uses = {
        consumption: cons,
        structures: at(paid, i).structures,
        // Hardware spending includes what its metal costs at this year's mineral price.
        robots: robotSpend, compute: computing, processing,
        energy: Math.max(0, machineSpend - robotSpend - computing - processing),
        netExports: Object.values(netExports).reduce((s, x) => s + x, 0),
      };
      const book = at(books, i);
      const wear = at(retirements, i).wear;
      const business = operatingAccount(book, wear, uses, inc, at(ev.revenue, i), at(ev.rents, i), at(ev.processingSales, i), c);
      if (pk) {
        const k = at(ev.accounts, i), terms = at(shareTerms, i);
        business.returned = k.returned;
        business.scrapped = (1 - k.able) * (1 - at(soldNow!, i).q / at(capacity, i)) * (book.operating.structures - wear.structures);
        business.worth = !dt ? at(shareWorth, i) : shareValue(k.profit * profitAhead(i), Math.max(1, at(deposits, i) + k.unspent), at(loanRate, i) - terms.rate, terms.wanted, terms.ratio);
      }
      let flows: Pick<CountryYear, 'capacity' | 'utilisation' | 'jobless' | 'bankLoans' | 'deposits' | 'outputPerKwh' | 'pk'> = {};
      if (soldNow && paidNow && expectedWork) {
        // Profit kept in the firm pays first; the bank lends the rest.
        const w = at(soldNow, i), pay = at(paidNow, i), account = at(ev.accounts, i), planned = at(expectedWork, i);
        const repaid = account.repaid;
        flows = {
          capacity: at(capacity, i), utilisation: w.q / at(capacity, i),
          jobless: at(employed, i) - pay.hired.office - pay.hired.physical,
          bankLoans: at(bankLoans, i), deposits: at(deposits, i), outputPerKwh: w.q / (use.total * 1e9),
          pk: {
            householdDebt: at(householdDebt, i), householdNew: account.householdNew, householdRepaid: account.householdRepaid, householdLost: account.householdLost, householdInterest: account.householdInterest,
            bankFunds: at(bankFunds, i), bankKept: account.kept, safety: at(safety, i), expectedCash: account.expected, able: account.able, closed: account.able < 1 ? (1 - account.able) * (1 - w.q / at(capacity, i)) : 0, worth: at(shareWorth, i),
            foreignRoom: at(foreignRoom, i), written: 0, claimsWritten: 0, forgiven: 0, forgivenState: 0, forgivenFirms: 0,
            filled: at(ev.rations, i), capacityFilled: ev.ration, priceChange: at(priceChange, i), priceLevel: at(priceLevel, i), payGain: at(payGain, i),
            lent: dt ? at(willLend, i) - at(moneyOut, i) : Infinity, bondIncome: account.bondIncome, loanInterest: account.loanInterest, wantedInvestment: at(ev.cost, i) * at(ev.bankShare, i), refused: at(ev.cost, i) * (1 - at(ev.bankShare, i)),
            unbought: account.unbought, lost: account.lost, rate: at(loanRate, i), moneyPay: at(moneyPay, i), realPay: at(goodsPay, i), wealth: account.wealth, wealthSpending: at(wealthSpending, i), satisfied: account.satisfied, demand: at(demanded, i) * demandFactor, ordered: ev.ordered[i] ?? w.q, imports: dt ? 1 - buying![i]![i]! : 1 - suppliers![i]![i]!, exchange: at(exchange, i), expectedGrowth: at(salesGrowth, i),
            need: { office: at(needOffice, i), physical: at(needPhysical, i) },
            available: { office: at(thinkers, i), physical: at(makers, i) },
            byPeople: { office: w.office.byPeople, physical: w.hands.byPeople },
            byMachine: { office: w.office.byMachine, physical: w.hands.byMachine },
            hired: pay.hired,
            payPerTask: { office: pay.payOffice / at(tasksPerOffice, i), physical: pay.payHands / at(tasksPerHand, i) },
            top: pay.top, beside: pay.beside, floor: { office: Math.max(at(floor, i).ubi, at(floor, i).office), physical: Math.max(at(floor, i).ubi, at(floor, i).physical) }, least: { office: at(floor, i).office, physical: at(floor, i).physical }, afforded: pay.afforded, share: { office: at(wageShare.office, i), physical: at(wageShare.physical, i) },
            aiBill: w.aiBill, profit: inc.structures,
            power: { needed: at(growthNeed, i), sited: at(forGrowth, i) }, short: { office: 0, physical: 0 },
            expectedOutput: planned.q, expectedNet: planned.q - planned.aiBill,
            ownCurrency: at(issuer, i), extraUbi: at(ev.extraUbi, i), levy: at(ev.levies, i), guarantee: account.guarantee, leviable: account.leviable, left: at(leaving, i), moneyOut: at(moneyOut, i), plantOut: at(homePlan, i) - at(structuresPlan, i), atWork: at(atWork, i),
            wageSpending: at(wageSpending, i), ownersBase: account.ownersBase, ownersIncome: account.ownersIncome,
            desiredSpending: account.desired, privateSpending: account.privateSpending, unspent: account.unspent,
            retained: account.retained, newLoans: Math.max(0, investmentTotal + repaid - account.retained), repaid, returned: account.returned,
            stateCash: at(stateCash, i), drawn: Math.min(at(stateCash, i), at(ev.borrowed, i)), abroad: abroadNow(i),
          },
        };
      }
      const drillingSpend = perFuel((k) => plantBill ? processing * (at(paid, i)[k] / plantBill) : 0);
      books[i] = rollBook(book, wear, uses, at(ledger, i), c, pack.assembly * quote * at(localCost, i) + ev.cells.chemical + P.storage.metalPerKwh * (paidPremium.storage + quote * assemblyCharge), at(inherited, i).book, drillingSpend, upgradeSpending, at(mineStarts, i).commission.book);
      const salary = realPay(at(employeeGross, i), at(priceIndex, i));
      const career = careerPaths(countries[c.iso3]!, { year, salary, jobs: at(jobs, i), thinkerShare: at(thinkerShare, i) });
      yearRows.push({
        year,
        pop: at(pop, i),
        laborForce: at(laborForce, i), jobs: at(jobs, i),
        olderShare: at(population, i).olderShare,
        hoursShare: at(hoursShare, i),
        additionalSurvivors: at(population, i).additionalSurvivors,
        cognitiveAdoption: at(thinkingTasks, i),
        physicalAdoption: at(physicalTasks, i),
        officeTaskShare: at(made, i).work.thinkingShare,
        officeAutomated: at(made, i).thinking.machineShare,
        physicalAutomated: at(physical, i).machineShare,
        cognitiveRegime: (made[i] as (typeof made)[number]).thinking.regime,
        physicalRegime: at(physical, i).regime,
        displacement: at(displacement, i),
        robots: at(robots, i),
        robotOrders: {
          desired: at(robotWant, i), affordable: at(affordableRobots, i), powered: at(proposals, i).robots,
          bid: at(bids, i).robots, contracted: at(plans, i).robots,
          machine: machineBid({ ...emptyProjects(), robots: 1 }, i), generation: at(generation, i),
          demandTwh: at(throughput, i).extra(at(affordableRobots, i)), spareTwh: at(availableGrid, i) - at(coreLoad, i),
        },
        aiWorkers: at(aiWorkers, i),
        computeGw: at(compute, i),
        capitalStock: at(structures, i),
        constructionInProgress: at(pending, i).structures,
        projects: at(ledger, i),
        productivity: at(productivity, i),
        wage: at(wages, i) / (paidNow ? at(paidNow, i).hired.office + at(paidNow, i).hired.physical : at(employed, i)),
        thinkerShare: at(thinkerShare, i),
        payThinking: at(payThinking, i) * at(jobs, i).officeSchedule,
        payPhysical: at(payPhysical, i) * at(jobs, i).physicalSchedule,
        ordinaryTax: at(payBasis, i).ordinary,
        salary, career, payBands: countryBands(c.pay.profile, salary, at(directTax, i)),
        payroll: { ...at(directTax, i), net: realPay(at(directTax, i).net, at(priceIndex, i)) },
        gdp: gni - inc.foreign,
        gni,
        consumption: cons,
        foodProject: at(foodOffers, i),
        food: foodAccount(at(foodBase, i), at(ev.foodBids, i), price.food, at(priceIndex, i), foodDemand, at(ev.foodSupply, i)),
        savings: settledSaving, windfall: at(ev.windfall, i),
        investment: investmentTotal,
        income: inc,
        grossGeneralOutput: at(output, i),
        district: at(districts, i),
        afterLeases: at(retained, i),
        uses,
        business,
        netExports, hardwareSales, hardwarePurchases,
        foreignIncome: inc.foreign, crossBorder: at(ev.foreign.accounts, i),
        transfers: at(ev.transfers, i),
        currentAccount,
        financing: { ...at(foreignBids, i), budget: pk ? investmentTotal : at(credit, i), position: at(claims, i), revaluation: 0,
          scarcity: ev.scarcity, requested: at(ev.cost, i), sought: at(ev.sought, i) },
        netForeignAssets: at(assets, i),
        energy,
        lithium: at(lithiumYears, i), fuels: at(fuelRun.country, i), emissionsMt: at(emissions, i),
        materials: {
          mineRequests: at(mining, i).order, mineLots: at(mineLots, i),
          conventional: at(mineralCapacity, i) / metalUnit, conventionalCapacity: at(conventional, i).capacity,
          conventionalTwh: at(conventional, i).twh * use.powered.primary, conventionalExtracted: total(at(oldExtraction, i)),
          scheduledTonnes: at(conventional, i).volumes.map((q, j) => q / usdPerTonne[j]!),
          legacyTonnes: at(conventional, i).volumes.map((q, j) => q * use.powered.primary / usdPerTonne[j]!),
          capacityTonnes: at(conventional, i).nameplate.map((q, j) => q / usdPerTonne[j]!),
          inherited: at(mineStarts, i).commission,
          warehouseOpen: total(at(depot.opening.supply, i)), warehouseClose: total(at(closedMetals.supply, i)),
          inUse: at(scrap, i).inUse, awaitingRecovery: at(scrap, i).waiting, scrapAvailable: at(scrap, i).available,
          equipmentRetired: at(scrap, i).retired,
          installedMetal: at(scrap, i).installed, metalInProgress: at(scrap, i).pending,
          minePrice: price.mineral * value(at(legacyMix, i), componentPrices),
          expansionPrice: price.mineral * value(at(activeMix, i), componentPrices),
          ordinaryUse: at(ev.ordinaryMineral, i) * ev.mix.ordinaryMass / metalUnit,
          equipmentUse: paidShare * invoice(at(bills, i), useMass, design.intensity),
          recyclingTwh: at(recyclingPower, i) * use.powered.recycling,
          recovered: at(recovered, i), secondary: at(secondary, i), syntheticFood: at(syntheticFood, i),
          mineCapacity: total(at(mineLots, i).active), foodCapacity: at(foodPlants, i), foodScheduled: at(syntheticWanted, i), mineAdditions: addition.mines, foodAdditions: addition.food,
          grade: at(grade, i), cumulativeExtraction: total(at(mineLots, i).extracted),
        },
        priceIndex: at(priceIndex, i),
        shelterPrice,
        realConsumptionPerPerson: realConsumption,
        revenue: ev.revenue[i] as RevenueBySource,
        publicSpending: at(ev.publicSpending, i),
        budget: fiscal.account,
        serviceShortfall: fiscal.shortfall,
        depreciationAllowance: pk ? at(retirements, i).wear.compute : at(depreciationAllowance, i),
        ubiProgram: pooledBloc[i] ? (blocPrograms.get(pooledBloc[i] as string) as UbiProgram) : (programs[i] as UbiProgram),
        ubiPool: at(ev.ubiPool, i),
        ubiPerPerson: at(ev.ubiPool, i) / deflator,
        ubiPotentialPerPerson: at(ev.ubiPotential, i) / deflator,
        ...flows,
      });
      realPc[i] = realConsumption;
      prevShelterPrice[i] = shelterPrice;

    }

    const temperatures = heatAccounts(inputs, yearRows, climate, previousHeat, carbonWarming, P);
    const localBooks = yearRows.map((row) => row.business);
    if (ownership.phase === 'inception') ownership = { phase: 'trading', investors: investorBase(openingReturns, localBooks) };
    const issuers = ownership.investors.issuers(localBooks);
    const marketRows = yearRows.map((row, i) => ({ ...row, issuer: issuers[i]!, heat: temperatures.country[i]! }));
    const { index, closed } = closeMarket(dt === 0 ? { phase: 'inception' } : {
      phase: 'trading', histories, prior: world[dt - 1]!.stock,
      priorDeflator: histories[dollar]?.[dt - 1]?.priceIndex ?? 1,
    }, marketRows, weights, yearRows[dollar]?.priceIndex ?? 1, valuations, pk);
    // Each country's broad-market price tracks the value of its new
    // external equity claims. Translate real USD back into the general
    // good before pooling gains. Starting claims remain in the calibrated
    // ownership matrix, separate from the newly financed positions.
    const dollarPrice = closed[dollar]?.priceIndex ?? 1;
    const usdChange = dollarPrice / (histories[dollar]?.at(-1)?.priceIndex ?? 1);
    const settled = closeClaims(claims, closed.map((r) => r.currentAccount), closed.map((r, i) => {
      const first = histories[i]![0] ?? r;
      const residual = Math.max(0, first.business.earnings + first.foreignIncome);
      const prior = histories[i]!.at(-1)?.stock.price ?? r.stock.price;
      return {
        stock: at(equityFinancing, i), rate: at(lending, i),
        relative: prior > 0 ? r.stock.price / prior * usdChange : 0,
        value: residual * at(baseValuations, i).pe * r.stock.capitalization * dollarPrice,
      };
    }));
    claims = settled.updated;
    for (const [i, row] of closed.entries()) {
      row.financing.revaluation = settled.revaluation[i]!;
      histories[i]!.push(row);
    }
    const worldGdp = total(yearRows.map((r) => r.gdp));
    const robotsBuilt = total(paid.map((q) => q.robots));
    const computeBuilt = total(paid.map((q) => q.compute));
    const energyBuilt = total(paid.map(gridOutput));
    const normalSaving = total(ev.normalSaving);
    const batteryYear = summarizeBatteries(lithiumYears, finalCells, P);
    lithiumStocks = lithiumYears.map((x) => deliverBatteries(x, initialLi.cellShare, P));
    lastLines = lines.map((x, i) => at(paid, i).transmitted > 0 ? x : at(lastLines, i));
    const buildEnergy = each((c, i) => equipmentEnergy(c, P, at(paid, i), at(grade, i), design, at(lines, i)));
    const buildTwh = total(buildEnergy.map((e) => e.total));
    const robotEnergyShare = buildTwh > 0 ? total(buildEnergy.map((e) => e.robots)) / buildTwh : 0;
    // Cancellations reduce each site's contracted fabrication load in
    // proportion. Paid invoices use the same sites as the winning bids.
    factoryDeliveries = makerShares.map((share) => ({
      robots: share * buildTwh * robotEnergyShare, infrastructure: share * buildTwh * (1 - robotEnergyShare),
    }));
    const research = researchGain(P, total(aiWorkers), total(thinkers));
    const orders = {
      desired: total(robotWant), affordable: total(affordableRobots), powered: total(proposals.map(q => q.robots)),
      bid: total(bids.map(q => q.robots)), contracted: total(plans.map(q => q.robots)), ordered: robotsBuilt,
      delivered: total(deliveries.map(q => q.robots)),
    };
    const gaps = robotGaps(orders, robotsBuilt);
    const desired = total(desiredGrid);
    const sited = total(proposals.map(gridOutput));
    const gridBid = total(bids.map(gridOutput));
    const gridOffered = total(plans.map(gridOutput));
    const gridDelivery = total(deliveries.map(gridOutput));
    const equipmentLimit = auction.constraint === 'fabrication_power' || auction.constraint === 'no_power' ? 'fabrication_power' : 'workshops';
    const robotConstraint = mainConstraint<RobotConstraint>(frontier <= 0 ? 'capability' :
      orders.desired <= 0 ? 'unprofitable' : 'demand', [
        ['power', gaps.power], ['finance', gaps.capital + gaps.bids + gaps.settlement],
        [equipmentLimit, gaps.manufacturing], ['construction', robotsBuilt - orders.delivered],
      ]);
    const gridConstraint = mainConstraint<GridConstraint>('adequate', [
      ['land_and_fuel', desired - sited], ['finance', sited - gridBid + gridOffered - energyBuilt],
      [equipmentLimit, gridBid - gridOffered], ['construction', energyBuilt - gridDelivery],
    ]);
    const volume = total(secondary);
    const mineDemand = total(mining.map((x) => x.order));
    const poweredMines = tenderCapacity(proposals);
    const mineBid = tenderCapacity(bids);
    const mineOffered = tenderCapacity(plans);
    const mineOrders = total(paid.map((q) => q.mines));
    const mineDelivered = total(deliveries.map((q) => q.mines));
    const primary = total(mineralCapacity) / metalUnit;
    const oreCost = total(each((c, i) => c.mineralPotential * at(grade, i))) * P.mineralBackstop;
    const mineConstraint = mainConstraint<BuildReport['metals']['constraint']>(
      price.mineral >= oreCost ? 'ore_grade' : total(recovered) > primary + volume ? 'recycling' : 'conventional',
      [['power', total(miningWanted) - volume + affordableMines - poweredMines],
       ['finance', mineDemand - affordableMines + poweredMines - mineBid + mineOffered - mineOrders],
       [equipmentLimit, mineBid - mineOffered], ['construction', mineOrders - mineDelivered]]);
    const build: BuildReport = {
      frontier, auction, buildTwh, rents: total(ev.income.map((x) => x.makers)),
      robots: { constraint: robotConstraint, ...orders },
      grid: { constraint: gridConstraint, desired, sited, bid: gridBid, ordered: energyBuilt, delivered: gridDelivery },
      metals: { constraint: mineConstraint, primary, lowGrade: volume, recycled: total(recovered), orders: mineOrders,
        desired: mineDemand, affordable: affordableMines, powered: poweredMines, bid: mineBid,
        contracted: mineOffered, commissioned: mineDelivered, oreCost,
        operatingPrice: mining[0]!.operatingPrice, powerBidPrice, forwardPrice: mining[0]!.clearing },
    };

    world.push({
      year, borrowing, stock: index, payBands: globalBands(inputs, yearRows),
      prices: { ...price }, farmOnlyPrice, equipmentMetalPrice: machineryPrice,
      metals: metalSalesByType(offers, ev.mix, price.mineral, total(ev.ordinaryMineral) / metalUnit,
        ev.orders.map((x) => x / metalUnit), { opening: depot.opening.available, closing: closedMetals.available }),
      backstopShare: {
        food: foodSales > 0 ? total(syntheticFood) / foodSales : 0, fuel: 0,
        mineral: metalSales > 0 ? metalUnit * total(secondary) / metalSales : 0,
      },
      recyclingShare: metalSales > 0 ? metalUnit * total(recovered) / metalSales : 0,
      fuels: fuelRun.market, extractionLimitTwh: fuelRun.available,
      remainingFuelTwh: fuelTotal(perFuel((k) => fuelRun.market[k].reserves + fuelRun.market[k].resources)),
      emissionsGt, cumulativeEmissionsGt: cumulativeEmissions, warmingSinceStart: warming, heat: temperatures.global,
      gdp: worldGdp,
      pop: total(pop),
      design, robotCost,
      robotPrice,
      robotsBuilt,
      build,
      robotWork,
      aiPrice,
      computeKwPerWorker: kwPerAiWorker,
      computeBuiltGw: computeBuilt,
      chipPricePerGw: chipCostAtOne * quote + P.computeMetalPerKw * 1e6 * paidPremium.compute,
      energyBuiltTwh: energyBuilt,
      solarCostPerWatt: panelCost,
      storageCostPerKwh: storageCost,
      storageBuiltGwh: storageBuilt,
      batteries: batteryYear,
      researchGain: research,
      processIntensity: efficiency,
      savingsPlaced: normalSaving > 0 ? total(ev.investment) / normalSaving : 1,
      energyPerDollar: (total(energyUse.map((e) => e.total)) * 1e9) / worldGdp,
      solver: { status: converged ? 'converged' : 'not_converged', iterations, residual },
      ...(soldNow ? {
        utilisation: total(soldNow.map((w) => w.q)) / total(capacity),
        excessDemand: (1 - ev.ration) * (total(ev.accounts.map((x) => x.desired)) + total(ev.cost.map((x, i) => x * at(ev.bankShare, i)))),
      } : {}),
    });

    // ── Advance state to next year ────────────────────────────────────────
    // The frontier: output per worker where the best-equipped twentieth of the world's workers are.
    // Catch-up can close a know-how gap. It cannot confer ownership of
    // another country's robots, power plants, buildings or minerals.
    const perWorker = each((c, i) => at(grossOutput0, i) * at(productivity, i) / at(startingEmployment, i));
    const ranked = perWorker.map((q, i) => ({ q, workers: at(employed, i) })).sort((x, y) => y.q - x.q);
    let counted = 0;
    let productivityFrontier = (ranked[0] as (typeof ranked)[number]).q;
    for (const r of ranked) {
      productivityFrontier = r.q;
      counted += r.workers;
      if (counted >= 0.05 * total(employed)) break;
    }
    for (let i = 0; i < n; i++) {
      const c = inputs[i] as CountryInput;
      const built = at(deliveries, i);
      const row = at(yearRows, i);
      const inc = ev.income[i] as IncomeBySource;

      renewals[i]! += renewalYears(built.structures, at(structures, i), at(annualWear, i));
      structures[i] = (1 - at(annualWear, i)) * at(structures, i) + built.structures;
      robots[i] = (1 - P.depreciation.robots) * at(robots, i) + built.robots;
      compute[i] = (1 - P.depreciation.compute) * at(compute, i) + built.compute;
      foodPlants[i] = (1 - P.processing.wear) * at(foodPlants, i) + built.food;
      retrofits[i] = (1 - P.processing.wear) * at(retrofits, i) + built.retrofit;
      inventory[i] = closeInventory(at(inventory, i), at(scrap, i), at(recovery, i),
        at(ev.ordinaryMineral, i) / metalUnit, at(ledger, i),
        componentMetal(c, P, at(paid, i), at(grade, i), at(lines, i)), design, retiredMix, P);
      const accumulated = at(oldExtraction, i), extracted = at(conventional, i).volumes;
      for (let j = 0; j < accumulated.length; j++) {
        accumulated[j] = accumulated[j]! + extracted[j]! * at(energyUse, i).powered.primary;
      }
      constructionSpeed[i] = P.construction.timeScale / at(factors, i);
      existingClean[i] = wearFactor * at(existingClean, i) + at(inherited, i).clean;
      storage[i] = (1 - P.storage.wear) * at(storage, i) + built.storage;
      solar[i] = wearFactor * at(solar, i) + built.solar;
      at(localLeases, i).advance(at(signedSites, i).order, at(factors, i), P, at(valuePerTwh, i));
      at(turbines, i).advance(at(windOrders, i), at(factors, i), P);
      wind[i] = wearFactor * at(wind, i) + built.wind + built.offshore;
      fusion[i] = wearFactor * at(fusion, i) + built.fusion;
      geothermal[i] = survivingHeat * at(geothermal, i) + built.geothermal;
      reserveFields(at(award.fields, i), at(paid, i).geothermal);
      drilledGw += built.geothermal / (8.76 * P.geothermal.capacityFactor);
      fossilCapacity[i] = wearFactor * at(fossilCapacity, i) + row.energy.additions.fossil;
      cumulativeSolarGw += built.solar * solarGwPerTwh(c.solarCapacityFactor, c.solarOverbuild);
      assets[i] = at(assets, i) + row.currentAccount;
      debt[i] = row.budget.debt + row.budget.borrowed - row.budget.repaid;
      // With AI doing the thinking, know-how stops being what holds a country back; how well it is run still does.
      const sharedExpertise = at(exposures, i).reduce((s, weight, j) => s + weight * at(made, j).thinking.machineShare, 0);
      const domestic = at(made, i).thinking.machineShare;
      const expertise = domestic + 0.25 * Math.max(0, sharedExpertise - domestic) * c.readiness;
      const catchUp = P.knowHowCatchUp * (expertise / P.automatableMax) * (0.25 + 0.75 * c.fiscalCapacity) * Math.max(0, Math.log(productivityFrontier / at(perWorker, i)));
      const spread = research * (0.4 + 0.6 * c.readiness) + catchUp;
      if (!pk) productivity[i] = at(productivity, i) * Math.exp(at(trendProductivity, i) * trendFactor + spread);
      machineShare[i] = Math.min(1, Math.max(0, (inc.robots + inc.ai + inc.makers) / at(ev.gni, i)));
      const history = countries[c.iso3]!;
      if (!row.pk || !plant) labor[i] = advanceLabor(c, at(labor, i), row, history[0]!, history[dt - 1], P);
      else {
        hiredShare[i] = (row.pk.hired.office + row.pk.hired.physical) / row.jobs.employed;
        // With no owner in reach and a guarantee unpaid, one who came back would lose everything.
        levyRate[i] = row.pk.leviable > 0 ? row.pk.levy / row.pk.leviable : Number(row.ubiPool < row.pk.guarantee);
        moneyAway[i] = at(moneyAway, i) + at(taken, i);
        bankLoans[i] = at(bankLoans, i) + row.pk.newLoans - row.pk.repaid - row.pk.lost;
        householdDebt[i] = at(householdDebt, i) + row.pk.householdNew - row.pk.householdRepaid - row.pk.householdLost;
        // Loans that are lost use up the banks' own funds first. Savers bear what is left.
        const funds = at(bankFunds, i) + row.pk.bankKept - row.pk.lost - row.pk.householdLost;
        bankFunds[i] = Math.max(0, funds);
        deposits[i] = at(deposits, i) + row.pk.unspent + row.pk.householdNew - row.pk.householdRepaid;
        // What the state neither spent nor used to repay. What it drew was not borrowed.
        const paidOut = row.publicSpending - row.serviceShortfall + row.ubiPool - row.transfers - row.pk.levy;
        const left = total(Object.values(row.revenue)) + row.budget.borrowed - paidOut - row.budget.repaid;
        stateCash[i] = Math.max(0, at(stateCash, i) - row.pk.drawn + left);
        debt[i] = at(debt, i) - row.pk.drawn;
        loseSavings(i, Math.max(0, -funds));
        at(demandPast, i).shift();
        at(demandPast, i).push(row.pk.demand);
        at(peaks, i).push(Math.max(at(peaks, i).at(-1)!, row.pk.demand));
        at(peaks, i).shift();
        // People needed for what firms now expect to sell in the buildings they have,
        // beside the machines they have, less the people each kind has.
        const q = Math.min(row.pk.demand * (1 + meanGrowth(at(demandPast, i))), at(buildings, i));
        const short = (machine: number, human: number, need: number, tasks: number, perPerson: number) =>
          (kindWork(machine, human, need, tasks, q).byPeople - human) / perPerson / at(potential, i);
        row.pk.short = {
          office: short(at(plant.ai, i), at(thinkers, i), at(needOffice, i), at(thinkingTasks, i), at(tasksPerOffice, i)),
          physical: short(at(plant.robotTasks, i), at(makers, i), at(needPhysical, i), at(physicalTasks, i), at(tasksPerHand, i)),
        };
        labor[i] = moveToWork(c, at(labor, i), row.pk.short);
        // Pay for safe work next year, by who had more to choose from this year. A post is filled anew as often as firms revise what they expect.
        const heads = { office: at(officePeople, i), physical: at(physicalPeople, i) }, k = row.pk;
        const mean = (f: (role: 'office' | 'physical') => number) => heads.office * f('office') + heads.physical * f('physical');
        const pay = (role: 'office' | 'physical') => Math.max(k.share[role] * k.realPay * k.payGain * k.top[role], k.least[role]);
        const raised = mean(pay) / mean((role) => k.share[role] * k.realPay * k.payGain * k.top[role]);
        // People at work also press for what price rises took from them, the harder the fewer are without work.
        const had = Math.max(k.realPay * k.payGain, ...at(payPast, i)), regain = (at(hiredShare, i) / P.offerYears) * (had / (k.realPay * k.payGain) - 1);
        const agreed = raised * (regain + bargain(1 / P.offerYears, 1 - at(hiredShare, i), Math.max(0, k.short.office) + Math.max(0, k.short.physical),
          mean(pay), mean((role) => Math.min(pay(role), k.floor[role])), mean((role) => Math.max(pay(role), k.top[role]))));
        moneyPay[i] = k.moneyPay * agreed;
        goodsPay[i] = k.realPay * k.payGain * agreed;
        const push = (past: number[], x: number) => { past.push(x); if (past.length > memory + 1) past.shift(); };
        push(at(payPast, i), k.realPay * k.payGain);
        push(at(living, i), at(ev.accounts, i).living);
        push(at(madePast, i), Math.max(at(madePast, i).at(-1)!, row.grossGeneralOutput));
        // Sales that grow bring better plant and larger runs. What does not come from sales fades, as machines take over the thinking.
        productivity[i] = at(productivity, i) * Math.exp(spread + Math.max(0,
          (at(trendProductivity, i) - P.productivityFromSales * c.growth) * trendFactor + P.productivityFromSales * Math.log(at(madePast, i).at(-1)! / at(madePast, i)[0]!) / memory));
        // Banks ask for a margin as wide as firms' earnings have fallen short of what banks expected, in the years they remember.
        const missed = at(cashForecast, i) > 0 ? Math.min(1, Math.max(0, 1 - at(ev.accounts, i).cash / at(cashForecast, i))) : 0;
        safety[i] = at(safety, i) + (missed - at(safety, i)) / memory;
        cashForecast[i] = k.expectedCash;
        // Plant of firms that failed stays shut as far as those that are left can make all that sells.
        structures[i] = at(structures, i) - k.closed * (at(structures, i) - built.structures);
        books[i]!.operating.structures -= row.business.scrapped!;
        shareWorth[i] = row.business.worth!;
      }

      physicalBefore[i] = at(physical, i).machineShare;
    }
    if (pk && yearRows[0]!.pk) {
      // Foreigners lend as long as a country's exports can cover interest and what falls due. Their loans are in dollars, so
      // only the United States can always pay. When exports no longer cover it, what they cannot serve is lost to all who lent abroad.
      const due = requiredReturn + 1 - 0.5 ** (1 / P.publicFinance.refinancingHalfLife);
      const exported = each((_, i) => {
        const r = at(yearRows, i), x = r.netExports;
        return Math.max(0, r.grossGeneralOutput - (buying ?? suppliers!)[i]![i]! * at(ev.bought, i)) + [x.power, x.food, x.fuel, x.mineral, x.experience, x.ai].reduce((s, y) => s + Math.max(0, y), 0);
      });
      // Banks that lost more than everyone in their country holds cannot repay the foreigners who lent to them either.
      const gaps = each((_, i) => Math.max(0, Math.min(-abroadNow(i), -(at(deposits, i) + at(stateCash, i)))));
      const written = each((_, i) => {
        const gap = at(gaps, i), owes = Math.max(0, -at(assets, i) - gap), served = at(exported, i) / due;
        if (!dt) foreignNorm[i] = served > 0 ? Math.max(1, owes / served) : 1;
        const most = i === dollar ? Infinity : at(foreignNorm, i) * served, loss = Math.max(0, owes - most);
        // They are let down by exports below last year's and by what is not paid back.
        const missed = at(servedBefore, i) > 0 ? Math.min(1, Math.max(0, 1 - served / at(servedBefore, i))) : 0;
        foreignSafety[i] = at(foreignSafety, i) + (Math.max(missed, owes > 0 ? loss / owes : 0) - at(foreignSafety, i)) / memory;
        servedBefore[i] = served;
        foreignRoom[i] = Math.max(0, most * (1 - at(foreignSafety, i)) + at(assets, i) + gap);
        return gap + loss;
      });
      const lenders = assets.map((x) => Math.max(0, x)), all = total(written), lentAbroad = total(lenders);
      if (all > 0) for (let i = 0; i < n; i++) {
        // Claims from before 2026 and since then lose alike.
        const k = yearRows[i]!.pk!, gap = at(gaps, i), change = at(written, i) - all * at(lenders, i) / lentAbroad, held = at(assets, i);
        const net = gap + (held ? (change - gap) * Math.min(1, Math.max(0, abroadNow(i) / held)) : 0);
        const home = at(debt, i) + at(bankLoans, i), off = Math.min(home, Math.max(0, net - gap));
        k.forgiven = net;
        k.forgivenState = home > 0 ? off * at(debt, i) / home : 0;
        k.forgivenFirms = off - k.forgivenState;
        assets[i] = held + change;
        before2026[i] = at(before2026, i) + change - net;
        k.written = change;
        debt[i] = at(debt, i) - k.forgivenState;
        bankLoans[i] = Math.max(0, at(bankLoans, i) - k.forgivenFirms);
        if (net > off) deposits[i] = at(deposits, i) + net - off; else loseSavings(i, off - net);
        if (at(stateCash, i) < 0) {
          deposits[i] = at(deposits, i) + at(stateCash, i);
          stateCash[i] = 0;
        }
      }
      const claimed = claims.map((p, i) => Math.min(at(written, i), Math.max(0, -position(p)))), holding = claims.map((p) => Math.max(0, position(p)));
      const gone = total(claimed), held = total(holding);
      if (gone > 0 && held > 0) for (let i = 0; i < n; i++) yearRows[i]!.pk!.claimsWritten = at(claimed, i) - gone * at(holding, i) / held;
      if (gone > 0 && held > 0) claims = claims.map((p, i) => settlePosition(p, 0, at(claimed, i) - gone * at(holding, i) / held, { stock: 0, rate: 0, relative: 1, value: 0 }));
    }
    cumulativeSolarGw += connected.panelsGw;
    // Customers go with the plant that serves them, as far as it was ordered.
    moving = moving.map((x, i) => {
      const next = x.flatMap((y) => y.left > 1 ? [{ ...y, left: y.left - 1 }] : []);
      const sales = (at(structuresPlan, i) - at(homePlan, i)) * at(ev.financed, i) * at(soldPerBuilding, i);
      return sales ? [...next, { left: Math.ceil(leadTime('structures', at(factors, i), P)), sales }] : next;
    });
    efficiency = P.processIntensityFloor + (efficiency - P.processIntensityFloor) * Math.exp(-(P.efficiencyTrend + P.efficiencyFromResearch * research));
    const nextFuels = closeFuels(fuelRun, deliveries, inherited, P);
    fuelSystem.fields = nextFuels.fields;
    fuelSystem.plants = nextFuels.plants;
    cumulativeEmissions += emissionsGt;
    // Learn from completed equipment, never the order book.
    cumulativeRobots += orders.delivered;
    // Tooling decisions amortize a sequence of observed prices. A
    // one-year spot shock never rewrites older machines' material bills.
    designPrice = updateQuote(designPrice, machineryPrice, P.materialDesign.reviewYears);
    equipmentEstimates = equipmentEstimates.map((previous, j) =>
      updateQuote(previous, at(ev.rawHardware, j) * price.mineral, P.materialDesign.reviewYears));
    priorMarkup = updateQuote(priorMarkup, quote, P.materialDesign.reviewYears);
    previousLithium = updateQuote(previousLithium, Math.max(finalCells.price, Number.EPSILON), P.materialDesign.reviewYears);
    previousCells = storageBuilt * P.lithium.tonnesPerGwh;
    previousOther = finalCells.other;
    oreDemand = {
      ordinary: total(ordinaryMineralNeed) * (measuring ? ordinaryScale : 1) / metalUnit, equipment: value(hardwareMinerals, ev.buyerCost) / metalUnit,
      bill: (total(ev.fabrication) + total(structuresPlan) + value(hardwareMinerals, ev.buyerCost) - total(hardwareMinerals)) / metalUnit, credit: total(ev.investment) / metalUnit,
      scrap: value(offers.recycled, componentPrices), conventional: value(offers.primary, componentPrices),
    };
    if (soldNow && paidNow) for (let i = 0; i < n; i++) {
      const q = at(soldNow, i).q;
      metalPerUnit[i] = (at(paidNow, i).proceeds - at(fuelCosts, i) - (ev.income[i] as IncomeBySource).structures) / q;
      if (!dt && normalPay) normalCost[i] = at(unitCostsAt(normalPay), i);
      lastUse[i] = q / at(capacity, i);

      // A currency stands where imports fit what foreigners lend: at par, or as far below as spending had to be cut.
      if (at(issuer, i)) {
        const stands = Math.max(Number.EPSILON, at(ev.rations, i) / ev.ration);
        slipped[i] = at(exchange, i) / stands;
        for (let j = 0; j < n; j++) if (currency[j] === currency[i]) exchange[j] = stands;
      }
      importShare[i] = 1 - (buying ?? suppliers!)[i]![i]!;
    }
    // The 2026 level only fitted spending to the opening output.
    if (pk && !dt) pressure = 1;
    if (dollar >= 0 && !dt && ev.accounts[dollar]) enough = P.enough * at(ev.accounts, dollar).privateSpending / at(pop, dollar);
    if (paidNow) lastPay = {
      office: paidNow.map((x, i) => x.payOffice / at(tasksPerOffice, i)),
      physical: paidNow.map((x, i) => x.payHands / at(tasksPerHand, i)),
      officeAlone: paidNow.map((x, i) => x.officeAlone / at(tasksPerOffice, i)),
    };
    prevShares = ev.shares;
    prevPrices = { ...price };
    onYearComplete?.(year);
    } catch (error) {
      // 'pk': a year that cannot be completed ends the run. Hand the
      // finished years on with the error so that they can still be read.
      if (pk && dt > 0 && error instanceof Error) {
        for (const c of inputs) countries[c.iso3]!.length = dt;
        world.length = dt;
        const result: SimulationResult = { params, years: years.slice(0, dt), inputs, countries, world, issues: [] };
        result.issues = checkInvariants(result);
        Object.assign(error, { stopped: { year, result } });
      }
      throw error;
    }
  }

  const result: SimulationResult = { params, years, inputs, countries, world, issues: [] };
  if (!measuring) result.issues = checkInvariants(result);
  return { result, opening: { scale: ordinaryScale, mix: ordinaryMix, order: mixShare, household: realPc, farmProductivity } };
}
