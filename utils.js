const { SiteSettings } = require('./models');
const money = n => Math.round((Number(n) || 0) * 100) / 100;
const num = (v, d = 0) => { const n = parseFloat(v); return Number.isFinite(n) ? n : d; };
const escRegex = s => String(s || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
async function getSettings() {
  let s = await SiteSettings.findOne({ key: 'main' });
  if (!s) s = await SiteSettings.create({ key: 'main', openingHours: defaultHours() });
  return s;
}
function defaultHours() {
  return ['Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday']
    .map(day => ({ day, open: '09:00', close: '21:00', isClosed: false }));
}
function shopStatus(settings) {
  try {
    const now = new Date();
    const days = ['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];
    const today = (settings.openingHours || []).find(h => h.day === days[now.getDay()]);
    if (!today || today.isClosed) return { open: false, label: 'Closed today' };
    const cur = now.getHours() * 60 + now.getMinutes();
    const [oh, om] = today.open.split(':').map(Number);
    const [ch, cm] = today.close.split(':').map(Number);
    const isOpen = cur >= oh * 60 + om && cur < ch * 60 + cm;
    return { open: isOpen, label: isOpen ? `Open now - closes ${today.close}` : `Closed - opens ${today.open}` };
  } catch { return { open: false, label: '' }; }
}
function csvEscape(v) { const s = String(v ?? ''); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }
function sendCsv(res, filename, rows) {
  res.setHeader('Content-Type', 'text/csv');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.send(rows.map(r => r.map(csvEscape).join(',')).join('\n'));
}
function dateRange(req) {
  const now = new Date();
  const from = req.query.from ? new Date(req.query.from + 'T00:00:00') : new Date(now.getFullYear(), now.getMonth(), 1);
  const to = req.query.to ? new Date(req.query.to + 'T23:59:59.999') : now;
  return { from, to };
}
module.exports = { money, num, escRegex, getSettings, defaultHours, shopStatus, sendCsv, dateRange };
