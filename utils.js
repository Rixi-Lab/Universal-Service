const { SiteSettings } = require('./models');
const IST_TZ = 'Asia/Kolkata';
const money = n => Math.round((Number(n) || 0) * 100) / 100;
const num = (v, d = 0) => { const n = parseFloat(v); return Number.isFinite(n) ? n : d; };
const escRegex = s => String(s || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
function getNowIST(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: IST_TZ,
    weekday: 'long',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false
  }).formatToParts(date);
  const map = {};
  for (const p of parts) {
    if (p.type !== 'literal') map[p.type] = p.value;
  }
  const hour = map.hour === '24' ? 0 : Number(map.hour);
  return {
    weekday: map.weekday,
    year: Number(map.year),
    month: Number(map.month),
    day: Number(map.day),
    hour,
    minute: Number(map.minute),
    second: Number(map.second)
  };
}
function formatTime12(hhmm) {
  if (!hhmm || typeof hhmm !== 'string') return '';
  const m = hhmm.trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return hhmm;
  let h = Number(m[1]);
  const min = m[2];
  if (!Number.isFinite(h) || h < 0 || h > 23) return hhmm;
  const period = h >= 12 ? 'PM' : 'AM';
  h = h % 12 || 12;
  return `${h}:${min} ${period}`;
}
function formatDateTimeIST(d) {
  if (!d) return '';
  return new Date(d).toLocaleString('en-IN', {
    timeZone: IST_TZ,
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true
  }).replace(/\bam\b/gi, 'AM').replace(/\bpm\b/gi, 'PM');
}
function istDateStr(d = new Date()) {
  const { year, month, day } = getNowIST(new Date(d));
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}
function getISTDayStart(d = new Date()) {
  return new Date(`${istDateStr(d)}T00:00:00+05:30`);
}
function getISTMonthStart(d = new Date()) {
  const { year, month } = getNowIST(new Date(d));
  return new Date(`${year}-${String(month).padStart(2, '0')}-01T00:00:00+05:30`);
}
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
    const nowIST = getNowIST();
    const today = (settings.openingHours || []).find(h => h.day === nowIST.weekday);
    if (!today || today.isClosed) return { open: false, label: 'Closed today' };
    const cur = nowIST.hour * 60 + nowIST.minute;
    const [oh, om] = today.open.split(':').map(Number);
    const [ch, cm] = today.close.split(':').map(Number);
    const isOpen = cur >= oh * 60 + om && cur < ch * 60 + cm;
    return {
      open: isOpen,
      label: isOpen ? `Open now - closes ${formatTime12(today.close)}` : `Closed - opens ${formatTime12(today.open)}`
    };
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
  const from = req.query.from ? new Date(req.query.from + 'T00:00:00+05:30') : getISTMonthStart(now);
  const to = req.query.to ? new Date(req.query.to + 'T23:59:59.999+05:30') : now;
  return { from, to };
}
function amountInWords(amount) {
  const ones = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine',
    'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
  const tens = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
  const twoDigits = n => n < 20 ? ones[n] : tens[Math.floor(n / 10)] + (n % 10 ? ' ' + ones[n % 10] : '');
  const toWords = n => {
    if (n === 0) return '';
    let out = '';
    if (Math.floor(n / 10000000)) { out += toWords(Math.floor(n / 10000000)) + ' Crore '; n %= 10000000; }
    if (Math.floor(n / 100000)) { out += toWords(Math.floor(n / 100000)) + ' Lakh '; n %= 100000; }
    if (Math.floor(n / 1000)) { out += toWords(Math.floor(n / 1000)) + ' Thousand '; n %= 1000; }
    if (Math.floor(n / 100)) { out += ones[Math.floor(n / 100)] + ' Hundred '; n %= 100; }
    if (n > 0) out += twoDigits(n);
    return out.trim();
  };
  const val = Math.max(0, Math.round((Number(amount) || 0) * 100) / 100);
  const rupees = Math.floor(val);
  const paise = Math.round((val - rupees) * 100);
  if (rupees === 0 && paise === 0) return 'Zero Rupees Only';
  const parts = [];
  if (rupees > 0) parts.push('Rupees ' + toWords(rupees));
  if (paise > 0) parts.push((rupees > 0 ? 'and ' : '') + twoDigits(paise) + ' Paise');
  return parts.join(' ') + ' Only';
}
module.exports = {
  IST_TZ, money, num, escRegex, getNowIST, formatTime12, formatDateTimeIST,
  istDateStr, getISTDayStart, getISTMonthStart, getSettings, defaultHours, shopStatus, sendCsv, dateRange, amountInWords
};
