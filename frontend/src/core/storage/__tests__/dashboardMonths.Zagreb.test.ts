/** shared/contract/scenarios/dashboardMonths.ts in local-first, on Europe/Zagreb's calendar. */
import { afterAll } from 'vitest'
import { runDashboardMonths } from './dashboardMonthsRunner'

const hostZone = process.env.TZ
process.env.TZ = 'Europe/Zagreb'
afterAll(() => {
  if (hostZone === undefined) delete process.env.TZ
  else process.env.TZ = hostZone
})

runDashboardMonths('Europe/Zagreb')
