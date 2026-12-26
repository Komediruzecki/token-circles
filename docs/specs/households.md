# Households specification

**Module:** Households (sharing profiles between sign-in accounts)
**Version:** 0.1
**Status:** Draft for review
**Date:** 13 Dec 2026
**Checked against:** `main` at c9fad314, and PR #752 (merged on 13 Dec 2026 as 4ab8d3ac) where a part
says so
**Updated:** 13 Dec 2026 for the Totals only views (PR #756): 2.5, 6.5, 6.6, HH-205, HH-206 and HH-208
to HH-212; and for the View only level (PR #762): 2.5, 2.7, 3.3, 5.1 to 5.4, 6.1, 6.6, 6.7, 10,
11.1, HH-204, HH-213 to HH-219, HH-308, HH-S06 and HH-S10 to HH-S12
**Updated:** 16 Dec 2026 for the email invite as it ships (the 16 Dec release review, H-S3): 3.3,
4.1, HH-101 to HH-110, HH-120 to HH-122 and HH-S05

Every part below carries one of three marks:

- **Today**: in the code on `main` at c9fad314, checked in the files named.
- **Today (#752)**: in PR #752 (owner-only bulk deletes, and transfer halves freed once nobody
  can reverse them), merged on 13 Dec 2026 after this was first written.
- **Today (#762)**: in PR #762, the View only level and the write gate around it.
- **Proposed**: a design. Nothing of it is built.

Every person, household, profile, account and amount in this document is invented. The how-to
for people using the app is [guides/households.md](../guides/households.md).

## 1. Overview

A household lets two or more sign-in accounts work on chosen profiles together. Each person keeps
their own profiles, decides which of them the household may see, and can record money moving
between profiles. The usual case is a couple: two personal profiles stay private, and a shared
Joint profile holds the rent, the groceries and the account both pay into.

Households are part of the cloud version. Local-only data has no members, but two profiles on
one device can still record transfers between them and track who owes whom.

## 2. Concepts

### 2.1 Sign-in accounts: Today

- A sign-in account (`users`) is a person who signs in. It owns profiles.
- Accepting a household invite needs an email address on the account
  (`worker/src/routes/households.ts`, accept route, 400 without one).
- Deleting the account removes its memberships, the invites it sent and the invites sent to its
  address, and deletes any household left with no members (`worker/src/routes/account.ts:128-153`).

### 2.2 Profiles: Today

- A profile holds accounts, transactions, categories, budgets, bills and the rest. It has exactly
  one owner (`profiles.user_id`).
- Each profile has a base currency, and its accounts use it (`worker/src/base-currency.ts`).
- A profile is linked to at most one household (`profiles.household_id`) and has one visibility
  (`profiles.visibility`, section 2.5).

### 2.3 Households: Today

- Tables: `households` (a name of 1 to 80 characters, `created_by`), `household_members`
  (household, user, role, joined_at) and `household_invites`.
- Anyone signed in to the cloud version can create one, and becomes its owner
  (`households.ts`, create route). A sign-in account can belong to more than one household.
- The household card appears only in the cloud version
  (`frontend/src/components/HouseholdManager.tsx`, `isCloud()`).
- When the last member leaves, the household is deleted with its pending invites, and any profile
  still linked to it goes private (`households.ts`, remove route).

### 2.4 Roles: Today, with Proposed changes

| Role   | Today                                                                                                                                                           |
| ------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| owner  | Created the household. Invites. Removes anyone, other owners included. Cannot leave or be removed while they are the last owner and other members remain (400). |
| admin  | Invites. Removes members and admins, not owners (403).                                                                                                          |
| member | Leaves.                                                                                                                                                         |

- An invite grants admin or member (`shared/householdSchema.ts`, `INVITE_ROLES`). Owner comes only
  from creating the household.
- Nothing changes a role or hands ownership over. When the only owner deletes their sign-in
  account, the others stay, with no owner and no admin, and can no longer invite or remove anyone.
- **Proposed:** changing a role, handing ownership over, and several owners per household (maff
  wants several owners later).

### 2.5 Visibility: Today

| Visibility          | Label in the app | What other members get                                                                                               |
| ------------------- | ---------------- | -------------------------------------------------------------------------------------------------------------------- |
| `private`           | Private          | Nothing. The profile is not listed to them. This is the default.                                                     |
| `household_summary` | Totals only      | The profile counts in totals and charts. Record lists leave it out, and asking for its records directly answers 403. |
| `household_view`    | View only        | Every record, to read. Every change answers 403 (Today, #762).                                                       |
| `household_shared`  | View and edit    | Every record, to read and to change, one at a time. The owner-only actions in 6.1 stay with the owner.               |

- The picker lists the levels in this order, each opening the profile a step further, with one
  line each (`frontend/src/components/HouseholdManager.tsx`, `VISIBILITY_LEVELS`):
  - Private: "Only you see it."
  - Totals only: "The household sees its totals and charts, never a single transaction, account or
    bill."
  - View only: "The household sees every record and changes none."
  - View and edit: "The household sees and changes every record. Renaming, emptying, deleting and
    sharing it stay with you."
- maff, 13 Dec 2026, 20:45: "view (read only), then read and write, then totals only as a special
  share". View only came with #762. Before it, Private and View and edit were labelled "Private
  (only you)" and "Household shared (read & write)". The stored values did not change, so no
  profile changed level, and `profiles.visibility` is a plain `TEXT` column with no check
  (migration 0043), so the new value needed no migration.
- Totals only was labelled "Household summary (read-only)" until PR #756. maff, 13 Dec 2026: "if
  its read only? thats weird, the whole dashboard is read only". What the visibility keeps back is
  single records, so the label names what the others get.

What a member of the profile's household may do at each level (`worker/src/profile.ts`,
`MEMBER_VISIBILITIES`; tests in `worker/test/households-view-only.test.ts`). The owner may do all
three at every level.

| Level         | Totals and charts (`summary`) | Records (`read`)       | Changes (`write`)                               |
| ------------- | ----------------------------- | ---------------------- | ----------------------------------------------- |
| Private       | No                            | No                     | No                                              |
| Totals only   | Yes                           | 403 with `summaryOnly` | 403 with `totalsOnly`                           |
| View only     | Yes                           | Yes                    | 403 with `viewOnly`                             |
| View and edit | Yes                           | Yes                    | Yes, one record at a time; owner-only acts: 6.1 |

- The refusals are sentences in `shared/householdAccess.messages.ts` (`HOUSEHOLD_ACCESS`), so the app
  can show them as they come. `summaryOnly` has the code `summary_only` beside it, by which the app
  knows it. `viewOnly` reads "This profile is shared with you as View only. Ask its owner for View
  and edit." and `totalsOnly` "This profile is shared with you as Totals only. Ask
  its owner for View and edit." Before #762 a write to a Totals only profile answered "Profile
  does not belong to this user, or is invalid", and Quick add showed that sentence after the
  person had filled in the entry. A profile the person cannot see at all
  answers `profileGone`, with the code `profile_gone`.
- The budget alerts of a View only profile reach a member in full, as the owner gets them
  (`worker/src/routes/budgets.ts`); Totals only gets the one pair of totals in 6.5.

- Only the profile's owner changes it, and only into a household they belong to
  (`households.ts`, visibility route).
- Joining a household shares nothing. Membership reaches only the profiles their owners linked to
  that household (`worker/src/profile.ts`, `canAccessProfile`).
- API tokens and the MCP server reach only the token owner's own profiles, never a shared one
  (`worker/src/mcp/rpc.ts`, `resolveProfile`; `worker/src/routes/v1.ts`, `capabilityRefused`).
- How this compares with owner labels and per-account hiding in other finance apps: 11.1.

### 2.6 Joint accounts: Today, an account inside a shared profile

- Every account belongs to one profile (`accounts.profile_id`). No account is shared on its own,
  and none has two owners.
- A joint account today is an account in a profile shared as View and edit: for example a
  profile called Joint with an account called Joint bills. Every member reads and writes it. The
  profile still has one owner, who alone can delete it or reset its data.
- **Proposed, open:** sharing one account apart from its profile, or owning it jointly. See
  section 9 and open question 7.
- **Proposed, an option:** an owner label per account (mine, yours or ours). Each transaction takes
  its account's label and can be given another one by hand, so a household view can be filtered by
  whose money it is. Copilot works this way, and Monarch is reported to (unverified). A label hides
  nothing, so it would sit beside visibility, never stand in for it (11.1).

### 2.7 Transfers between profiles: Today

- A transfer between two profiles is two rows sharing one `transfer_group_id`: an expense in the
  sender's profile and account, and an income in the receiver's. Both balances move in the same
  batch (`worker/src/routes/transfers.ts`, create route).
- Recording one needs write access to both profiles (`transfers.ts:93-94`) and the same currency
  on both accounts (`transfers.ts:137-142`). It works between two of your own profiles too, with
  no household, in both the cloud and the local-only version.
- So a profile shared with the person as View only or Totals only is never a side. The form
  offers only the accounts of their own profiles and of those shared with them as View and edit, and
  Record transfer shows once there are two such profiles (Today, #762). Under To it offers only
  accounts of another profile in the same currency (`frontend/src/features/profileTransferForm.ts`).
- Roles, with their labels in the app, for a transfer from Ana to Ben:

  | Role            | Label              | Effect                                                                |
  | --------------- | ------------------ | --------------------------------------------------------------------- |
  | `standard`      | Moved, nobody owes | Moves money. Who owes whom ignores it.                                |
  | `borrowed`      | Ben borrowed it    | The receiver now owes the sender the amount.                          |
  | `reimbursement` | Ana paid Ben back  | Pays back: what the sender owed the receiver goes down by the amount. |

  Borrowed and Reimbursement transfers get a category of that kind in each profile, created on
  first use. Standard transfers get none.

- **Reversing** removes both rows and moves both balances back, all or nothing
  (`transfers.ts`, delete route). Two reversals of the same transfer racing each other move the
  balances once; the one that loses writes nothing and answers 409.
- **One half on its own.** Editing a half (anything but its notes and the reconciled mark) or
  deleting it is refused with 409 and a message that points to Who owes whom while anyone can still
  reverse the transfer (#752; before it, always).
  Reversing needs write access to every profile the transfer touches (2.5), so it stays possible
  while one person can write all of them. That holds for a member who could never reverse it
  themselves too: the link is still connected. Once nobody can (the last person who could write
  both sides left the household or was removed, or a profile went private, totals only or view
  only so that no one writes both, or the other half is gone), editing or deleting your own half
  goes through,
  and the link is dropped on both halves. The other half keeps every other value, so nothing else
  in the other profile changes.
- **Wiping a profile** (resetting it, deleting it, deleting all its transactions, or a backup
  restore that replaces it) turns the other half into an ordinary transaction
  (`worker/src/profileData.ts`, `unlinkTransferHalvesOutside`; local-first `idb.ts`).

### 2.8 Who owes whom: Today

- For each pair of profiles, every Borrowed or Reimbursement transfer moves the sender's position
  up by its amount; Standard transfers are left out (`shared/crossProfileTransfer.ts`,
  `computeInterProfileBalances`). Example: Ana's profile sends Ben's 300 as Borrowed (Ben owes
  Ana 300), then Ben's sends Ana's 120 as Reimbursement. Ben owes Ana 180.
- Only transfers whose two halves you can read are counted and listed.
- At zero the card says "All settled between profiles."
- Limits today: amounts are labelled in the active profile's currency, even for a pair in another
  currency; and the list of transfers you can reverse shows the 8 most recent
  (`HouseholdManager.tsx`, `groups().slice(0, 8)`).
- Who owes whom stores nothing of its own. The Worker and local-first work it out from the transfer
  rows on every request (`worker/src/routes/transfers.ts`,
  `frontend/src/core/storage/handlers/transfers.ts`), so a reversal or a dropped link shows at once.
  A row derived later, such as a settle-up entry or a balance adjustment, has to name the rows it
  came from and change with them. Splitwise's balancing entries do not, and go stale when the
  payment behind them is edited (11.3).
- A Borrowed transfer does what YNAB's tracking account for a loan to a person does: it keeps a
  running balance per pair, and zero means paid (11.3).

### 2.9 Netting in the household view: Today

- When a view spans several profiles, a transfer whose halves sit in two or more of the selected
  profiles counts as neither spending nor income. Balances stay as they are
  (`worker/src/cross-profile-netting.ts`; `shared/crossProfileTransfer.ts`,
  `internalTransferGroupIds`).
- The Worker applies this in the dashboard, analytics, reports, tag totals and transaction routes;
  local-first in its reports, tag rules and transactions handlers, and the Transactions page.
- In a view of one profile, its half counts as that profile's spending or income.
- None of the other finance apps we checked documents netting a transfer between two partners'
  profiles. This part of households is our own design, with no product to copy. Test it early
  (11.2).

## 3. Views

### 3.1 Your own profiles: Today

The household chip at the foot of the Orbit rail shows the profiles in view. Its popover lists
your profiles and the ones shared with you: a checkbox adds a profile to the view, and a name makes
that profile the only one in view and the primary. New entries go to the primary profile
(`frontend/src/components/OrbitRail/RailHousehold.tsx`).

### 3.2 The household view: Today

- Two or more profiles in view make the household view. Lists and totals combine them, transfers
  inside the selection are netted (2.9), and a totals-only profile adds to totals and charts but
  never to a record list.
- Settings, Household has the Profiles card: which profiles show together, with Select All, and
  their totals (`frontend/src/features/settings/HouseholdSection.tsx`).

### 3.3 The household manager: Today under Settings, Household

Settings, Household (`features/settings/HouseholdSection.tsx`, the manager is
`components/HouseholdManager.tsx`) holds:

- **Who owes whom**: the balances, Record transfer (with two or more profiles the person can
  change), and Recent cross-profile transfers, each with Reverse where the person can
  change both sides, and "Reversing it needs View and edit on both profiles." where they cannot.
- **Multi-user households & sharing** (cloud only): Create household; Pending invitations, with
  Accept and Decline, for invites sent to your confirmed address; Your households, with members,
  role badges, Leave and Remove; Invite member (email, Member or Admin, Send invite), and Pending
  invites with Revoke; and Profile visibility for each profile you own, under the four levels and
  their lines (2.5). The household picker in Profile visibility names the other members next to
  each household. A link ending in `&household=<id>` opens Exports with that household in view.
- **Danger Zone**: delete all transactions, reset categories, reset profile data.

**Proposed placement.** Exports is where data leaves the app, and nobody looking for "add my
partner" looks there. Options:

1. A Household page, opened from the household chip's popover (a "Manage household" row), with
   members and invites, profile visibility and Who owes whom. Who owes whom also appears as a card
   on the household view's dashboard. Settings keeps a link to the page.
2. A Settings tab of its own, called Household.

Recommendation: option 1. The chip already stands for the household, and the page sits one tap
from the view it changes.

## 4. Linking two sign-in accounts

### 4.1 Today: the email invite

1. Ana (owner or admin) enters Ben's email and a role under Invite member, then Send invite.
2. The server emails ben@example.com. The mail carries no secret and no link that grants anything:
   it says that ana@example.com invited him to a household, as a member or an admin, and asks him
   to sign in with that address. It leaves out the household name and Ana's username, which are
   text Ana typed: the mail goes to any address an owner or admin enters. Its subject and headline
   are fixed. The response says whether the mail went out (`email_sent`); the invite stands either
   way.
3. Ben signs in with ben@example.com (or signs up with it and confirms it). The invite waits in
   Activity and under Pending invitations, now with the household name and who sent it. He chooses
   Accept or Decline.
4. Ben is a member as soon as he accepts. Ana gets a mail and an Activity entry that name
   ben@example.com and the household, and link to its members in Settings, where Remove is next to
   his name. The Activity entry stays for two weeks, or until Ben is no longer a member.

What the server enforces (`worker/src/routes/households.ts`, the invite, inbox, accept, decline,
revoke and joins routes):

- No secret leaves the server. Each invite still stores the SHA-256 hash of 24 random bytes, which
  only the legacy token route (`POST /api/households/invites/accept`) can match.
- An invite lasts 48 hours (410 after that) and works once (409 the second time, also after the
  person has left again).
- Only a signed-in account whose confirmed address is the invited one sees, accepts or declines it.
  Any other account gets 404 for that invite id, the same answer as for an id that does not exist.
  An unconfirmed account gets 403 with `EMAIL_UNCONFIRMED`.
- Inviting someone who is already a member answers 409. A new invite to the same address replaces
  the pending one.
- An owner or admin can revoke a pending invite. Invites die with their sender: when the sender
  leaves, is removed or is no longer an owner or admin, their pending invites stop working.
- One household name per person (#798) holds on accept too: if Ben already belongs to a household
  whose name matches, accepting answers 409 and the invite stays pending. Names are compared after
  normalising (NFKC, format characters removed, whitespace collapsed, trimmed) and folding case.
- Rate limits, per hour unless noted: invites 20 per IP, 10 per sender and 25 per sender a day,
  3 per invited address and 5 per invited address a day (address variants with `+tag` or a
  trailing dot count as one); creating households 10 per account and 30 a day; accepting and
  declining together 30 per account; revoking 60 per account; reading the inbox and the joins list
  600 each per account.

Known gap: the invite follows the address, not the account. Another account that later confirms
the same address can accept within the 48 hours.

**Proposed: the inviter approves the join.** Today Ben joins the moment he accepts, and Ana only
hears about it afterwards. Proposed: accepting creates a join request instead, Ana sees "Ben
(ben@example.com) wants to join Linden Street 4" with Approve and Decline, and only Approve creates
the membership (HH-109, HH-110). This is the step HH-157 and HH-158 describe for pairing, and both
flows would share it.

### 4.2 Proposed: one pairing code, three ways to use it

Pairing a phone with a TV is the model: one side shows a short code and a QR code, the other
types or scans it, and access waits for an approval. The reference pattern is the OAuth device
authorization grant, [RFC 8628](https://www.rfc-editor.org/rfc/rfc8628): a short code that people
read and type, a long secret for machines, and a link that carries the code for scanning
(`verification_uri_complete`, section 3.3.1).

**The flow.**

1. Ana opens the household and chooses Invite someone. The server creates a pairing for Ana's
   household: a secret of at least 128 random bits and a short code. Both stay valid for 10
   minutes and work once.
2. Ana's screen shows three ways in, all for the same pairing:
   - **A QR code** to scan in person. It encodes `https://<app>/join#p=<secret>`.
   - **A code to read aloud**: 8 characters from the base-20 alphabet `BCDFGHJKLMNPQRSTVWXZ`
     (RFC 8628, section 6.1: no vowels, so no words, and no characters that look alike), shown
     as two groups of four, such as `KDMW-TPQR`. Ben types it at `/join`. Case does not matter,
     and the dash is optional.
   - **A link** to send remotely: the same URL as the QR code.
3. Ben opens it, signs in or creates an account, and sees who invited him to which household:
   "Ana (ana@example.com) invited you to Linden Street 4". He confirms.
4. Ana sees "Ben (ben@example.com) wants to join" with Approve and Decline. Only Approve creates
   the membership, with the role Ana chose.
5. Nothing is shared yet. Each of them then chooses which profiles the household sees (section 5).

**Requirements** (HH-150 to HH-162 in section 7):

- Single use: the first approved join consumes the pairing.
- Short life: the code and the secret expire within minutes (10 proposed), and a pending request
  expires with them.
- Guessing is rate-limited, per pairing and per signed-in account. RFC 8628, section 5.1: with an
  8-character base-20 code (about 34.5 bits), the rate limit and the code's lifetime together
  should allow only about 5 guesses.
- Ana approves the person by name or email before any access is granted. This also answers the
  phishing case in RFC 8628, section 5.4: a code sent to the wrong person gets nowhere without
  Ana's approval, and Ben sees who invited him before he confirms.
- The secret travels in the URL fragment, never in a query string. Browsers do not send the
  fragment to the server, so it stays out of server and proxy logs and out of Referer headers.
  The join page reads it and sends it in a request body.
- Ana can revoke a pending pairing, and every pairing dies with its sender: when the sender
  leaves, is removed, loses the owner or admin role, or deletes their account.
- Stored as hashes, like today's tokens.

**What a native app adds later:** scanning the QR code with the in-app camera; deep links (app
links and universal links) that open the join screen in the app; and pairing two phones in the
same room without typing (for example over Bluetooth or NFC).

## 5. Linking profiles once in a household

### 5.1 Choosing visibility for each profile: Today

Under Profile visibility, each profile you own gets a visibility and a household. Personal
profiles usually stay Private. Totals only suits a profile whose totals the others may see
but not its records, such as a business profile. View only suits a profile the others should see
in full and leave to you, such as the spending the household plans around.

### 5.2 A joint profile: Today

One person creates a profile (for example Joint), adds its accounts, and sets it to View and edit
in the household. Every member can then read and change everything in it. Its owner stays
the person who created it.

### 5.3 Changing your mind later: Today

- The owner can switch a profile's visibility at any time. Private or another household cuts the
  others off at once; Totals only narrows them to its totals and charts; View only keeps every
  record in sight and stops their changes.
- Transfers already recorded stay, and stay locked while anyone can still reverse them. With #752,
  once a visibility change leaves nobody who can write both profiles, the transfer stops being
  locked: either side may edit or delete their own half, and the link is dropped on both halves.
  Ana taking her own profile private is not enough while Ben's stays View and edit: Ana can
  still write both. View only counts as not writing.

### 5.4 What the other person sees: Today

| Your profile is | The other person                                                                               |
| --------------- | ---------------------------------------------------------------------------------------------- |
| Private         | Does not see it.                                                                               |
| Totals only     | Sees it count in totals and charts. Its records, accounts and bills stay hidden.               |
| View only       | Sees it in their profile list, tagged "view only", with every record, and changes none (#762). |
| View and edit   | Sees it in their profile list and household view, and can read and change every record.        |

## 6. Rules and security

### 6.1 Owner-only actions

| Action                               | Status                                                                    |
| ------------------------------------ | ------------------------------------------------------------------------- |
| Reset profile data                   | Today (`worker/src/routes/profiles.ts`, 403 for anyone but the owner)     |
| Delete a profile                     | Today (`profiles.ts`, `assertOwned`)                                      |
| Clear all data                       | Today: reaches only the profiles you own (`worker/src/routes/exports.ts`) |
| Change a profile's visibility        | Today (`households.ts`, visibility route)                                 |
| Rename a profile                     | Today (`profiles.ts`, `renameProfile`: 404 for anyone but the owner)      |
| Delete all transactions in a profile | Today (#752): 403 for anyone but the owner                                |
| Reset a profile's categories         | Today (#752): 403 for anyone but the owner                                |

A member with write access still edits and deletes one transaction at a time. One owner per
profile for now; several owners are for later (section 2.4).

### 6.2 Reverse only, while a transfer is linked

Both halves are locked while anyone can still reverse the transfer, also for a member who cannot;
reversing is then the way to undo it (2.7). Before #752 a linked half was always locked. The rule, decided on 13 Dec 2026: while the link is connected in the household, the
restrictions apply; once it is broken, either side may change their half.

Sure, an open-source finance app, holds its automatic transfer matcher to the same idea: it pairs
accounts of different owners only when one family member can write every owned side, "so someone
can always unlink the match" (11.2).

### 6.3 Broken links free both halves

A link is dropped on both halves, and nothing else changes on the other half, when:

- a profile holding one half is wiped (Today, 2.7);
- a person edits or deletes their own half once nobody can reverse the transfer (Today, #752).

### 6.4 Leaving or being removed: Today

- The person's profiles linked to that household go private and leave the household. The others
  lose access at once.
- Transfers already recorded stay in both profiles.
- The last owner cannot leave or be removed while others remain.
- A household with no members left is deleted.

### 6.5 Privacy of totals-only profiles: Today

- A totals-only profile adds to aggregate figures (dashboard, analytics, reports) with empty
  detail lists (recent transactions, upcoming bills, accounts). Asking for its records answers
  403 with the sentence `HOUSEHOLD_ACCESS.summaryOnly` and its code (`worker/src/profile.ts`,
  `getProfileId` and `getProfileIds`;
  tests `household-access-integrity.test.ts`, `households-totals-only.test.ts`).
- Its budgets reach a member as one pair of figures: `GET /api/budgets/alerts` answers them the
  month's total budgeted and total spent in budgeted categories, with no single budget or category
  (`worker/src/routes/budgets.ts`). The Dashboard's budget radar reads that pair.
- The CSV export follows the profiles you can read, so a totals-only profile is not in it. A full
  backup covers only your own profiles (`exports.ts`). With such a profile active, Settings >
  Exports shows the reason and Switch to in place of the record exports.

### 6.6 What a member sees on a totals-only profile: Today

The app reads `visibility` and `is_owner` from the profile list, so it knows before it asks
(`frontend/src/core/profileAccess.ts`).

- **Dashboard and Analytics.** Every widget built from totals shows them. Each widget made of single
  records (recent transactions, upcoming bills, budget alerts, recurring payments, the portfolio
  list, the transactions strip, the savings gauge, Analytics' recent transactions) shows a note in
  its place: "The owner shares totals only for this profile, so single transactions stay with
  them." Your next step, which is about the person's own setup, is left out. The profile menu
  tags the profile "totals only".
- **Pages made of records** (Transactions, Budgets, Loans, Goals, Bills, Import, Accounts,
  Categories, Retirement, Housing, Counterparties, Portfolio, Tags, Emergency fund, and Progress,
  whose badges and circles are worked out from the records) show the same reason, "Switch to" the
  person's first own profile, and a link to the Dashboard, instead of asking for records the
  Worker refuses (`RECORD_PAGES` in `frontend/src/App.tsx`).
- **Quick entries.** The add button, Ctrl/Cmd+K, Ctrl/Cmd+Shift+T, N and T open no entry. They
  show `HOUSEHOLD_ACCESS.totalsOnly` with "Switch to" the person's own profile, as on a View only
  profile (6.7; Today, #762).
- **Settings.** The record exports, and About this space with the owner's answers, show the reason
  and "Switch to" in place of their buttons and answers.
- **Drill-downs.** A heatmap day and the calculation details give the reason instead of an empty
  list.
- **Failures.** Each Dashboard widget and Analytics section loads on its own, inside its own
  boundary (`frontend/src/components/WidgetBoundary.tsx`). A read that fails (refused, not found, a
  server error, no network, a timeout, an answer that cannot be read) or a widget that throws shows
  a plain sentence in that widget's place, with Try again where it can help, and the rest of the
  page renders. A page that fails as a whole says "This page didn't load", offers Try again and the
  Dashboard, and keeps the technical detail behind Details. A refusal of single records anywhere
  shows the totals-only page. A failed request never raises the app's crash screen.

### 6.7 What a member sees on a View only profile: Today (#762)

The same profile list fields tell the app (`frontend/src/core/profileAccess.ts`). One write gate,
`frontend/src/components/WriteGate.tsx`, takes every way to change the profile off the screen on
View only and Totals only profiles alike.

- **Profile menu.** The profile is tagged "view only".
- **Pages made of records** (the list in 6.6, Import aside) show every record under one line: "The
  owner shares this profile with you as View only, so you can see everything and change nothing.",
  with "Switch to" the person's first own profile. Nothing that adds, edits, deletes, imports,
  pays, reconciles or categorises is drawn: header and empty-state adds, row actions and bulk
  actions, record forms, and the redesign's add fan. Where the values themselves are the record (the
  retirement plan), they show in disabled fields. Chart options that change no record, such as the
  retirement chart's toggles, stay.
- **Import** is made only of changes, so its page shows "View only for <profile>", the same line,
  "An import adds records, so it needs a profile you can change.", "Switch to" and Open
  Transactions.
- **Quick entries.** The add button stays in its place, dimmed and marked unavailable. A press on
  it, Ctrl/Cmd+K, Ctrl/Cmd+Shift+T, N or T opens no entry: a message shows `HOUSEHOLD_ACCESS.viewOnly` with
  "Switch to" the person's own profile. An entry left open on the profile before closes when the
  person switches to this one.
- **Dashboard and Analytics** show everything; Analytics' "Set budgets" prompts are left out.
- **Settings.** About this space shows the owner's answers in disabled fields, with "The owner
  shares this profile as View only, so its answers are theirs to change." and "Switch to". The
  record exports stay, since they only read.
- **Who owes whom.** Transfers only between profiles the person can change (2.7).
- **Local-first** has no households: a local profile is always its person's own, so the gate never
  engages there. The Worker still refuses every change it does not allow, whatever the app offers.

## 7. Requirements

Written in EARS. Pattern: **U** ubiquitous, **E** event-driven (When), **S** state-driven
(While), **X** unwanted behaviour (If ... then), **O** optional (Where). Tests cite the IDs.

### 7.1 Households and roles

| ID     | Pattern | Requirement                                                                                                                                  | Status   |
| ------ | ------- | -------------------------------------------------------------------------------------------------------------------------------------------- | -------- |
| HH-001 | E       | When a signed-in person creates a household with a name of 1 to 80 characters, the system shall create it and make that person its owner.    | Today    |
| HH-002 | U       | The system shall let a sign-in account belong to more than one household.                                                                    | Today    |
| HH-003 | E       | When an owner or admin removes a member, the system shall make every profile of that member linked to the household private.                 | Today    |
| HH-004 | X       | If an admin tries to remove an owner, then the system shall refuse with 403.                                                                 | Today    |
| HH-005 | X       | If the last owner tries to leave, or is removed, while other members remain, then the system shall refuse with 400.                          | Today    |
| HH-006 | E       | When the last member leaves, the system shall delete the household and its pending invites, and make any profile still linked to it private. | Today    |
| HH-007 | E       | When a sign-in account is deleted, the system shall remove its memberships and its invites, and delete any household left without members.   | Today    |
| HH-008 | E       | When an owner changes a member's role, the system shall apply the new role.                                                                  | Proposed |
| HH-009 | O       | Where a household has several owners, the system shall let any owner hand over or share ownership.                                           | Proposed |

### 7.2 Linking accounts, today's invite

| ID     | Pattern | Requirement                                                                                                                                                                                           | Status   |
| ------ | ------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- |
| HH-101 | E       | When an owner or admin creates an invite, the system shall email the invited address a notice that carries no secret, names the inviter by their confirmed address and leaves out the household name. | Today    |
| HH-102 | X       | If anyone but an owner or admin creates an invite, then the system shall refuse with 403.                                                                                                             | Today    |
| HH-103 | X       | If the invited email already belongs to a member, then the system shall refuse with 409.                                                                                                              | Today    |
| HH-104 | X       | If an invite is accepted after 48 hours, then the system shall refuse with 410.                                                                                                                       | Today    |
| HH-105 | X       | If an invite is accepted a second time, also after the person has left, then the system shall refuse with 409.                                                                                        | Today    |
| HH-106 | X       | If the accepting account's confirmed email differs from the invited address, then the system shall refuse with 404, as for an invite that does not exist.                                             | Today    |
| HH-107 | E       | When an owner or admin revokes a pending invite, the system shall make it unusable.                                                                                                                   | Today    |
| HH-108 | E       | When an invite's sender leaves, is removed or loses the owner or admin role, the system shall make the invites they sent unusable.                                                                    | Today    |
| HH-109 | E       | When a person accepts an invite, the system shall ask the inviter to approve them, by name and email, before it creates the membership.                                                               | Proposed |
| HH-110 | S       | While an accepted invite waits for the inviter's approval, the system shall grant that person no access to the household.                                                                             | Proposed |
| HH-120 | E       | When a person accepts an invite, the system shall email the inviter and add an Activity entry for them, both naming the person's confirmed address and linking to the household's members.            | Today    |
| HH-121 | X       | If accepting an invite would put a person in two households whose names match after normalising, then the system shall refuse with 409 and leave the invite pending.                                  | Today    |
| HH-122 | X       | If an invited address has had 5 invites in a day, then the system shall refuse further invites to it with 429 until the day's window ends.                                                            | Today    |

### 7.3 Linking accounts, proposed pairing

| ID     | Pattern | Requirement                                                                                                                                                                          | Status   |
| ------ | ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------- |
| HH-150 | E       | When an owner or admin starts a pairing, the system shall issue a secret of at least 128 random bits and an 8-character code from `BCDFGHJKLMNPQRSTVWXZ`, both valid for 10 minutes. | Proposed |
| HH-151 | U       | The system shall show the pairing as a QR code, as the code in two groups of four, and as a link, all for the same pairing.                                                          | Proposed |
| HH-152 | U       | The system shall put the pairing secret in the URL fragment, never in a query string or a path.                                                                                      | Proposed |
| HH-153 | U       | The system shall accept the code in any case, with or without the dash.                                                                                                              | Proposed |
| HH-154 | X       | If a pairing is used after it expires, then the system shall refuse it and say that it expired.                                                                                      | Proposed |
| HH-155 | X       | If guesses at a code pass the rate limit for that pairing or that account, then the system shall refuse further attempts for a while.                                                | Proposed |
| HH-156 | E       | When a person opens a valid pairing, the system shall show them who invited them and to which household before they confirm.                                                         | Proposed |
| HH-157 | E       | When a person confirms a pairing, the system shall ask the inviter to approve them, by name and email.                                                                               | Proposed |
| HH-158 | S       | While a join request waits for approval, the system shall grant that person no access to the household.                                                                              | Proposed |
| HH-159 | E       | When the inviter approves, the system shall create the membership with the role chosen at the start and consume the pairing.                                                         | Proposed |
| HH-160 | E       | When the inviter declines, or the pairing expires, the system shall discard the request.                                                                                             | Proposed |
| HH-161 | E       | When the inviter revokes a pairing, or leaves, is removed, loses the owner or admin role, or deletes their account, the system shall end their pairings.                             | Proposed |
| HH-162 | O       | Where the app runs natively, the system shall scan the QR code with the in-app camera and open pairing links in the app.                                                             | Proposed |

### 7.4 Visibility and access

| ID     | Pattern | Requirement                                                                                                                                                                                             | Status       |
| ------ | ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------ |
| HH-201 | U       | The system shall make every new profile private.                                                                                                                                                        | Today        |
| HH-202 | X       | If anyone but a profile's owner changes its visibility, then the system shall refuse.                                                                                                                   | Today        |
| HH-203 | X       | If an owner links a profile to a household they do not belong to, then the system shall refuse with 403.                                                                                                | Today        |
| HH-204 | S       | While a profile is View and edit, the system shall let every member of its household read and change its records.                                                                                       | Today        |
| HH-205 | S       | While a profile is Totals only, the system shall include it in totals and charts for members and leave it out of every record list.                                                                     | Today        |
| HH-206 | X       | If a member asks for the records of a totals-only profile, then the system shall refuse with 403.                                                                                                       | Today        |
| HH-207 | U       | The system shall give API tokens and the MCP server access to the token owner's own profiles only.                                                                                                      | Today        |
| HH-208 | S       | While a member's active profile is Totals only, the system shall show its totals and charts on the Dashboard and in Analytics, and a note saying why in place of each widget made of single records.    | Today        |
| HH-209 | S       | While a member's active profile is Totals only, the system shall show on each page made of single records why it is empty and a way to switch to the member's own profile.                              | Today        |
| HH-210 | E       | When a member asks for the budget alerts of a totals-only profile, the system shall answer the month's budgeted and spent totals and no single budget.                                                  | Today        |
| HH-211 | X       | If one read of the Dashboard or Analytics fails, then the system shall show the failure in plain words in the widgets built from that read only, and render the rest of the page.                       | Today        |
| HH-212 | U       | The system shall keep raw API and exception text off the screen, behind a Details toggle at most.                                                                                                       | Today        |
| HH-213 | S       | While a profile is View only, the system shall let every member of its household read its records and count it in totals and charts.                                                                    | Today (#762) |
| HH-214 | X       | If a member asks to change a View only profile, then the system shall refuse with 403 and say that it is shared with them as View only and to ask its owner for View and edit.                          | Today (#762) |
| HH-215 | X       | If a member asks to change a Totals only profile, then the system shall refuse with 403 and say that it is shared with them as Totals only and to ask its owner for View and edit.                      | Today (#762) |
| HH-216 | S       | While a member's active profile is View only, the system shall show its records, and on each page made of single records say why nothing changes and offer a way to switch to the member's own profile. | Today (#762) |
| HH-217 | S       | While a member's active profile is View only or Totals only, the system shall offer no control that adds, edits, deletes or imports a record.                                                           | Today (#762) |
| HH-218 | E       | When a member presses the add button, Ctrl/Cmd+K, Ctrl/Cmd+Shift+T, N or T on a View only or Totals only profile, the system shall open no entry, say why and offer the member's own profile.           | Today (#762) |
| HH-219 | E       | When a member asks for the budget alerts of a View only profile, the system shall answer every alert, as it does for the owner.                                                                         | Today (#762) |

### 7.5 Transfers between profiles

| ID     | Pattern | Requirement                                                                                                                                                                                                                                 | Status       |
| ------ | ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------ |
| HH-301 | E       | When a person records a transfer between two profiles they can write, the system shall write an expense and an income sharing one group id, and move both balances in one batch.                                                            | Today        |
| HH-302 | X       | If the two accounts use different currencies, then the system shall refuse with 400.                                                                                                                                                        | Today        |
| HH-303 | E       | When a person reverses a transfer, the system shall delete both halves and move both balances back, all or nothing.                                                                                                                         | Today        |
| HH-304 | X       | If two reversals of one transfer race, then the system shall move the balances once and answer 409 to the one that loses.                                                                                                                   | Today        |
| HH-305 | S       | While anyone can still reverse a transfer (one person can write every profile it touches), the system shall refuse to edit (beyond notes and reconciled) or delete either of its halves, with 409, also for a person who cannot reverse it. | Today        |
| HH-306 | E       | When a person edits or deletes their own half of a transfer that nobody can reverse any more, the system shall apply the change and drop the link on both halves, changing nothing else on the other half.                                  | Today (#752) |
| HH-307 | E       | When a profile holding one half is reset, deleted, emptied of transactions or replaced by a restore, the system shall turn the other half into an ordinary transaction.                                                                     | Today        |
| HH-308 | U       | The system shall offer to record a transfer between profiles, and to reverse one, only where the person can change both profiles.                                                                                                           | Today (#762) |

### 7.6 Who owes whom and netting

| ID     | Pattern | Requirement                                                                                                                                    | Status   |
| ------ | ------- | ---------------------------------------------------------------------------------------------------------------------------------------------- | -------- |
| HH-401 | U       | The system shall compute what each pair of profiles owes from Borrowed and Reimbursement transfers only.                                       | Today    |
| HH-402 | U       | The system shall count a transfer in Who owes whom only when the person can read both halves.                                                  | Today    |
| HH-403 | S       | While a view spans several profiles, the system shall count a transfer whose halves sit in two or more of them as neither spending nor income. | Today    |
| HH-404 | U       | The system shall leave account balances as they are when it nets a transfer.                                                                   | Today    |
| HH-405 | U       | The system shall show each amount in Who owes whom in the currency of its transfers.                                                           | Proposed |
| HH-406 | U       | The system shall let the person reverse any linked transfer they can reverse, not only the 8 most recent.                                      | Proposed |

### 7.7 Owner-only actions

| ID     | Pattern | Requirement                                                                                                                           | Status       |
| ------ | ------- | ------------------------------------------------------------------------------------------------------------------------------------- | ------------ |
| HH-501 | X       | If anyone but its owner resets a profile's data, then the system shall refuse with 403.                                               | Today        |
| HH-502 | X       | If anyone but its owner deletes all transactions in a profile, then the system shall refuse with 403 and say that only the owner can. | Today (#752) |
| HH-503 | X       | If anyone but its owner resets a profile's categories, then the system shall refuse with 403 and say that only the owner can.         | Today (#752) |
| HH-504 | U       | The system shall let a member with write access edit and delete single transactions in a shared profile.                              | Today        |

## 8. Scenarios

Given/When/Then, one per task. They double as test cases and as tutorial steps. HH-S02 to
HH-S04 describe the proposed pairing.

**HH-S01 Set up a household** (HH-001)
Given Ana is signed in to the cloud version
When she enters "Linden Street 4" and chooses Create household
Then she is its owner, and her profiles are still private.

**HH-S02 Pair by QR code, in person** (HH-150, HH-151, HH-156 to HH-159)
Given Ana chose Invite someone and her screen shows a QR code
When Ben scans it with his phone, signs in and confirms
And Ana approves "Ben (ben@example.com)"
Then Ben is a member, and no profile of either of them is shared yet.

**HH-S03 Pair by code, read aloud** (HH-151, HH-153, HH-155)
Given Ana's screen shows the code `KDMW-TPQR`
When Ben types "kdmwtpqr" at `/join` within 10 minutes and confirms
And Ana approves him
Then Ben is a member.
And when someone types five wrong codes in a row, they are made to wait before trying again.

**HH-S04 Pair by link, remotely** (HH-151, HH-152, HH-154)
Given Ana sent Ben the pairing link in a message
When Ben opens it 11 minutes later
Then the app says the invite expired and asks him to get a new one.

**HH-S05 Join with today's email invite** (HH-101, HH-104 to HH-106, HH-120)
Given Ana invited ben@example.com as Member
When Ben, signed in as ben@example.com, chooses Accept on the invite in Activity
Then he is a member
And Ana gets a mail and an Activity entry that name ben@example.com and link to the household's members
And accepting the same invite again answers that it was already accepted.

**HH-S06 Share a profile** (HH-204, HH-205)
Given Ana and Ben are in Linden Street 4
When Ana sets her profile Joint to View and edit in Linden Street 4
Then Ben sees Joint in his profile list and can add an expense to Joint bills
And when Ana switches Joint to Totals only, Ben sees Joint only in totals and charts.

**HH-S07 Record a transfer between you** (HH-301, HH-403)
Given Ana can write her profile and Joint, both in EUR
When she records 500 from Everyday to Joint bills as Standard transfer
Then Everyday goes down 500 and Joint bills goes up 500
And the household view of both profiles shows no new spending and no new income.

**HH-S08 Settle up** (HH-401)
Given Ana lent Ben 300 as Borrowed, so Ben owes Ana 300
When Ben records 300 from his profile to Ana's as Reimbursement
Then Who owes whom says "All settled between profiles."

**HH-S09 Leave** (HH-003, HH-306)
Given Ben shares his profile with Linden Street 4 and Ana lent it 300 as Borrowed
When Ben chooses Leave
Then his profile is private again, and Ana no longer sees it
And nobody can reverse the loan any more, so either of them can edit or delete their
own half; if Ana deletes hers, Ben's half stays in his profile as an ordinary income.

**HH-S10 A transfer only one of you can reverse** (HH-305, HH-306)
Given Ana's own profile is Private and Ben's is View and edit in Linden Street 4
And Ana lent Ben's profile 300 as Borrowed
When Ben tries to delete his half
Then the app refuses and points him to Who owes whom, because Ana can still reverse the loan
And once Ben switches his profile to Private, nobody can reverse it, and either of
them can edit or delete their own half.

**HH-S11 Share a profile to see, not to change** (HH-213, HH-214, HH-216, HH-217)
Given Ana and Ben are in Linden Street 4
When Ana sets her profile Everyday to View only in Linden Street 4
Then Ben sees Everyday in his profile list, tagged "view only", and every transaction in it
And Transactions says "The owner shares this profile with you as View only, so you can see
everything and change nothing." with "Switch to Ben Personal"
And no add, edit, delete or import control is offered
And a change sent to the API anyway is refused with "This profile is shared with you as View only.
Ask its owner for View and edit."

**HH-S12 Quick add on a profile you cannot change** (HH-215, HH-218)
Given Ben's active profile is Ana's Everyday, shared with him as View only
When Ben presses the add button, or Ctrl+K
Then no entry opens, and a message says "This profile is shared with you as View only. Ask its
owner for View and edit." with "Switch to Ben Personal"
And on a profile shared with him as Totals only the message says "This profile is shared with you
as Totals only. Ask its owner for View and edit."

## 9. The ledger link

Facts from the linked-transfer and balance plan (L1 to L5, 13 Dec 2026, by the import work):

- Within one profile, a move stays one transfer row: the money leaves `account_id` and arrives in
  `transfer_account_id`, so the two sides always balance. A move recorded twice by imports becomes
  one transfer with two source records.
- Source records (L1, migration 0045) keep each imported row as it came, apart from the editable
  transaction, so editing, linking or deleting never brings a row back on the next import.
- Balance anchors (L3) are an account's booked balance at the end of a day; the gap between two
  anchors and the computed balance is that account's drift.
- **L5, households:** across profiles, the existing two-row group stays, one row per profile, and
  each row carries the source record of the statement it came from. The matcher gains one shape:
  an outflow in one profile and an inflow in another profile of the same household, with the same
  amount, at most 2 days apart. It links them by setting the group id, not by merging rows. A
  transfer into a joint account is such a group: the joint account lives in one shared profile.

Open questions where the two meet:

1. Linking two statement rows into a group writes to both profiles. Should the matcher link only
   when the person importing can write both profiles (as recording a transfer needs), and only
   suggest otherwise? Sure asks for any one family member who can write every owned side, not
   only the person importing (11.2), which is close to the test behind the lock in 6.2.
2. When a link is dropped (a wipe, or an edit of a half nobody can reverse any more),
   each half keeps its own source records. Should a later import be allowed to link the same two
   rows again?
3. Should a household transfer between two profiles of different people need both people's
   confirmation before the matcher links it?
4. Anchors are per account and accounts are per profile. Does a member who can write a shared
   profile also set its anchors, or only its owner?
5. Sharing one account apart from its profile, or owning it jointly (2.6), would change all of the
   above. Is it wanted, or does a shared Joint profile stay the model?

## 10. Open questions for maff

1. Where should the household manager live: a Household page from the chip (recommended) or a
   Settings tab? (3.3)
2. Pairing: is 10 minutes right, and should the inviter's approval replace today's email match,
   or come on top of it? (4.2)
3. Should today's email invite stay next to pairing, or be replaced by the link form of it?
4. Roles: what should an admin do that a member cannot, once roles can change and a household has
   several owners? (2.4)
5. **Resolved on 13 Dec 2026:** both halves stay locked while anyone can still reverse the
   transfer. A transfer recorded from Ana's private profile into Ben's shared one can be reversed
   by Ana, so the link is still connected and Ben's half stays locked too, though he could never
   reverse it. A half is freed only once nobody in the household can reverse the transfer (2.7,
   6.2, HH-305, HH-306, HH-S10).
6. Who owes whom across currencies: one figure per currency, or none until both sides share one?
7. Per-account sharing: should a person be able to share one account of a profile and keep the
   rest private, as Honeydue offers (balances and transactions, balances only, or nothing, plus
   hiding a single transaction)? Or does visibility stay per profile, with an owner label per
   account as the lighter option (2.6, 11.1)? This is section 9's question 5 seen from privacy.
8. **Resolved on 13 Dec 2026, 20:45:** a View only level sits between Totals only and View and
   edit: the household sees every record and changes none (2.5, 6.7, HH-213 to HH-218).

## 11. How other finance apps do it

From the products' own help pages and code, read on 13 Dec 2026. Nothing was tried in the apps.
Monarch's household pages could not be fetched, so its rows rest on a search summary and are
marked unverified. Honeydue's pages are from August 2019.

### 11.1 Whose money, and who sees it

| Product                | Shared unit             | Whose money                                                                                                                                     | Hiding                                                                                                                  |
| ---------------------- | ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| Token Circles          | Profile                 | Each profile has one owner. No labels.                                                                                                          | Per profile: Private, Totals only, View only or View and edit (2.5).                                                    |
| Copilot                | Account and transaction | An account belongs to a member or to the household. A transaction takes its account's owner and can be changed one at a time or in bulk.        | None: "You can't hide specific accounts or transactions from anyone in the household."                                  |
| Monarch (unverified)   | Account and transaction | You, partner or shared. An account's label carries to its transactions, rules can set labels, and an Owners filter covers accounts and reports. | None: the labels show whose an account is and do not hide it.                                                           |
| Honeydue (August 2019) | Account                 | No labels.                                                                                                                                      | Per account: balances and transactions, balances only, or nothing. A single transaction can be hidden from the partner. |
| YNAB Together          | Plan                    | No labels. Members of a shared plan edit every account and transaction.                                                                         | All or nothing per plan.                                                                                                |

Labels and hiding come from different products. Copilot says outright that nothing can be hidden
from household members, and Monarch's labels are reported to hide nothing (unverified). Token
Circles has visibility per profile and no labels. An owner label per account is a proposed option
(2.6); per-account sharing is open question 7.

Sources: [Copilot, Households overview](https://help.copilot.money/en/articles/16543806-households-overview);
[Monarch, Shared Views](https://www.monarch.com/blog/shared-views) and
[Shared Views in Monarch](https://help.monarch.com/hc/en-us/articles/42228648365076-Shared-Views-in-Monarch)
(unverified);
[Honeydue, Will my partner see my bank account balances and transactions?](https://support.honeydue.com/en/articles/3179542-will-my-partner-see-my-bank-account-balances-and-transactions)
and [How to change what my partner can see](https://support.honeydue.com/en/articles/3283211-how-to-change-what-my-partner-can-see);
[YNAB Together](https://support.ynab.com/en_us/ynab-together-B1nS78Cki).

### 11.2 Transfers between partners, and netting

- No product documents netting a transfer between two partners' profiles in a combined view, as
  2.9 does. The nearest is one shared plan or household view in which transfers stay out of
  spending (YNAB; Monarch, unverified). Netting is the new part of households.
- Sure pairs a transfer across owners automatically only when one family member can write to at
  least one side and to every side that has an owner, "so someone can always unlink the match".
  An account with no owner does not block the pairing. This is the rule of 6.2 seen from the
  matcher: a link stays while someone can still undo it.

Sources: [Sure, auto_transfer_matchable.rb](https://github.com/we-promise/sure/blob/main/app/models/family/auto_transfer_matchable.rb)
(code comment above `common_writer_condition_sql`).

### 11.3 Loans and settling up

- YNAB suggests a tracking (asset) account for money lent to family and friends: it opens with
  the amount lent, each repayment is a transfer out of it, and a zero balance means the loan is
  paid in full. A Borrowed transfer between profiles keeps the same running balance per pair, and
  Who owes whom shows it (2.8).
- When a payment settles up, Splitwise writes balancing entries in every group the two people
  share, and "Deleting or editing the payment won't automatically update the balancing entries."
  Who owes whom stores no derived rows today; any added later must name their cause and follow it
  (2.8).

Sources: [YNAB, Tracking loans to family and friends](https://support.ynab.com/en_us/tracking-loans-to-family-and-friends-rkOkPvYPgx);
[Splitwise, What does it mean if I'm fully settled up with my friend?](https://kb.splitwise.com/balances-and-expenses/what-does-it-mean-if-im-fully-settled-up-with-my-friend).

## 12. Sources

- Code on `main` at c9fad314: `worker/src/routes/households.ts`, `worker/src/profile.ts`,
  `worker/src/routes/transfers.ts`, `worker/src/routes/transactions.ts`,
  `worker/src/routes/profiles.ts`, `worker/src/routes/exports.ts`, `worker/src/routes/account.ts`,
  `worker/src/cross-profile-netting.ts`, `worker/src/mcp/rpc.ts`, `worker/src/routes/v1.ts`,
  `shared/householdSchema.ts`, `shared/crossProfileTransfer.ts`,
  `frontend/src/components/HouseholdManager.tsx`, `frontend/src/features/Settings.tsx`,
  `frontend/src/components/OrbitRail/RailHousehold.tsx`.
- PR #740, PR #747 (households), PR #751 (review fixes), PR #752 (owner-only bulk deletes and
  freed halves).
- [RFC 8628, OAuth 2.0 Device Authorization Grant](https://www.rfc-editor.org/rfc/rfc8628):
  sections 3.2, 3.3.1, 5.1, 5.4 and 6.1.
- Section 11: the product pages and code linked there, read on 13 Dec 2026.
