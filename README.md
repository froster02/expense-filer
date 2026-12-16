# Expense filer

Personal expense tracker built from bank and card alert emails (INR). Each person signs in with GitHub and sees only their own data.

## How it works

- **Frontend**: static Vite app (`index.html`, `src/`), deployed on Vercel.
- **Auth**: Supabase Auth with the GitHub provider.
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
