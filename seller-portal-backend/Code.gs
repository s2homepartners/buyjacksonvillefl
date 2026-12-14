/**
 * S² Home Partners Real Estate Team — Seller Portal nightly updater (Google Apps Script, bound to the "Seller Portal" Sheet).
 *
 * Every night it:
 *   1. copies listing facts from Airtable when AIRTABLE_TOKEN is set (address, price, size, status, MLS number, seller emails),
 *   2. files new ShowingTime feedback emails into the Feedback tab,
 *   3. pulls the latest 30- and 15-year mortgage rates (Freddie Mac, via FRED),
 *   4. reads each listing's newest Flexmls export from the Drive folder,
 *   5. records a price-history row when the list price or status changes,
 *   6. builds one report per listing and saves it to Firestore.
 *
 * Sellers read their report by email-link sign-in, or by an unguessable link (shares/{token}).
 * Other people's MLS comps and sold data are left out until Settings > VOW License is Yes.
 * Seller names, phones, offers, and door codes are never copied into the report.
 *
 * See SETUP.md for the one-time setup. Run setup() once, then everything runs on its own.
 */

var TABS = {
  Listings: ['Listing ID', 'Show In Portal', 'Address', 'ZIP', 'Neighborhood', 'Status', 'List Price', 'List Date', 'MLS DOM', 'MLS #', 'Beds', 'Baths', 'Sq Ft', 'Seller Emails', 'Photo URL', 'Listing Link', 'Agent Note', 'Portal Token'],
  Marketing: ['Listing ID', 'Step', 'Status', 'Date', 'Notes'],
  Feedback: ['Listing ID', 'Date', 'Showing Agent', 'Interest', 'Price Opinion', 'Comments', 'Source'],
  'Weekly Stats': ['Listing ID', 'Week Of', 'Showings', 'Zillow Views', 'Zillow Saves', 'Realtor Views', 'Realtor Saves', 'Homes Views', 'Homes Saves'],
  'Price History': ['Listing ID', 'Date', 'List Price', 'Status', 'Source'],
  'Market News': ['Date', 'Headline', 'Source', 'URL', 'Summary'],
  Settings: ['Setting', 'Value']
};

// Public listing fields plus the emails that grant access. Names, phones, offers, and door codes are not requested.
var AIRTABLE_FIELDS = ['Property Address', 'List Price', 'SqFt', 'Status', 'Area, Neighborhood', 'MLS# & Agent', 'Seller 1 Email', 'Seller 2 Email'];
var AIRTABLE_BASE_DEFAULT = 'app4r2ph79gMCsHnX';
var AIRTABLE_TABLE_DEFAULT = 'tblEYwknqVxtW9yki';

var DEFAULT_MARKETING = [
  'Pricing strategy & market analysis',
  'Pre-listing prep & staging advice',
  'Professional photography',
  'Video & drone tour',
  'Live on MLS (sent to Zillow, Realtor.com, Homes.com)',
  'Social media launch (Facebook, Instagram, TikTok, YouTube)',
  'Email to local agent network',
  'Just Listed mailers to the neighborhood',
  'Open house',
  'Two-week price & feedback review'
];

var FEEDBACK_QUERY = 'from:showingtime newer_than:7d -label:portal-imported -label:portal-unmatched';

/* ------------------------------------------------------------------ menu & setup */

function onOpen() {
  SpreadsheetApp.getUi().createMenu('Seller Portal')
    .addItem('Update portal now', 'nightlyUpdate')
    .addItem('Add marketing plan for selected listing', 'addMarketingPlanForSelection')
    .addSeparator()
    .addItem('Run setup (first time only)', 'setup')
    .addToUi();
}

/** Creates the tabs, the Drive folder for Flexmls exports, and the nightly trigger. Safe to run again. */
function setup() {
  var ss = SpreadsheetApp.getActive();
  ensureHeaders_(ss);
  var first = ss.getSheetByName('Sheet1');
  if (first && first.getLastRow() === 0 && ss.getSheets().length > 1) ss.deleteSheet(first);

  ensureSetting_(ss, 'Market Note', 'Write a short note about the market here. It shows on every seller\'s page.');
  ensureSetting_(ss, 'VOW License', 'No');
  ensureSetting_(ss, 'IDX Broker', 'No');

  var props = PropertiesService.getScriptProperties();
  if (!props.getProperty('EXPORTS_FOLDER_ID')) {
    var folder = DriveApp.createFolder('Seller Portal - Flexmls Exports');
    props.setProperty('EXPORTS_FOLDER_ID', folder.getId());
  }

  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'nightlyUpdate') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('nightlyUpdate').timeBased().everyDays(1).atHour(5).create();

  var folderUrl = DriveApp.getFolderById(props.getProperty('EXPORTS_FOLDER_ID')).getUrl();
  var ready = props.getProperty('SERVICE_ACCOUNT_JSON') ? 'The Firebase key is saved.' : 'Next: add the Firebase key (see SETUP.md, step 4).';
  // A toast and the execution log, not a pop-up: a pop-up would leave the run waiting when started from the editor.
  Logger.log('Seller Portal is set up. Flexmls exports folder: ' + folderUrl + ' . Updates every morning around 5 AM. ' + ready);
  ss.toast('Updates every morning around 5 AM. ' + ready, 'Seller Portal is set up', 15);
}

/** Adds the standard marketing checklist for the listing in the selected row of the Listings tab. */
function addMarketingPlanForSelection() {
  var ss = SpreadsheetApp.getActive();
  var sh = ss.getActiveSheet();
  var ui = SpreadsheetApp.getUi();
  if (sh.getName() !== 'Listings' || sh.getActiveRange().getRow() < 2) return ui.alert('Click a listing row on the Listings tab first.');
  var id = String(sh.getRange(sh.getActiveRange().getRow(), 1).getValue()).trim();
  if (!id) return ui.alert('That row has no Listing ID.');
  var m = ss.getSheetByName('Marketing');
  m.getRange(m.getLastRow() + 1, 1, DEFAULT_MARKETING.length, 5)
    .setValues(DEFAULT_MARKETING.map(function (step) { return [id, step, 'Planned', '', '']; }));
  ui.alert('Added ' + DEFAULT_MARKETING.length + ' marketing steps for ' + id + ' on the Marketing tab. Change each Status to "In Progress" or "Done" as you go.');
}

/* ------------------------------------------------------------------ nightly update */

function nightlyUpdate() {
  var ss = SpreadsheetApp.getActive();
  ensureHeaders_(ss);
  syncAirtable_(ss);
  var listings = readTable_(ss, 'Listings').filter(function (l) { return l['Listing ID']; });
  var listSheet = ss.getSheetByName('Listings');
  var listCols = headerMap_(listSheet);
  var listGrid = listSheet.getDataRange().getValues();
  var idCol = listCols['Listing ID'] - 1;

  importShowingTimeFeedback_(ss, listings);

  var marketing = readTable_(ss, 'Marketing');
  var feedback = readTable_(ss, 'Feedback');
  var stats = readTable_(ss, 'Weekly Stats');
  var settings = {};
  readTable_(ss, 'Settings').forEach(function (r) { settings[r.Setting] = r.Value; });

  var market = fetchRates_();
  market.note = settings['Market Note'] && !/^Write a short note/.test(settings['Market Note']) ? String(settings['Market Note']) : '';
  var vowOn = /^y/i.test(String(settings['VOW License'] || ''));
  applyIdxFeatured_(ss, settings);
  listings = readTable_(ss, 'Listings').filter(function (l) { return l['Listing ID']; });
  listCols = headerMap_(listSheet);
  listGrid = listSheet.getDataRange().getValues();
  idCol = listCols['Listing ID'] - 1;

  var zipTrends = fetchZipTrends_(listings.map(function (l) { return String(l.ZIP || '').trim(); }));
  var photosFolder = ensureFolder_('PHOTOS_FOLDER_ID', 'Seller Portal - Photos');
  recordFolderLinks_(ss, photosFolder);

  var sellers = {};
  var log = [];
  listings.forEach(function (l) {
    var id = cleanId_(l['Listing ID']);
    var emails = String(l['Seller Emails'] || '').split(/[,;\s]+/).map(function (e) { return e.trim().toLowerCase(); }).filter(function (e) { return /@/.test(e); });
    var row = 0;
    for (var i = 1; i < listGrid.length; i++) if (cleanId_(listGrid[i][idCol]) === id) { row = i + 1; break; }
    var hidden = /^n/i.test(String(l['Show In Portal']));
    var token = String(l['Portal Token'] || '').trim();
    if (!hidden && !/^[a-f0-9]{64}$/.test(token) && row) token = ensurePortalToken_(listSheet, row, listCols);
    if (hidden) {
      firestore_('delete', 'listings/' + id);
      if (/^[a-f0-9]{64}$/.test(token)) firestore_('delete', 'shares/' + token);
      log.push(id + ': hidden');
      return;
    }
    var report = buildReport_(id, l, marketing, feedback, stats, market, zipTrends, photosFolder, ss, vowOn);
    var vowPayload = report.vowPayload;
    delete report.vowPayload;
    var reportJson = JSON.stringify(report);
    if (vowOn && vowPayload) {
      firestore_('patch', 'vowListings/' + id, {
        sellerEmails: { arrayValue: { values: emails.map(function (e) { return { stringValue: e }; }) } },
        payload: { stringValue: JSON.stringify(vowPayload) },
        updatedAt: { timestampValue: new Date().toISOString() }
      });
    } else {
      firestore_('delete', 'vowListings/' + id);
    }
    if (emails.length) {
      firestore_('patch', 'listings/' + id, {
        sellerEmails: { arrayValue: { values: emails.map(function (e) { return { stringValue: e }; }) } },
        report: { stringValue: reportJson },
        updatedAt: { timestampValue: new Date().toISOString() }
      });
      emails.forEach(function (e) { (sellers[e] = sellers[e] || []).push(id); });
    } else {
      firestore_('delete', 'listings/' + id);
    }
    if (/^[a-f0-9]{64}$/.test(token)) {
      // The share document is the secret. It holds the report only, never an email address.
      firestore_('patch', 'shares/' + token, {
        report: { stringValue: reportJson },
        updatedAt: { timestampValue: new Date().toISOString() }
      });
    }
    log.push(id + ': updated (' + emails.length + ' email sign-in' + (emails.length === 1 ? '' : 's') + ', ' + (vowOn ? report.comps.active.length + ' active comps' : 'comps withheld') + ')');
  });

  Object.keys(sellers).forEach(function (email) {
    firestore_('patch', 'sellers/' + email, {
      listingIds: { arrayValue: { values: sellers[email].map(function (id) { return { stringValue: id }; }) } }
    });
  });
  try { confirmVowRegistrations_(); } catch (e) { Logger.log('VOW confirmation mail skipped: ' + e); }
  Logger.log(log.join('\n'));
}

function buildReport_(id, l, marketing, feedback, stats, market, zipTrends, photosFolder, ss, vowOn) {
  var zip = String(l.ZIP || '').trim();
  var address = String(l.Address || '');
  var mls = String(l['MLS #'] || '').trim();

  // The newest Flexmls export: comps + ZIP stats, and the seller's own row (status, price, list date, DOM...).
  var exp = loadExport_(id, zip);
  var comps = analyzeComps_(exp.rows, { address: address, mls: mls, sqft: toNum_(l['Sq Ft']) });
  var own = comps.own || {};

  // Sheet values win when filled in; otherwise the export fills them, so nothing has to be typed.
  var pickVal = function (sheetVal, exportVal) { return sheetVal !== '' && sheetVal !== null && sheetVal !== undefined ? sheetVal : exportVal; };
  var price = toNum_(pickVal(l['List Price'], own.price));
  var sqft = toNum_(pickVal(l['Sq Ft'], own.sqft));
  var listDate = toDate_(pickVal(l['List Date'], own.listDate));
  var status = String(pickVal(l.Status, own.status) || 'Active');

  // Days on market: the MLS figure from the export plus days since the export, else counted from the list date.
  var dom = null;
  if (own.dom !== null && own.dom !== undefined && exp.asOfMs) {
    dom = own.dom + (/active|coming/i.test(status) ? Math.max(0, Math.floor((Date.now() - exp.asOfMs) / 864e5)) : 0);
  } else if (toNum_(l['MLS DOM']) !== null) {
    dom = toNum_(l['MLS DOM']);
  } else if (listDate) {
    dom = Math.max(0, Math.floor((Date.now() - listDate.getTime()) / 864e5));
  }

  var photos = listingPhotos_(photosFolder, id);
  var sheetPhoto = String(l['Photo URL'] || '').trim();
  if (sheetPhoto) photos.unshift(sheetPhoto);
  else if (!photos.length && own.photo) photos.push(String(own.photo));

  var listing = {
    id: id,
    address: address,
    zip: zip,
    status: status,
    price: price,
    listDate: listDate ? isoDate_(listDate) : '',
    daysOnMarket: dom,
    mls: mls || String(own.mls || ''),
    beds: toNum_(pickVal(l.Beds, own.beds)),
    baths: toNum_(pickVal(l.Baths, own.baths)),
    sqft: sqft,
    pricePerSqft: price && sqft ? price / sqft : null,
    photo: photos[0] || '',
    photos: photos.slice(0, 40),
    link: String(l['Listing Link'] || ''),
    agentNote: String(l['Agent Note'] || ''),
    neighborhood: String(l.Neighborhood || '')
  };
  comps.compare.yourPricePerSqft = listing.pricePerSqft;
  var priceHistory = recordPrice_(ss, id, price, status, own.mls ? 'Flexmls' : 'Listing record');

  var mine = function (rows) { return rows.filter(function (r) { return cleanId_(r['Listing ID']) === id; }); };

  var plan = mine(marketing).filter(function (r) { return r.Step; }).map(function (r) {
    return { step: String(r.Step), status: String(r.Status || 'Planned'), date: r.Date ? isoDate_(toDate_(r.Date)) : '', notes: String(r.Notes || '') };
  });

  var fb = mine(feedback).map(function (r) {
    return { date: r.Date ? isoDate_(toDate_(r.Date)) : '', agent: String(r['Showing Agent'] || ''), interest: String(r.Interest || ''), price: String(r['Price Opinion'] || ''), comments: String(r.Comments || '') };
  }).sort(function (a, b) { return a.date < b.date ? 1 : -1; });

  var keys = ['showings', 'zillowViews', 'zillowSaves', 'realtorViews', 'realtorSaves', 'homesViews', 'homesSaves'];
  var cols = ['Showings', 'Zillow Views', 'Zillow Saves', 'Realtor Views', 'Realtor Saves', 'Homes Views', 'Homes Saves'];
  var totals = {};
  keys.forEach(function (k) { totals[k] = 0; });
  var weeks = mine(stats).map(function (r) {
    var w = { week: r['Week Of'] ? isoDate_(toDate_(r['Week Of'])) : '' };
    keys.forEach(function (k, i) { w[k] = toNum_(r[cols[i]]); totals[k] += w[k] || 0; });
    return w;
  }).sort(function (a, b) { return a.week < b.week ? -1 : 1; });

  var report = {
    updatedAt: new Date().toISOString(),
    listing: listing,
    marketing: plan,
    feedback: fb,
    exposure: { weeks: weeks, totals: totals },
    priceHistory: priceHistory,
    // mlsDisplay tells the page the switch is on. The listings themselves are not in this object.
    mlsDisplay: !!vowOn,
    comps: { asOf: '', active: [], pending: [], sold: [] },
    compare: {},
    zip: {},
    zipTrends: zipTrends[zip] || null,
    news: buildNews_(ss, market, zip, zipTrends[zip] || null),
    market: market
  };
  // Stripped before the report is saved. Written to vowListings/{id} when the switch is on.
  report.vowPayload = vowOn ? {
    asOf: exp.asOf,
    comps: { asOf: exp.asOf, active: comps.active, pending: comps.pending, sold: comps.sold },
    compare: comps.compare,
    zip: comps.zip
  } : null;
  return report;
}

/* ------------------------------------------------------------------ Flexmls exports */

/** Newest CSV (or Google Sheet) in the exports folder named after the Listing ID, else after the ZIP. */
function loadExport_(id, zip) {
  var folderId = PropertiesService.getScriptProperties().getProperty('EXPORTS_FOLDER_ID');
  if (!folderId) return { rows: [], asOf: '' };
  var best = { id: null, zip: null };
  var files = DriveApp.getFolderById(folderId).getFiles();
  while (files.hasNext()) {
    var f = files.next();
    var name = f.getName().toLowerCase();
    var slot = name.indexOf(id.toLowerCase()) === 0 ? 'id' : (zip && name.indexOf(zip) === 0 ? 'zip' : null);
    if (slot && (!best[slot] || f.getLastUpdated() > best[slot].getLastUpdated())) best[slot] = f;
  }
  var file = best.id || best.zip;
  if (!file) return { rows: [], asOf: '' };

  var grid;
  if (file.getMimeType() === MimeType.GOOGLE_SHEETS) grid = SpreadsheetApp.openById(file.getId()).getSheets()[0].getDataRange().getValues();
  else grid = Utilities.parseCsv(file.getBlob().getDataAsString());
  if (!grid.length) return { rows: [], asOf: '' };

  var head = grid[0].map(normalize_);
  var rows = grid.slice(1).filter(function (r) { return r.join('').trim(); }).map(function (r) {
    var o = {};
    head.forEach(function (h, i) { o[h] = r[i]; });
    return o;
  });
  return { rows: rows, asOf: isoDate_(file.getLastUpdated()), asOfMs: file.getLastUpdated().getTime() };
}

// Flexmls column names vary by export view; each field accepts any of these (lowercase, letters/digits only).
var FIELDS = {
  address: ['address', 'fulladdress', 'streetaddress', 'addressfull', 'addr', 'propertyaddress'],
  streetNumber: ['streetnumber', 'streetno', 'stnumber'],
  streetName: ['streetname', 'stname'],
  status: ['status', 'listingstatus', 'standardstatus', 'mlsstatus'],
  price: ['listprice', 'currentprice', 'currentlistprice', 'price', 'askingprice'],
  soldPrice: ['soldprice', 'closeprice', 'closedprice', 'saleprice', 'sellingprice'],
  beds: ['beds', 'bedrooms', 'bedstotal', 'totalbedrooms', 'br', 'bdrms'],
  baths: ['baths', 'bathrooms', 'bathstotal', 'totalbaths', 'bathroomstotal', 'ba'],
  sqft: ['sqft', 'livingarea', 'heatedsqft', 'sqftheated', 'heatedarea', 'sqftliving', 'livingsqft', 'approxsqft', 'squarefeet', 'totalsqft', 'buildingareatotal'],
  // Cumulative DOM is a confidential Flexmls field (realMLS Rules section 14.15). Do not display it.
  dom: ['dom', 'daysonmarket', 'adom'],
  internet: ['internetdisplay', 'publishtointernet', 'idxyn', 'internetentirelistingdisplayyn'],
  internetAddress: ['internetaddressdisplayyn', 'publishaddress', 'showaddress'],
  closeDate: ['closedate', 'solddate', 'closingdate', 'closeddate', 'saledate'],
  newConstruction: ['newconstruction', 'newconstructionyn', 'propertycondition', 'constructionstatus', 'newconstructionyesno'],
  mls: ['mls', 'mlsnumber', 'mlsno', 'mlsid', 'listingid', 'listnumber', 'listingnumber', 'mlslistingnumber'],
  listDate: ['listdate', 'listingdate', 'listingcontractdate', 'onmarketdate', 'datelisted', 'originallistdate'],
  photo: ['photourl', 'primaryphoto', 'primaryphotourl', 'mainphoto', 'photo', 'imageurl', 'picture', 'photo1']
};

function pick_(row, field) {
  var names = FIELDS[field];
  for (var i = 0; i < names.length; i++) if (row[names[i]] !== undefined && row[names[i]] !== '') return row[names[i]];
  return '';
}

function isNo_(v) { return /^(n|no|false|0)$/i.test(String(v || '').trim()); }

/** 'listing' if the seller withheld the listing from the internet, 'address' if only the street is withheld. */
function internetBlock_(row) {
  if (isNo_(pick_(row, 'internet'))) return 'listing';
  if (isNo_(pick_(row, 'internetAddress'))) return 'address';
  return '';
}

/** realMLS Rules section 14.15: no Coming Soon, expired, or withdrawn listings on a VOW. Pending may be shown. */
function vowGroup_(status) {
  var s = String(status || '');
  if (/coming\s*soon|expired|withdrawn|incomplete|cancel/i.test(s)) return '';
  if (/sold|closed/i.test(s)) return 'sold';
  if (/pend|contract|contingent|under/i.test(s)) return 'pending';
  if (/active/i.test(s)) return 'active';
  return '';
}

/**
 * listing = { address, mls, sqft } for the seller's home. Returns comps (excluding the seller's home), ZIP stats,
 * a $/sq ft comparison, and `own`: the seller's own row from the export (status, price, list date, DOM, photo...).
 */
function analyzeComps_(rows, listing) {
  var now = Date.now();
  var ownMls = normalize_(listing.mls);
  var ownStreet = normalize_(String(listing.address || '').split(',')[0]);
  var ownRow = null;
  var all = rows.map(function (r) {
    var sqft = toNum_(pick_(r, 'sqft'));
    var price = toNum_(pick_(r, 'price'));
    var sold = toNum_(pick_(r, 'soldPrice'));
    var address = String(pick_(r, 'address') || (pick_(r, 'streetNumber') + ' ' + pick_(r, 'streetName'))).trim();
    var status = String(pick_(r, 'status'));
    var close = toDate_(pick_(r, 'closeDate'));
    var mls = String(pick_(r, 'mls')).trim();
    // The seller's own home (matched by MLS # or street address): counted in ZIP totals, never shown as its own competition.
    var isOwn = (ownMls && normalize_(mls) === ownMls) || (ownStreet && normalize_(address.split(',')[0]) === ownStreet);
    var withheld = internetBlock_(r);
    if (withheld === 'address' && !isOwn) address = 'Address withheld by seller';
    if (isOwn && !ownRow) {
      var listed = toDate_(pick_(r, 'listDate'));
      ownRow = {
        status: status, price: price, sqft: sqft, mls: mls,
        beds: toNum_(pick_(r, 'beds')), baths: toNum_(pick_(r, 'baths')),
        dom: toNum_(pick_(r, 'dom')), listDate: listed || '', photo: String(pick_(r, 'photo') || '')
      };
    }
    return {
      address: address,
      group: withheld === 'listing' && !isOwn ? '' : vowGroup_(status),
      price: price,
      soldPrice: sold,
      beds: toNum_(pick_(r, 'beds')),
      baths: toNum_(pick_(r, 'baths')),
      sqft: sqft,
      pricePerSqft: sqft ? ((sold || price) / sqft) : null,
      dom: toNum_(pick_(r, 'dom')),
      closeDate: close ? isoDate_(close) : '',
      closeMs: close ? close.getTime() : null,
      newConstruction: /^(y|yes|true|new)/i.test(String(pick_(r, 'newConstruction')).trim()),
      own: isOwn
    };
  }).filter(function (c) { return c.address && c.group; });

  var group = function (g) { return all.filter(function (c) { return c.group === g; }); };
  var active = group('active'), pending = group('pending'), sold = group('sold');
  var others = function (list) { return list.filter(function (c) { return !c.own; }); };
  // Recent sales shown to the seller: closed within 90 days, and never older than three years.
  // The three-year figure is from the realMLS data-products page, not from Rules section 14.
  var recentSold = sold.filter(function (c) {
    if (!c.closeMs) return false;
    var age = now - c.closeMs;
    return age >= 0 && age <= 90 * 864e5 && age <= 3 * 365 * 864e5;
  });

  var bySimilarity = function (a, b) {
    if (!listing.sqft) return 0;
    return Math.abs((a.sqft || 0) - listing.sqft) - Math.abs((b.sqft || 0) - listing.sqft);
  };
  var top = function (list, n) {
    return others(list).sort(bySimilarity).slice(0, n).map(function (c) { delete c.group; delete c.closeMs; delete c.own; return c; });
  };

  var withRatio = recentSold.filter(function (c) { return c.soldPrice && c.price; });
  var zip = {
    active: rows.length ? active.length : null,
    newConstructionActive: rows.length ? active.filter(function (c) { return c.newConstruction; }).length : null,
    pending: rows.length ? pending.length : null,
    soldLast90: rows.length ? recentSold.length : null,
    monthsOfSupply: recentSold.length ? active.length / (recentSold.length / 3) : null,
    medianSoldPrice: median_(recentSold.map(function (c) { return c.soldPrice; })),
    medianSoldPricePerSqft: median_(recentSold.map(function (c) { return c.pricePerSqft; })),
    medianDom: median_(recentSold.map(function (c) { return c.dom; })),
    saleToList: withRatio.length ? median_(withRatio.map(function (c) { return (c.soldPrice / c.price) * 100; })) : null
  };
  var compare = {
    yourPricePerSqft: null, // filled in by buildReport_ once the listing's price and size are known
    activeMedianPricePerSqft: median_(others(active).map(function (c) { return c.pricePerSqft; })),
    soldMedianPricePerSqft: zip.medianSoldPricePerSqft
  };
  return { active: top(active, 6), pending: top(pending, 6), sold: top(recentSold.sort(function (a, b) { return (b.closeMs || 0) - (a.closeMs || 0); }).slice(0, 12), 6), zip: zip, compare: compare, own: ownRow };
}

/* ------------------------------------------------------------------ Realtor.com ZIP trends */

var RDC_ZIP_URL = 'https://econdata.s3-us-west-2.amazonaws.com/Reports/Core/RDC_Inventory_Core_Metrics_Zip.csv';

/**
 * Realtor.com's free monthly ZIP-level market data (listing side: inventory, list prices, days on market,
 * price cuts, pendings, with month-over-month and year-over-year change). Returns { '32097': {...}, ... }.
 */
function fetchZipTrends_(zips) {
  var wanted = {};
  zips.forEach(function (z) { if (/^\d{5}$/.test(z)) wanted[z] = true; });
  if (!Object.keys(wanted).length) return {};
  try {
    var res = UrlFetchApp.fetch(RDC_ZIP_URL, { muteHttpExceptions: true });
    if (res.getResponseCode() !== 200) { Logger.log('Realtor.com ZIP data unavailable: HTTP ' + res.getResponseCode()); return {}; }
    return parseZipTrends_(res.getContentText(), wanted);
  } catch (e) {
    Logger.log('Realtor.com ZIP data unavailable: ' + e);
    return {};
  }
}

/** Pulls only the wanted ZIPs out of the (large) CSV without parsing every row. */
function parseZipTrends_(text, wanted) {
  var lines = text.split('\n');
  var head = Utilities.parseCsv(lines[0])[0];
  var out = {};
  for (var i = 1; i < lines.length; i++) {
    var m = lines[i].match(/^\d{6},(\d{5}),/);
    if (!m || !wanted[m[1]]) continue;
    var cells = Utilities.parseCsv(lines[i])[0];
    var r = {};
    head.forEach(function (h, j) { r[h] = cells[j]; });
    var n = function (k) { var v = parseFloat(r[k]); return isNaN(v) ? null : v; };
    var ym = String(r.month_date_yyyymm);
    out[m[1]] = {
      month: ym.slice(0, 4) + '-' + ym.slice(4, 6) + '-01',
      area: String(r.zip_name || ''),
      medianListPrice: n('median_listing_price'), medianListPriceYoY: n('median_listing_price_yy'),
      pricePerSqft: n('median_listing_price_per_square_foot'), pricePerSqftYoY: n('median_listing_price_per_square_foot_yy'),
      activeListings: n('active_listing_count'), activeListingsYoY: n('active_listing_count_yy'), activeListingsMoM: n('active_listing_count_mm'),
      medianDom: n('median_days_on_market'), medianDomYoY: n('median_days_on_market_yy'),
      newListings: n('new_listing_count'), newListingsYoY: n('new_listing_count_yy'),
      pendingListings: n('pending_listing_count'), pendingRatio: n('pending_ratio'),
      priceReducedShare: n('price_reduced_share'), priceReducedShareYoY: n('price_reduced_share_yy')
    };
  }
  return out;
}

/* ------------------------------------------------------------------ listing photos (Drive) */

/** Returns the saved folder, creating it (and remembering its ID) the first time. */
function ensureFolder_(propKey, name) {
  var props = PropertiesService.getScriptProperties();
  var id = props.getProperty(propKey);
  if (id) { try { return DriveApp.getFolderById(id); } catch (e) { /* deleted: make a new one */ } }
  var folder = DriveApp.createFolder(name);
  props.setProperty(propKey, folder.getId());
  return folder;
}

/** Photos in the Photos folder whose names start with the Listing ID (e.g. "TEST1 01 front.jpg"), in name order. */
function listingPhotos_(folder, id) {
  var found = [];
  var files = folder.getFiles();
  while (files.hasNext()) {
    var f = files.next();
    if (!/^image\//.test(f.getMimeType()) || f.getName().toLowerCase().indexOf(id.toLowerCase()) !== 0) continue;
    // Sellers need to see the photo without a Google login.
    if (f.getSharingAccess() !== DriveApp.Access.ANYONE_WITH_LINK) f.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
    found.push({ name: f.getName(), url: 'https://drive.google.com/thumbnail?id=' + f.getId() + '&sz=w1600' });
  }
  return found.sort(function (a, b) { return a.name < b.name ? -1 : 1; }).map(function (p) { return p.url; });
}

/** Keeps links to the Drive folders on the Settings tab so they're easy to find. */
function recordFolderLinks_(ss, photosFolder) {
  var sh = ss.getSheetByName('Settings');
  if (!sh) return;
  var props = PropertiesService.getScriptProperties();
  var links = { 'Photos Folder': photosFolder.getUrl() };
  var exportsId = props.getProperty('EXPORTS_FOLDER_ID');
  if (exportsId) { try { links['Flexmls Exports Folder'] = DriveApp.getFolderById(exportsId).getUrl(); } catch (e) {} }
  var rows = sh.getDataRange().getValues();
  Object.keys(links).forEach(function (key) {
    for (var i = 1; i < rows.length; i++) if (rows[i][0] === key) { sh.getRange(i + 1, 2).setValue(links[key]); return; }
    sh.appendRow([key, links[key]]);
  });
}

/* ------------------------------------------------------------------ ShowingTime feedback */

/** Files new ShowingTime emails into the Feedback tab, matched to a listing by street number + street name. */
function importShowingTimeFeedback_(ss, listings) {
  var sheet = ss.getSheetByName('Feedback');
  var done = labelFor_('portal-imported'), unmatched = labelFor_('portal-unmatched');
  var keys = listings.map(function (l) {
    var m = String(l.Address || '').match(/^\s*(\d+)\s+([A-Za-z0-9]+)/);
    return m ? { id: cleanId_(l['Listing ID']), number: m[1], word: m[2].toLowerCase() } : null;
  }).filter(Boolean);

  GmailApp.search(FEEDBACK_QUERY, 0, 50).forEach(function (thread) {
    var matchedAny = false;
    thread.getMessages().forEach(function (msg) {
      var subject = msg.getSubject();
      if (!/feedback/i.test(subject + ' ' + msg.getPlainBody().slice(0, 500))) return;
      var text = (subject + '\n' + msg.getPlainBody());
      var lower = text.toLowerCase();
      var hit = keys.filter(function (k) { return lower.indexOf(k.number + ' ' + k.word) !== -1; })[0];
      if (!hit) return;
      matchedAny = true;
      var grab = function (re) { var m = text.match(re); return m ? m[1].trim().slice(0, 200) : ''; };
      var comments = msg.getPlainBody()
        .split(/\n\s*(unsubscribe|this email was sent|you are receiving|copyright|©)/i)[0]
        .replace(/\n{3,}/g, '\n\n').trim().slice(0, 1500);
      sheet.appendRow([
        hit.id, msg.getDate(),
        grab(/(?:showing agent|agent name|agent)\s*:\s*([^\n]+)/i),
        grab(/(?:interest level|level of interest|interest)[^:\n]*:\s*([^\n]+)/i),
        grab(/(?:price|pricing)[^:\n]*:\s*([^\n]+)/i),
        comments, 'ShowingTime email'
      ]);
    });
    thread.addLabel(matchedAny ? done : unmatched);
  });
}

function labelFor_(name) { return GmailApp.getUserLabelByName(name) || GmailApp.createLabel(name); }

/* ------------------------------------------------------------------ mortgage rates */

/** Freddie Mac weekly averages from FRED (free, no key): MORTGAGE30US and MORTGAGE15US. */
function fetchRates_() {
  var out = {};
  try {
    var s30 = fredSeries_('MORTGAGE30US'), s15 = fredSeries_('MORTGAGE15US');
    var last = function (s, n) { return s.length > n ? s[s.length - 1 - n].value : null; };
    out.rate30 = last(s30, 0); out.rate30WeekAgo = last(s30, 1); out.rate30YearAgo = last(s30, 52);
    out.rate15 = last(s15, 0); out.rate15WeekAgo = last(s15, 1); out.rate15YearAgo = last(s15, 52);
    out.rateDate = s30.length ? s30[s30.length - 1].date : '';
    out.rate30Series = s30.slice(-26);
  } catch (e) {
    Logger.log('Rates unavailable: ' + e);
  }
  return out;
}

function fredSeries_(id) {
  var start = new Date(Date.now() - 400 * 864e5);
  var url = 'https://fred.stlouisfed.org/graph/fredgraph.csv?id=' + id + '&cosd=' + isoDate_(start);
  var rows = Utilities.parseCsv(UrlFetchApp.fetch(url).getContentText()).slice(1);
  return rows.map(function (r) { return { date: r[0], value: parseFloat(r[1]) }; }).filter(function (p) { return !isNaN(p.value); });
}

/* ------------------------------------------------------------------ Firestore */

/** Writes (patch) or deletes a Firestore document using the service account saved in Script Properties. */
function firestore_(method, path, fields) {
  var sa = serviceAccount_();
  var url = 'https://firestore.googleapis.com/v1/projects/' + sa.project_id + '/databases/(default)/documents/' + path.split('/').map(encodeURIComponent).join('/');
  var opts = { method: method, muteHttpExceptions: true, headers: { Authorization: 'Bearer ' + firestoreToken_(sa) } };
  if (fields) { opts.contentType = 'application/json'; opts.payload = JSON.stringify({ fields: fields }); }
  var res = UrlFetchApp.fetch(url, opts);
  if (res.getResponseCode() >= 300 && !(method === 'delete' && res.getResponseCode() === 404)) {
    throw new Error('Firestore ' + method + ' ' + path + ' failed: ' + res.getResponseCode() + ' ' + res.getContentText().slice(0, 300));
  }
}

function serviceAccount_() {
  var raw = PropertiesService.getScriptProperties().getProperty('SERVICE_ACCOUNT_JSON');
  if (!raw) throw new Error('Add the Firebase service account key first (SETUP.md, step 4).');
  return JSON.parse(raw);
}

function firestoreToken_(sa) {
  var cache = CacheService.getScriptCache();
  var cached = cache.get('firestore_token');
  if (cached) return cached;
  var now = Math.floor(Date.now() / 1000);
  var b64 = function (s) { return Utilities.base64EncodeWebSafe(s).replace(/=+$/, ''); };
  var unsigned = b64(JSON.stringify({ alg: 'RS256', typ: 'JWT' })) + '.' + b64(JSON.stringify({
    iss: sa.client_email, scope: 'https://www.googleapis.com/auth/datastore',
    aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600
  }));
  var jwt = unsigned + '.' + Utilities.base64EncodeWebSafe(Utilities.computeRsaSha256Signature(unsigned, sa.private_key)).replace(/=+$/, '');
  var res = UrlFetchApp.fetch('https://oauth2.googleapis.com/token', {
    method: 'post', payload: { grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: jwt }
  });
  var token = JSON.parse(res.getContentText()).access_token;
  cache.put('firestore_token', token, 3300);
  return token;
}

/* ------------------------------------------------------------------ sheet shape, Airtable, price history, news */

/** Adds any tab or column this version needs. Safe to run on a sheet created by an older setup. */
function ensureHeaders_(ss) {
  Object.keys(TABS).forEach(function (name) {
    var sh = ss.getSheetByName(name) || ss.insertSheet(name);
    if (sh.getLastRow() === 0 && sh.getLastColumn() === 1 && !sh.getRange(1, 1).getValue()) {
      sh.getRange(1, 1, 1, TABS[name].length).setValues([TABS[name]]).setFontWeight('bold');
      sh.setFrozenRows(1);
      return;
    }
    var width = Math.max(sh.getLastColumn(), 1);
    var have = sh.getRange(1, 1, 1, width).getValues()[0].map(function (h) { return String(h).trim(); });
    TABS[name].forEach(function (h) {
      if (have.indexOf(h) !== -1) return;
      var col = sh.getLastColumn() + 1;
      sh.getRange(1, col).setValue(h).setFontWeight('bold');
      have.push(h);
    });
  });
}

function ensureSetting_(ss, key, value) {
  var sh = ss.getSheetByName('Settings');
  if (!sh) return;
  var rows = sh.getDataRange().getValues();
  for (var i = 1; i < rows.length; i++) if (String(rows[i][0]).trim() === key) return;
  sh.appendRow([key, value]);
}

function headerMap_(sh) {
  var width = Math.max(sh.getLastColumn(), 1);
  var head = sh.getRange(1, 1, 1, width).getValues()[0].map(function (h) { return String(h).trim(); });
  var map = {};
  head.forEach(function (h, i) { if (h) map[h] = i + 1; });
  return map;
}

function setCell_(sh, row, colMap, name, value) {
  var col = colMap[name];
  if (!col || value === null || value === undefined || value === '') return;
  sh.getRange(row, col).setValue(value);
}

/** Street number plus the first word, so "Oak L" and "Oak Lane" match. */
function addressKey_(s) {
  var m = String(s || '').toLowerCase().match(/(\d+)\s+([a-z0-9]+)/);
  return m ? m[1] + ' ' + m[2] : normalize_(String(s || '').split(',')[0]);
}

function sha256Hex_(text) {
  var bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, text);
  return bytes.map(function (b) {
    var n = b < 0 ? b + 256 : b;
    return ('0' + n.toString(16)).slice(-2);
  }).join('');
}

function ensurePortalToken_(sh, row, colMap) {
  var col = colMap['Portal Token'];
  if (!col) return '';
  var cur = String(sh.getRange(row, col).getValue() || '').trim();
  if (/^[a-f0-9]{64}$/.test(cur)) return cur;
  var token = sha256Hex_(Utilities.getUuid() + Utilities.getUuid() + String(new Date().getTime()));
  sh.getRange(row, col).setValue(token);
  return token;
}

/**
 * Fills the private Listings tab from Airtable. No-op until AIRTABLE_TOKEN is saved
 * in Script properties. Does not read names, phones, offers, notes, or door codes.
 */
function syncAirtable_(ss) {
  var props = PropertiesService.getScriptProperties();
  var token = props.getProperty('AIRTABLE_TOKEN');
  if (!token) { Logger.log('AIRTABLE_TOKEN is not set, so the Listings tab was not refreshed from Airtable.'); return; }
  var base = props.getProperty('AIRTABLE_BASE_ID') || AIRTABLE_BASE_DEFAULT;
  var table = props.getProperty('AIRTABLE_TABLE_ID') || AIRTABLE_TABLE_DEFAULT;
  var url = 'https://api.airtable.com/v0/' + base + '/' + table + '?' + AIRTABLE_FIELDS.map(function (f) {
    return 'fields%5B%5D=' + encodeURIComponent(f);
  }).join('&') + '&pageSize=100';
  var records = [];
  var offset = '';
  do {
    var res = UrlFetchApp.fetch(url + (offset ? '&offset=' + encodeURIComponent(offset) : ''), {
      muteHttpExceptions: true,
      headers: { Authorization: 'Bearer ' + token }
    });
    if (res.getResponseCode() !== 200) {
      Logger.log('Airtable sync skipped: HTTP ' + res.getResponseCode());
      return;
    }
    var body = JSON.parse(res.getContentText());
    records = records.concat(body.records || []);
    offset = body.offset || '';
  } while (offset);

  var sh = ss.getSheetByName('Listings');
  var cols = headerMap_(sh);
  var grid = sh.getDataRange().getValues();
  var addrCol = cols.Address - 1;
  var byKey = {};
  for (var i = 1; i < grid.length; i++) {
    var key = addressKey_(grid[i][addrCol]);
    if (key) byKey[key] = i + 1;
  }

  records.forEach(function (rec) {
    var f = rec.fields || {};
    var address = String(f['Property Address'] || '').trim();
    if (!address) return;
    var key = addressKey_(address);
    var emails = [f['Seller 1 Email'], f['Seller 2 Email']].map(function (e) { return String(e || '').trim().toLowerCase(); }).filter(function (e) { return /@/.test(e); });
    var mls = String(f['MLS# & Agent'] || '').match(/\d{5,}/);
    var zip = String(address).match(/\b(\d{5})\b/);
    var status = f.Status ? String(f.Status) : '';
    var values = {
      Address: address,
      ZIP: zip ? zip[1] : '',
      Neighborhood: f['Area, Neighborhood'] ? String(f['Area, Neighborhood']) : '',
      Status: status,
      'List Price': f['List Price'] ? String(f['List Price']) : '',
      'Sq Ft': f.SqFt ? String(f.SqFt) : '',
      'MLS #': mls ? mls[0] : ''
    };
    var row = byKey[key];
    if (row) {
      Object.keys(values).forEach(function (name) { setCell_(sh, row, cols, name, values[name]); });
      if (emails.length) setCell_(sh, row, cols, 'Seller Emails', emails.join(', '));
      // A missing MLS number does not hide the row. Coming-soon listings get the same private link.
      return;
    }
    // No MLS number: still create the row. The nightly run mints a 64-character token.
    // The link shows this seller's own Airtable facts only. Other brokers' Coming Soon rows are not comps.
    var id = mls ? mls[0] : key.replace(/\s+/g, '-');
    var show = 'Yes';
    var blank = {};
    Object.keys(cols).forEach(function (name) { blank[name] = ''; });
    blank['Listing ID'] = id;
    blank['Show In Portal'] = show;
    Object.keys(values).forEach(function (name) { if (values[name]) blank[name] = values[name]; });
    if (emails.length) blank['Seller Emails'] = emails.join(', ');
    var width = sh.getLastColumn();
    var headers = sh.getRange(1, 1, 1, width).getValues()[0].map(function (h) { return String(h).trim(); });
    sh.appendRow(headers.map(function (h) { return blank[h] || ''; }));
    byKey[key] = sh.getLastRow();
  });
  Logger.log('Airtable sync read ' + records.length + ' listing' + (records.length === 1 ? '' : 's') + '.');
}

/**
 * Optional. Fills blank cells on the seller's own row from IDX Broker featured listings.
 * Off unless Settings "IDX Broker" is Yes and IDX_BROKER_ACCESS_KEY is set.
 * The API returns only that account's listings. It cannot search nearby homes or sold comps.
 */
function applyIdxFeatured_(ss, settings) {
  if (!/^y/i.test(String(settings['IDX Broker'] || ''))) {
    Logger.log('IDX Broker is off. Own-listing facts stay on the sheet until that setting is Yes.');
    return;
  }
  var key = PropertiesService.getScriptProperties().getProperty('IDX_BROKER_ACCESS_KEY');
  if (!key) { Logger.log('IDX Broker is Yes, but IDX_BROKER_ACCESS_KEY is not set.'); return; }
  try { applyIdxFeaturedFetch_(ss, key); } catch (e) { Logger.log('IDX Broker featured listings skipped: ' + e); }
}

function applyIdxFeaturedFetch_(ss, key) {
  var res = UrlFetchApp.fetch('https://api.idxbroker.com/clients/featured', {
    muteHttpExceptions: true,
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      'accesskey': key,
      'outputtype': 'json',
      'apiversion': '1.8.0'
    }
  });
  if (res.getResponseCode() !== 200) {
    Logger.log('IDX Broker featured listings skipped: HTTP ' + res.getResponseCode());
    return;
  }
  var body = JSON.parse(res.getContentText());
  var list = [];
  var bucket = body && body.data ? body.data : body;
  if (Array.isArray(bucket)) list = bucket;
  else if (bucket && typeof bucket === 'object') {
    Object.keys(bucket).forEach(function (k) {
      var item = bucket[k];
      if (item && typeof item === 'object' && (item.address || item.listingPrice)) list.push(item);
    });
  }
  var sh = ss.getSheetByName('Listings');
  var cols = headerMap_(sh);
  var grid = sh.getDataRange().getValues();
  var addrCol = cols.Address - 1;
  var byKey = {};
  for (var i = 1; i < grid.length; i++) {
    var keyAddr = addressKey_(grid[i][addrCol]);
    if (keyAddr) byKey[keyAddr] = i + 1;
  }
  var matched = 0;
  list.forEach(function (item) {
    var row = byKey[addressKey_(item.address || '')];
    if (!row) return;
    matched++;
    setCellIfBlank_(sh, row, cols, 'List Price', item.listingPrice || item.price || '');
    setCellIfBlank_(sh, row, cols, 'Status', item.propStatus || item.status || '');
    setCellIfBlank_(sh, row, cols, 'Beds', item.bedrooms || item.beds || '');
    setCellIfBlank_(sh, row, cols, 'Baths', item.totalBaths || item.baths || '');
    setCellIfBlank_(sh, row, cols, 'Sq Ft', item.sqFt || item.sqft || item.squareFeet || '');
    setCellIfBlank_(sh, row, cols, 'MLS DOM', item.daysOnMarket || item.listingDaysOnMarket || '');
    setCellIfBlank_(sh, row, cols, 'Listing Link', item.fullDetailsURL || '');
    setCellIfBlank_(sh, row, cols, 'Photo URL', idxPhoto_(item));
    var mls = item.mlsNumber || item.listingNumber || '';
    if (/^\d{5,}$/.test(String(mls))) setCellIfBlank_(sh, row, cols, 'MLS #', String(mls));
  });
  Logger.log('IDX Broker featured listings: ' + list.length + ' returned, ' + matched + ' matched a portal row. Nearby and sold listings are not available from this API.');
}

function setCellIfBlank_(sh, row, colMap, name, value) {
  var col = colMap[name];
  if (!col || value === null || value === undefined || value === '') return;
  var cur = sh.getRange(row, col).getValue();
  if (cur !== '' && cur !== null && cur !== undefined) return;
  sh.getRange(row, col).setValue(value);
}

function idxPhoto_(item) {
  var img = item.image;
  if (!img) return '';
  if (typeof img === 'string') return img;
  if (img.url) return img.url;
  if (Object.prototype.toString.call(img) === '[object Array]' && img[0]) return img[0].url || '';
  var keys = Object.keys(img);
  if (keys.length && img[keys[0]] && img[keys[0]].url) return img[keys[0]].url;
  return '';
}

/** Emails a terms confirmation once a registration is stored. No listing data is included. */
function confirmVowRegistrations_() {
  var sa = serviceAccount_();
  var url = 'https://firestore.googleapis.com/v1/projects/' + sa.project_id + '/databases/(default)/documents/vowRegistrations?pageSize=50';
  var res = UrlFetchApp.fetch(url, { muteHttpExceptions: true, headers: { Authorization: 'Bearer ' + firestoreToken_(sa) } });
  if (res.getResponseCode() !== 200) { Logger.log('VOW registration mail skipped: HTTP ' + res.getResponseCode()); return; }
  var docs = JSON.parse(res.getContentText()).documents || [];
  docs.forEach(function (doc) {
    var f = doc.fields || {};
    var email = f.email && f.email.stringValue;
    var agreed = f.agreed && f.agreed.booleanValue;
    var agreedAt = (f.agreedAt && f.agreedAt.stringValue) || '';
    var sent = (f.confirmationSent && f.confirmationSent.stringValue) || '';
    var version = (f.termsVersion && f.termsVersion.stringValue) || '';
    if (!email || !agreed || (sent && (!agreedAt || sent >= agreedAt))) return;
    GmailApp.sendEmail(email, 'Seller portal terms of use',
      'Hello,\n\nThis confirms you agreed to the Terms of Use for the seller portal of S² Home Partners Real Estate Team, brokered by Momentum Realty.\n\n' +
      'Agreement version: ' + version + '\n' +
      'Northeast Florida Multiple Listing Service, Inc. and its participants may access the portal to check that MLS information is displayed according to the rules.\n\n' +
      'The MLS information is for your personal, non-commercial use. This email does not create a new representation agreement or a financial obligation.\n\n' +
      '434-713-1221 | 850-328-9800\nS2HomePartners@gmail.com\n');
    firestore_('patch', 'vowRegistrations/' + email, {
      confirmationSent: { stringValue: new Date().toISOString() }
    });
  });
}

/** Appends a row when the list price or status changes, then returns the listing's history, oldest first. */
function recordPrice_(ss, id, price, status, source) {
  var sh = ss.getSheetByName('Price History');
  var rows = readTable_(ss, 'Price History').filter(function (r) { return cleanId_(r['Listing ID']) === id; });
  if (price !== null && price !== undefined && price !== '') {
    var last = rows.length ? rows[rows.length - 1] : null;
    var lastPrice = last ? toNum_(last['List Price']) : null;
    var lastStatus = last ? String(last.Status || '') : '';
    if (!last || lastPrice !== price || lastStatus !== String(status || '')) {
      var when = new Date();
      sh.appendRow([id, when, price, status || '', source || 'Listing record']);
      rows.push({ Date: when, 'List Price': price, Status: status || '', Source: source || 'Listing record' });
    }
  }
  return rows.map(function (r) {
    return {
      date: r.Date ? isoDate_(toDate_(r.Date)) : '',
      price: toNum_(r['List Price']),
      status: String(r.Status || ''),
      source: String(r.Source || '')
    };
  }).filter(function (r) { return r.price; });
}

function clip_(s, n) { s = String(s || '').replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1) + '…' : s; }

/** Team-written headlines from the Market News tab, plus short notes from public rate and ZIP data. */
function buildNews_(ss, market, zip, trend) {
  var manual = readTable_(ss, 'Market News').filter(function (r) { return r.Headline; }).map(function (r) {
    return {
      date: r.Date ? isoDate_(toDate_(r.Date)) : '',
      headline: clip_(r.Headline, 140),
      source: clip_(r.Source || 'S² Home Partners Real Estate Team', 80),
      url: String(r.URL || ''),
      summary: clip_(r.Summary, 280)
    };
  });
  var auto = [];
  if (market && market.rate30) {
    var week = changePoints_(market.rate30, market.rate30WeekAgo);
    auto.push({
      date: market.rateDate || '',
      headline: '30-year fixed mortgage rate is ' + Number(market.rate30).toFixed(2) + '%',
      source: 'Freddie Mac',
      url: 'https://www.freddiemac.com/pmms',
      summary: week ? week + ' from the prior week. Public weekly average, not an MLS statistic.' : 'Public weekly average, not an MLS statistic.'
    });
  }
  if (trend && zip) {
    var yoy = trend.medianListPriceYoY;
    var yoyText = (typeof yoy === 'number' && !isNaN(yoy)) ? ' Median list price is ' + (yoy > 0 ? 'up ' : 'down ') + Math.abs(Math.round(yoy * 100)) + '% from a year ago.' : '';
    auto.push({
      date: trend.month || '',
      headline: 'ZIP ' + zip + ' listing trends',
      source: 'Realtor.com',
      url: 'https://www.realtor.com/research/data/',
      summary: clip_('Public monthly inventory and list-price data for this ZIP.' + yoyText, 280)
    });
  }
  return manual.concat(auto).slice(0, 8);
}

function changePoints_(now, then) {
  if (typeof now !== 'number' || typeof then !== 'number' || isNaN(now) || isNaN(then)) return '';
  var d = now - then;
  if (Math.abs(d) < 0.005) return 'Unchanged';
  return (d > 0 ? 'Up ' : 'Down ') + Math.abs(d).toFixed(2) + ' points';
}

/* ------------------------------------------------------------------ helpers */

function readTable_(ss, name) {
  var sh = ss.getSheetByName(name);
  if (!sh || sh.getLastRow() < 2) return [];
  var values = sh.getDataRange().getValues();
  var head = values[0].map(function (h) { return String(h).trim(); });
  return values.slice(1).map(function (r) {
    var o = {};
    head.forEach(function (h, i) { o[h] = r[i]; });
    return o;
  });
}

function cleanId_(v) { return String(v || '').trim().replace(/[\/\s]+/g, '-'); }
function normalize_(s) { return String(s || '').toLowerCase().replace(/[^a-z0-9]/g, ''); }
function toNum_(v) {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v === 'number') return v;
  var n = parseFloat(String(v).replace(/[^0-9.\-]/g, ''));
  return isNaN(n) ? null : n;
}
function toDate_(v) {
  if (!v) return null;
  if (v instanceof Date) return v;
  var d = new Date(v);
  return isNaN(d.getTime()) ? null : d;
}
function isoDate_(d) { return d ? Utilities.formatDate(d, 'America/New_York', 'yyyy-MM-dd') : ''; }
function median_(list) {
  var v = list.filter(function (x) { return typeof x === 'number' && !isNaN(x) && x > 0; }).sort(function (a, b) { return a - b; });
  if (!v.length) return null;
  var mid = Math.floor(v.length / 2);
  return v.length % 2 ? v[mid] : (v[mid - 1] + v[mid]) / 2;
}
