# Protein tracker

Run from this directory with Python 3 and a recent Node (tested with 24). No build or package installation is needed.

```sh
node --test
python3 -m http.server 8080 --bind 127.0.0.1
```

Open http://127.0.0.1:8080/ in a modern browser. Use localhost or HTTPS for secure browser APIs. Use the same address and browser profile each time. Storage is local to the origin and unencrypted. Clearing site data loses unsynced changes. Use a trusted personal device and one tab at a time.

Choose a day in the calendar, then Add entry. Amounts scale as quantity × reference protein ÷ reference quantity. Foods contains the seven editable estimates supplied by the user. Changes preserve old logs. In Edit, choose the current food instead of the saved estimate to recalculate. Delete is inside Edit. One target applies to all dates. The ring caps at 100% while the total continues increasing.

## Optional manual sync

1. Create a separate hosted Supabase project. Leave the finance project alone. In SQL Editor run [schema.sql](schema.sql) once. Enable the Data API with public as an exposed schema. Check that protein_logs has RLS enabled, the own_log policy and no other policies. Only authenticated users have API privileges, restricted to their own row.
2. Under Authentication enable email/password, disable public signups and anonymous sign-ins. In Users → Add user → Create new user, enter your own email and a unique password and auto-confirm the verified address you control.
3. From Connect or Project Settings copy the project URL and publishable key to the empty strings in [config.mjs](config.mjs). Use https://PROJECT_REF.supabase.co without a trailing slash and the sb_publishable_ key. Never include a password, database URL, secret or service role key in files.
4. Reload. On the device holding the log choose Sync · local → Upload, enter that account and confirm. On a second device choose Download with the same account. Each action authenticates afresh. The app keeps no password or token in local storage. A successful transfer binds that local copy to the account. Use a separate browser profile for another account.
5. Download before editing on another device and upload after editing. Saved · vN is the last exchanged version, not a live check. Unsynced means local edits are pending. Transfers replace the full destination including foods and target. There is no automatic merge. Stale uploads are blocked. If versions differ, record local changes separately, download the latest copy, reapply changes and upload. A failed network response can leave an upload unconfirmed. Check the other device before proceeding.

## Optional GitHub Pages

Create a new repository for this folder, commit these files at the root of main and push. In Settings → Pages choose Deploy from a branch → main → / (root) → Save. Use the generated HTTPS address. Paths are relative. GitHub project sites under one hostname share browser storage access. For isolation from other sites use a dedicated hostname or separate Pages account. Localhost data does not migrate automatically. Upload from localhost first and download on Pages.

## Verification

Node tests use simulated network responses. For a browser check in a fresh profile, select December 31, save 2 eggs and verify 12 g and 88 g remaining. Reload and reselect the date. Set target to 12, check green progress, then edit or delete the entry. Try editing a reference and check that existing entries retain their values. Check January navigation and the phone layout.

After remote setup verify a round trip between two browsers. Edit both from the same revision and confirm the second upload fails. In Supabase verify that an unauthenticated Data API request cannot read the table and a second authenticated account cannot see or update the first account's row.

Reference material includes the [finance README](https://github.com/07Prajwal/finance), [Supabase keys](https://supabase.com/docs/guides/api/api-keys) and [row security](https://supabase.com/docs/guides/database/postgres/row-level-security).

### Public file checklist

For 07Prajwal/protein-tracker the default project URL is https://07prajwal.github.io/protein-tracker/. Publish only these files from the root, including the hidden .nojekyll marker to skip Jekyll processing.

- index.html, style.css, app.mjs, model.mjs, sync.mjs and config.mjs are the runtime files.
- README.md, schema.sql and tracker.test.mjs are also public in a root deployment.
- .nojekyll is public in the repository. Treat it as public even if the host filters dotfiles.

Use a fresh repository and inspect the staged files before committing. Keep exports, credentials, local backups and personal records out of the repository. Anyone can read the project URL, publishable key and starter estimates. Keep RLS enabled and review new tables and grants before exposing them. If your first upload already succeeded locally, select Download on the new Pages origin before logging there. Do not enter a password on an untrusted origin.
