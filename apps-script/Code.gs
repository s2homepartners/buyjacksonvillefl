/**
 * Website lead endpoint for buyjacksonvillefl.com.
 *
 * This replaces the Apps Script behind:
 * https://script.google.com/macros/s/AKfycbybi0InSUyh5Rw45uFUlwg2t29wzsYxWrcKXWuf9NqH9Nprlf_YZ3htq-x4n0pr_I5p_w/exec
 *
 * Paste it into THAT existing project and redeploy the same Web App
 * (Manage deployments > pencil > New version > Deploy). Do not create a
 * second web app. The /exec URL must stay the same.
 *
 * Script property FUB_API_KEY: Follow Up Boss API key. Never put the key in this file.
 * Script property LEADS_SHEET_ID: optional. If empty, the first lead creates
 * a spreadsheet named "S2 Website Leads" and saves its id.
 */

var NOTIFY_EMAIL = 's2homepartners@gmail.com';
var BRAND = 'S² Home Partners Real Estate Team, brokered by Momentum Realty';
var FUB_SOURCE = 'buyjacksonvillefl.com';

function doPost(e) {
  try {
    var params = (e && e.parameter) || {};
    if (params._honey) return json_({ ok: true, ignored: 'honey' });

    var formName = params.FormType || params.formType || params._subject || 'Website form';
    var page = params.Page || params.source_page || params.PageUrl || 'unknown page';
    var name = params.Name || params.name || [params.FirstName, params.LastName].filter(Boolean).join(' ');
    var email = params.Email || params.email || '';
    var phone = params.Phone || params.phone || '';
    var isPartner = String(params.formType || '') === 'partner-signup';

    var fubStatus = postToFollowUpBoss_(formName, page, {
      name: name,
      email: email,
      phone: phone
    }, isPartner);

    var airtableStatus = pushToAirtable_(formName, params);
    appendLead_([new Date(), formName, page, name, email, phone, fubStatus + (airtableStatus ? '; Airtable: ' + airtableStatus : ''), JSON.stringify(params)]);

    MailApp.sendEmail({
      to: NOTIFY_EMAIL,
      subject: 'NEW LEAD: ' + formName + ' — ' + page,
      body: BRAND + '\n\nForm: ' + formName + '\nPage: ' + page + '\n\n' + fieldLines_(params) + '\n\nFollow Up Boss: ' + fubStatus + '\nAirtable: ' + (airtableStatus || 'not configured'),
      name: BRAND,
      replyTo: email || NOTIFY_EMAIL
    });

    return json_({ ok: true });
  } catch (err) {
    return json_({ ok: false, error: String(err) });
  }
}

function doGet() {
  return ContentService.createTextOutput(BRAND + ' lead endpoint is running.');
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function fieldLines_(params) {
  var lines = [];
  Object.keys(params || {}).forEach(function (key) {
    if (key.charAt(0) === '_') return;
    lines.push(key + ': ' + (params[key] || '-'));
  });
  return lines.join('\n');
}

function appendLead_(row) {
  var props = PropertiesService.getScriptProperties();
  var id = props.getProperty('LEADS_SHEET_ID');
  var ss;
  if (id) {
    ss = SpreadsheetApp.openById(id);
  } else {
    ss = SpreadsheetApp.create('S2 Website Leads');
    props.setProperty('LEADS_SHEET_ID', ss.getId());
  }
  var sheet = ss.getSheetByName('Leads');
  if (!sheet) {
    sheet = ss.getSheets()[0];
    sheet.setName('Leads');
    sheet.appendRow(['Timestamp', 'Form', 'Page', 'Name', 'Email', 'Phone', 'Follow Up Boss', 'Fields']);
  }
  sheet.appendRow(row);
}

function postToFollowUpBoss_(formName, page, person, isPartner) {
  var key = PropertiesService.getScriptProperties().getProperty('FUB_API_KEY');
  if (!key) return 'skipped: set Script Property FUB_API_KEY';
  var parts = String(person.name || '').trim().split(/\s+/);
  var bodyPerson = {
    firstName: parts[0] || '',
    lastName: parts.slice(1).join(' '),
    emails: person.email ? [{ value: person.email }] : [],
    phones: person.phone ? [{ value: person.phone }] : [],
    tags: isPartner ? ['Referral Partner', 'Website: Referral Partner'] : ['Website: ' + formName]
  };
  if (isPartner) bodyPerson.stage = 'Sphere';
  var payload = {
    source: FUB_SOURCE,
    system: FUB_SOURCE,
    type: 'Registration',
    message: formName + ' — ' + page,
    person: bodyPerson
  };
  try {
    var res = UrlFetchApp.fetch('https://api.followupboss.com/v1/events', {
      method: 'post',
      contentType: 'application/json',
      headers: { Authorization: 'Basic ' + Utilities.base64Encode(key + ':') },
      payload: JSON.stringify(payload),
      muteHttpExceptions: true
    });
    var code = res.getResponseCode();
    if (code < 200 || code >= 300) return 'error ' + code + ' ' + res.getContentText().slice(0, 160);
    return 'ok ' + code;
  } catch (err) {
    return 'error: ' + err;
  }
}

/**
 * Optional. Get Started leads can also land in Airtable when these Script
 * Properties are set. Missing properties skip the push and do not fail the lead.
 * AIRTABLE_PAT, AIRTABLE_BASE_ID, AIRTABLE_BUYER_TABLE, AIRTABLE_SELLER_TABLE
 */
function pushToAirtable_(formName, params) {
  var props = PropertiesService.getScriptProperties();
  var token = props.getProperty('AIRTABLE_PAT');
  var baseId = props.getProperty('AIRTABLE_BASE_ID');
  if (!token || !baseId) return '';
  var buyer = props.getProperty('AIRTABLE_BUYER_TABLE');
  var seller = props.getProperty('AIRTABLE_SELLER_TABLE');
  var table = /sell|value|home value/i.test(formName) ? seller : buyer;
  if (!table) return 'skipped: set AIRTABLE_BUYER_TABLE and AIRTABLE_SELLER_TABLE';
  var fields = {
    Name: params.Name || params.name || '',
    Email: params.Email || params.email || '',
    Phone: params.Phone || params.phone || '',
    Notes: fieldLines_(params)
  };
  try {
    var res = UrlFetchApp.fetch('https://api.airtable.com/v0/' + baseId + '/' + encodeURIComponent(table), {
      method: 'post',
      contentType: 'application/json',
      headers: { Authorization: 'Bearer ' + token },
      payload: JSON.stringify({ records: [{ fields: fields }] }),
      muteHttpExceptions: true
    });
    var code = res.getResponseCode();
    if (code < 200 || code >= 300) return 'error ' + code;
    return 'ok ' + code;
  } catch (err) {
    return 'error: ' + err;
  }
}
