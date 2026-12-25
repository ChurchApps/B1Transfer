# Host B1Transfer yourself

B1Transfer runs as static files at the root of its own origin. It can convert files without signing in. Database transfers require a ChurchApps API with membership, attendance, giving and messaging enabled. Use a dedicated transfer account with permission to read and write the selected data.

## Build

Use the repository's Yarn version via Corepack and a supported Node LTS. From the repository root run the following with your **public browser URLs**.

```sh
yarn install --immutable
yarn postinstall
VITE_API_BASE_URL=https://api.example.org \
VITE_CONTENT_ROOT=https://files.example.org \
VITE_B1_ROOT=https://portal.example.org \
yarn build
```

The API base excludes module names. A value such as `/api` also works if your reverse proxy strips the prefix and forwards that path to ChurchApps. Use HTTPS except on loopback. Never put credentials in these settings. A defined but invalid base fails startup. Omitting the variable entirely uses the original hosted environment. Self-hosted builds disable analytics, Google font links and source maps. The optional content root defaults to `/content` under the API base, which is where a server that keeps files on disk serves them. Set it when files have their own address, as in the example. The B1 link defaults to the current origin. Rebuild after changing settings.

Publish only `build/`, including the local language files under `apphelper/`. Existing static hosts must rewrite app routes such as `/login` to `/index.html`. For a separate API origin allow the exact transfer origin in API CORS, including Authorization, Content-Type, X-Batch-Id and the required methods. Use a separate hostname from other applications to isolate browser storage.

## Move a church between servers

Sign in to one B1, load the church, then choose **B1 Database** again as the destination and sign in to the other. Each side can be hosted B1, the server this copy was built for, or any API address. Either of these works:

- On your own copy, choose **Hosted B1** or **Another server** wherever you pick a church.
- On the hosted app, choose **My own server** and enter your API address, such as `https://church.example.org/api`. Your API must be on HTTPS and allow the hosted app's origin in CORS.

The app checks `/health` at the address before it asks for a password. People, giving and pictures pass through the browser, so keep the tab open. To move without both servers online, use a [B1 Backup](backup-format.md) file.

Person photos are copied, and the pictures of groups, forms and pickup contacts are uploaded to the new church's gallery. The importing account needs permission to edit content for those uploads. Google and Microsoft sign-in are offered only for the server a copy was built for.

## Serve the build

One example binds the provided nginx configuration to loopback. Put an HTTPS reverse proxy in front. Do not record authorization headers or SSO query parameters in logs. If using same-origin API or file paths, route them at the outer proxy before forwarding other requests to nginx.

```sh
docker run --rm -p 127.0.0.1:3102:8080 \
  -v "$PWD/build:/usr/share/nginx/html:ro" \
  -v "$PWD/deploy/nginx.conf:/etc/nginx/conf.d/default.conf:ro" nginx:alpine
```

Open `/login` directly and verify network requests use your API. Test the entire transfer with synthetic records in a disposable church before migrating real data.

Serve `.wasm` files as `application/wasm`, which the nginx image above already does. B1 backups load SQLite from the same origin. A content security policy must allow `'wasm-unsafe-eval'` and same-origin workers.

## Review a migration

1. Back up the destination and verify the backup. Sign in before selecting a file for a database import.
2. Use **Detect format from file** or select a format manually. Check the suggestion. A generic spreadsheet requires field mapping. For Planning Center, keep household IDs intact. People without IDs for their households are placed in separate households to avoid combining unrelated families.
3. Preview the data and select categories. Review missing links and email or mobile matches against the destination. By default the tool creates new people. Review [linking, merging and skipped records](migration.md) before continuing. Correct the file before continuing if necessary.
4. During an import you can pause at the next step boundary. Stay on the page. If the browser reports offline at a checkpoint, reconnect and select **Resume import**. A current step can include several requests. A failed write may have committed, so failed writes are never automatically replayed. A closed tab cannot resume.
5. After success or interruption select **Check database counts**. Download a JSON report of before, selected, current, change and difference counts. This check reads the database again without writing. Concurrent edits and generated rows affect totals. Verify actual records before retrying.
6. For a completed import, **Undo Import** attempts to reverse tracked creates and restore reviewed profile updates in reverse order. Only use it before anyone edits the imported records. Batch tracking covers a subset of endpoints. Check B1Admin Settings → Batches when available, check custom fields separately, and verify the results against the backup. Do not run two rollback methods on the same records.

## Local SQLite browser tests

Use a dedicated disposable API fixture and a fresh build. Never aim the tests at a church you use. In separate terminals start the sibling API and the preview, then run the suite.

```sh
(cd ../Api && node --import tsx tools/selfhost/dev.mjs --fixture 19885)
VITE_API_BASE_URL=http://127.0.0.1:19885 yarn build && yarn preview --host 127.0.0.1 --port 19102 --strictPort
API_BASE=http://127.0.0.1:19885 BASE_URL=http://127.0.0.1:19102 yarn test
```

The API must report a disposable SQLite fixture on loopback. These tests create, change and delete demo records. The fixture command requires a sibling checkout with the development fixture tools.
