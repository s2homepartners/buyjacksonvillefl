/* Static checks for the seller portal. No network, no seller records.
   Run: node scripts/check-seller-portal.js */
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const html = read('seller-portal.html');
const js = read('seller-portal.js');
const gs = read('seller-portal-backend/Code.gs');
const rules = read('seller-portal-backend/firestore.rules');
const setup = read('seller-portal-backend/SETUP.md');
const fails = [];
const need = (cond, msg) => { if (!cond) fails.push(msg); };

need(html.includes('S² Home Partners Real Estate Team, brokered by Momentum Realty'), 'page is missing the full team name');
need(html.includes('434-713-1221') && html.includes('850-328-9800'), 'page is missing the contact line');
need(html.includes('name="referrer" content="no-referrer"'), 'private links need a no-referrer policy');
need(js.includes('mlsDisplay') && js.includes('VOW License'), 'comps must stay behind the VOW License switch');
need(js.includes('realmls-vow-2026-01') && js.includes('deemed reliable but is not guaranteed'), 'VOW terms and the realMLS disclaimer must be on the page');
need(!js.includes('idxbroker') && !js.includes('182332'), 'the seller portal page must not call IDX Broker');
need(js.includes('priceHistory') && js.includes('renderNews'), 'price history and market notes must render');
need(js.includes("doc(db, 'shares', shareToken)"), 'private links must read only the one share document');
need(gs.includes('AIRTABLE_TOKEN') && gs.includes('VOW License') && gs.includes('shares/'), 'updater must sync Airtable, gate VOW data, and write share links');
need(gs.includes('IDX_BROKER_ACCESS_KEY') && gs.includes("settings['IDX Broker']"), 'IDX Broker must stay behind its own setting and an env placeholder');
need(gs.includes('clients/featured') && !gs.includes('accesskey\': \''), 'the IDX call must not contain a real key');
need(!gs.includes('Seller 1 First Name') && !gs.includes('Offer Price') && !gs.includes('Door Code'), 'updater must not request names, offers, or door codes');
need(rules.includes('match /shares/{token}') && rules.includes('allow list: if false'), 'share links must not be listable');
need(rules.includes('vowRegistrations') && rules.includes('vowListings'), 'VOW registration rules must be in the file, unpublished');
need(setup.includes('AIRTABLE_TOKEN') && setup.includes('SERVICE_ACCOUNT_JSON'), 'setup must document the script properties');
need(setup.includes('**VOW License** stays `No`'), 'VOW License must stay off until realMLS confirms email-link sign-in');
need(gs.includes('A missing MLS number does not hide the row'), 'coming-soon listings with no MLS number still get a private link');
need(gs.includes('coming\\s*soon'), 'other brokers coming-soon rows stay out of comps');
need(setup.includes('IDX_BROKER_ACCESS_KEY') && setup.includes('Spark'), 'setup must document IDX limits and the sold-comps source');

const privateMarkers = ['Chandelier', 'Saffron', 'Pebble Point', 'Falcon trace', 'Falcon Trace', 'Woodruff', '75888', '1712 ', '2165 ', '8755', '1360 '];
const blob = [html, js, gs, setup].join('\n');
privateMarkers.forEach((marker) => {
  if (blob.includes(marker)) fails.push('real listing marker in the portal source: ' + marker);
});

if (fails.length) {
  console.error(fails.join('\n'));
  process.exit(1);
}
console.log('seller portal checks passed');
