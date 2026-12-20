-- A loan can follow its bank's repayment plan to the cent (shared/loanSchedule.ts, "A loan that
-- follows its bank"), and an extra payment can carry the day it was paid. Every column is NULL for
-- a loan saved before them, and a loan with all of them NULL calculates exactly as it did.
--
-- loans
--   repayment_type        'annuity', 'annuity_residual' or 'equal_principal'; NULL is the app's
--                         own annuity, with none of the bank's rules.
--   residual_amount       What the last installment repays on top (an annuity with a residual
--                         value; optional for equal principal). Below principal.
--   interest_method       'proportional' or 'conformal': how the annual rate becomes a monthly one.
--                         NULL is proportional.
--   bank_rounding         1: the monthly rate cut to 8 decimals and every amount kept to the cent.
--                         0 or NULL: not rounded.
--   payout_date           YYYY-MM-DD the bank paid the loan out, on or before the first payment:
--                         interim interest runs from it to the first installment period.
--   interest_only_months  Months of interest only at the start, below term_months. NULL is none.
--
-- loan_prepayments
--   paid_on               YYYY-MM-DD the extra payment was paid, when that is not a due date. The
--                         payment it goes with (month) is the last due on or before it, worked out
--                         by both runtimes when it is saved and again by the schedule. NULL: paid
--                         with its month's installment, as every extra payment before this.
ALTER TABLE loans ADD COLUMN repayment_type TEXT;
ALTER TABLE loans ADD COLUMN residual_amount REAL;
ALTER TABLE loans ADD COLUMN interest_method TEXT;
ALTER TABLE loans ADD COLUMN bank_rounding INTEGER;
ALTER TABLE loans ADD COLUMN payout_date TEXT;
ALTER TABLE loans ADD COLUMN interest_only_months INTEGER;
ALTER TABLE loan_prepayments ADD COLUMN paid_on TEXT;
