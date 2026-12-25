# Migration guide

Start with an export from the old system. Keep the original, take a verified backup of the destination and pause edits during the transfer. On the self-hosted B1 stack, use the stack's `./deploy/b1 backup` command and record its snapshot directory. A full restore replaces other changes made after that snapshot. Use the stack's restore procedure only after reviewing the impact.

## Select a format

| Format | Read | Write |
| --- | --- | --- |
| B1 database | A church on hosted B1 or any [self-hosted server](self-host.md#move-a-church-between-servers) you can sign in to, with access to required modules | New records, reviewed links and blank-field merges |
| [B1 Backup](backup-format.md) (`.sqlite`) | One SQLite file made by this tool | People and households, photos, group, form and pickup contact pictures, notes about people, groups, service times, attendance, giving, campaigns, pledges, recurring gift records, forms, pickup contacts, custom fields and lists |
| Older B1 ZIP | Standard CSV files at archive root, supported photos. Still imports | No longer written |
| Planning Center | People, households and donations | People, household columns and photos |
| Breeze | People, tags (as groups), contributions and notes | People, photos, tags with members, and giving |
| Tithe.ly | People, transactions and groups | People, photos, giving and group membership |
| CCB / Pushpay | Individuals and Transaction Detail | People, photos and giving |
| Elvanto, FellowshipOne, Realm, Servant Keeper, ACS, ShelbyNext, Subsplash, TouchPoint | People and giving | Not written |
| Other people lists | CSV or first worksheet of XLS/XLSX. Google Sheets can export CSV. Choose columns for names, contacts, dates, groups, household names and roles, grade, name tag notes, form answers and custom fields | Choose one of the output formats above |

Vendor exports are projections. Keep the original for omitted fields. Check file headers and whether your destination accepts them before a live cutover. For single-amount formats a split gift produces one row per allocation, with the same payment ID. A people-only source cannot recreate giving history. Keep IDs as text and use explicit household IDs where available. Avoid grouping by surname alone.

### Files from other platforms

Choose all of a platform's files at once, or put them in one ZIP. CSV and Excel both work, and file names do not matter except that a Breeze tags workbook must have "tag" in its name. Columns are matched by header, in any order. Capitals, spaces and underscores make no difference, and title rows above the header are skipped.

- **Families** need a family or household ID. Elvanto has none in some reports, so its **Primary & Spouse Full Names** column is used.
- **Gifts** need a date and an amount. Rows that share a payment ID, donor and date become one gift split across funds. So does one Breeze cell such as `General (160.00), Missions (40.00)` when its amounts add up to the gift.
- **Donors** are matched by ID. Without one they are matched by name, then by email when several people share a name. A named donor who is not in the people file is added. Failed, voided and refunded payments are skipped.
- **Photos** in a ZIP are used when each file is named after the person's ID.
- Preview lists what was skipped and every column B1 will not save.

The vendors do not publish their export columns. These readers follow vendor help pages and public code that reads real exports. Compare the counts and giving totals in Preview with the old system before transferring.

## Review, rehearse and verify

1. Use Preview to check missing links, excluded records, ignored columns, name tag notes over 20 characters and giving totals. Search and edit people or scope a transfer to a campus. Campus selection keeps shared definitions and excludes anonymous donations. Review everything before sharing the resulting file.
2. Test B1 backup writes a backup file and reopens it. It checks counts, relationships and giving aggregates. Reassigned identifiers can cause differences. Keep the tested file if you want to rehearse or restore those records.
3. With the sibling API and B1Admin self-hosted development checkouts and their dependencies installed, run `npm run rehearse`. Set B1_API_DIR and B1_ADMIN_DIR if the defaults differ. This starts a fresh, seeded SQLite fixture and two loopback servers. Use **synthetic records only**. Open the displayed Transfer and Admin login URLs. Use the demo login displayed in the banner and choose the same church. Import the backup and inspect families, photos, giving, fields and groups in Admin. Stop the launcher with Ctrl+C. Repeat with a fresh instance as needed. The fixture uses demo credentials and is unsuitable for real church records.
4. Open the reviewed backup in the intended environment. Recheck matches against that church. Keeping both creates another person. Linking preserves the existing household and profile. Merging also fills blank phone, email and birth date fields. Both leave custom field values on the existing profile unchanged. New relatives and pickup contacts of a linked person join that person’s B1 household. When linked relatives are in different B1 households, choose one before starting. A person barred from pickup in B1 stays barred. Check excluded contacts before approval. Skipping a person excludes related gifts and other linked rows.
5. Review the church name, change counts and important matches. Start once. Stay in the tab and review the results. Check database counts and download the JSON. Amounts in the report are integer hundredths of the listed currency. The UI shows decimal amounts. Confirm transaction details, sample statements and unsupported fields independently. Missing currency is labeled Unspecified. Keep reports private.
6. Undo tracks confirmed creates and completed merges in this tab, and is also offered when an import stops partway. Records from the request that failed may have been saved without being tracked. Merged fields are restored only if the current values still match the saved result. Never combine B1Admin batch reversal with Transfer undo for the same changes. Review custom fields separately. Failed writes and other users' changes may require backup recovery. Browser activity stores up to 20 format, time and outcome entries shared across accounts on that browser. It cannot resume or reverse a run.

## What a B1 backup holds

A backup holds only what the signed-in person may read. Anything left out is listed on screen before the export and again when the file is opened, so make full backups while signed in as someone with full access. The file is not encrypted and can include confidential notes. Keep it private.

- **Recurring gifts** are kept as records only and are never imported. Saving one in B1 changes the donor's live schedule at the payment provider, and the backup does not hold the card or bank details. Ask donors to set theirs up again, or keep the original church's schedule running.
- **Notes** are restored under the name of the person doing the import, with the original author and date as the first line. Notes are not added to a person linked to an existing B1 profile.
- **Photos** of people are inside the file, and so are the pictures of groups, forms and pickup contacts that the church's server stored. Pictures linked from other websites stay links.
- Texting, website, plans, messages, logins, roles and payment settings are not included. For disaster recovery of a whole self-hosted server, use the stack's own backup command.

## Repeat a people import

Use Node and run the following from B1Transfer. Store credentials in a protected environment outside source control. Use a different private output directory for each church and provider. Output includes personal data. Keep it out of public folders and source control.

```sh
node tools/people.mjs planning /private/planning
node tools/people.mjs breeze /private/breeze
node tools/people.mjs rock /private/rock
node tools/people.mjs csv /private/combined east.csv west.csv
```

Planning Center uses PCO_ID and PCO_SECRET and reads names, birth date, email and mobile where available. Breeze uses BREEZE_CHURCH (subdomain only) and BREEZE_KEY for the basic people list. Rock uses ROCK_ORIGIN and ROCK_TOKEN. These are read-only adapters tested with simulated responses. Verify against a small authorized export. Provider-specific fields without mappings, family relationships absent from the list and custom data require separate handling.

CSV consolidation recognizes common ID, first and last name, nickname, birthday, phone, email and family headers. Keep the input file order and stable unique IDs unchanged. For ChurchTrac, ACS, Shelby, Church Windows or PowerChurch, start with a people CSV and review headers. These use a shared spreadsheet path.

Each snapshot contains people.csv and an index. When records change, changes.csv contains new and changed people since the last **collection**, regardless of whether it was imported. Never discard an unprocessed delta. Removed records are counted, never deleted. Review the resulting CSV through Planning Center in Transfer. Existing matches are suggestions and require review.

### Scheduling

Use an OS scheduler to run the collection command at your preferred interval. For a controlled, new-people-only import, use a private directory of reviewed CSVs and the following optional helper. It drives the normal wizard. Configure TRANSFER_ORIGIN (HTTPS or loopback, without a trailing slash), TRANSFER_CHURCH_ID, TRANSFER_CHURCH_NAME and TRANSFER_SESSION (a private Playwright storage state for an authorized account). Store this file like a password. Restrict access to the owner and never use test session files for real transfers.

```sh
node tools/import-people.mjs /private/reviewed/changes.csv
node tools/import-people.mjs /private/reviewed/changes.csv --apply
```

The first command only checks readiness. The second creates records after confirming the destination, counts, names, IDs, absence of candidate matches and wizard checks. It writes a start marker beside the file before starting, then downloads a report on success. A start marker without a report requires manual reconciliation. Never automatically remove the marker or retry after an interruption. Schedule only the reviewed files you intend to write. Keep updates, household changes, ambiguous matches and donations interactive. No recurring task is enabled by installation.
