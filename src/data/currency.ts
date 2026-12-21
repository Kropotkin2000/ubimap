/** States that do not issue the money their debts are owed in: euro members and
 * dollarised economies. Under the pk framework every other state can always pay. */
export const sharedCurrency: readonly string[] = [
  // Euro area
  'AUT', 'BEL', 'BGR', 'HRV', 'CYP', 'EST', 'FIN', 'FRA', 'DEU', 'GRC', 'IRL',
  'ITA', 'LVA', 'LTU', 'LUX', 'MLT', 'NLD', 'PRT', 'SVK', 'SVN', 'ESP',
  // US dollar is legal tender
  'ECU', 'PAN', 'SLV',
];

export const ownCurrency = (iso3: string) => !sharedCurrency.includes(iso3);
