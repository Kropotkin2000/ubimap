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
    ['UBI added so that all output sells', pct(sum((r) => r.pk!.extraUbi) / gdp, 1) + ' of GDP'],
    ['UBI paid by a tax on owners', pct(sum((r) => r.pk!.topUp) / gdp, 1) + ' of GDP'],
    ['Tax on owners for UBI', pct(sum((r) => r.pk!.levy) / gdp, 1) + ' of GDP'],
    ...(rows.length > 1 ? [['UBI money that crosses borders', pct(sum((r) => Math.max(0, r.transfers)) / gdp, 1) + ' of GDP'] as [string, string]] : []),
    ['Public debt', pct(sum((r) => r.budget.debt) / gdp) + ' of GDP'], ['Interest paid on it', pct(sum((r) => r.pk!.bondIncome) / gdp, 1) + ' of GDP'],
    ['Firms’ bank loans', pct(sum((r) => r.bankLoans!) / gdp) + ' of GDP'], ['Savings of people & owners', pct(sum((r) => r.deposits!) / gdp) + ' of GDP'],
    ['Money kept by firms', pct(sum((r) => r.pk!.firmCash) / gdp) + ' of GDP'], ['Money kept by states', pct(sum((r) => r.pk!.stateCash) / gdp) + ' of GDP'],
    ...(one ? [['Claims on other countries since 2026', pct(one.pk!.abroad / gdp) + ' of GDP'] as [string, string]] : []),
    ['Saved this year', money(sum((r) => r.pk!.unspent))],
  ]) + note('Firms make what they can sell and hire only for that. Pay for a task a machine can do is held down to what the machine costs, but not below what people will work for. Profit is what is left after costs, and its owners decide how much of it to spend.') +
    note('Prices follow costs only as far as competition passes savings on. They rise when a country orders more than can be made, or more than foreigners will lend it the means to import. Debts and savings are fixed in money, so falling prices make both weigh more. Every debt is owed to someone: the savings of people and owners plus the money of firms and states always equal bank loans, public debt and claims on other countries.'));
}
