# B1Transfer

An import/export/conversion tool for B1

[Migration guide, format coverage and rehearsal](deploy/migration.md)

[The B1 backup file format](deploy/backup-format.md)

[Self-hosting, migration review and local SQLite tests](deploy/self-host.md)

## Get Involved

### 🤝 Help Support Us

The only reason this program is free is because of the generous support from users. If you want to support us to keep this free, please head over to [ChurchApps](https://churchapps.org/partner) or [sponsor us on GitHub](https://github.com/sponsors/ChurchApps/). Thank you so much!

### 🏘️ Join the Community

We have a great community for end-users on [Facebook](https://www.facebook.com/churchapps.org). It's a good way to ask questions, get tips and follow new updates. Come join us!

### ⚠️ Report an Issue

If you discover an issue or have a feature request, simply submit it to our [issues log](https://github.com/ChurchApps/ChurchAppsSupport/issues). Don't be shy, that's how the program gets better.

### 💬 Join us on Slack

If you would like to contribute in any way, head over to our [Slack Channel](https://join.slack.com/t/livechurchsolutions/shared_invite/zt-i88etpo5-ZZhYsQwQLVclW12DKtVflg) and introduce yourself. We'd love to hear from you.

### 🏗️ Start Coding

The app uses the staging APIs unless told otherwise. To use your own, copy `.env.sample` to `.env` and set `REACT_APP_API_BASE`.

1. Install the dependencies with `yarn install`.
2. Run `yarn start` to launch the project.

`yarn test:unit` runs the unit tests and `yarn sample` rebuilds the sample church in `public/`. See the [self-hosting guide](deploy/self-host.md#local-sqlite-browser-tests) for the browser tests.
