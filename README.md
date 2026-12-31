# MyPaisa

A static personal finance dashboard for tracking cash, NPR bank accounts, INR totals, expenses, transfers, and roommate balances.

## Run locally

Open `index.html` in a browser, or serve the repository root:

```bash
python -m http.server 8000
```

Then visit `http://localhost:8000`.

## Data and privacy

The site is static and has no bank connection or live exchange-rate feed. Until Supabase is configured, finance data is stored only in the current browser. The default exchange rate is ₹1 = रू1.6 and can be changed in Settings.

On the Roommates page, add INR items to each person's money list and choose who owes whom. Tick an item when it is settled to record the matching payment in Cash and update that person's balance.

## Enable private cloud sync

Each person has a separate account; finance data is never shared with other visitors. To enable account login and cross-device sync:

1. Create a Supabase project and enable email/password authentication.
2. In the Supabase SQL Editor, run [`supabase-schema.sql`](./supabase-schema.sql). It creates the private per-user state table and row-level security policies.
3. Copy the project URL and **publishable/anon key** into `supabase-config.js`.
4. In Supabase Authentication URL settings, add `https://shijankhanal4-web.github.io/MyPaisa/` as the site URL and an allowed redirect URL.
5. Commit and push the configuration file to `main`, then wait for GitHub Pages to deploy.
6. Create an account on the site and sign in. If this browser already has local finance data, choose whether to import it into the new account.

The Supabase URL and publishable/anon key are public client settings; row-level security protects the records. **Never put a Supabase service-role key in this repository or website.** After setup, each signed-in user reads and writes only their own finance-state row.

## Deployment

For the first deployment, a repository owner must select **Settings → Pages → Build and deployment → GitHub Actions**. Then pushes to `main` run the workflow in `.github/workflows/deploy-pages.yml`. Once the workflow succeeds, the site is published at:

`https://shijankhanal4-web.github.io/MyPaisa/`
