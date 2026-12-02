/**
 * Pure creative identity and daily-fact aggregation; no IO/currency conversion.
 * CommonJS exports / browser global GlvCreativeEval:
 *   identity(row, {market}) -> {concept, variant, cw, status, reason, provenance}
 *   keys(row, {market, period}) -> stable JSON tuple source/concept/variant keys
 *   metrics(rows) -> absolute sums plus roas, ctr, cpm, cost_lpv, cvr
 *   aggregate(rows, {market, accounts, since, until, grain, groups})
 *     -> {parents, totals, source_count, coverage:{by_reason, exceptions}}
 *
 * Aggregate requires normalized numeric daily facts with explicit row.market,
 * account_id, ad_id (or id), and YYYY-MM-DD date. Accounts stay separate even
 * when both are selected. Values must already be in the upstream report currency.
 * Each parent represents one account/concept/period and has variant children;
 * parents and children are alternative views, NEVER additive levels. Provenance
 * retains every included source fact, including zeros. Duplicate account/ad/date
 * facts throw rather than choosing a possibly stale record or doubling totals.
 * Period bounds are calendar-aligned and clipped to the inclusive requested range
 * (observed range when omitted). No fabricated days or variants are emitted.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.GlvCreativeEval = factory();
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';
  const unspecified = 'Not specified';
  // User-approved descriptive exceptions, verified against private source IDs.
  // Never infer a code/week or map arbitrary descriptive names by similarity.
  const descriptiveIdentities = new Map([
    ['120249878573740685', ['Engagement Ad', unspecified]],
    ['120250548654240685', ['Healing', unspecified]],
    ['120250548655010685', ['Timeline', unspecified]],
    ['120250548655380685', ['Esthetician talking head', '01']],
    ['120250548655140685', ['Esthetician talking head', '02']],
    ['120250548654480685', ['Esthetician talking head', '03']]
  ]);
  const pad = n => String(Number(n)).padStart(2, '0');
  const codeLabel = m => m[1].toUpperCase() + String(Number(m[2])).padStart(m[1].toUpperCase() === 'PAC' ? 3 : 2, '0') + (m[3] || '').toUpperCase();
  function identity(row, options = {}) {
    const name = String(row.ad_name ?? row.name ?? '');
    const adset = String(row.adset_name ?? '');
    function codes(text, fallback) {
      const matches = [...text.matchAll(/(?:^|[^a-z0-9])(CC|PAC)[ _-]*(\d+)([AB])?(?=$|[^a-z0-9]|V\d)/gi)];
      const labels = [...new Set(matches.map(codeLabel))];
      const ambiguous = matches.some(m => {
        const rest = text.slice(m.index + m[0].length);
        return /^\s*[-/|,]\s*\d/.test(rest) || (fallback && /^_\d{1,3}(?=$|[_\s-])/.test(rest));
      });
      return {match: matches[0], conflict: labels.length > 1 || ambiguous};
    }
    const explicit = codes(name, false);
    const legacy = /(?:^|[^a-z0-9])AC[ _-]*(\d+)(?=$|[^a-z0-9]|V\d)/i.exec(name);
    const ai = /(?:^|[^a-z0-9])AI[ _-]*(EGC|UGC)(?:[ _-]+(\d{1,3})(?=$|[^a-z0-9]))?/i.exec(name);
    const other = /(?:^|[^a-z0-9])(?:AI[ _-]*)?(Cartoon|Studio|Compilation)(?=$|[^a-z0-9])/i.exec(name);
    const familyMatch = legacy || ai || other;
    const family = legacy ? 'AC' + pad(legacy[1]) : ai ? 'AI ' + ai[1].toUpperCase() + (ai[2] ? ' ' + pad(ai[2]) : '') : other ? 'AI ' + other[1][0].toUpperCase() + other[1].slice(1).toLowerCase() : null;
    const exactLastDay = ['120251131923860687', '120251127757710687'].includes(String(row.ad_id ?? row.id ?? '').split(':').pop());

    const fromAd = !!explicit.match;
    const descriptive = !fromAd && !family ? descriptiveIdentities.get(String(row.ad_id ?? row.id ?? '').split(':').pop()) : null;
    const selected = fromAd ? explicit : family || descriptive ? {match:null, conflict:false} : codes(adset, true);
    const match = selected.match;
    const weeks = text => [...new Set([...text.matchAll(/(?:^|[^a-z0-9])CW[ _-]*(\d{1,2})(?=$|[^a-z0-9])/gi)].filter(m => Number(m[1]) >= 1 && Number(m[1]) <= 53).map(m => 'CW' + pad(m[1])))];
    const namedWeeks = weeks(name);
    const candidates = namedWeeks.length ? namedWeeks : weeks(adset);
    const cw = candidates.length === 1 ? candidates[0] : null;
    const familyTokens = [
      ...[...name.matchAll(/(?:^|[^a-z0-9])AC[ _-]*(\d+)(?=$|[^a-z0-9]|V\d)/gi)].map(m => 'AC' + pad(m[1])),
      ...[...name.matchAll(/(?:^|[^a-z0-9])AI[ _-]*(EGC|UGC)(?:[ _-]+(\d{1,3})(?=$|[^a-z0-9]))?/gi)].map(m => 'AI ' + m[1].toUpperCase() + (m[2] ? ' ' + pad(m[2]) : ''))
    ];
    const conflict = selected.conflict || (!fromAd && new Set(familyTokens).size > 1) || candidates.length > 1;
    const base = exactLastDay ? 'AI Cartoon: Last Day' : match ? codeLabel(match) : family || (descriptive ? descriptive[0] : null);
    const concept = !conflict && base ? (cw ? cw + ' ' : '') + base : name;
    const variantMatch = fromAd ? match : familyMatch;
    const tail = variantMatch && !conflict ? name.slice(variantMatch.index + variantMatch[0].length) : '';
    const numbered = (fromAd ? /^_(\d{1,2})(?=$|[_\s-])/ : /^[ _-](\d{1,2})(?=$|[_\s-])/).exec(tail);
    const versions = [...tail.matchAll(/(?:^|[^a-z0-9])V(\d+(?:-\d+)?)(?=$|[^a-z0-9])/gi)].map(m => 'V' + m[1]);
    const hooks = [...tail.matchAll(/(?:^|[^a-z0-9])H(\d+)(?=$|[^a-z0-9])/gi)].map(m => 'H' + m[1]);
    const variant = descriptive && !conflict ? descriptive[1] : [...new Set([...(numbered ? [pad(numbered[1])] : []), ...versions, ...hooks])].join(' · ') || unspecified;
    return {concept, variant, cw, status: conflict ? 'conflict' : base ? 'mapped' : 'needs-mapping', reason: conflict ? (selected.conflict ? 'conflicting-codes' : (!fromAd && new Set(familyTokens).size > 1) ? 'conflicting-families' : 'conflicting-cw') : exactLastDay ? 'verified-ad-id' : match ? (fromAd ? 'ad-code' : 'adset-code') : family ? 'ad-family' : descriptive ? 'verified-descriptive-id' : 'missing-code', provenance: {ad_name: name, adset_name: adset, account_id: row.account_id, ad_id: row.ad_id ?? row.id}};
  }
  // CTR and CVR are percentage points (0..100), not fractions. Null inputs
  // propagate: never substitute link clicks or silently treat unknowns as zero.
  function metrics(rows) {
    const result = {};
    for (const field of ['spend', 'revenue', 'purchases', 'impressions', 'clicks', 'lpv']) {
      let sum = 0, missing = false;
      for (const row of rows) {
        const value = row[field];
        if (value == null) { missing = true; continue; }
        if (typeof value !== 'number' || !Number.isFinite(value)) throw new TypeError('Invalid metric: ' + field);
        sum += value;
      }
      result[field] = missing ? null : sum;
    }
    const ratio = (a, b, scale = 1) => result[a] !== null && result[b] > 0 ? result[a] / result[b] * scale : null;
    return {...result, roas: ratio('revenue', 'spend'), ctr: ratio('clicks', 'impressions', 100), cpm: ratio('spend', 'impressions', 1000), cost_lpv: ratio('spend', 'lpv'), cvr: ratio('purchases', 'lpv', 100)};
  }
  function keys(row, options = {}) {
    const id = identity(row, options);
    const account = String(row.account_id ?? '');
    const ad = String(row.ad_id ?? row.id ?? '');
    const concept = [options.market ?? row.market, account, id.status === 'mapped' ? id.concept : ['unmapped', ad], options.period ?? 'total'];
    return {source: JSON.stringify([account, ad, row.date]), concept: JSON.stringify(concept), variant: JSON.stringify([...concept, id.variant])};
  }
  function validDate(value) {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new TypeError('Invalid date');
    const date = new Date(value + 'T00:00:00Z');
    if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== value) throw new TypeError('Invalid date: ' + value);
    return value;
  }
  function periodFor(date, grain, since, until) {
    let start = date, end = date;
    const d = new Date(date + 'T00:00:00Z');
    const iso = value => value.toISOString().slice(0, 10);
    if (grain === 'total') { start = since; end = until; }
    if (grain === 'week') {
      d.setUTCDate(d.getUTCDate() - (d.getUTCDay() + 6) % 7);
      start = iso(d); d.setUTCDate(d.getUTCDate() + 6); end = iso(d);
    }
    if (grain === 'month') {
      d.setUTCDate(1); start = iso(d);
      d.setUTCMonth(d.getUTCMonth() + 1); d.setUTCDate(0); end = iso(d);
    }
    return {key:grain === 'total' ? 'total' : grain === 'month' ? start.slice(0, 7) : start, grain, calendar_since:start, calendar_until:end, since:start < since ? since : start, until:end > until ? until : end};
  }
  // Omitted selections mean All; [] means None. Accounts are exact IDs or
  // upstream account_label values, never inferred from campaign prefixes.
  function aggregate(rows, options = {}) {
    const {market, accounts, since, until, groups, grain = 'total'} = options;
    if (!['total','day','week','month'].includes(grain)) throw new TypeError('Invalid grain');
    if (!['CZSK', 'US'].includes(market)) throw new TypeError('Invalid market');
    if (since != null) validDate(since);
    if (until != null) validDate(until);
    if (since && until && since > until) throw new RangeError('Invalid date range');
    const selected = rows.filter(row => {
      if (row.market !== market) return false;
      if (accounts != null && !accounts.includes(String(row.account_id)) && !accounts.includes(row.account_label)) return false;
      validDate(row.date);
      if ((since && row.date < since) || (until && row.date > until)) return false;
      const campaign = String(row.campaign_name ?? '');
      const group = campaign.includes('_Promo') ? 'Promo' : campaign.includes('_WL') ? 'WL' : 'BAU';
      return market === 'US' || groups == null || groups.includes(group);
    });
    for (const row of selected) {
      if (!row.account_id) throw new TypeError('Missing account_id');
      if (!(row.ad_id ?? row.id)) throw new TypeError('Missing ad_id');
    }
    const dates = selected.map(row => row.date).sort();
    const scopeSince = since ?? dates[0] ?? null, scopeUntil = until ?? dates[dates.length - 1] ?? null;
    const seen = new Set(), parents = new Map();
    const by_reason = Object.create(null), exceptions = [];
    for (const row of selected) {
      const period = periodFor(row.date, grain, scopeSince, scopeUntil);
      const id = identity(row, options), k = keys(row, {...options, period:period.key});
      if (seen.has(k.source)) throw new Error('Duplicate source: ' + k.source);
      seen.add(k.source);
      by_reason[id.reason] = (by_reason[id.reason] || 0) + 1;
      const provenance = {...id.provenance, date: row.date, campaign_id: row.campaign_id, campaign_name: row.campaign_name};
      if (id.status !== 'mapped') exceptions.push({...id, source_key:k.source});
      if (!parents.has(k.concept)) parents.set(k.concept, {key:k.concept, concept:id.concept, account_id:row.account_id, status:id.status, period, facts:[], provenance:[], children:new Map()});
      const parent = parents.get(k.concept);
      parent.facts.push(row); parent.provenance.push(provenance);
      if (!parent.children.has(k.variant)) parent.children.set(k.variant, {key:k.variant, variant:id.variant, concept:id.concept, period:parent.period, facts:[], provenance:[]});
      const child = parent.children.get(k.variant);
      child.facts.push(row); child.provenance.push(provenance);
    }
    function finish(node) {
      const {facts, children, ...rest} = node;
      return {...rest, source_count:facts.length, metrics:metrics(facts), ...(children ? {children:[...children.values()].map(finish)} : {})};
    }
    return {parents:[...parents.values()].map(finish), totals:metrics(selected), source_count:selected.length, coverage:{by_reason, exceptions}};
  }
  return {identity, metrics, keys, aggregate};
}));
