import type { CountryYear } from '../model/types';
import { count, money, pct, times } from './format';
import { escapeHtml as esc } from './format';
import { facts, fold, note } from './panel-parts';
import type { View } from './panel';
import { METRICS, type Metric } from './scale';
import { amounts } from './trend';

const compared: [Metric, string][] = [
  ['ppp', 'UBI per month'], ['jobs', 'Looking for work'], ['office', 'Office pay per year'], ['physical', 'Hands-on pay per year'], ['automation', 'Work done by machines'],
];

/** The same year in the original model at its default settings. */
export function besideOriginal(view: View): string {
  const { standard, result, selected, t } = view, now = view.summaries[view.pace];
  if (result.params.framework !== 'pk' || !standard || !now || standard.level === 'map' || now.level === 'map') return '';
  const rows = compared.map(([metric, label]) => {
    const show = (s: typeof standard) => METRICS[metric].format(amounts(s, result.inputs, selected, metric, view)[t]!);
    return `<tr><th scope="row">${esc(label)}</th><td>${esc(show(now))}</td><td>${esc(show(standard))}</td></tr>`;
  }).join('');
  return `<table class="beside"><thead><tr><th scope="col">${result.years[t]}</th><th scope="col">This model</th><th scope="col">Original</th></tr></thead><tbody>${rows}</tbody></table>`;
}

/** Prices in money, and who owes whom. */
export function moneyPanel(view: View, rows: CountryYear[]): string {
  if (!rows[0]!.pk) return '';
  const sum = (f: (r: CountryYear) => number) => rows.reduce((s, r) => s + f(r), 0);
  const gdp = sum((r) => r.gdp), one = rows.length === 1 ? rows[0]! : undefined, k = one?.pk;
  const limited = rows.filter((r) => r.pk!.filled < r.pk!.capacityFilled).length;
  const yearly = (x: number) => (x > 1 ? '+' : '') + pct(x - 1, 1);
  const prices: [string, string][] = k ? [
    ['Price of goods in local money vs. 2026', times(k.priceLevel)], ['Change this year', yearly(k.priceChange)],
    ['Orders that could be bought', pct(k.filled, 1)],
  ] : [
    ['Economies where prices fell this year', String(rows.filter((r) => r.pk!.priceChange < 0.9995).length)],
    ['Economies where prices rose', String(rows.filter((r) => r.pk!.priceChange > 1.0005).length)],
    ['Held back by what foreigners lend', String(limited)],
  ];
  return fold('money', 'Money, prices & debts', facts([
    ...prices, ['Capacity in use', pct(sum((r) => r.grossGeneralOutput) / sum((r) => r.capacity!), 1)],
    ['People with work', count(sum((r) => r.pk!.hired.office + r.pk!.hired.physical))],
    [view.result.params.stateUbi === 'fixed' ? 'UBI paid with new money' : 'UBI added so that all output sells', pct(sum((r) => r.pk!.extraUbi) / gdp, 1) + ' of GDP'],
    ['UBI paid by a tax on owners', pct(sum((r) => r.pk!.levy) / gdp, 1) + ' of GDP'],
    ['Public debt', pct(sum((r) => r.budget.debt) / gdp) + ' of GDP'], ['Interest paid on it', pct(sum((r) => r.pk!.bondIncome) / gdp, 1) + ' of GDP'],
    ['Firms’ bank loans', pct(sum((r) => r.bankLoans!) / gdp) + ' of GDP'],
    ['Loans lost because firms could not pay', pct(sum((r) => r.pk!.lost) / gdp, 1) + ' of GDP'],
    ['Orders banks would not lend for', pct(sum((r) => r.pk!.refused) / Math.max(1, sum((r) => r.pk!.refused + r.pk!.wantedInvestment)), 1)],
    ...(one ? [['Interest rate, after inflation', pct(one.pk!.rate, 1)], ['Pay for work no machine can do vs. 2026, in goods', times(one.pk!.realPay * one.pk!.payGain)]] as [string, string][] :
      [['Economies where people have enough', String(rows.filter((r) => r.pk!.satisfied).length)]] as [string, string][]), ['Savings of people & owners', pct(sum((r) => r.deposits!) / gdp) + ' of GDP'],
    ['Paid to owners because firms did not need it', pct(sum((r) => r.pk!.returned) / gdp, 1) + ' of GDP'], ['Money kept by states', pct(sum((r) => r.pk!.stateCash) / gdp) + ' of GDP'],
    ...(one ? [['Claims on other countries since 2026', pct(one.pk!.abroad / gdp) + ' of GDP'] as [string, string]] : []),
    ['Saved this year', money(sum((r) => r.pk!.unspent))],
  ]) + note('Firms make what they can sell and hire only for that. Pay for a task a machine can do is held down to what the machine costs, but not below what people will work for. Pay for other work is bargained: people without work push it down, and firms short of people push it up. Profit is what is left after costs. Owners spend the same share of their wealth every year.') +
    note('Firms add a margin to their costs, so prices fall as machines make things cheaper. They rise when a country orders more than can be made, or more than foreigners will lend it the means to import. Debts and savings are fixed in money, so falling prices make both weigh more. Banks lend to firms only what their earnings can pay back. When firms cannot pay, those who hold savings lose the money. Every debt is owed to someone: the savings of people and owners plus the money of states always equal bank loans, public debt and claims on other countries.'));
}
