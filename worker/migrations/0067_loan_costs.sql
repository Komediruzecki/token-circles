-- A loan's insurance policies and one-off fees, for what the loan costs and what each extra
-- payment saves (shared/loanCosts.ts). Both hang off their loan as its rate periods and extra
-- payments do: no foreign key, and every sweep that removes a loan's children removes these.
--
-- loan_insurances
--   name            The policy, as the person calls it.
--   yearly_amount   Paid once a year, on each anniversary of renewal_date.
--   renewal_date    YYYY-MM-DD, a day it renews on; any year of it gives the same anniversaries.
--   until_loan_end  1: it stops when the loan is repaid, so finishing sooner stops its premiums.
--                   0: paid to the loan's planned end, however soon the loan is repaid.
--
-- loan_fees
--   date    YYYY-MM-DD it was paid. One dated in an extra payment's installment period counts as
--           that payment's.
--   amount  What was paid.
--   note    What it was for.
CREATE TABLE IF NOT EXISTS loan_insurances (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  loan_id INTEGER NOT NULL,
  name TEXT NOT NULL,
  yearly_amount REAL NOT NULL,
  renewal_date TEXT NOT NULL,
  until_loan_end INTEGER NOT NULL DEFAULT 1
);
CREATE INDEX IF NOT EXISTS idx_loan_insurances_loan ON loan_insurances(loan_id);

CREATE TABLE IF NOT EXISTS loan_fees (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  loan_id INTEGER NOT NULL,
  date TEXT NOT NULL,
  amount REAL NOT NULL,
  note TEXT DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_loan_fees_loan ON loan_fees(loan_id);
