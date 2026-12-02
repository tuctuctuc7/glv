const { timingSafeEqual, createHash } = require('crypto');
const SNAPSHOT_KEY = 'glv:bfcm:frozen:2026-11-30:00a18a60e1997e37';
const SNAPSHOT_SHA256 = '00a18a60e1997e3779f4cc8943ceb4c9953744cd89cdb1a2d4300a43097721f0';
function authorized(req) {
  // Reuse the existing GLV server credential for authorized report clients.
  const serverSecret = process.env.CRON_SECRET || process.env.GLV_META_CRON_SECRET;
  const bearer = req.headers.authorization || '';
  if (serverSecret && bearer.startsWith('Bearer ')) {
    const a = Buffer.from(bearer.slice(7)), b = Buffer.from(serverSecret);
    if (a.length === b.length && timingSafeEqual(a,b)) return true;
  }
  const expected = process.env.GLV_META_BETA_AUTH_TOKEN;
  const part = (req.headers.cookie || '').split(';').map(s=>s.trim()).find(s=>s.startsWith('glv_meta_beta='));
  const value = part ? part.slice('glv_meta_beta='.length) : '';
  if (!expected || !value) return false;
  const a=Buffer.from(value), b=Buffer.from(expected);
  return a.length===b.length && timingSafeEqual(a,b);
}
module.exports = async (req,res) => {
  res.setHeader('Cache-Control','private, no-store');
  res.setHeader('Vary','Cookie, Authorization');
  if (!authorized(req)) return res.status(401).json({error:'Unauthorized'});
  if (req.method!=='GET') { res.setHeader('Allow','GET'); return res.status(405).json({error:'Method not allowed'}); }
  // One immutable daily snapshot. Date/view controls operate on it locally.
  if (Object.keys(req.query || {}).length) return res.status(400).json({error:'Frozen report: request without query parameters; filter November 25–30 locally.'});
  const url = process.env.KV_REST_API_URL;
  const token = process.env.KV_REST_API_READ_ONLY_TOKEN;
  if (!url || !token) return res.status(503).json({error:'Frozen snapshot storage is not configured'});
  try {
    if (new URL(url).protocol !== 'https:') throw new Error('Invalid storage URL');
    const response = await fetch(url, {method:'POST',headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},body:JSON.stringify(['GET',SNAPSHOT_KEY]),signal:AbortSignal.timeout(15000)});
    const stored = await response.json();
    if (!response.ok || stored.error || typeof stored.result !== 'string' || createHash('sha256').update(stored.result).digest('hex') !== SNAPSHOT_SHA256) throw new Error('Invalid snapshot digest');
    const result = JSON.parse(stored.result);
    if (result.schema_version !== 'glv-bfcm/frozen-v1' || result.account_id !== 'act_359758259164738' || result.since !== '2026-11-25' || result.until !== '2026-11-30' || result.date !== result.until || result.currency !== 'CZK' || result.timezone !== 'Europe/Prague' || result.partial_day !== false || result.daily_breakdown !== true || result.reporting_period !== 'frozen' || result.frozen_at !== '2026-12-01T06:17:27.051Z' || result.generated_at !== '2026-12-01T06:17:27.049Z' || result.rows.length !== 128 || result.daily_rows.length !== 373 || result.campaigns.length !== 11 || result.source_ad_count !== 1647) throw new Error('Invalid snapshot identity');
    return res.status(200).json(result);
  } catch {
    return res.status(503).json({error:'Frozen snapshot unavailable. No live refresh was attempted.'});
  }
};
