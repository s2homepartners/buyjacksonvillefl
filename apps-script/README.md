# Paste this into the existing lead Apps Script

The website already posts to one Web App URL. Do not create a new deployment. A new deployment would change the `/exec` address and the site would miss it.

## Main lead script

Project: the Apps Script that serves

`https://script.google.com/macros/s/AKfycbybi0InSUyh5Rw45uFUlwg2t29wzsYxWrcKXWuf9NqH9Nprlf_YZ3htq-x4n0pr_I5p_w/exec`

1. Open that project in the Apps Script editor.
2. Replace the code with `apps-script/Code.gs` from this repo.
3. Project Settings, Script properties, add `FUB_API_KEY`. The value is the Follow Up Boss API key. Do not put the key in the file or in git.
4. Deploy, Manage deployments, edit the existing Web App, Version: New version, Deploy. Access stays "Anyone". The `/exec` URL must be unchanged.
5. Optional: after the first real lead, Script property `LEADS_SHEET_ID` is filled automatically and a spreadsheet named "S2 Website Leads" is created in the script owner's Drive.

Each accepted submission emails s2homepartners@gmail.com. The subject starts with `NEW LEAD:` and includes the form name and page. The message uses the name S² Home Partners Real Estate Team, brokered by Momentum Realty. Reply-To is the person's email. The email lists every field that arrived. The same row is appended to the Leads sheet. Follow Up Boss receives an event with source `buyjacksonvillefl.com` and a tag `Website: ` plus the form name.

Automated blank posts are ignored. A request is ignored when it has no form name (`FormType`, `formType`, or `_subject`) and no name, email, phone, or message, or when its only fields are `url`, `method`, `test`, or `ping`. Those requests do not send an email, add a sheet row, or go to Follow Up Boss. A form that sends a form name is still saved even if the contact fields are blank. The honeypot field `_honey` is still ignored the same way as before.

Gmail still marks mail sent from s2homepartners@gmail.com to itself as read. Add a Gmail filter for the subject `NEW LEAD:` that stars the message and marks it important, or the new subjects will sit in the inbox the same way the old ones did.

## Referral script

The partner map still reads `?action=partners` from the referral Web App. Keep that URL:

`https://script.google.com/macros/s/AKfycby2x9lHcqemSkXvU6GwkUckt1K13C_p4yM1wdO51vCcYHd8OftdXbDtwEj8gFi4B32FLA/exec`

1. Open that project.
2. Replace the code with `referral-backend/Code.gs`.
3. Keep the `SHEET_ID` that is already in the live script. The copy in git still says `PASTE_YOUR_SHEET_ID_HERE`. Pasting over the live ID would disconnect the partner map. Put the live ID back before you save.
4. Add the same Script property `FUB_API_KEY`.
5. Redeploy that existing Web App as a new version. Do not change its `/exec` URL.

Realtor partner signups stay on the Realtor Partners sheet (so the map keeps working) and are sent to Follow Up Boss with tags `Referral Partner` and `Website: Referral Partner`, and stage Sphere. Buyer and seller referral requests stay on the Buyer-Seller Referrals sheet and are tagged `Website: Referral Request`.

## Order

Redeploy both scripts before the website change goes live. Until the new versions are deployed, the site reads the JSON response and shows "Please call or text 434-713-1221 | 850-328-9800" when the old script does not return `{ "ok": true }`.

Do not send a test through the live forms until you are ready for a real email, a sheet row, and a Follow Up Boss person.

## Optional Airtable copy of Get Started leads

The website no longer embeds the Airtable forms. Email, the sheet, and Follow Up Boss still run without Airtable. A copy is pushed only when these Script Properties exist on the main lead project:

- `AIRTABLE_PAT` — personal access token
- `AIRTABLE_BASE_ID` — base id, such as `app4r2ph79gMCsHnX`
- `AIRTABLE_BUYER_TABLE` — table id or name for buyer intake
- `AIRTABLE_SELLER_TABLE` — table id or name for seller and home-value intake

The script writes fields named Name, Email, Phone, and Notes. Those columns have to exist on the tables, or Airtable returns an error that is recorded on the sheet row and in the email. The lead is still emailed and logged. Do not put the token in git.
