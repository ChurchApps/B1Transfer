# Migration guide

Start with an export from the old system. Keep the original, take a verified backup of the destination and pause edits during the transfer. On the self-hosted B1 stack, use the stack's `./deploy/b1 backup` command and record its snapshot directory. A full restore replaces other changes made after that snapshot. Use the stack's restore procedure only after reviewing the impact.

## Select a format

| Format | Read | Write |
| --- | --- | --- |
| B1 database | Signed-in church with access to required modules | New records, reviewed links and blank-field merges |
| B1 ZIP | Standard CSV files at archive root, supported photos | People and households, groups, service times, attendance, giving, forms, pickup contacts, custom fields and lists |
| Planning Center | People CSV or ZIP, with Person ID and Household ID | People and household columns only |
| Breeze | ZIP of people, tags and giving spreadsheets | People, available photos, event rows and giving. Event rows do not recreate tags or memberships |
| Tithe.ly | People or giving CSV, combined workbook, or ZIP of people.csv, giving.csv and optional groups.csv | ZIP with people, giving and group membership CSVs |
| CCB / Pushpay | People or giving CSV, or ZIP containing people.csv and giving.csv | ZIP with people and giving CSVs |
| Other people lists | CSV or first worksheet of XLS/XLSX. Google Sheets can export CSV. Choose columns for names, contacts, dates, groups, household names and roles, grade, name tag notes, form answers and custom fields | Choose one of the output formats above |

Vendor exports are projections. Keep the original for omitted fields. Check file headers and whether your destination accepts them before a live cutover. For single-amount formats a split gift produces one row per allocation. A people-only source cannot recreate giving history. Keep IDs as text and use explicit household IDs where available. Avoid grouping by surname alone.

## Review, rehearse and verify

1. Use Preview to check missing links, excluded records, ignored columns, name tag notes over 20 characters and giving totals. Search and edit people or scope a transfer to a campus. Campus selection keeps shared definitions and excludes anonymous donations. Review everything before sharing the resulting file.
2. Test B1 archive writes and reopens an in-memory ZIP. It checks counts, relationships and giving aggregates. Reassigned identifiers can cause differences. Keep the tested ZIP if you want to rehearse or restore those records.
3. With the sibling API and B1Admin self-hosted development checkouts and their dependencies installed, run `npm run rehearse`. Set B1_API_DIR and B1_ADMIN_DIR if the defaults differ. This starts a fresh, seeded SQLite fixture and two loopback servers. Use **synthetic records only**. Open the displayed Transfer and Admin login URLs. Use the demo login displayed in the banner and choose the same church. Import the archive and inspect families, photos, giving, fields and groups in Admin. Stop the launcher with Ctrl+C. Repeat with a fresh instance as needed. The fixture uses demo credentials and is unsuitable for real church records.
4. Open the reviewed archive in the intended environment. Recheck matches against that church. Keeping both creates another person. Linking preserves the existing household and profile. Merging also fills blank phone, email and birth date fields. Both leave custom field values on the existing profile unchanged. New relatives and pickup contacts of a linked person join that person’s B1 household. When linked relatives are in different B1 households, choose one before starting. A person barred from pickup in B1 stays barred. Check excluded contacts before approval. Skipping a person excludes related gifts and other linked rows.
5. Review the church name, change counts and important matches. Start once. Stay in the tab and review the results. Check database counts and download the JSON. Amounts in the report are integer hundredths of the listed currency. The UI shows decimal amounts. Confirm transaction details, sample statements and unsupported fields independently. Missing currency is labeled Unspecified. Keep reports private.
6. Undo tracks confirmed creates and completed merges in this tab, and is also offered when an import stops partway. Records from the request that failed may have been saved without being tracked. Merged fields are restored only if the current values still match the saved result. Never combine B1Admin batch reversal with Transfer undo for the same changes. Review custom fields separately. Failed writes and other users' changes may require backup recovery. Browser activity stores up to 20 format, time and outcome entries shared across accounts on that browser. It cannot resume or reverse a run.

## Repeat a people import

Use Node and run the following from B1Transfer. Store credentials in a protected environment outside source control. Use a different private output directory for each church and provider. Output includes personal data. Keep it out of public folders and source control.

```sh
node tools/people.mjs planning /private/planning
node tools/people.mjs breeze /private/breeze
node tools/people.mjs rock /private/rock
node tools/people.mjs csv /private/combined east.csv west.csv
```

Planning Center uses PCO_ID and PCO_SECRET and reads names, birth date, email and mobile where available. Breeze uses BREEZE_CHURCH (subdomain only) and BREEZE_KEY for the basic people list. Rock uses ROCK_ORIGIN and ROCK_TOKEN. These are read-only adapters tested with simulated responses. Verify against a small authorized export. Provider-specific fields without mappings, family relationships absent from the list and custom data require separate handling.

CSV consolidation recognizes common ID, first and last name, nickname, birthday, phone, email and family headers. Keep the input file order and stable unique IDs unchanged. For ChurchTrac, Elvanto, FellowshipOne, Servant Keeper, Realm, ACS, Shelby, Church Windows or PowerChurch, start with a people CSV and review headers. These use a shared spreadsheet path.

Each snapshot contains people.csv and an index. When records change, changes.csv contains new and changed people since the last **collection**, regardless of whether it was imported. Never discard an unprocessed delta. Removed records are counted, never deleted. Review the resulting CSV through Planning Center Zip in Transfer. Existing matches are suggestions and require review.

### Scheduling

Use an OS scheduler to run the collection command at your preferred interval. For a controlled, new-people-only import, use a private directory of reviewed CSVs and the following optional helper. It drives the normal wizard. Configure TRANSFER_ORIGIN (HTTPS or loopback, without a trailing slash), TRANSFER_CHURCH_ID, TRANSFER_CHURCH_NAME and TRANSFER_SESSION (a private Playwright storage state for an authorized account). Store this file like a password. Restrict access to the owner and never use test session files for real transfers.

```sh
node tools/import-people.mjs /private/reviewed/changes.csv
node tools/import-people.mjs /private/reviewed/changes.csv --apply
```

The first command only checks readiness. The second creates records after confirming the destination, counts, names, IDs, absence of candidate matches and wizard checks. It writes a start marker beside the file before starting, then downloads a report on success. A start marker without a report requires manual reconciliation. Never automatically remove the marker or retry after an interruption. Schedule only the reviewed files you intend to write. Keep updates, household changes, ambiguous matches and donations interactive. No recurring task is enabled by installation.
