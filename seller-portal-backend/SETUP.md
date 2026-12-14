# Seller Portal setup

One-time setup, about 30 minutes. Do every step signed in to Google as
**s2homepartners@gmail.com**.

When you're done:

- Sellers sign in at **buyjacksonvillefl.com/seller-portal.html** with a link
  emailed to them (no password) and see only their own listing.
- Every morning around 5 AM the portal refreshes from your Google Sheet, your
  Flexmls exports, ShowingTime feedback emails and the latest mortgage rates.

This folder is the updater. It does not run from the website host. Paste it into the
Google Sheet (step 5) and publish `firestore.rules` in the Firebase console.
Merging the website pull request does not install the updater, and nothing here
should be treated as live until the owners say go live.

### Secrets (Script properties, never in git)

| Property | Required | What it is |
|---|---|---|
| `SERVICE_ACCOUNT_JSON` | Yes, to publish | Firebase service-account key. Same as step 4. |
| `AIRTABLE_TOKEN` | No | Airtable personal access token with read access to the CRM base only. When it is missing, the Listings tab is left as typed. |
| `AIRTABLE_BASE_ID` | No | Defaults to `app4r2ph79gMCsHnX` (S2 Home Partners CRM). |
| `AIRTABLE_TABLE_ID` | No | Defaults to `tblEYwknqVxtW9yki` (Active Listings). |

The Airtable sync copies address, list price, square feet, status, neighborhood,
MLS number, and seller emails into this private Sheet. It does not request
seller names, phone numbers, offers, notes, or door codes. Emails are used only
to decide who can sign in. They are not written into the report the seller sees.

The Firebase web config in `seller-portal-config.js` (`apiKey`, `authDomain`,
`projectId`, `appId`) identifies the project. It is not a secret. Access is
`firestore.rules`.

### VOW License switch (one step at go-live)

realMLS approved the VOW license on December 11, 2026. The portal still keeps
the switch off, because realMLS has not confirmed that an email link plus a
90-day re-agreement satisfies the username and password rule.

On the **Settings** tab, **VOW License** stays `No`. Competing listings and
recent sales stay off. Change it to `Yes` and choose **Seller Portal > Update
portal now** only after realMLS confirms that sign-in method. That is the only
switch.

While it is `No`, the page shows the seller's own price, status, days on market,
marketing plan, showings, feedback, price history, public mortgage rates, and
public ZIP trends. It does not show other people's active, pending, or sold
listings. After it is `Yes`, those listings are stored separately and the page
shows them only after the seller registers and agrees to the Terms of Use.

### IDX Broker (optional, off)

The seller portal does not use IDX Broker, `search.buyjacksonvillefl.com`, or
widget 182332. Those power the public home search.

Set **IDX Broker** to `Yes` and save script property `IDX_BROKER_ACCESS_KEY`
only if you want the nightly run to fill blank cells on a seller's own row
(price, status, beds, baths, size, days on market, photo, listing link) from
IDX Broker featured listings. The key is created in the IDX Broker control
panel under Home > Access Control. Do not put it in the repo.

Documented API limits, from IDX Broker's own docs (May 2026 support article and
the developer site): the API does not provide MLS-wide search, lookup by MLS
number, or sold comps. It returns featured listings for the agents on the
account. Platinum accounts are limited to 500 requests an hour, Lite to 300.
One nightly call is inside either limit. The API is included with an active
IDX Broker account; this draft does not change the plan. Which plan the team
is on was not verified.

Nearby active listings and sold comps do not come from IDX Broker. Sold comps
should come from a realMLS/Flexmls Spark VOW feed once that credential exists,
because the feed can carry internet-display flags and sold status. Until then,
the Flexmls CSV export remains the coded source. A CSV cannot honor an
internet opt-out unless the export includes that column.

### Rules this draft does not fully meet

Checked against realMLS Rules and Regulations, Section 14 (file dated 260101)
and Section 15:

- Section 14.3 requires a username and password, and Section 14.20 says the
  password is reconfirmed or changed every 90 days. This portal uses a verified
  email link instead, and asks the seller to agree again every 90 days. It does
  not store a password. Ask realMLS whether that satisfies 14.3 and 14.20
  before go-live.
- Section 14.3 also requires an email that confirms the Terms of Use. The
  updater sends that email only after it is installed and a registration has
  been saved. Publishing `firestore.rules` is what allows the page to save the
  registration. Neither step is done in this pull request.
- Section 14.3(i) requires the broker-consumer relationship that state law
  requires, including the listing agreement. The page cannot see that agreement.
  Turn **Show In Portal** on only for a seller who already has one.
- Section 14.6 and 14.15 hide internet opt-outs, Coming Soon, expired, and
  withdrawn listings, and confidential fields such as cumulative days on market
  and the MLS price-change history. The CSV filter runs only when those columns
  are in the export. The seller's own price history on the page is the team's
  record, not that MLS field.
- Section 14.9 requires a refresh at least every three days. The nightly run
  meets that if it is installed. The page hides MLS rows older than three days.
- The realMLS data-products page says a VOW feed includes three years of sold
  data. Section 14 itself does not state that number. This portal shows sales
  from the last 90 days only.

Each shown listing gets a `Portal Token` (64 hex characters). The private link
is `https://buyjacksonvillefl.com/seller-portal.html?t=` plus that token. Treat
the token like a password. The page sends `no-referrer` so the token is not
attached when a seller clicks an outbound link.

The pieces:

| Piece | What it does |
|---|---|
| Firebase (Google) | Seller sign-in and the private storage each seller reads from |
| "Seller Portal" Google Sheet | Your back office: listings, marketing plan, feedback, weekly views |
| Apps Script inside the Sheet | The nightly updater (`Code.gs` in this folder) |
| Drive folder "Seller Portal - Flexmls Exports" | Where you drop Flexmls CSV exports for comps and ZIP stats |

---

## 1. Create the Firebase project

1. Go to [console.firebase.google.com](https://console.firebase.google.com) and click **Create a project**.
2. Name it **S2 Seller Portal**. Google Analytics is not needed; you can turn it off.
3. On the project home page, click the **Web** icon (`</>`) to add a web app.
   Nickname: **Seller Portal**. Leave "Firebase Hosting" unchecked. Click **Register app**.
4. Firebase shows a block of code with `firebaseConfig`. You only need four values from it:
   `apiKey`, `authDomain`, `projectId`, `appId`. Send them to Claude, or paste them into
   `seller-portal-config.js` in the website folder. These values are not secret.

## 2. Turn on email-link sign-in

1. In the left menu: **Build > Authentication > Get started**.
2. **Sign-in method** tab > **Email/Password** > turn on **Enable** *and*
   **Email link (passwordless sign-in)** > **Save**.
3. **Settings** tab > **Authorized domains** > **Add domain** > `buyjacksonvillefl.com`.

> Firebase's free plan limits how many sign-in emails can go out per day (only a
> handful). Sellers stay signed in on their device, so this is usually enough. If
> sellers report the email never arrives, upgrade the project to the pay-as-you-go
> **Blaze** plan (Settings > Usage and billing). At this size it typically costs $0.

## 3. Create the database and lock it down

1. **Build > Firestore Database > Create database**.
2. Location: **nam5 (United States)**. Choose **Start in production mode**.
3. Open the **Rules** tab, delete what's there, paste everything from
   `firestore.rules` (in this folder) and click **Publish**.

## 4. Create the key for the nightly updater

1. Gear icon (top left) > **Project settings** > **Service accounts** tab.
2. Click **Generate new private key** > **Generate key**. A `.json` file downloads.
3. **Treat this file like a password.** Don't email it or put it in the website folder.
   You'll paste its contents into the Apps Script in step 5, then delete the file.

## 5. Create the Sheet and the nightly updater

1. Go to [sheets.google.com](https://sheets.google.com), create a blank spreadsheet, and name it **Seller Portal**.
2. **Extensions > Apps Script**.
3. Delete the sample code in `Code.gs` and paste in everything from `Code.gs` in this folder.
4. **Project Settings** (gear, left) > check **Show "appsscript.json" manifest file**.
   Go back to the editor, open `appsscript.json`, and replace it with the one in this folder.
5. Still in **Project Settings**, scroll to **Script properties** > **Add script property**:
   - Property: `SERVICE_ACCOUNT_JSON`
   - Value: open the key file from step 4 in Notepad, select all, copy, paste.
   - **Save script properties.** Now delete the downloaded key file.
6. Click **Save** (disk icon). In the function dropdown at the top choose **setup** and click **Run**.
7. Google asks for permission. Click **Review permissions** > choose s2homepartners@gmail.com.
   Because this is your own script, Google shows "Google hasn't verified this app": click
   **Advanced > Go to Seller Portal (unsafe)** > **Allow**. It asks for Sheets, Drive, Gmail
   (to read ShowingTime emails) and outside connections (rates and Firebase).
8. The run finishes in a few seconds. The **Execution log** shows the link to the new Drive folder
   **Seller Portal - Flexmls Exports** (also findable in Google Drive); bookmark it. Back in the
   Sheet, the new tabs appear and a **Seller Portal** menu is at the top (refresh if you don't see it).

## 6. Make sure ShowingTime feedback reaches this inbox

The updater reads ShowingTime emails in **s2homepartners@gmail.com**. If feedback goes to
another address, either add s2homepartners@gmail.com as a notification email in ShowingTime,
or in that other Gmail create a filter (`from:showingtime`) that forwards to
s2homepartners@gmail.com.

Matched emails get the Gmail label **portal-imported**. Emails it couldn't match to a
listing get **portal-unmatched**; add those to the Feedback tab by hand. Once real feedback
emails arrive, send one to Claude so the details (agent, interest level, price opinion)
are picked out more precisely.

---

## Using it

### What fills itself in

| On the seller's page | Where it comes from |
|---|---|
| Status, price, list date, beds/baths, sq ft, MLS # | The seller's own row in the newest Flexmls export (anything you type on the Listings tab wins) |
| Days on market | MLS days on market from the export, plus the days since the export; or counted from the List Date |
| Comps and ZIP stats from the MLS | The Flexmls export |
| ZIP market trends | Realtor.com's free monthly ZIP data, fetched automatically (homes for sale, new listings, pendings, days on market, list prices, price cuts, vs. last year) |
| Photos | Images in the **Seller Portal - Photos** Drive folder named with the Listing ID, or a photo column in the export, or the Photo URL column |
| Mortgage rates | Freddie Mac weekly averages, fetched automatically |

Links to both Drive folders are kept on the **Settings** tab.

### Add a listing (Listings tab)

| Column | What to enter |
|---|---|
| Listing ID | Any short ID, e.g. the MLS number. Used to link every other tab. |
| Show In Portal | `Yes` (set `No` to take it down, e.g. after closing) |
| Address | Full address, e.g. `123 Sample Lane, Yulee, FL 32097` (used to find the home in the export) |
| ZIP | `32097` |
| MLS # | Recommended: the surest way to find the home in the export |
| Status, List Price, List Date, Beds, Baths, Sq Ft | Optional: filled in from the Flexmls export when blank |
| Seller Emails | Each seller's email, separated by commas. Only these emails can see this listing. |
| Photo URL | Optional link to a main photo. Easier: drop photos in the **Seller Portal - Photos** folder named starting with the Listing ID, e.g. `TEST1 01 front.jpg`, `TEST1 02 kitchen.jpg` (shown in name order). |
| Listing Link | Your Flexmls share link |
| Agent Note | A short personal update shown at the top of their page |

Then click the listing's row and choose **Seller Portal > Add marketing plan for selected listing**.
On the **Marketing** tab, change each step's Status to `In Progress` or `Done` (and add a
date or note) as you go. Add or delete steps freely.

### Weekly (about 5 minutes per listing)

1. **Weekly Stats tab:** one row per listing per week: Listing ID, Week Of, Showings, and
   views/saves from your Zillow, Realtor.com and Homes.com agent dashboards.
2. **Flexmls export:** run a search for the listing's ZIP code covering Active, Pending and
   Sold in the last 90 days (similar size and price range works best), **including the
   seller's own listing**. Export to CSV with these columns if available: MLS #, Address,
   Status, List Price, Sold/Close Price, Beds, Baths, Heated Sq Ft, DOM, List Date,
   Close Date, New Construction (and a photo link column if your export view has one). Name the file starting with the
   **Listing ID** (e.g. `0000000 comps.csv`), or with the **ZIP** to share one export across
   listings in the same ZIP, and upload it to the **Seller Portal - Flexmls Exports** folder.
   The newest file wins. Send Claude your first export so the column names can be checked.

### Anytime

- **Feedback tab:** add feedback by hand if it didn't come by email.
- **Settings tab > Market Note:** a short "our take on the market" shown on every seller's page.
- **Seller Portal > Update portal now** refreshes immediately instead of waiting for 5 AM.

### Test it

Add yourself as a test listing with your own email in **Seller Emails**, run
**Update portal now**, then sign in at buyjacksonvillefl.com/seller-portal.html.
To preview the layout with sample data any time: buyjacksonvillefl.com/seller-portal.html?demo
