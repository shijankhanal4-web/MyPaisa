# MyPaisa

A static personal finance dashboard for tracking cash, NPR bank accounts, INR totals, expenses, transfers, and roommate balances.

## Run locally

Open `index.html` in a browser, or serve the repository root:

```bash
python -m http.server 8000
```

Then visit `http://localhost:8000`.

## Data and privacy

The app stores balances, transactions, exchange-rate settings, profile details, and snapshots in the current browser's local storage. It has no server-side database, bank connection, or live exchange-rate feed. The default exchange rate is ₹1 = रू1.6 and can be changed in Settings. Avoid using a shared browser profile for personal finance data.

On the Roommates page, add INR items to each person's money list and choose who owes whom. Tick an item when it is settled to record the matching payment in Cash and update that person's balance.

## Deployment

For the first deployment, a repository owner must select **Settings → Pages → Build and deployment → GitHub Actions**. Then pushes to `main` run the workflow in `.github/workflows/deploy-pages.yml`. Once the workflow succeeds, the site is published at:

`https://shijankhanal4-web.github.io/MyPaisa/`
