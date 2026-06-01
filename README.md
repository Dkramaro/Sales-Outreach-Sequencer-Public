# Sales Outreach Sequencer (SoS)

A self-hosted, multi-step sales outreach engine that lives inside Gmail. SoS is a Google Apps Script project that gives every user their own private CRM (a Google Sheet) and runs sequenced cold-email campaigns directly from a Gmail Add-on sidebar — no SaaS account, no third-party server, no data leaving your Google account.

Think of it as a stripped-down, self-owned alternative to tools like Salesloft, Outreach, or Mixmax. You install it once into your Apps Script, deploy it as a Gmail Add-on, and every operator on your team runs an isolated copy on their own quotas, in their own Drive.

---

## What it actually does

- **Runs 10-step email sequences** from inside Gmail. Each contact is stamped with their current step and a `nextStepDate`; an hourly background job sends or drafts the next email when it's due.
- **Stores every contact in your own Google Sheet** — first/last name, email, company, title, priority, tags, industry, sequence assignment, notes, personal/work phone, call counts, current step, message + thread IDs, reply flags, and reply dates.
- **Detects replies and out-of-office responses** by walking each contact's Gmail thread, then auto-pauses the sequence and labels the thread.
- **Imports contacts from ZoomInfo emails** by parsing the email body (handles Unicode names, multiple ZoomInfo formats, and lets you pick the destination sequence/industry/tags at import time).
- **Exposes a Web App endpoint (`doPost`)** so a companion Chrome extension or any external script can drop contacts straight into your sheet with an API key.
- **Tracks calls per contact** (separate counters for personal vs. work phone numbers).
- **Surfaces account-level context in the compose sidebar** — when you start writing an email, the add-on pulls notes for every other contact at the same company so you can reference what the team already knows.
- **Renders sequence + template analytics** — today's sent emails, total replies, overall reply rate, performance per sequence, performance per template step.
- **Supports per-step PDF attachments per sequence** (each sequence can attach a different PDF on a specific step).
- **Uses a Google Doc as your email signature** so you can format it with images, links, and rich text without touching code.

---

## How it's built

This is a pure Google Apps Script (V8 runtime) project — no Node build, no bundler, no external server. Source is split into numbered `.gs` files so Apps Script loads them in dependency order:

| File | Responsibility |
| --- | --- |
| `01_Config.gs` | Global constants — sheet names, column index map, industry list, page size, default delay |
| `02_Core.gs` | Add-on lifecycle, homepage / contextual / compose triggers, daily trigger setup, onboarding wizard |
| `03_Database.gs` | Spreadsheet creation, schema setup, connection management, action logging |
| `04_ContactData.gs` | Contact CRUD, filtering, stats, fast single-contact lookup |
| `05_ContactUI.gs` | Contact list, contact card, add / edit contact forms |
| `06_SequenceData.gs` | Sequence discovery, sequence sheet creation, template fetch with execution-scoped cache |
| `07_SequenceUI.gs` | Sequence dashboard, per-step contact views |
| `08_EmailComposition.gs` | Placeholder replacement, signature injection, dark-mode-safe HTML wrapping |
| `09_EmailProcessing.gs` | Bulk email loop, batched sheet writes, Step-1 message ID lookup for threading |
| `10_SelectionHandling.gs` | Stateful contact selection across pages (works around CardService checkbox quirks) |
| `11_CallManagement.gs` | Call logging UI + counters |
| `12_TemplateManagement.gs` | Sequence and template editor UI |
| `13_ZoomInfoIntegration.gs` | ZoomInfo email detection, contact extraction, bulk import card |
| `14_Settings.gs` | Settings UI (identity, behavior, attachments, filters), auto-save toggles |
| `15_GmailLabeling.gs` | Synchronous batched Gmail thread labeling |
| `16_SharedActions.gs` | Cross-screen actions (mark complete, end sequence) |
| `17_Utilities.gs` | Formatting, validation, pagination, notification helpers |
| `18_Analytics.gs` | Analytics hub, reply detection, hourly maintenance trigger, thread pre-validation |
| `19_Companies.gs` | Account-level workspace (contacts grouped by company) |
| `19_HelpSystem.gs` | Generates and opens a user-facing Help Google Doc on demand |
| `19_RawMime.gs` | Low-level MIME composition (used for advanced send paths) |
| `20_WebAPI.gs` | `doPost` / `doGet` endpoints for the Chrome extension |
| `Appsscript.json` | Manifest — OAuth scopes, Gmail add-on triggers, timezone, runtime |

---

## Installation

### Prerequisites

- A Gmail or Google Workspace account
- Editor access to your own Apps Script project
- ~15 minutes for first-time setup

### 1. Create the Apps Script project

1. Go to [script.google.com](https://script.google.com) and click **New project**.
2. Name it `Sales Outreach Sequencer`.
3. Delete the default `Code.gs`.

### 2. Add the source files

For each `.gs` file in this repo, in the Apps Script editor click **File → New → Script file**, name it exactly the same (without the `.gs` suffix — Apps Script adds it), and paste the contents.

Files to create (in this order makes things easier to scroll, but order does not matter at runtime):

```
01_Config           06_SequenceData       11_CallManagement       16_SharedActions
02_Core             07_SequenceUI         12_TemplateManagement   17_Utilities
03_Database         08_EmailComposition   13_ZoomInfoIntegration  18_Analytics
04_ContactData      09_EmailProcessing    14_Settings             19_Companies
05_ContactUI        10_SelectionHandling  15_GmailLabeling        19_HelpSystem
                                                                  19_RawMime
                                                                  20_WebAPI
```

### 3. Add the manifest

1. In the Apps Script editor, click the gear icon (**Project Settings**).
2. Check **Show "appsscript.json" manifest file in editor**.
3. Open `appsscript.json` and replace its contents with the contents of `Appsscript.json` from this repo.

The manifest declares the OAuth scopes (Gmail read/modify/compose/send, Sheets, Drive, Docs, user email), enables the Gmail and Drive advanced services, and wires up the three Gmail triggers (homepage, contextual, compose).

### 4. Install as a Gmail Add-on

1. Click **Deploy → Test deployments**.
2. Choose **Application: Gmail Add-on** and click **Install**.
3. Approve the OAuth consent screen.

### 5. First launch

1. Open [Gmail](https://mail.google.com) and refresh.
2. Click the SoS icon in the right-hand add-on sidebar.
3. The Welcome Wizard appears. Click **Create My Database** — this:
   - Creates a private Google Sheet in your Drive
   - Sets up the `Contacts` and `Logs` sheets
   - Creates a default 10-step sequence named `B2B Outreach`
   - Registers your hourly maintenance and reply-detection triggers
   - Adds a few demo contacts so you can test the flow

### 6. Configure your identity

Open **Settings** from the add-on and fill in:

| Setting | Notes |
| --- | --- |
| Your Name / Company / Title | Used by `{{senderName}}`, `{{senderCompany}}`, `{{senderTitle}}` template placeholders |
| Email Signature | Click **Setup Signature** to generate a Google Doc you can edit at any time |
| Delay Days | Days between sequence steps (default: 3) |
| Auto-Send Step 1 | Off = create draft for review, On = send immediately |
| Auto-Send Follow-ups | Off = create drafts for steps 2–10, On = send immediately |

### 7. (Optional) Deploy the Web API for the Chrome extension

If you want to push contacts into SoS from a browser extension or another script:

1. **Deploy → New deployment** → type **Web app**.
2. **Execute as:** *Me*, **Who has access:** *Anyone*.
3. Click **Deploy** and copy the web app URL.
4. In SoS Settings, set a **Web API Key**.
5. Paste both the URL and the key into your client.

Important: Every operator must do their own web app deployment. A shared URL would route contacts into whoever deployed it's spreadsheet.

---

## Daily use

**Add contacts**

- Manually via **Add Contact** in the sidebar
- By forwarding a ZoomInfo contact email to yourself — the add-on detects it and shows an **Import** card
- Via the Web API endpoint from an external tool

**Run a sequence**

1. Open **Contacts**, filter by sequence/status/industry/priority/tags.
2. Check the contacts you want to start.
3. Click **Bulk Email** — SoS replaces placeholders, attaches the per-step PDF if configured, applies your signature, and either drafts or sends per your Auto-Send setting.
4. Once Step 1 lands, the hourly job advances each contact through Steps 2–10 on schedule.

**Reply handling**

- The hourly job scans each active contact's thread, detects new inbound messages, classifies out-of-office responses, and flips the contact's status accordingly.
- When you open a `SoS: Reply Detected` notification email, the add-on offers a one-click reactivation card to re-engage the contact.

**Analytics**

Open **Analytics** in the sidebar for:

- Emails sent today (with company breakdown)
- Reply tracking + reply rate
- Per-sequence performance
- Per-template-step effectiveness

---

## Template placeholders

Available out of the box:

| Placeholder | Source |
| --- | --- |
| `{firstName}` | Contact's first name |
| `{lastName}` | Contact's last name |
| `{email}` | Contact's email |
| `{company}` | Contact's company |
| `{title}` | Contact's job title |
| `{{senderName}}` | Your settings |
| `{{senderCompany}}` | Your settings |
| `{{senderTitle}}` | Your settings |

To add new placeholders, edit `replacePlaceholders()` in `08_EmailComposition.gs`.

---

## Per-user isolation

Every install is fully self-contained:

| Component | Where it lives |
| --- | --- |
| Triggers | Your Apps Script account, running under your OAuth |
| Settings | Your Google user properties |
| Database | A Google Sheet in *your* Drive |
| Emails | Sent from your Gmail, against your Gmail quotas |
| API Key | Stored in your user properties only |

Nothing is shared across teammates, and there is no central server to operate.

---

## Quotas to be aware of

| Resource | Consumer Gmail | Workspace |
| --- | --- | --- |
| Email recipients / day | ~100 | ~1,500 |
| Script runtime / day | ~90 min | ~90 min |
| Triggers per script per user | 20 | 20 |

If you hit the Gmail send cap, raise `EMAIL_QUOTA_LIMIT` in `01_Config.gs` *only* if you're on Workspace — sending past Google's actual limit will bounce.

---

## Configuration knobs

Most things are configurable from the Settings UI. For deeper tweaks, edit `01_Config.gs`:

```javascript
const CONFIG = {
  SPREADSHEET_NAME: "Contacts for Sequencing",
  CONTACTS_SHEET_NAME: "Contacts",
  TEMPLATES_SHEET_NAME: "Email Templates",
  LOGS_SHEET_NAME:    "Logs",
  DEFAULT_DELAY_DAYS: 3,
  SEQUENCE_STEPS:     10,
  EMAIL_QUOTA_LIMIT:  100,
  PAGE_SIZE:          15
};
```

Industry options live in `INDUSTRY_OPTIONS` and `ZOOMINFO_INDUSTRY_OPTIONS` in the same file. Contact column layout is centralized in `CONTACT_COLS` — if you change the sheet schema, update that map and `setupContactsSheet()` in `03_Database.gs` together.

---

## OAuth scopes requested

Declared in `Appsscript.json`:

- Gmail: `gmail.addons.execute`, `gmail.modify`, `gmail.readonly`, `gmail.compose`, `gmail.addons.current.action.compose`, `gmail.addons.current.message.metadata`, `script.send_mail`
- Sheets: `spreadsheets`
- Drive: `drive`, `drive.readonly`
- Docs: `documents` (for the signature doc and help doc)
- Identity: `userinfo.email`
- Runtime: `script.scriptapp`, `script.storage`, `script.external_request`

Everything stays inside the requesting user's Google account.

---

## Troubleshooting

**Sidebar icon doesn't appear in Gmail**
Refresh Gmail (Ctrl+Shift+R). If still missing, reinstall from **Test deployments**.

**Database won't initialize**
Check the `Logs` sheet (if it exists) and the Apps Script execution log. Most failures are quota or scope issues.

**Emails aren't sending**
Confirm Gmail's daily quota isn't exhausted, that the contact has a valid email, and that `nextStepDate` is in the past. Logs go to the `Logs` sheet.

**Replies aren't detected**
Make sure the `dailyMaintenance` / hourly trigger exists in **Apps Script → Triggers**, and that `threadId` is populated on the contact row (it should be after Step 1 is sent).

**"Web App URL won't work from extension"**
Web apps must be deployed as **Anyone** with **Execute as: Me**. Reissuing the URL requires creating a *new* deployment, not editing an existing one (Apps Script quirk).

---

## License

MIT — see [LICENSE](LICENSE).

---

## Contributing

Pull requests are welcome. Suggested workflow:

1. Fork → feature branch
2. Make changes, manually test inside an Apps Script test deployment
3. Keep file headers and the dependency map at the top of each file in sync if you add functions
4. Open a PR

There are no automated tests — Apps Script's runtime + manual sidebar testing is the validation loop.
