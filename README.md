# Expense filer

Personal expense tracker built from bank and card alert emails (INR). Each person signs in with GitHub and sees only their own data.

## How it works

- **Frontend**: static Vite app (`index.html`, `src/`), deployed on Vercel.
- **Auth**: Supabase Auth with the GitHub provider, and optionally Google (`VITE_AUTH_GOOGLE=1`). The avatar in the header opens the account menu: appearance and sign out.
- **Salary**: More › Account › Edit, then Save. A preview shows how profit and savings rate change first. A change applies from this month on or to the whole year, kept per month in `settings/prefs.salaryHist`, so past months keep the salary you had.
- **Budget carry over**: unused budget moves into next month, up to one extra month's limit (Travel and Shopping uncapped). Overspend is not deducted. Resets each January. On by default, switchable overall or per category (`budgets/default.roll`).
- **Appearance**: Auto (follows the device), Light, Dark and Eye comfort (warm, low glare). Saved per device.
- **Data**: Supabase Postgres (`supabase/migrations`). Row level security limits every row to its owner.
  - `docs`: one row per document (`months/YYYY-MM`, `marks/<msgId>`, `budgets/default`, `rules/<KEY>`, `settings/prefs`, `meta/*`).
  - `docs_history`: every overwrite or delete keeps the previous version (trigger), so nothing is lost by a bad write.
  - `inbox`: raw alert and statement emails pushed by each person's Gmail script.
- **Gmail**: each person runs a Google Apps Script in their own Google account (More › Connect your Gmail makes it with a personal token). It sends new alerts every 30 minutes to the `ingest` RPC. No Google OAuth app or verification is needed.
- The page parses inbox emails into transactions on open or on Sync.

## Setup

1. Apply `supabase/migrations/*.sql` to a Supabase project.
2. Create a GitHub OAuth app (callback `https://<project-ref>.supabase.co/auth/v1/callback`) and enable the GitHub provider in Supabase Auth with its client id and secret.
3. In Supabase Auth URL configuration, set the Site URL to the Vercel URL.
4. Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` on Vercel (see `.env.example`).

```
npm install
npm run dev
```

Supported alert formats: HDFC, Axis, ICICI, HSBC and Pluxee. Other banks need new patterns in `parse()` in `src/app.js`.

## Gmail via Google sign-in (optional, simpler for users)

Set `VITE_GOOGLE_CLIENT_ID` to a Google OAuth web client id. Users then tap **Connect Gmail** and the page reads alerts with a short-lived `gmail.readonly` token in the browser (no script). Google Cloud setup: enable the Gmail API, OAuth consent screen External in Testing with each user added as a test user and the `gmail.readonly` scope, web client with `https://expense-filer.vercel.app` as an authorised JavaScript origin. In Testing mode Google asks users to re-approve about weekly.
