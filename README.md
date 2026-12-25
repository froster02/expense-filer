# Expense filer

Personal expense tracker built from bank and card alert emails (INR). Each person signs in with GitHub and sees only their own data.

## Try the dashboard

Run `npm ci` and `npm run dev`. With both Supabase variables unset, the app uses a labeled demo account with synthetic expenses. Edits to sample records reset on reload. Appearance and month selection are stored on the device. Sign-in, Gmail, and database backups require a configured backend.

Run `npm test` with Node 22 or later for import and live refresh tests. Run `npm run build` to build the production bundle.

## How it works

- **Frontend**: static Vite app (`index.html`, `src/`), deployed on Vercel.
- **Auth**: Supabase Auth with the GitHub provider, and optionally Google (`VITE_AUTH_GOOGLE=1`). The avatar in the header opens the account menu: appearance and sign out.
- **Salary**: More › Account › Edit, then Save. Salary contributes zero until configured. A preview shows how profit and savings rate change first. A change applies from this month on or to the whole year, kept per month in `settings/prefs.salaryHist`, so past months keep the salary you had.
- **Budget carry over**: unused budget moves into next month, up to one extra month's limit (Travel and Shopping uncapped). Overspend is not deducted. Resets each January. On by default, switchable overall or per category (`budgets/default.roll`).
- **Who it was for**: each expense is Me, Both or Her. Both is split half each, or by the amounts you enter with Split on that expense. Unlabelled expenses count as Both until you change the usual label on Home (`settings/prefs.whoDefault`), except money sent to people, which starts as Me. Home leads with your own share and says what you paid in total; budgets count your share, while Spend and Available use the full payment. Stored as `who` and `mine` (rupees) in `marks/<msgId>`.
- **Expenses by hand**: Add expense covers what no bank email shows: cash, and anything she paid for. Cash is taken off your ATM withdrawals from the 31 days before it, so it isn't counted twice. What she paid counts in your spending and budgets by your share, but not in Spend or Available. Stored in `hand/<id>`, which email sync never touches.
- **Shared**: a running balance of who owes whom: her share of what you paid, less your share of what she paid. Entries added by hand always count; bank expenses count from a date you choose (`settings/prefs.oweSince`), and ATM withdrawals only once labelled. Settle up records cash paid back. For a bank or UPI payment, set its category to Settle up instead. Settle up rows are neither spending nor income, but do change Available.
- **Sharing with a partner**: Shared › Make an invite link pairs two accounts. The link works once, for 7 days. Entries added by hand, and bank expenses split or labelled after pairing (`share` in `marks/<msgId>`), are copied to the `splits` table: what it was, date, category, total, the partner's share and who paid. The partner's app counts that share as their own expense. Each person can change only what they sent. Nothing else is readable by the other account. While paired, the balance counts only what was sent, so both see the same one.
- **Appearance**: Auto (follows the device), Light, Dark and Eye comfort (warm, low glare). Saved per device.
- **Data**: Supabase Postgres (`supabase/migrations`). Row level security limits every row to its owner, except `splits`, which its sender and receiver can read.
  - `docs`: one row per document (`months/YYYY-MM`, `marks/<msgId>`, `budgets/default`, `hand/<id>`, `rules/<KEY>`, `settings/prefs`, `meta/*`).
  - `docs_history`: every overwrite or delete keeps the previous version (trigger), so nothing is lost by a bad write.
  - `splits`, `partners`, `invites`: see Sharing with a partner. `test/partners.sql` checks who can read and write them.
  - `inbox`: raw alert and statement emails pushed by each person's Gmail script.
- **Gmail**: each person runs a Google Apps Script in their own Google account (More › Connect your Gmail makes it with a personal token). It sends new alerts every 30 minutes to the `ingest` RPC. No Google OAuth app or verification is needed.
- The dashboard shows spending after exclusions and the available amount after expenses and investments. Salary credits are excluded to avoid counting the configured salary twice.
- Receipts can be filtered by merchant, card, category, or amount. CSV exports follow those filters.

## Automatic refresh

Apply `supabase/migrations/0002_live_alerts.sql` once on existing installations. It adds the inbox to Supabase Realtime. The client subscribes to inserts for the current account under the existing row security policy. After a burst of alerts, it reads the inbox and merges transactions by message ID. Conflicting monthly imports retry against the latest version.

While the dashboard is visible, script accounts also check the inbox every minute and on reconnect. The Apps Script still forwards alerts every 30 minutes. Direct Google connections check Gmail every five minutes while the browser token is valid. Tap Sync to check immediately or renew access. Neither mode can receive a bank alert before it reaches its source.

## Setup

1. Apply `supabase/migrations/*.sql` to a Supabase project.
2. Create a GitHub OAuth app (callback `https://<project-ref>.supabase.co/auth/v1/callback`) and enable the GitHub provider in Supabase Auth with its client id and secret.
3. In Supabase Auth URL configuration, set the Site URL to the Vercel URL.
4. Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` on Vercel (see `.env.example`).

```
npm install
npm run dev
```

Supported alert formats: HDFC, Axis, ICICI, HSBC and Pluxee. Other banks need new patterns in `src/parse.js`. Raise `PARSER` there when you add one, so saved emails are read again.

## Gmail via Google sign-in (optional, simpler for users)

Set `VITE_GOOGLE_CLIENT_ID` to a Google OAuth web client id. Users then tap **Connect Gmail** and the page reads alerts with a short-lived `gmail.readonly` token in the browser (no script). Google Cloud setup: enable the Gmail API, OAuth consent screen External in Testing with each user added as a test user and the `gmail.readonly` scope, web client with `https://expense-filer.vercel.app` as an authorised JavaScript origin. In Testing mode Google asks users to re-approve about weekly.
