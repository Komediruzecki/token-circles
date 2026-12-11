import { expectOk, scenario } from '../types';
import { account } from './accounts';

/**
 * Cross-profile Borrowed / Reimbursements transfers and combined household netting.
 */
export const transfers = [
  scenario(
    'a cross-profile borrowed transfer creates balanced legs, tracks who owes whom, nets in combined views, and reverses cleanly on delete',
    async (api, expect) => {
      const primaryId = api.profile;
      const partnerId = api.other.profile;

      const primaryAcc = await account(api, expect, 'Primary Checking', 1000);
      const partnerAcc = await account(api.other, expect, 'Partner Checking', 200);

      // Record a 300 Borrowed transfer from Primary -> Partner.
      const borrow = await api.post('/api/transfers/cross-profile', {
        from_profile_id: primaryId,
        from_account_id: primaryAcc,
        to_profile_id: partnerId,
        to_account_id: partnerAcc,
        amount: 300,
        date: '2026-03-10',
        description: 'Rent advance',
        role: 'borrowed',
      });
      expectOk(expect, borrow, 'POST /api/transfers/cross-profile (borrowed)');
      expect(borrow.status).toBe(201);
      const borrowGroupId = borrow.body.transfer_group_id as string;
      expect(typeof borrowGroupId).toBe('string');

      // Record a 100 Reimbursement back from Partner -> Primary.
      const repay = await api.post('/api/transfers/cross-profile', {
        from_profile_id: partnerId,
        from_account_id: partnerAcc,
        to_profile_id: primaryId,
        to_account_id: primaryAcc,
        amount: 100,
        date: '2026-03-15',
        description: 'Partial repayment',
        role: 'reimbursement',
      });
      expectOk(expect, repay, 'POST /api/transfers/cross-profile (reimbursement)');
      const repayGroupId = repay.body.transfer_group_id as string;

      // Both account balances updated: Primary 1000 - 300 + 100 = 800, Partner 200 + 300 - 100 = 400.
      const primaryAccNow = await api.get(`/api/accounts/${primaryAcc}`);
      expectOk(expect, primaryAccNow, 'GET primary account');
      expect(primaryAccNow.body.balance).toBe(800);

      const partnerAccNow = await api.other.get(`/api/accounts/${partnerAcc}`);
      expectOk(expect, partnerAccNow, 'GET partner account');
      expect(partnerAccNow.body.balance).toBe(400);

      // "Who owes whom" reports Partner owes Primary 200.
      const balances = await api.get('/api/transfers/balances');
      expectOk(expect, balances, 'GET /api/transfers/balances');
      expect(balances.body.balances).toEqual([
        expect.objectContaining({
          debtorProfileId: partnerId,
          creditorProfileId: primaryId,
          amount: 200,
        }),
      ]);

      // In combined household view [primaryId, partnerId], both internal pairs net to 0 spending & 0 income.
      const combined = await api.household.get('/api/dashboard?year=2026&month=3');
      expectOk(expect, combined, 'GET combined /api/dashboard');
      expect(combined.body.totalExpenses).toBe(0);
      expect(combined.body.totalIncome).toBe(0);
      expect(combined.body.balance).toBe(1200);

      // Reversing both cross-profile transfers restores both accounts and clears debt.
      expectOk(
        expect,
        await api.delete(`/api/transfers/cross-profile/${repayGroupId}`),
        'DELETE reimbursement group'
      );
      expectOk(
        expect,
        await api.delete(`/api/transfers/cross-profile/${borrowGroupId}`),
        'DELETE borrow group'
      );

      const balancesAfter = await api.get('/api/transfers/balances');
      expectOk(expect, balancesAfter, 'GET /api/transfers/balances after delete');
      expect(balancesAfter.body.balances).toEqual([]);

      const primaryAfter = await api.get(`/api/accounts/${primaryAcc}`);
      expect(primaryAfter.body.balance).toBe(1000);
      const partnerAfter = await api.other.get(`/api/accounts/${partnerAcc}`);
      expect(partnerAfter.body.balance).toBe(200);
    }
  ),
];
