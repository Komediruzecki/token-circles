/** shared/contract/scenarios/dashboardMonths.ts in local-first, on Pacific/Kiritimati's calendar. */
import { afterAll } from 'vitest'
import { runDashboardMonths } from './dashboardMonthsRunner'

const hostZone = process.env.TZ
process.env.TZ = 'Pacific/Kiritimati'
afterAll(() => {
  if (hostZone === undefined) delete process.env.TZ
  else process.env.TZ = hostZone
})

runDashboardMonths('Pacific/Kiritimati')
