# Croatian pay rules

What the gross to net calculator counts with, where each number comes from, and what to do each December. All of it was read on **22 December 2026**. NN is Narodne novine, the official gazette; PU is the tax administration (Porezna uprava).

| File                                            | Holds                                                                                                  |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| `shared/pay/engine.ts`                          | The sum, for any country: gross to net, net to gross, the yearly settlement. It names no country       |
| `shared/pay/hr.ts`                              | Croatia's numbers, one entry a year                                                                    |
| `shared/pay/hrTownRows.ts`                      | 556 towns and municipalities with their rates by year. Written by `scripts/pay-towns.mjs`, not by hand |
| `frontend/src/core/__tests__/payEngine.test.ts` | The proofs: official payslips, PU's wedge table, 44 worked salaries, every whole euro there and back   |
| `frontend/src/core/__tests__/payCases.ts`       | The 44 salaries, each saying what confirms it                                                          |

## Every December

1. **Average pay.** The statistics office's average gross pay for January to August is in NN by the end of November. Six times it is the highest monthly pension base (Contributions Act, article 205). Add the year to `YEARS` in `hr.ts` with `capIsDerived: true`.
2. **Minimum wage.** The decree is in NN by the end of October.
3. **The two acts.** Search NN for changes to the Income Tax Act (Zakon o porezu na dohodak) and the Contributions Act (Zakon o doprinosima). A changed rate, band, allowance or coefficient goes into `hr.ts`; make it a number of the year instead of a constant.
4. **Towns.** Download the new table from PU's page [Porezne stope godišnjeg poreza na dohodak](https://porezna-uprava.gov.hr/hr/porezne-stope-godisnjeg-poreza-na-dohodak/4764), then:

   ```bash
   node scripts/pay-towns.mjs year 2028 table.xlsx --made 2027-12-17
   node scripts/pay-towns.mjs gazette 2028
   ```

   The first prints every town that changed. The second lists the decisions printed in NN during the year and marks those the file does not have. The table can miss a late one: Kutina's rates for 2027 (NN 148/26) were printed three days after the 2027 table was made. Give such a town with `--set "2208=21/31 NN 148/26"`.

5. **Early January, again.** Run `gazette` once more for decisions of the last days of December. Read the order on contribution bases (Naredba o iznosima osnovica): when it states the base worked out in step 1, set `capIsDerived: false`.
6. **The page's links.** Give the year its two orders in `YEAR_SOURCES` and the day you read them in `SOURCES_READ` (`frontend/src/features/grossNet/payWords.ts`). A test fails for a year without them.
7. **The untaxed extras.** Look for a changed income tax rulebook (Pravilnik o porezu na dohodak, article 7), also after a change to the act: it follows within 90 days. The limits are `HR_UNTAXED_EXTRAS` in `hr.ts` and hold for every year there, so a limit that changes from a year on has to become a number of the year first.
8. Until all this is done the page keeps counting with the last year it has and says so on screen.

A town can also change its rates during a year (it happened in March 2025), so run `gazette` with next year's number before a release.

## The page

`frontend/src/features/grossNet/`, at `#grossNet`, first in Calculators.

- It counts in euro whatever currency the app is set to, and every amount carries its sign.
- The year is the one on the person's calendar until they pick another. A picked year stays picked.
- What is asked stays on the device, in `localStorage`, one set for each profile. Only the net leaves the page, and only when it is put in Retirement.
- The answer is read out once typing stops. The falling coins are hidden from a screen reader; the lines beside them say the same in words.

### Simple and Advanced

Both are one page, one set of answers and one sum. Advanced adds four rows: kind of pay, untaxed allowance, untaxed extras, yearly settlement (`payAdvanced.ts`).

- **Untouched, Advanced is Simple.** Every value it asks for starts where Simple counts, and a test holds the two together to the cent over the 44 cases.
- **What Advanced changes, Simple shows.** The two never give one person two answers. When a choice changes a number Simple shows, a line there names it ("Second job, 1 child shared") and leads to its row. A choice that only changes the end of the year (age, moving back, the extras) is not named there, because no number on Simple is another for it. A second job always is: its net is in the two rows below.
- **A year** is the month times the months paid. "Reaches you in the year" adds the second job's net, the settlement and the extras.
- **The settlement** is only shown when it is money. Every payslip rounds its tax by itself, so twelve of them can be a few cents from the year's tax; up to a cent for each payslip counts as nothing.
- **A second job** is counted at the same employer rules, with the allowance used at the first job.
- **A contract for work** has no allowance, no extras and no settlement here. What was set for a salary is kept for when they switch back, and not counted meanwhile.
- **An extra over its limit** is pay from there on. The page says how much is over and leaves that part out of the sum.

### In the app

- **Your salary in November** is the income that month in a category named salary, wages, plaća and the like, or under one (`shared/salary.ts`). This month's up to today, else last month's. It is set beside the net and never called wrong: meal money, deductions and advances make real differences.
- **Use this net in Retirement** puts the net, both of them with a second job, in the plan as its monthly income. Nothing else in the plan changes, and Undo puts back what was there.
- Both are the active profile's own. A profile shared as Totals only shows neither, one shared as View only has no button, and an app in another currency has no button and compares entries in euro only.

## The order of the sum

1. First pillar: 15% of the gross less the low-pay relief. Second pillar: 5% of the gross. Both on the highest monthly base at most. One pillar only: 20%.
2. Income: gross less the pillars. Taxable: income less the allowance, never below zero.
3. Tax: the town's lower rate up to 5,000.00, its higher rate above. Half of it in Vukovar and group I municipalities.
4. Net: income less tax. The employer pays 16.5% for health on top.

Every line is rounded to the cent by itself, half a cent up, and the next one starts from the rounded figure. PU's brochure on the low-pay relief does it so.

## The numbers

| Rule                               | 2026                                                                                                                                                                             | 2027      | Source                                                                                                                                                                                                         |
| ---------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Pillars, health on top             | 15% and 5%, 16.5%                                                                                                                                                                | same      | Contributions Act, articles 13, 14 and 17; [PU](https://porezna-uprava.gov.hr/hr/oporezivanje-rada/4747)                                                                                                       |
| Low-pay relief, first pillar only  | 300.00 off the base up to 700.00 gross, then half of what is missing to 1,300.00                                                                                                 | same      | Article 21.a, [NN 114/23 no. 1611](https://narodne-novine.nn.hr/clanci/sluzbeni/2023_10_114_1611.html)                                                                                                         |
| Highest monthly pension base       | 11,958.00                                                                                                                                                                        | 12,996.00 | [NN 150/25 no. 2237](https://narodne-novine.nn.hr/clanci/sluzbeni/2025_12_150_2237.html); 2027 worked out from [NN 136/26 no. 1684](https://narodne-novine.nn.hr/clanci/sluzbeni/2026_11_136_1684.html)        |
| Allowance                          | 600.00 a month; children 0.5, 0.7, 1.0, 1.4, 1.9, 2.5, 3.2, 4.0, 4.9 of it; dependant 0.5; disability 0.3 or 1.0                                                                 | same      | Income Tax Act, article 14, [NN 152/24 no. 2505](https://narodne-novine.nn.hr/clanci/sluzbeni/2024_12_152_2505.html)                                                                                           |
| Lower rate up to                   | 5,000.00 a month, 60,000.00 a year                                                                                                                                               | same      | Articles 19 and 24, NN 152/24                                                                                                                                                                                  |
| Half the monthly tax               | Vukovar and 72 municipalities                                                                                                                                                    | same      | Article 24, [NN 3/24 no. 60](https://narodne-novine.nn.hr/clanci/sluzbeni/2024_01_3_60.html)                                                                                                                   |
| Settlement for the young           | to 25: the lower-rate tax back; 26 to 30: half of it. In the settlement only, never on the payslip                                                                               | same      | Article 46                                                                                                                                                                                                     |
| Settlement for those who move back | all tax on pay, five years; citizens after two years abroad                                                                                                                      | same      | Article 46                                                                                                                                                                                                     |
| First permanent job                | the employer pays no health contribution for up to a year                                                                                                                        | same      | Contributions Act, article 20, [NN 152/24 no. 2506](https://narodne-novine.nn.hr/clanci/sluzbeni/2024_12_152_2506.html)                                                                                        |
| Contract for work                  | 7.5% and 2.5% off, 7.5% on top, lower rate, no allowance                                                                                                                         | same      | Contributions Act, articles 13, 14 and 17; Income Tax Act, article 40                                                                                                                                          |
| Untaxed extras                     | a year: award 1,200.00, Christmas and holiday bonus 700.00, meals without receipts 1,200.00, holiday services 400.00; work from home 70.00 a month; gift 140.00 a child up to 15 | same      | Income tax rulebook, article 7, [NN 143/23 no. 1956](https://narodne-novine.nn.hr/clanci/sluzbeni/2023_12_143_1956.html), [NN 16/25 no. 148](https://narodne-novine.nn.hr/clanci/sluzbeni/2025_01_16_148.html) |
| A dependant's own income           | up to 3,600.00 a year                                                                                                                                                            | same      | Income Tax Act, article 17, NN 152/24                                                                                                                                                                          |
| Minimum wage, full time            | 1,050.00                                                                                                                                                                         | 1,130.00  | [NN 132/25](https://narodne-novine.nn.hr/clanci/sluzbeni/2025_10_132_1931.html), [NN 124/26](https://narodne-novine.nn.hr/clanci/sluzbeni/2026_10_124_1481.html)                                               |

The changes to both acts for 2027 ([NN 142/26 no. 1785](https://narodne-novine.nn.hr/clanci/sluzbeni/2026_12_142_1785.html) and [no. 1788](https://narodne-novine.nn.hr/clanci/sluzbeni/2026_12_142_1788.html)) leave all of these as they are. They change tax on pensions, which the calculator does not do.

- The **year** is the one the pay arrives in: December's pay received in January follows January's rules (Income Tax Act, article 24).
- The **town** is where the person lives, not where they work.
- With **two jobs** the allowance is used at one of them, and the low-pay relief is judged on both grosses and shared between them. An employer may use the figure PU gives from the month before, so a payslip can differ in a month when pay changes.

## Not confirmed officially

- The highest base for 2027, until its order is out.
- Where half a cent goes inside the relief itself, and who gets the odd cent of a halved tax. At most one cent each.
- Halved tax and people who moved back: worked from the act; PU's yearly calculator does not do them.
- A contract for work: the articles are clear, no official worked example was found.
- One of 20 rows of PU's wedge table is 0.01 points off (2026, 167% of the average pay), unexplained.
- No official payslip for 2026 or 2027 was found. The official ones are for 2024.

Left out because the order of the sum is not settled: author fees (30% recognised costs).
