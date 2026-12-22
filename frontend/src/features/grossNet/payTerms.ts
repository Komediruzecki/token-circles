/** What a Croatian payslip or the tax office calls it: small beside the English, so the two match up. */
export const TERMS = {
  kind: 'vrsta primitka',
  allowance: 'osobni odbitak',
  extras: 'neoporezivo',
  settlement: 'godišnji obračun',
} as const

/** The untaxed extras, by the id they have in shared/pay/hr.ts. */
export const EXTRA_NAMES: Record<string, { name: string; term: string }> = {
  award: { name: 'Performance award', term: 'nagrada za rezultate' },
  bonus: { name: 'Christmas and holiday bonus', term: 'prigodna nagrada' },
  meals: { name: 'Meals', term: 'prehrana' },
  holiday: { name: 'Holiday services', term: 'odmor' },
  home: { name: 'Work from home', term: 'rad od kuće' },
  gift: { name: 'Gifts for children up to 15', term: 'dar djetetu' },
}
