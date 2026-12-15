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
 *
 * Blank automated posts (no form name and no contact fields, or only
 * url/method/test/ping) are ignored. They do not email, log, or go to
 * Follow Up Boss.
 */

var NOTIFY_EMAIL = 's2homepartners@gmail.com';
var BRAND = 'S² Home Partners Real Estate Team, brokered by Momentum Realty';
var FUB_SOURCE = 'buyjacksonvillefl.com';
var TEST_KEYS = { url: true, method: true, test: true, ping: true };

function doPost(e) {
  try {
    var received = readParams_(e);
    var params = received.params;
    var raw = received.raw;

    if (params._honey) return json_({ ok: true, ignored: 'honey' });
    if (isJunk_(params)) return json_({ ok: false, ignored: true });

    var formName = firstValue_(params, ['FormType', 'formType', '_subject']) || 'Website form';
    var page = firstValue_(params, ['Page', 'source_page', 'PageUrl']) || 'unknown page';
    var name = firstValue_(params, ['Name', 'name']) || [params.FirstName, params.LastName].filter(Boolean).join(' ');
    var email = firstValue_(params, ['Email', 'email']);
    var phone = firstValue_(params, ['Phone', 'phone']);
    var isPartner = String(params.formType || '') === 'partner-signup';

    var fubStatus = postToFollowUpBoss_(formName, page, {
      name: name,
      email: email,
      phone: phone
    }, isPartner);

    var airtableStatus = pushToAirtable_(formName, params);
    appendLead_([new Date(), formName, page, name, email, phone, fubStatus + (airtableStatus ? '; Airtable: ' + airtableStatus : ''), JSON.stringify(params)]);

    var lines = fieldLines_(params);
    var body = BRAND + '\n\nForm: ' + formName + '\nPage: ' + page + '\n\n' + (lines || '(no fields parsed)');
    if (!lines) body += '\n\nRaw body:\n' + (raw || '(empty)');
    body += '\n\nFollow Up Boss: ' + fubStatus;
    body += '\nAirtable: ' + (airtableStatus || 'not configured');

    MailApp.sendEmail({
      to: NOTIFY_EMAIL,
      subject: 'NEW LEAD: ' + formName + ' — ' + page,
      body: body,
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

function readParams_(e) {
  var params = {};
  var raw = '';
  if (e && e.postData && e.postData.contents) raw = String(e.postData.contents);
  var incoming = (e && e.parameter) || {};
  Object.keys(incoming).forEach(function (key) {
    params[key] = incoming[key];
  });
  if (!hasKeys_(params) && raw) {
    var trimmed = raw.replace(/^\s+/, '');
    if (trimmed.charAt(0) === '{') {
      try {
        var parsed = JSON.parse(trimmed);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          Object.keys(parsed).forEach(function (key) {
            var value = parsed[key];
            params[key] = value == null ? '' : String(value);
          });
        }
      } catch (err) {}
    } else {
      params = parseForm_(raw);
    }
  }
  return { params: params, raw: raw };
}

function parseForm_(raw) {
  var out = {};
  String(raw).split('&').forEach(function (pair) {
    if (!pair) return;
    var splitAt = pair.indexOf('=');
    var key = decodeURIComponent((splitAt < 0 ? pair : pair.slice(0, splitAt)).replace(/\+/g, ' '));
    var value = splitAt < 0 ? '' : decodeURIComponent(pair.slice(splitAt + 1).replace(/\+/g, ' '));
    if (!key) return;
    out[key] = value;
  });
  return out;
}

function hasKeys_(params) {
  return Object.keys(params || {}).length > 0;
}

function isJunk_(params) {
  var keys = Object.keys(params || {});
  if (!keys.length) return true;
  var onlyTest = keys.every(function (key) {
    return TEST_KEYS[String(key).toLowerCase()];
  });
  if (onlyTest) return true;
  var formName = firstValue_(params, ['FormType', 'formType', '_subject']);
  if (formName) return false;
  var contact = firstValue_(params, ['Name', 'name', 'FirstName', 'LastName', 'Email', 'email', 'Phone', 'phone', 'Message', 'message']);
  return !contact;
}

function firstValue_(params, keys) {
  for (var i = 0; i < keys.length; i++) {
    var value = params[keys[i]];
    if (value != null && String(value).trim()) return String(value).trim();
  }
  return '';
}

function fieldLines_(params) {
  var lines = [];
  Object.keys(params || {}).forEach(function (key) {
    var value = params[key];
    lines.push(key + ': ' + (value == null || value === '' ? '-' : value));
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
