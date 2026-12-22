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
  const only = (label: string, x: number, text: string): [string, string][] => x > 0 ? [[label, text]] : [];
  const lost = sum((r) => Math.max(0, r.pk!.written)), people = sum((r) => r.pk!.householdDebt);
  return fold('money', 'Money, prices & debts', facts([
    ...prices, ['Capacity in use', pct(sum((r) => r.grossGeneralOutput) / sum((r) => r.capacity!), 1)],
    ['People with work', count(sum((r) => r.pk!.hired.office + r.pk!.hired.physical))],
    ...only(view.result.params.stateUbi === 'fixed' ? 'UBI paid with new money' : 'UBI added so that all output sells', sum((r) => r.pk!.extraUbi), pct(sum((r) => r.pk!.extraUbi) / gdp, 1) + ' of GDP'),
    ['UBI paid by a tax on owners', pct(sum((r) => r.pk!.levy) / gdp, 1) + ' of GDP'],
    ['Public debt', pct(sum((r) => r.budget.debt) / gdp) + ' of GDP'], ['Interest paid on it', pct(sum((r) => r.pk!.bondIncome) / gdp, 1) + ' of GDP'],
    ['Firms’ bank loans', pct(sum((r) => r.bankLoans!) / gdp) + ' of GDP'],
    ['People’s debts since 2026', pct(people / gdp) + ' of GDP'],
    ['Loans lost because firms or people could not pay', pct(sum((r) => r.pk!.lost + r.pk!.householdLost) / gdp, 1) + ' of GDP'],
    ['Banks’ own funds', pct(sum((r) => r.pk!.bankFunds) / gdp) + ' of GDP'],
    ...(k ? [['Safety margin banks ask of borrowers', pct(k.safety, 1)], ['Plant closed because firms failed', pct(k.closed, 1)]] as [string, string][] : []),
    ['Orders banks would not lend for', pct(sum((r) => r.pk!.refused) / Math.max(1, sum((r) => r.pk!.refused + r.pk!.wantedInvestment)), 1)],
    ...(one ? [['Interest rate, after inflation', pct(one.pk!.rate, 1)], ['Pay for work no machine can do vs. 2026, in goods', times(one.pk!.realPay * one.pk!.payGain)]] as [string, string][] :
      [['Economies where people have enough', String(rows.filter((r) => r.pk!.satisfied).length)]] as [string, string][]), ['Value of all shares', pct(sum((r) => r.pk!.worth) / gdp) + ' of GDP'], ['Savings of people & owners', pct(sum((r) => r.deposits!) / gdp) + ' of GDP'],
    ['Paid to owners because firms did not need it', pct(sum((r) => r.pk!.returned) / gdp, 1) + ' of GDP'], ['Money kept by states', pct(sum((r) => r.pk!.stateCash) / gdp) + ' of GDP'],
    ...(k ? [[k.abroad < 0 ? 'Owed to other countries since 2026' : 'Claims on other countries since 2026', pct(Math.abs(k.abroad) / gdp) + ' of GDP'],
      ['Share of what it buys that is made abroad', pct(k.imports)], ['Value of its currency (1× = no shortage of foreign money)', times(k.exchange)]] as [string, string][] : []),
    ...only('Foreign debts that could not be paid', lost, pct(lost / gdp, 1) + ' of GDP'),
    ['Saved this year', money(sum((r) => r.pk!.unspent))],
  ]) + note('Firms make what people at home and abroad order from them, and hire only for that. A country can have idle plant and people while another is busy. Pay for a task a machine can do is held down to what the machine costs, but not below what people will work for. Pay for other work is bargained: people without work push it down, firms short of people push it up, and people at work press for what price rises took from them. Profit is what is left after costs. Owners spend the same share of their wealth every year, as far as their income and savings allow, and shares count as wealth. People whose income falls borrow to live as they did, as far as banks let them.') +
    note('Firms add a margin to their costs, so prices fall as machines make things cheaper. Orders beyond what can be made wait their turn. When a country needs more foreign money than others will lend, its currency falls and what it orders is cut to what it can pay for. Debts and savings are fixed in money, so falling prices make both weigh more. Banks lend what their own funds and borrowers’ expected earnings allow, and ask for a wider margin after bad years. When borrowers cannot pay, banks’ own funds go first, then savings, and failed firms close plant. Debts to other countries that exports cannot pay for are lost to those who lent. Every debt is owed to someone: savings, banks’ own funds and the money of states always equal bank loans, people’s debts, public debt and claims on other countries.'));
}
