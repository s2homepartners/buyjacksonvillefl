/* Seller Portal
   Sellers sign in with an emailed link (Firebase Authentication, no passwords). The nightly updater
   (seller-portal-backend/Code.gs) writes one report per listing to Firestore:
     sellers/{email}       -> { listingIds: [...] }
     listings/{listingId}  -> { sellerEmails: [...], report: "<JSON>", updatedAt }
   firestore.rules only lets a signed-in seller read their own sellers/ doc and the listings that list
   their email, so nobody can see another seller's listing.
   Add ?demo to the URL to preview the page with sample data (nothing is read from Firebase). */

const SDK = 'https://www.gstatic.com/firebasejs/10.12.2/';
const EMAIL_KEY = 's2-portal-signin-email';
const config = window.SELLER_PORTAL_FIREBASE || {};
const demo = new URLSearchParams(location.search).has('demo');

const $ = (id) => document.getElementById(id);
const VIEWS = ['portal-loading', 'portal-setup', 'portal-signin', 'portal-check-email', 'portal-confirm-email', 'portal-nolisting', 'portal-bad-link', 'portal-dashboard'];
const shareToken = (/^[a-f0-9]{64}$/.test(new URLSearchParams(location.search).get('t') || '')) ? new URLSearchParams(location.search).get('t') : '';
function show(id) { VIEWS.forEach((v) => $(v).classList.toggle('hidden', v !== id)); }

function store(key, value) { try { value == null ? localStorage.removeItem(key) : localStorage.setItem(key, value); } catch (e) {} }
function recall(key) { try { return localStorage.getItem(key); } catch (e) { return null; } }

/* ---------- formatting ---------- */
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const has = (v) => v !== null && v !== undefined && v !== '' && !(typeof v === 'number' && isNaN(v));
const money = (v) => (has(v) ? '$' + Math.round(v).toLocaleString('en-US') : '—');
const num = (v, d = 0) => (has(v) ? Number(v).toLocaleString('en-US', { maximumFractionDigits: d, minimumFractionDigits: d }) : '—');
const pct = (v, d = 1) => (has(v) ? Number(v).toFixed(d) + '%' : '—');
function date(v, opts = { month: 'short', day: 'numeric', year: 'numeric' }) {
  if (!v) return '—';
  const d = new Date(v);
  return isNaN(d) ? esc(v) : d.toLocaleDateString('en-US', opts);
}

/* ---------- dashboard ---------- */
const CARD = 'rounded-2xl border border-momentum-grayLight bg-white p-6 shadow-sm sm:p-8';
const H2 = 'font-serif text-2xl font-bold text-momentum-blue';
const EYEBROW = 'text-xs font-bold uppercase tracking-widest text-teal-600';

function section(eyebrow, title, body, intro = '') {
  return `<section class="${CARD}">
    <p class="${EYEBROW}">${esc(eyebrow)}</p>
    <h2 class="mt-1 ${H2}">${esc(title)}</h2>
    ${intro ? `<p class="mt-1 text-sm text-slate-600">${intro}</p>` : ''}
    <div class="mt-5">${body}</div>
  </section>`;
}

function tile(label, value, sub = '') {
  return `<div class="rounded-xl bg-momentum-bgLight p-4">
    <p class="text-xs font-semibold uppercase tracking-wide text-slate-500">${esc(label)}</p>
    <p class="mt-1 font-serif text-2xl font-bold text-momentum-blue">${value}</p>
    ${sub ? `<p class="mt-0.5 text-xs text-slate-500">${sub}</p>` : ''}
  </div>`;
}

function empty(text) { return `<p class="rounded-xl bg-momentum-bgLight p-4 text-sm text-slate-500">${esc(text)}</p>`; }

function renderHeader(r) {
  const l = r.listing;
  const facts = [
    ['List price', money(l.price)],
    ['Days on market', num(l.daysOnMarket)],
    ['Listed', date(l.listDate)],
    ['Beds / Baths', has(l.beds) ? `${num(l.beds)} / ${num(l.baths, 1).replace('.0', '')}` : '—'],
    ['Sq ft', num(l.sqft)],
    ['Price / sq ft', money(l.pricePerSqft)],
  ];
  const photos = (l.photos && l.photos.length ? l.photos : (l.photo ? [l.photo] : []));
  const gallery = photos.length > 1 ? `<section class="${CARD}">
    <p class="${EYEBROW}">Your listing photos</p>
    <div class="mt-4 flex snap-x gap-3 overflow-x-auto pb-2">${photos.map((p, i) => `<a href="${esc(p)}" target="_blank" rel="noopener noreferrer" class="shrink-0 snap-start"><img src="${esc(p)}" alt="Listing photo ${i + 1}" loading="lazy" class="h-40 w-60 rounded-xl object-cover" /></a>`).join('')}</div>
  </section>` : '';
  return `<section class="overflow-hidden rounded-2xl border border-momentum-grayLight bg-white shadow-sm md:flex">
    ${photos[0] ? `<img src="${esc(photos[0])}" alt="${esc(l.address)}" class="h-56 w-full object-cover md:h-auto md:w-2/5" />` : ''}
    <div class="flex-1 p-6 sm:p-8">
      <div class="flex flex-wrap items-center gap-3">
        <span class="rounded-full bg-teal-600 px-3 py-1 text-xs font-bold uppercase tracking-wide text-white">${esc(l.status || 'Active')}</span>
        ${l.mls ? `<span class="text-xs text-slate-500">MLS #${esc(l.mls)}</span>` : ''}
      </div>
      <h2 class="mt-3 font-serif text-3xl font-bold leading-tight text-momentum-blue">${esc(l.address)}</h2>
      ${l.neighborhood ? `<p class="mt-1 text-sm text-slate-600">${esc(l.neighborhood)}</p>` : ''}
      <dl class="mt-5 grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-3">
        ${facts.map(([k, v]) => `<div><dt class="text-xs font-semibold uppercase tracking-wide text-slate-500">${k}</dt><dd class="mt-0.5 text-lg font-semibold text-slate-800">${v}</dd></div>`).join('')}
      </dl>
      <div class="mt-6 flex flex-wrap items-center gap-x-5 gap-y-2 text-sm">
        ${l.link ? `<a href="${esc(l.link)}" target="_blank" rel="noopener noreferrer" class="font-semibold text-momentum-blue underline hover:text-teal-700">View your listing</a>` : ''}
        <span class="text-slate-500">Updated ${date(r.updatedAt, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</span>
      </div>
    </div>
  </section>${gallery}`;
}

function renderNote(r) {
  if (!r.listing.agentNote) return '';
  return `<section class="rounded-2xl border-l-4 border-teal-600 bg-white p-6 shadow-sm">
    <p class="${EYEBROW}">A note from Sarah &amp; Sarah</p>
    <p class="mt-2 whitespace-pre-line text-base leading-relaxed text-slate-700">${esc(r.listing.agentNote)}</p>
  </section>`;
}

function renderMarketing(items) {
  if (!items.length) return section('What we are doing', 'Your Marketing Plan', empty('Your marketing plan will appear here shortly.'));
  const done = items.filter((i) => /done|complete/i.test(i.status)).length;
  const icon = (s) => /done|complete/i.test(s)
    ? '<span class="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-teal-600 text-xs font-bold text-white">&check;</span>'
    : /progress|underway|ongoing/i.test(s)
      ? '<span class="flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-2 border-amber-500"><span class="h-2.5 w-2.5 rounded-full bg-amber-500"></span></span>'
      : '<span class="h-6 w-6 shrink-0 rounded-full border-2 border-momentum-grayLight"></span>';
  const body = `<div class="mb-5">
      <div class="flex justify-between text-sm"><span class="font-semibold text-slate-700">${done} of ${items.length} steps complete</span></div>
      <div class="mt-2 h-2 overflow-hidden rounded-full bg-momentum-bgLight"><div class="h-full rounded-full bg-teal-600" style="width:${Math.round((done / items.length) * 100)}%"></div></div>
    </div>
    <ul class="divide-y divide-momentum-grayLight">
      ${items.map((i) => `<li class="flex gap-3 py-3">${icon(i.status)}
        <div class="min-w-0 flex-1">
          <div class="flex flex-wrap items-baseline justify-between gap-x-3"><p class="font-semibold text-slate-800">${esc(i.step)}</p><p class="text-xs text-slate-500">${esc(i.status || 'Planned')}${i.date ? ' · ' + date(i.date) : ''}</p></div>
          ${i.notes ? `<p class="mt-0.5 text-sm text-slate-600">${esc(i.notes)}</p>` : ''}
        </div></li>`).join('')}
    </ul>`;
  return section('What we are doing', 'Your Marketing Plan', body);
}

function renderPriceHistory(rows) {
  if (!rows?.length) return section('Your price', 'Price History', empty('Price and status changes are recorded automatically. The first entry appears the next time the listing is refreshed.'));
  const th = 'px-3 py-2 text-left text-xs font-semibold uppercase tracking-wide text-slate-500';
  const td = 'px-3 py-2 text-sm text-slate-700 whitespace-nowrap';
  const body = `<div class="overflow-x-auto"><table class="min-w-full divide-y divide-momentum-grayLight">
    <thead><tr><th class="${th}">Date</th><th class="${th}">List price</th><th class="${th}">Status</th><th class="${th}">Change</th></tr></thead>
    <tbody class="divide-y divide-momentum-grayLight">${rows.map((row, i) => {
      const prev = i > 0 ? rows[i - 1].price : null;
      const delta = has(prev) && has(row.price) ? row.price - prev : null;
      const change = delta === null ? '—' : delta === 0 ? 'No change' : (delta > 0 ? '+' : '−') + money(Math.abs(delta));
      return `<tr><td class="${td}">${date(row.date)}</td><td class="${td}">${money(row.price)}</td><td class="${td}">${esc(row.status || '—')}</td><td class="${td}">${change}</td></tr>`;
    }).join('')}</tbody></table></div>`;
  return section('Your price', 'Price History', body, 'Our record of your list price. This is not the MLS price-change history, which realMLS treats as confidential.');
}

function safeUrl(u) {
  const s = String(u || '').trim();
  return /^https?:\/\//i.test(s) ? s : '';
}

function renderNews(items) {
  if (!items?.length) return section('Local market', 'Market Notes', empty('Market notes appear here from public mortgage rates, public ZIP trends, and notes we write for you.'));
  const body = `<ul class="space-y-3">${items.map((item) => {
    const href = safeUrl(item.url);
    const headline = href
      ? `<a href="${esc(href)}" target="_blank" rel="noopener noreferrer" class="text-momentum-blue underline hover:text-teal-700">${esc(item.headline)}</a>`
      : esc(item.headline);
    return `<li class="rounded-xl border border-momentum-grayLight p-4">
      <div class="flex flex-wrap items-baseline justify-between gap-x-3 text-xs text-slate-500"><span>${esc(item.source || 'Market note')}</span><span>${date(item.date)}</span></div>
      <p class="mt-1 font-semibold text-slate-800">${headline}</p>
      ${item.summary ? `<p class="mt-1 text-sm text-slate-600">${esc(item.summary)}</p>` : ''}
    </li>`;
  }).join('')}</ul>`;
  return section('Local market', 'Market Notes', body, 'Short notes from public sources and from us. Full news articles are linked, not copied.');
}

function renderShowings(r) {
  const fb = r.feedback || [];
  const t = r.exposure?.totals || {};
  const tiles = `<div class="grid grid-cols-2 gap-3">
    ${tile('Showings', num(t.showings))}
    ${tile('Feedback received', num(fb.length))}
  </div>`;
  const list = fb.length
    ? `<ul class="mt-5 space-y-3">${fb.map((f) => `<li class="rounded-xl border border-momentum-grayLight p-4">
        <div class="flex flex-wrap items-baseline justify-between gap-x-3 text-xs text-slate-500"><span>${date(f.date)}${f.agent ? ' · ' + esc(f.agent) : ''}</span>${f.interest ? `<span class="font-semibold text-momentum-blue">Interest: ${esc(f.interest)}</span>` : ''}</div>
        ${f.price ? `<p class="mt-1 text-sm text-slate-700"><span class="font-semibold">Price opinion:</span> ${esc(f.price)}</p>` : ''}
        ${f.comments ? `<p class="mt-1 whitespace-pre-line text-sm text-slate-600">${esc(f.comments)}</p>` : ''}
      </li>`).join('')}</ul>`
    : `<div class="mt-5">${empty('Showing feedback will appear here as agents send it in.')}</div>`;
  return section('Buyer activity', 'Showings & Feedback', tiles + list);
}

function renderExposure(exp) {
  const weeks = exp?.weeks || [];
  if (!weeks.length) return section('Online exposure', 'Views & Saves', empty('Weekly views and saves from Zillow, Realtor.com and Homes.com will appear here.'));
  const sites = [['zillow', 'Zillow'], ['realtor', 'Realtor.com'], ['homes', 'Homes.com']];
  const t = exp.totals;
  const tiles = `<div class="grid grid-cols-1 gap-3 sm:grid-cols-3">${sites.map(([k, name]) => tile(name, num(t[k + 'Views']) + ' <span class="text-sm font-normal text-slate-500">views</span>', num(t[k + 'Saves']) + ' saves')).join('')}</div>`;
  const th = 'px-3 py-2 text-left text-xs font-semibold uppercase tracking-wide text-slate-500';
  const td = 'px-3 py-2 text-sm text-slate-700';
  const table = `<div class="mt-5 overflow-x-auto"><table class="min-w-full divide-y divide-momentum-grayLight">
    <thead><tr><th class="${th}">Week of</th><th class="${th}">Showings</th>${sites.map(([, n]) => `<th class="${th}">${n} views / saves</th>`).join('')}</tr></thead>
    <tbody class="divide-y divide-momentum-grayLight">${weeks.map((w) => `<tr><td class="${td} whitespace-nowrap">${date(w.week, { month: 'short', day: 'numeric' })}</td><td class="${td}">${num(w.showings)}</td>${sites.map(([k]) => `<td class="${td}">${num(w[k + 'Views'])} / ${num(w[k + 'Saves'])}</td>`).join('')}</tr>`).join('')}</tbody>
  </table></div>`;
  return section('Online exposure', 'Views & Saves', tiles + table, 'How many people are finding your home on the major home search sites.');
}

const VOW_TERMS_VERSION = 'realmls-vow-2026-01';
const VOW_TERMS_MS = 90 * 864e5;
const VOW_KEY = 's2-vow-terms';

function readVowAcceptance() {
  try {
    const parsed = JSON.parse(recall(VOW_KEY) || 'null');
    if (!parsed || parsed.termsVersion !== VOW_TERMS_VERSION || parsed.agreed !== true) return null;
    if (!parsed.email || !parsed.name || !parsed.expiresAt || Date.parse(parsed.expiresAt) < Date.now()) return null;
    return parsed;
  } catch (e) { return null; }
}

function saveVowAcceptance(name, email) {
  const now = new Date();
  const rec = {
    name: name.trim(),
    email: email.trim().toLowerCase(),
    agreed: true,
    termsVersion: VOW_TERMS_VERSION,
    agreedAt: now.toISOString(),
    expiresAt: new Date(now.getTime() + VOW_TERMS_MS).toISOString(),
  };
  store(VOW_KEY, JSON.stringify(rec));
  return rec;
}

/* needed: no current agreement. confirm: agreed, email not verified yet. ready: verified email matches. */
function vowState(sessionEmail) {
  const rec = readVowAcceptance();
  if (!rec) return 'needed';
  if (!sessionEmail) return 'confirm';
  if (rec.email !== String(sessionEmail).toLowerCase()) return 'needed';
  return 'ready';
}

function mlsFresh(asOf) {
  const t = Date.parse(asOf || '');
  return !Number.isNaN(t) && Date.now() - t <= 3 * 864e5;
}

function vowNotice(asOf) {
  const end = asOf ? date(asOf) : 'the latest refresh';
  return `<div class="mt-5 space-y-2 text-xs leading-relaxed text-slate-600">
    <p>The Northeast Florida Multiple Listing Service, Inc. listing information displayed here is deemed reliable but is not guaranteed accurate by the Northeast Florida Multiple Listing Service, Inc.</p>
    <p>Based on information from Northeast Florida Multiple Listing Service, Inc. through ${end}. Northeast Florida Multiple Listing Service, Inc. does not guarantee and is not in any way responsible for its accuracy. Data maintained by Northeast Florida Multiple Listing Service, Inc. does not reflect all real estate activity in the market.</p>
    <p>© Northeast Florida Multiple Listing Service, Inc. For your personal, non-commercial use. Refreshed at least every three days. S² Home Partners Real Estate Team, brokered by Momentum Realty · <a href="tel:+14347131221" class="underline">434-713-1221</a> | <a href="tel:+18503289800" class="underline">850-328-9800</a> · <a href="mailto:S2HomePartners@gmail.com" class="underline">S2HomePartners@gmail.com</a> · <a href="/privacy" class="underline">Privacy policy</a>.</p>
  </div>`;
}

function vowGate(sessionEmail) {
  const rec = readVowAcceptance();
  const mail = sessionEmail || (rec && rec.email) || '';
  const locked = sessionEmail ? 'readonly' : '';
  const boxes = [
    ['relationship', 'I acknowledge that I have a brokerage relationship with S² Home Partners Real Estate Team, brokered by Momentum Realty. This click does not create a new representation agreement or a financial obligation.'],
    ['personal', 'MLS information I see here is only for my personal, non-commercial use.'],
    ['interest', 'I have a bona fide interest in the sale or purchase of real estate of the kind shown here.'],
    ['nocopy', 'I will not copy, redistribute, or retransmit this information except to consider the purchase or sale of an individual property.'],
    ['copyright', 'I acknowledge that Northeast Florida Multiple Listing Service, Inc. owns the copyright in its listing database.'],
    ['audit', 'I agree that Northeast Florida Multiple Listing Service, Inc. and its participants may access this portal to check compliance.'],
  ];
  return `<form id="vow-terms-form" class="space-y-4" novalidate>
    <p class="text-sm text-slate-700">Competing listings and recent sales are MLS information. realMLS requires your name, a verified email address, and agreement to these terms before that information is shown. Your own price, showings, and feedback stay visible either way.</p>
    <div class="grid gap-3 sm:grid-cols-2">
      <label class="block text-sm">Name<input id="vow-name" required value="${esc(rec && rec.name || '')}" class="mt-1 h-11 w-full rounded-xl border border-momentum-grayLight px-3" /></label>
      <label class="block text-sm">Email<input id="vow-email" type="email" required ${locked} value="${esc(mail)}" class="mt-1 h-11 w-full rounded-xl border border-momentum-grayLight px-3" /></label>
    </div>
    <ul class="space-y-2 text-sm text-slate-700">${boxes.map(([id, label]) => `<li><label class="flex gap-2"><input type="checkbox" name="${id}" required class="mt-1" /><span>${label}</span></label></li>`).join('')}</ul>
    <p class="text-xs text-slate-500">You will be asked to agree again every 90 days. The <a href="/privacy" class="underline">privacy policy</a> describes how this page uses your name and email. Questions: 434-713-1221 | 850-328-9800.</p>
    <p id="vow-terms-error" class="hidden text-sm text-rose-700"></p>
    <button type="submit" class="flex h-12 w-full items-center justify-center rounded-xl bg-teal-600 text-sm font-bold text-white hover:bg-teal-700 sm:w-auto sm:px-6">Agree and continue</button>
  </form>`;
}

function compsTable(rows, sold) {
  if (!rows?.length) return empty(sold ? 'No recent sales to show.' : 'None right now.');
  const th = 'px-3 py-2 text-left text-xs font-semibold uppercase tracking-wide text-slate-500';
  const td = 'px-3 py-2 text-sm text-slate-700 whitespace-nowrap';
  return `<div class="overflow-x-auto"><table class="min-w-full divide-y divide-momentum-grayLight">
    <thead><tr><th class="${th}">Address</th><th class="${th}">${sold ? 'Sold price' : 'Price'}</th><th class="${th}">Beds / Baths</th><th class="${th}">Sq ft</th><th class="${th}">$ / sq ft</th><th class="${th}">Days on market</th>${sold ? `<th class="${th}">Sold</th>` : ''}</tr></thead>
    <tbody class="divide-y divide-momentum-grayLight">${rows.map((c) => `<tr>
      <td class="${td}"><span class="font-semibold text-slate-800">${esc(c.address)}</span>${c.newConstruction ? ' <span class="ml-1 rounded bg-amber-50 px-1.5 py-0.5 text-[10px] font-bold uppercase text-amber-800">New build</span>' : ''}</td>
      <td class="${td}">${money(sold ? c.soldPrice : c.price)}</td>
      <td class="${td}">${has(c.beds) ? num(c.beds) + ' / ' + num(c.baths, 1).replace('.0', '') : '—'}</td>
      <td class="${td}">${num(c.sqft)}</td>
      <td class="${td}">${money(c.pricePerSqft)}</td>
      <td class="${td}">${num(c.dom)}</td>
      ${sold ? `<td class="${td}">${date(c.closeDate)}</td>` : ''}
    </tr>`).join('')}</tbody></table></div>`;
}

function renderComps(r, sessionEmail) {
  const c = r.comps || {};
  const cmp = r.compare || {};
  if (!r.mlsDisplay) {
    return section('Your competition', 'How Your Home Compares', empty('Competing listings and recent sales stay off this page while the Settings value VOW License is No. At go-live, change that value to Yes and run Update portal now. Your own price, days on market, showings, and feedback stay visible.'));
  }
  const state = vowState(sessionEmail);
  if (state === 'needed') return section('Your competition', 'How Your Home Compares', vowGate(sessionEmail), 'Northeast Florida Multiple Listing Service, Inc. listing information.');
  if (state === 'confirm') {
    const rec = readVowAcceptance();
    return section('Your competition', 'How Your Home Compares', empty('Check ' + (rec ? rec.email : 'your email') + ' and open the confirmation link on this device. Competing listings appear after that email is verified.'));
  }
  if ((c.asOf || c.active?.length || c.sold?.length) && !mlsFresh(c.asOf) && !r.sample) {
    return section('Your competition', 'How Your Home Compares', empty('This MLS information is more than three days old, so it is hidden until the next refresh.') + vowNotice(c.asOf));
  }
  if (!c.active?.length && !c.pending?.length && !c.sold?.length) {
    const waiting = r.vowServer === 'blocked' || r.vowServer === 'not-saved'
      ? 'Your agreement is saved on this device. Competing listings and recent sales stay hidden until the portal rules are published at go-live and the confirmation email is sent.'
      : 'Comparable homes in your ZIP code will appear here after our next market update.';
    return section('Your competition', 'How Your Home Compares', empty(waiting));
  }
  const bars = [['Your home', cmp.yourPricePerSqft, 'bg-teal-600'], ['Active competition (median)', cmp.activeMedianPricePerSqft, 'bg-momentum-blue'], ['Recently sold (median)', cmp.soldMedianPricePerSqft, 'bg-slate-400']].filter((b) => has(b[1]));
  const max = Math.max(...bars.map((b) => b[1]), 1);
  const chart = bars.length ? `<div class="space-y-3">${bars.map(([label, v, color]) => `<div>
      <div class="flex justify-between text-sm"><span class="text-slate-700">${label}</span><span class="font-semibold text-slate-800">${money(v)} / sq ft</span></div>
      <div class="mt-1 h-3 overflow-hidden rounded-full bg-momentum-bgLight"><div class="h-full rounded-full ${color}" style="width:${Math.round((v / max) * 100)}%"></div></div>
    </div>`).join('')}</div>` : '';
  const block = (title, rows, sold) => `<div class="mt-8"><h3 class="font-serif text-lg font-bold text-momentum-blue">${title} <span class="text-sm font-normal text-slate-500">(${rows?.length || 0})</span></h3><div class="mt-2">${compsTable(rows, sold)}</div></div>`;
  return section('Your competition', 'How Your Home Compares', chart
    + block('Active competition', c.active, false)
    + block('Under contract', c.pending, false)
    + block('Recently sold', c.sold, true)
    + vowNotice(c.asOf),
  'Homes buyers are comparing yours to, and what similar homes have sold for. At most 500 listings are shown for any one view; this page shows the closest matches.');
}

function marketLabel(months) {
  if (!has(months)) return '';
  if (months < 4) return "Seller's market";
  if (months <= 6) return 'Balanced market';
  return "Buyer's market";
}

// Realtor.com changes are fractions (0.12 = +12%); shown as "+12% vs last year".
function trend(v, label = 'vs last year') {
  if (!has(v)) return '';
  const p = Math.round(v * 100);
  return `${p > 0 ? '+' : ''}${p}% ${label}`;
}

function renderZip(r, sessionEmail) {
  const z = r.zip || {};
  const t = r.zipTrends;
  const zipCode = r.listing.zip || '';
  const mlsAllowed = r.mlsDisplay && vowState(sessionEmail) === 'ready' && (r.sample || mlsFresh(r.comps && r.comps.asOf));
  const mlsTiles = mlsAllowed && (has(z.active) || has(z.soldLast90)) ? `<div class="grid grid-cols-2 gap-3 md:grid-cols-4">
    ${tile('Active listings', num(z.active), has(z.newConstructionActive) ? `${num(z.newConstructionActive)} new construction` : '')}
    ${tile('Under contract', num(z.pending))}
    ${tile('Sold (90 days)', num(z.soldLast90))}
    ${tile('Months of supply', num(z.monthsOfSupply, 1), marketLabel(z.monthsOfSupply))}
    ${tile('Median sold price', money(z.medianSoldPrice))}
    ${tile('Median $ / sq ft', money(z.medianSoldPricePerSqft))}
    ${tile('Median days on market', num(z.medianDom))}
    ${tile('Sale-to-list price', pct(z.saleToList))}
  </div>${r.comps?.asOf ? `<p class="mt-2 text-xs text-slate-500">From the MLS as of ${date(r.comps.asOf)}.</p>` : ''}` : '';
  const trendTiles = t ? `<div class="${mlsTiles ? 'mt-8' : ''}">
    <h3 class="font-serif text-lg font-bold text-momentum-blue">Market trends &middot; ${date(t.month, { month: 'long', year: 'numeric' })}</h3>
    <div class="mt-3 grid grid-cols-2 gap-3 md:grid-cols-4">
      ${tile('Homes for sale', num(t.activeListings), trend(t.activeListingsYoY))}
      ${tile('New listings this month', num(t.newListings), trend(t.newListingsYoY))}
      ${tile('Pending sales', num(t.pendingListings), has(t.pendingRatio) ? `${num(t.pendingRatio, 2)} pending per active listing` : '')}
      ${tile('Median days on market', num(t.medianDom), trend(t.medianDomYoY))}
      ${tile('Median list price', money(t.medianListPrice), trend(t.medianListPriceYoY))}
      ${tile('Median list $ / sq ft', money(t.pricePerSqft), trend(t.pricePerSqftYoY))}
      ${tile('Listings with a price cut', has(t.priceReducedShare) ? pct(t.priceReducedShare * 100, 0) : '—', has(t.priceReducedShareYoY) ? `${t.priceReducedShareYoY > 0 ? '+' : ''}${Math.round(t.priceReducedShareYoY * 100)} pts vs last year` : '')}
    </div>
    <p class="mt-2 text-xs text-slate-500">Source: Realtor.com monthly ZIP code data, updated automatically each month.</p>
  </div>` : '';
  if (!mlsTiles && !trendTiles) return section('Your neighborhood', `ZIP Code ${zipCode}`, empty('ZIP code statistics will appear here after our next market update.'));
  return section('Your neighborhood', `ZIP Code ${zipCode}`, mlsTiles + trendTiles, 'How the whole market in your ZIP code is moving, including new construction you are competing with.');
}

function sparkline(points) {
  if (!points || points.length < 2) return '';
  const vals = points.map((p) => p.value);
  const min = Math.min(...vals), max = Math.max(...vals), span = max - min || 1;
  const w = 300, h = 60;
  const xy = vals.map((v, i) => `${((i / (vals.length - 1)) * w).toFixed(1)},${(h - 4 - ((v - min) / span) * (h - 8)).toFixed(1)}`).join(' ');
  return `<svg viewBox="0 0 ${w} ${h}" class="mt-3 h-16 w-full" preserveAspectRatio="none" aria-hidden="true"><polyline points="${xy}" fill="none" stroke="#3F7A68" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round" vector-effect="non-scaling-stroke" /></svg>
    <div class="flex justify-between text-[11px] text-slate-500"><span>${date(points[0].date, { month: 'short', year: 'numeric' })}</span><span>${date(points[points.length - 1].date, { month: 'short', year: 'numeric' })}</span></div>`;
}

function change(now, then, label) {
  if (!has(now) || !has(then)) return '';
  const d = now - then;
  const dir = d > 0.005 ? 'up' : d < -0.005 ? 'down' : 'unchanged';
  return `${dir === 'unchanged' ? 'Unchanged' : (dir === 'up' ? 'Up ' : 'Down ') + Math.abs(d).toFixed(2) + ' pts'} ${label}`;
}

function renderMarket(r) {
  const m = r.market || {};
  const rates = has(m.rate30) ? `<div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
      <div class="rounded-xl bg-momentum-bgLight p-4">
        <p class="text-xs font-semibold uppercase tracking-wide text-slate-500">30-year fixed rate</p>
        <p class="mt-1 font-serif text-3xl font-bold text-momentum-blue">${pct(m.rate30, 2)}</p>
        <p class="mt-0.5 text-xs text-slate-500">${[change(m.rate30, m.rate30WeekAgo, 'from last week'), change(m.rate30, m.rate30YearAgo, 'from a year ago')].filter(Boolean).join(' · ')}</p>
        ${sparkline(m.rate30Series)}
      </div>
      <div class="rounded-xl bg-momentum-bgLight p-4">
        <p class="text-xs font-semibold uppercase tracking-wide text-slate-500">15-year fixed rate</p>
        <p class="mt-1 font-serif text-3xl font-bold text-momentum-blue">${pct(m.rate15, 2)}</p>
        <p class="mt-0.5 text-xs text-slate-500">${[change(m.rate15, m.rate15WeekAgo, 'from last week'), change(m.rate15, m.rate15YearAgo, 'from a year ago')].filter(Boolean).join(' · ')}</p>
      </div>
    </div>
    <p class="mt-3 text-xs text-slate-500">Freddie Mac weekly average${m.rateDate ? ', week of ' + date(m.rateDate) : ''}. Lower rates raise what buyers can afford.</p>` : empty('Interest rate data will appear after our next market update.');
  const note = m.note ? `<div class="mt-6 rounded-xl border-l-4 border-teal-600 bg-momentum-bgLight p-4"><p class="text-xs font-bold uppercase tracking-widest text-teal-600">Our take on the market</p><p class="mt-1 whitespace-pre-line text-sm leading-relaxed text-slate-700">${esc(m.note)}</p></div>` : '';
  return section('The bigger picture', 'Market Conditions', rates + note);
}

function renderDashboard(report, email, onSignOut, hooks) {
  const d = $('portal-dashboard');
  const sessionEmail = email && email !== 'private-link' ? email : '';
  const who = sessionEmail
    ? `Signed in as <strong class="text-slate-800">${esc(sessionEmail)}</strong>`
    : 'Opened with your private link. Anyone with this link can see this listing, so don’t forward it.';
  const sample = report.sample ? `<p class="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-950">Sample preview. These are not real listings, sellers, or MLS records.</p>` : '';
  d.innerHTML = `<div class="space-y-6">
    ${sample}
    <div class="flex flex-wrap items-center justify-between gap-3 text-sm text-slate-600">
      <span>${who}</span>
      <button type="button" data-portal-signout class="font-semibold text-momentum-blue underline hover:text-teal-700">Sign out</button>
    </div>
    ${renderHeader(report)}
    ${renderNote(report)}
    ${renderPriceHistory(report.priceHistory)}
    <div class="grid gap-6 lg:grid-cols-2">${renderMarketing(report.marketing || [])}${renderShowings(report)}</div>
    ${renderExposure(report.exposure)}
    ${renderComps(report, sessionEmail)}
    ${renderZip(report, sessionEmail)}
    ${renderNews(report.news)}
    ${renderMarket(report)}
    <p class="text-center text-xs text-slate-500">This page is private to this listing. Your own price, showings, and feedback update from our records. Other homes’ prices are Northeast Florida Multiple Listing Service, Inc. information and appear only after you register. Figures are estimates, not an appraisal. S² Home Partners Real Estate Team, brokered by Momentum Realty · 434-713-1221 | 850-328-9800.</p>
  </div>`;
  show('portal-dashboard');
  d.querySelectorAll('[data-portal-signout]').forEach((b) => b.addEventListener('click', onSignOut));
  const form = d.querySelector('#vow-terms-form');
  if (!form) return;
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = form.querySelector('#vow-name').value.trim();
    const mail = (sessionEmail || form.querySelector('#vow-email').value).trim().toLowerCase();
    const err = form.querySelector('#vow-terms-error');
    if (!name || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mail) || !form.checkValidity()) {
      err.textContent = 'Enter your name and email, and check every box.';
      err.classList.remove('hidden');
      return;
    }
    if (sessionEmail && mail !== sessionEmail) {
      err.textContent = 'Use the email address you are signed in with.';
      err.classList.remove('hidden');
      return;
    }
    saveVowAcceptance(name, mail);
    const next = hooks && hooks.onAccept ? await hooks.onAccept(report, mail) : report;
    renderDashboard(next || report, sessionEmail || email, onSignOut, hooks);
  });
}

/* ---------- sample data for ?demo ---------- */
function sampleReport() {
  const today = new Date();
  const ago = (n) => new Date(today.getTime() - n * 864e5).toISOString().slice(0, 10);
  const series = Array.from({ length: 26 }, (_, i) => ({ date: ago((25 - i) * 7), value: +(6.9 - i * 0.03 + Math.sin(i / 3) * 0.06).toFixed(2) }));
  return {
    updatedAt: today.toISOString(),
    sample: true,
    mlsDisplay: true,
    listing: { address: '123 Sample Lane, Yulee, FL 32097', zip: '32097', neighborhood: 'Sample Neighborhood', status: 'Active', price: 449900, listDate: ago(24), daysOnMarket: 24, mls: '0000000', beds: 4, baths: 2.5, sqft: 2210, pricePerSqft: 203.6, photo: 'images/eagle-harbor.webp', photos: ['images/eagle-harbor.webp', 'images/wildlight.webp', 'images/amelia-national.jpg', 'images/oakleaf-plantation.webp'], link: '', agentNote: 'Sample note: Great turnout at Saturday’s open house. Two agents asked for disclosures, so we expect a second showing this week.' },
    priceHistory: [
      { date: ago(24), price: 469900, status: 'Active', source: 'Sample' },
      { date: ago(10), price: 449900, status: 'Active', source: 'Sample' },
    ],
    news: [
      { date: ago(3), headline: '30-year fixed mortgage rate is 6.21%', source: 'Freddie Mac', url: 'https://www.freddiemac.com/pmms', summary: 'Sample note from public weekly rate data.' },
      { date: ago(30), headline: 'ZIP 32097 listing trends', source: 'Realtor.com', url: 'https://www.realtor.com/research/data/', summary: 'Sample note from public monthly ZIP data. Median list price is down 2% from a year ago.' },
    ],
    marketing: [
      { step: 'Pricing strategy & market analysis', status: 'Done', date: ago(30) },
      { step: 'Professional photography', status: 'Done', date: ago(27) },
      { step: 'Video & drone tour', status: 'Done', date: ago(26) },
      { step: 'Live on MLS (sent to Zillow, Realtor.com, Homes.com)', status: 'Done', date: ago(24) },
      { step: 'Social media launch', status: 'Done', date: ago(23), notes: 'Facebook, Instagram, TikTok and YouTube.' },
      { step: 'Email to local agent network', status: 'Done', date: ago(22) },
      { step: 'Open house', status: 'In Progress', date: ago(-3), notes: 'Saturday 11 to 2.' },
      { step: 'Two-week price & feedback review', status: 'Planned', date: ago(-6) },
    ],
    feedback: [
      { date: ago(2), agent: 'Sample Agent', interest: 'High', price: 'About right', comments: 'Buyers loved the kitchen and the backyard. Considering a second showing.' },
      { date: ago(6), agent: 'Sample Agent', interest: 'Medium', price: 'A little high', comments: 'Liked the layout; compared it with a new build nearby.' },
    ],
    exposure: {
      weeks: [
        { week: ago(14), showings: 4, zillowViews: 612, zillowSaves: 31, realtorViews: 288, realtorSaves: 12, homesViews: 140, homesSaves: 5 },
        { week: ago(7), showings: 3, zillowViews: 455, zillowSaves: 22, realtorViews: 230, realtorSaves: 9, homesViews: 118, homesSaves: 4 },
        { week: ago(0), showings: 2, zillowViews: 390, zillowSaves: 17, realtorViews: 201, realtorSaves: 7, homesViews: 96, homesSaves: 3 },
      ],
      totals: { showings: 9, zillowViews: 1457, zillowSaves: 70, realtorViews: 719, realtorSaves: 28, homesViews: 354, homesSaves: 12 },
    },
    comps: {
      asOf: ago(1),
      active: [
        { address: '45 Example Ct', price: 465000, beds: 4, baths: 3, sqft: 2300, pricePerSqft: 202.2, dom: 41 },
        { address: '78 Model Home Way', price: 479990, beds: 4, baths: 2.5, sqft: 2260, pricePerSqft: 212.4, dom: 12, newConstruction: true },
      ],
      pending: [{ address: '9 Demo Dr', price: 439000, beds: 3, baths: 2, sqft: 2050, pricePerSqft: 214.1, dom: 18 }],
      sold: [
        { address: '210 Placeholder Pl', soldPrice: 442500, beds: 4, baths: 2.5, sqft: 2180, pricePerSqft: 203.0, dom: 33, closeDate: ago(20) },
        { address: '5 Illustration Ave', soldPrice: 455000, beds: 4, baths: 3, sqft: 2290, pricePerSqft: 198.7, dom: 47, closeDate: ago(52) },
      ],
    },
    compare: { yourPricePerSqft: 203.6, activeMedianPricePerSqft: 207.3, soldMedianPricePerSqft: 200.9 },
    zip: { active: 142, newConstructionActive: 38, pending: 61, soldLast90: 118, monthsOfSupply: 3.6, medianSoldPrice: 412000, medianSoldPricePerSqft: 198, medianDom: 39, saleToList: 97.6 },
    zipTrends: { month: ago(30).slice(0, 8) + '01', activeListings: 448, activeListingsYoY: 0.12, newListings: 121, newListingsYoY: -0.04, pendingListings: 210, pendingRatio: 0.47, medianDom: 58, medianDomYoY: 0.09, medianListPrice: 429900, medianListPriceYoY: -0.02, pricePerSqft: 205, pricePerSqftYoY: -0.01, priceReducedShare: 0.24, priceReducedShareYoY: 0.03 },
    market: { rate30: series[25].value, rate30WeekAgo: series[24].value, rate30YearAgo: 6.95, rate15: 5.62, rate15WeekAgo: 5.66, rate15YearAgo: 6.1, rateDate: ago(3), rate30Series: series, note: 'Sample note: Rates have eased this fall, bringing more buyers back. New construction incentives remain the main competition in this ZIP.' },
  };
}

/* ---------- sign-in flow ---------- */
async function main() {
  if (demo) { renderDashboard(sampleReport(), 'sample@example.com', () => { location.href = location.pathname; }); return; }
  if (!config.apiKey) { show('portal-setup'); return; }

  const [{ initializeApp }, authMod, fsMod] = await Promise.all([
    import(SDK + 'firebase-app.js'), import(SDK + 'firebase-auth.js'), import(SDK + 'firebase-firestore.js'),
  ]);
  const app = initializeApp(config);
  const auth = authMod.getAuth(app);
  const db = fsMod.getFirestore(app);

  const signOutNow = async () => { await authMod.signOut(auth); store(EMAIL_KEY, null); store(VOW_KEY, null); show('portal-signin'); };

  async function persistVow(report, mail) {
    const user = auth.currentUser;
    const verified = user && (user.email || '').toLowerCase() === mail;
    if (!verified) {
      try {
        const keep = shareToken ? '?t=' + shareToken : '';
        await authMod.sendSignInLinkToEmail(auth, mail, { url: location.origin + location.pathname + keep, handleCodeInApp: true });
        store(EMAIL_KEY, mail);
      } catch (err) { console.error('VOW confirmation link failed:', err && err.code); }
      return report;
    }
    const rec = readVowAcceptance();
    let next = Object.assign({}, report);
    try {
      await fsMod.setDoc(fsMod.doc(db, 'vowRegistrations', mail), {
        name: rec ? rec.name : '',
        email: mail,
        username: mail,
        agreed: true,
        termsVersion: VOW_TERMS_VERSION,
        agreedAt: rec ? rec.agreedAt : new Date().toISOString(),
        expiresAt: rec ? rec.expiresAt : new Date(Date.now() + VOW_TERMS_MS).toISOString(),
      }, { merge: true });
    } catch (err) {
      console.error('VOW registration was not saved on the server:', err && err.code);
      next.vowServer = 'not-saved';
    }
    const listingId = report.listing && report.listing.id;
    if (!listingId) return next;
    try {
      const snap = await fsMod.getDoc(fsMod.doc(db, 'vowListings', listingId));
      if (snap.exists() && snap.data().payload) {
        const vow = JSON.parse(snap.data().payload);
        next = Object.assign({}, next, { comps: vow.comps || next.comps, compare: vow.compare || {}, zip: vow.zip || {}, vowServer: 'loaded' });
      } else if (next.vowServer !== 'not-saved') {
        next.vowServer = 'empty';
      }
    } catch (err) {
      console.error('VOW listings are not readable yet:', err && err.code);
      next.vowServer = next.vowServer === 'not-saved' ? 'not-saved' : 'blocked';
    }
    return next;
  }

  const hooks = { onAccept: persistVow };

  if (authMod.isSignInWithEmailLink(auth, location.href)) {
    const done = async (email) => {
      await authMod.signInWithEmailLink(auth, email, location.href);
      store(EMAIL_KEY, null);
      location.replace(location.pathname + (shareToken ? '?t=' + shareToken : ''));
    };
    const saved = recall(EMAIL_KEY);
    if (saved) {
      try { await done(saved); } catch (err) { linkFailed(err); }
    } else {
      show('portal-confirm-email');
      $('portal-confirm-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        try { await done($('portal-confirm-input').value.trim().toLowerCase()); } catch (err) { linkFailed(err); }
      });
    }
    return;
  }

  if (shareToken) {
    show('portal-loading');
    let shareReport = null;
    try {
      const snap = await fsMod.getDoc(fsMod.doc(db, 'shares', shareToken));
      if (snap.exists() && snap.data().report) shareReport = JSON.parse(snap.data().report);
    } catch (err) { console.error('Seller portal link failed:', err && err.code, err); }
    if (!shareReport) { show('portal-bad-link'); return; }
    authMod.onAuthStateChanged(auth, async (user) => {
      const sessionEmail = user && user.email ? user.email.toLowerCase() : '';
      let report = shareReport;
      if (sessionEmail && vowState(sessionEmail) === 'ready') report = await persistVow(report, sessionEmail);
      renderDashboard(report, sessionEmail, signOutNow, hooks);
    });
    return;
  }
  document.querySelectorAll('[data-portal-signout]').forEach((b) => b.addEventListener('click', signOutNow));

  // A link that can't be used: explain why (with Firebase's reason code) and offer a fresh link on the same screen.
  function linkFailed(err) {
    const code = (err && err.code) || 'unknown';
    console.error('Seller portal sign-in failed:', code, err);
    history.replaceState(null, '', location.pathname);
    const why = {
      'auth/invalid-action-code': 'That sign-in link has already been used or is no longer valid.',
      'auth/expired-action-code': 'That sign-in link has expired.',
      'auth/invalid-email': 'That email doesn’t match the one the link was sent to.',
      'auth/network-request-failed': 'We couldn’t reach the sign-in service. Check your connection and try again.',
    }[code] || 'Something went wrong signing you in.';
    show('portal-signin');
    showError('portal-signin-error', why + ' Enter your email below for a new link. (Code: ' + code + ')');
  }

  $('portal-signin-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const input = $('portal-email');
    const email = input.value.trim().toLowerCase();
    if (!input.checkValidity() || !email) return showError('portal-signin-error', 'Please enter a valid email address.');
    const btn = e.target.querySelector('button');
    btn.disabled = true;
    try {
      await authMod.sendSignInLinkToEmail(auth, email, { url: location.origin + location.pathname, handleCodeInApp: true });
      store(EMAIL_KEY, email);
      $('portal-sent-to').textContent = email;
      show('portal-check-email');
    } catch (err) {
      showError('portal-signin-error', 'We couldn’t send the link just now. Please try again in a minute.');
    } finally { btn.disabled = false; }
  });

  authMod.onAuthStateChanged(auth, async (user) => {
    if (!user) { if (!authMod.isSignInWithEmailLink(auth, location.href)) show('portal-signin'); return; }
    const email = (user.email || '').toLowerCase();
    show('portal-loading');
    // Reason shown in small print if nothing is found, so we can tell "not published yet" from "blocked".
    let reason = 'no-seller-record';
    try {
      const seller = await fsMod.getDoc(fsMod.doc(db, 'sellers', email));
      const ids = seller.exists() ? seller.data().listingIds || [] : [];
      if (seller.exists()) reason = ids.length ? 'listing-not-found' : 'no-listings-linked';
      for (const id of ids) {
        try {
          const snap = await fsMod.getDoc(fsMod.doc(db, 'listings', id));
          if (snap.exists()) {
            let report = JSON.parse(snap.data().report);
            if (vowState(email) === 'ready') report = await persistVow(report, email);
            renderDashboard(report, email, signOutNow, hooks);
            return;
          }
        } catch (err) { reason = 'listing-' + (err.code || 'error'); }
      }
    } catch (err) { reason = 'seller-' + (err.code || 'error'); console.error('Seller portal lookup failed:', err); }
    document.querySelectorAll('[data-portal-email]').forEach((el) => { el.textContent = email; });
    $('portal-nolisting-reason').textContent = '(Code: ' + reason + ')';
    show('portal-nolisting');
  });
}

function showError(id, msg) { const el = $(id); el.textContent = msg; el.classList.remove('hidden'); }

main().catch(() => show('portal-setup'));
