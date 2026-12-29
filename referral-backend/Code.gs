/**
 * S² Home Partners Real Estate Team — Referral Program backend.
 * Paste this into an Apps Script project (either via script.google.com
 * directly, or Extensions > Apps Script inside the Sheet), then deploy
 * as a Web App. See SETUP.md in this folder for the full step-by-step.
 */

// Paste your Google Sheet's ID here — it's the long string of letters
// and numbers in the Sheet's URL, between /d/ and /edit:
// https://docs.google.com/spreadsheets/d/PASTE_THIS_PART/edit
var SHEET_ID = 'PASTE_YOUR_SHEET_ID_HERE';

var NOTIFY_EMAIL = 's2homepartners@gmail.com';
var BRAND = 'S² Home Partners Real Estate Team, brokered by Momentum Realty';

var REFERRAL_SHEET_NAME = 'Buyer-Seller Referrals';
var PARTNER_SHEET_NAME = 'Realtor Partners';

function getSpreadsheet() {
  return SpreadsheetApp.openById(SHEET_ID);
}

function doPost(e) {
  try {
  var params = (e && e.parameter) || {};
  if (params._honey) {
    return json_({ ok: true, ignored: 'honey' });
  }
  var formType = params.formType;
  var ss = getSpreadsheet();
  var timestamp = new Date();

  if (formType === 'referral-request') {
    var sheet = ss.getSheetByName(REFERRAL_SHEET_NAME);
    sheet.appendRow([
      timestamp,
      params.name || '',
      params.email || '',
      params.phone || '',
      params.destCity || '',
      params.destState || '',
      params.buyingOrSelling || '',
      params.timeline || '',
      params.message || ''
    ]);
    var requestPage = params.Page || 'referral.html';
    var requestFub = notifyAndSync_('Referral Request', requestPage, params, false);
    sendNotification('NEW LEAD: Referral Request — ' + requestPage, params, requestFub);
  } else if (formType === 'partner-signup') {
    var pSheet = ss.getSheetByName(PARTNER_SHEET_NAME);
    pSheet.appendRow([
      timestamp,
      params.name || '',
      params.brokerage || '',
      params.email || '',
      params.phone || '',
      params.city || '',
      params.state || '',
      params.license || '',
      params.areas || '',
      params.message || '',
      'Yes' // Display on map — change to No on any row to hide it from the map
    ]);
    var partnerPage = params.Page || 'referral.html';
    var partnerFub = notifyAndSync_('Referral Partner Signup', partnerPage, params, true);
    sendNotification('NEW LEAD: Referral Partner Signup — ' + partnerPage, params, partnerFub);
  } else {
    return json_({ ok: false, error: 'Unknown referral form' });
  }

  return json_({ ok: true, result: 'success' });
  } catch (err) {
    return json_({ ok: false, error: String(err) });
  }
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function doGet(e) {
  if (e.parameter && e.parameter.action === 'partners') {
    var ss = getSpreadsheet();
    var sheet = ss.getSheetByName(PARTNER_SHEET_NAME);
    var data = sheet.getDataRange().getValues();
    var rows = data.slice(1); // skip header row

    var partners = rows
      .filter(function (r) {
        return r[6] && String(r[10]).toLowerCase() !== 'no';
      })
      .map(function (r) {
        return {
          name: r[1],
          brokerage: r[2],
          city: r[5],
          state: String(r[6]).trim().toUpperCase()
        };
      });

    return ContentService.createTextOutput(JSON.stringify({ partners: partners }))
      .setMimeType(ContentService.MimeType.JSON);
  }

  return ContentService.createTextOutput('S² Home Partners Real Estate Team referral backend is running.');
}

function sendNotification(subject, params, fubStatus) {
  var lines = [];
  Object.keys(params || {}).forEach(function (key) {
    if (key.charAt(0) === '_') return;
    lines.push(key + ': ' + (params[key] || '-'));
  });
  var body = BRAND + '\n\n' + lines.join('\n') + '\n\nFollow Up Boss: ' + (fubStatus || 'not sent');
  MailApp.sendEmail({
    to: NOTIFY_EMAIL,
    subject: subject,
    body: body,
    name: BRAND,
    replyTo: params.email || NOTIFY_EMAIL
  });
}

function notifyAndSync_(formName, page, params, isPartner) {
  return postToFollowUpBoss_(formName, page, params, isPartner);
}

function postToFollowUpBoss_(formName, page, params, isPartner) {
  var key = PropertiesService.getScriptProperties().getProperty('FUB_API_KEY');
  if (!key) return 'skipped: set Script Property FUB_API_KEY';
  var full = String(params.name || '').trim();
  var parts = full.split(/\s+/);
  var person = {
    firstName: parts[0] || '',
    lastName: parts.slice(1).join(' '),
    emails: params.email ? [{ value: params.email }] : [],
    phones: params.phone ? [{ value: params.phone }] : [],
    tags: isPartner ? ['Referral Partner', 'Website: Referral Partner'] : ['Website: Referral Request']
  };
  if (isPartner) person.stage = 'Sphere';
  var payload = {
    source: 'buyjacksonvillefl.com',
    system: 'buyjacksonvillefl.com',
    type: 'Registration',
    message: formName + ' — ' + page,
    person: person
  };
  try {
    var res = UrlFetchApp.fetch('https://api.followupboss.com/v1/events', {
      method: 'post',
      contentType: 'application/json',
      headers: { Authorization: 'Basic ' + Utilities.base64Encode(key + ':') },
      payload: JSON.stringify(payload),
      muteHttpExceptions: true
    });
    return res.getResponseCode() + ' ' + res.getContentText().slice(0, 160);
  } catch (err) {
    return 'error: ' + err;
  }
}
