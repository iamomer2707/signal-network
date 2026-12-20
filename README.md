# Signal Network

[Open the dashboard](https://iamomer2707.github.io/signal-network/) · [Data and privacy](https://iamomer2707.github.io/signal-network/privacy.html) · [Leave a public review](https://github.com/iamomer2707/signal-network/issues/new?template=review.yml)

Explore a LinkedIn export, preserve contact details when a newer export has fewer fields, and plan who to follow up with. The public site opens with synthetic data. No installation or account required.

![Signal Network running on generated sample contacts](preview.jpg)

## Start with your own network

1. Select **Add data**. Open a [LinkedIn archive](https://www.linkedin.com/mypreferences/d/download-my-data) containing Connections.csv, a UTF-8 CSV or a vCard. Email import is optional. Use only details you have permission to keep.
2. Review the preview and apply. The first import replaces the sample network. Use **Explore archive** to inspect other CSVs directly without adding their contents to the directory.
3. Use **People** or press **/** to search. Choose a name to edit a record or track outreach. Follow-ups appear in the **Due** view on the day you choose. Sending messages and recording replies are manual.
4. In **Data controls**, download a private backup or choose to remember this workspace. Otherwise, changes are lost on reload. Local storage and backups are unencrypted. Never commit these files or share them publicly.

## Keep details through a narrower export

Import the more complete snapshot first. Matching LinkedIn profile URLs fill gaps, while conflicting companies, titles and emails are shown for review. Unmatched URLs create separate contacts. Shared names without matching URLs require manual review. Check profile changes before overwriting older values. Undo the last import before reloading if needed.

Use a contacts CSV, vCard or **Paste contact updates** to supply details a person has shared. Include one name per block, followed by a role at a company and optional profile URL or email on separate lines. Separate blocks with a blank line. No fields are inferred from outside databases. Missing information cannot be recovered if no authorized source contains it.

## What the dashboard measures

- The map groups titles by keyword. Categories overlap. Lines and dots illustrate clusters and do not represent real connections between other people.
- Message counts match profile URLs in an archive, including group threads. The directory stores counts, never message bodies. Merging keeps the larger historical count. A zero can mean there was no match.
- The ZIP viewer exposes the original CSV columns on demand, including sensitive text. Close the viewer when finished. Raw sheets are excluded from saved workspaces.
- Local reviews and optional activity logging are separate. The activity log holds up to 500 timestamped action labels. Export and clear them from Feedback. GitHub reviews are public only when you submit an issue.

## Run and test

Use Node.js 22 or later. No dependencies are required.

```sh
node --test
node server.js
```

Visit http://127.0.0.1:8787/ or open index.html for the standalone file importer. Use a recent browser with native deflate-raw decompression for ZIP support. UTF-8 files only. Very large archives may exceed safety limits.

## Account access

The public GitHub Pages site is static and has no LinkedIn login or automatic synchronization. An [optional server](CONNECT.md) supports LinkedIn profile display or the separately restricted first-degree connection endpoint on an approved deployment. Signing in alone cannot retrieve the network or a full archive. No password collection, session scraping or automatic outreach.

Signal Network is independent of LinkedIn.
