/** States that do not issue the money their debts are owed in: euro members and
 * dollarised economies. Under the pk framework every other state can always pay. */
const euro = [
  'AUT', 'BEL', 'BGR', 'HRV', 'CYP', 'EST', 'FIN', 'FRA', 'DEU', 'GRC', 'IRL',
  'ITA', 'LVA', 'LTU', 'LUX', 'MLT', 'NLD', 'PRT', 'SVK', 'SVN', 'ESP',
];
const dollar = ['ECU', 'PAN', 'SLV'];
export const sharedCurrency: readonly string[] = [...euro, ...dollar];

/** The money a country's prices, pay and debts are in. */
export const currencyOf = (iso3: string) => euro.includes(iso3) ? 'EUR' : dollar.includes(iso3) || iso3 === 'USA' ? 'USD' : iso3;

export const ownCurrency = (iso3: string) => !sharedCurrency.includes(iso3);
