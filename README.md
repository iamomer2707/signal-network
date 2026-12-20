# Signal Network

[Open the dashboard](https://iamomer2707.github.io/signal-network/) · [Data and privacy](https://iamomer2707.github.io/signal-network/privacy.html) · [Leave a public review](https://github.com/iamomer2707/signal-network/issues/new?template=review.yml)

Explore a LinkedIn export, preserve contact details when a newer export has fewer fields, track outreach on a pipeline board, and inspect network health in a local-first futuristic dashboard. The public site opens with synthetic data—no installation, server, or account required.

![Signal Network running on generated sample contacts](preview.jpg)

## Key features

- **Interactive Network Constellation**: Switch between **Clusters**, **Companies**, and **Outreach** radar modes on an interactive canvas with live hover telemetry and motion pause/play controls.
- **Command Palette (`⌘K` / `Ctrl+K`) & Fast Search (`/`)**: Jump across views, run actions, switch HUD spectrum themes (`Arc Cyan`, `Ultraviolet`, `Solar Amber`), or find contacts instantly.
- **Smart Local Intake & Column Mapping**: Drag-and-drop LinkedIn `.zip` archives, `.csv` exports (with an interactive column mapper for custom spreadsheets), `.vcf` vCards, `.ics` calendar invites, multi-file batches, pasted contact blocks, or scan a dedicated local folder incrementally via SHA-256 fingerprints (`showDirectoryPicker` in supported browsers).
- **Non-Destructive Merge & Role History**: Matching LinkedIn URLs fill empty fields without overwriting existing titles, companies, notes, or reminders; approved profile updates preserve prior titles/companies in a per-contact timeline.
- **People Directory & Signal Scoring**: Compute local relationship signal scores (0–100), pin VIP contacts, attach custom tags and private notes, and run bulk actions (`Add tag`, `Queue to Outreach`, `Export selected CSV`).
- **Outreach Kanban & Triage**: Manage follow-ups across a drag-and-drop or table pipeline (`Saved`, `Invitation sent`, `Sent`, `Replied`, `Meeting`, `Closed`), surface due/overdue alerts, copy offline message draft templates, and dispatch privacy-safe browser reminder notifications with zero contact PII.
- **Network Insights & Duplicate Radar**: Audit profile completeness, connection velocity by quarter, organization concentration, message momentum, and candidate duplicate records.
- **Encrypted Vault Backups (`.signal-enc.json`)**: Export and restore client-side passphrase-encrypted backups using Web Crypto (`PBKDF2-SHA256` + `AES-GCM`).

## Start with your own network

1. Select **Add data**. Open a [LinkedIn archive](https://www.linkedin.com/mypreferences/d/download-my-data) containing `Connections.csv`, a UTF-8 CSV, a vCard (`.vcf`), or a calendar invite (`.ics`). Email import requires explicit opt-in. Use only details you have permission to keep.
2. Review the preview, resolve shared-name matches, and apply. The first import replaces the sample network. Use **Explore archive** to inspect other ZIP CSVs directly in memory without adding them to the directory.
3. Press **`⌘K`** (or **`/`**) to search. Select any contact to edit fields, add tags/notes, review role history, or send them to **Outreach**.
4. In **Data controls**, download an **Encrypted Vault** (`.signal-enc.json`), plain JSON backup, or choose **Remember on this device**. Otherwise, edits stay in memory only. Never commit or publicly share unencrypted backups.

## What the dashboard measures

- Role clusters classify titles by keyword (`Recruiting`, `AI & data`, `Engineering`, `Product`, `Leadership`, `Research`, `Other`). Categories overlap and illustrate clusters rather than external connections between other people.
- Message counts match profile URLs in an archive, including group threads. The directory stores aggregate counts only—never message bodies. Merging keeps the larger historical count.
- The ZIP viewer exposes raw CSV columns on demand while open in memory. Closing it releases raw row references, and raw sheets are excluded from backups and diagnostics.
- Local reviews and optional interaction logging are separate. The activity log holds up to 500 timestamped action labels (no names, emails, or queries). The **Redacted diagnostics** preview strips all contact PII. GitHub reviews are public only when you manually submit an issue.

## Run and test

Use Node.js 22 or later. No packages are required.

```sh
node --test *.test.js
node server.js
```

Visit `http://127.0.0.1:8787/` or open `index.html` via a static server. Use a modern browser with native `deflate-raw` decompression for ZIP support.

## Account access

The public GitHub Pages site is static and has no LinkedIn login or automatic synchronization. An [optional server](CONNECT.md) supports LinkedIn profile display or the separately restricted first-degree connection endpoint on an approved deployment. Signing in alone cannot retrieve the network or a full archive. No password collection, session scraping, or automatic outreach.

Signal Network is independent of LinkedIn.
