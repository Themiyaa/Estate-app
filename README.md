# Kurunda Estate — Land Management

Real, live-data version of the app: React + Vite + Supabase, installable as a
PWA on Windows (and Mac, Android, iOS — same build works everywhere).

## What's inside

- `src/supabaseClient.js` — connects to your Supabase project
- `src/dataLoader.js` — fetches/writes real data, subscribes to live changes
- `src/Root.jsx` — login screen + session handling
- `src/App.jsx` — the full app (dashboard, lands, transactions, harvest,
  inventory, budget, directory, reports)
- `vite.config.js` — configured with `vite-plugin-pwa` so the build is
  installable

## Run it locally first (optional but recommended)

```bash
npm install
npm run dev
```

Opens at `http://localhost:5173`. Log in with the account you created in
Supabase Authentication. Confirm everything loads and works before deploying.

## Deploy to the internet (so it's real-time and installable)

The simplest free option is **Vercel**:

1. Go to [vercel.com](https://vercel.com) and sign up (GitHub login is easiest).
2. Push this folder to a GitHub repository (or use Vercel's drag-and-drop
   deploy if you don't want to use git — see their docs).
3. In Vercel, click "Add New Project", import the repository.
4. Framework preset: Vercel should auto-detect **Vite**. Leave build command
   as `npm run build` and output directory as `dist`.
5. Click Deploy. You'll get a real URL like `https://kurunda-estate.vercel.app`.

That URL is now live on the internet, backed by your real Supabase database,
with Row-Level Security enforcing who can see what.

## Install it on Windows

1. Open the deployed URL in **Microsoft Edge** or **Chrome**.
2. Look for an install icon in the address bar (a monitor with a down arrow),
   or open the browser menu → "Apps" → "Install this site as an app".
3. It installs like a native app — Start Menu entry, its own window, no
   browser chrome.
4. From then on, opening it always loads the latest deployed version
   automatically (that's the "real-time updates" part — there's no
   reinstalling, ever).

## Adding more people

1. Supabase dashboard → Authentication → Users → Add user (their email + a
   password).
2. Copy their UID.
3. SQL Editor → run (see `assign_user_roles_template.sql` from earlier):
   ```sql
   INSERT INTO app_users (user_id, email, full_name, role, active)
   VALUES ('their-uid', 'their@email.com', 'Their Name', 'Owner', TRUE);
   ```
   Role must be `Owner`, `Manager`, or `Laborer`.
4. They log into the deployed URL with their own email/password.

## Real-time behavior

Transactions, budget lines, harvest entries, and inventory changes made by
anyone, anywhere, appear on every other open device within a second or two —
no refresh needed. This is powered by Supabase Realtime (Postgres change
streams), wired up in `dataLoader.js`'s `subscribeToTable`.

## If something breaks after deploying

Most likely causes, in order of likelihood:
- **Blank screen / "Error"**: open browser dev tools (F12) → Console tab,
  and check for a red error message — usually a Supabase connection or RLS
  issue. Copy the exact error back to me.
- **"No role assigned" message after logging in**: you logged in with an
  account that doesn't have a row in `app_users` yet — run the INSERT above
  for that account.
- **Data looks empty**: double check the migration (`data_migration.sql`)
  actually ran successfully against this same Supabase project.
