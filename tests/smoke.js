/* Smoke test: in-memory MongoDB + real HTTP flows. Run: npm test */
const { MongoMemoryServer } = require('mongodb-memory-server');

let failures = 0;
function check(name, cond, extra = '') {
  console.log((cond ? 'PASS' : 'FAIL') + ' - ' + name + (extra ? ' (' + extra + ')' : ''));
  if (!cond) failures++;
}

async function main() {
  const mongod = await MongoMemoryServer.create({
    instance: { args: ['--wiredTigerCacheSizeGB', '0.25'] }
  });
  const uri = mongod.getUri() + 'universal_test';
  process.env.DB_MODE = 'local';
  process.env.MONGODB_URI = uri;
  process.env.SESSION_SECRET = 'test-secret-at-least-32-characters-long-123456';
  process.env.ADMIN_EMAIL = 'admin@universalcommunication.local';
  process.env.ADMIN_PASSWORD = 'ChangeMe@123';
  process.env.NODE_ENV = 'test';

  // Seed in-process (same code path as `npm run seed`)
  await require('../scripts/seed')();

  const mongoose = require('mongoose');
  const app = require('../app');
  const { Product, Bill, Customer, Enquiry } = require('../models');
  const server = app.listen(0);
  const base = 'http://127.0.0.1:' + server.address().port;

  let cookie = '';
  async function req(method, url, body, isJson) {
    const headers = { cookie };
    let payload;
    if (body && isJson) { headers['content-type'] = 'application/json'; payload = JSON.stringify(body); }
    else if (body) { headers['content-type'] = 'application/x-www-form-urlencoded'; payload = new URLSearchParams(body).toString(); }
    const res = await fetch(base + url, { method, headers, body: payload, redirect: 'manual' });
    const setCookie = res.headers.get('set-cookie');
    if (setCookie) cookie = setCookie.split(';')[0];
    return { status: res.status, text: await res.text(), location: res.headers.get('location') };
  }
  const csrfOf = html => (html.match(/name="_csrf" value="([a-f0-9]+)"/) || [])[1];

  // 1. Home page
  let r = await req('GET', '/');
  check('home page 200 + shop name', r.status === 200 && r.text.includes('Universal Service'));
  check('home shows services', r.text.includes('Mobile Repairing'));
  let csrf = csrfOf(r.text);

  // 2. Enquiry
  r = await req('POST', '/enquiry', { _csrf: csrf, name: 'Test User', phone: '9876543210', message: 'Xerox rate?' });
  check('enquiry saved', (await Enquiry.countDocuments()) === 1);

  // 3. Admin protected when logged out
  cookie = '';
  r = await req('GET', '/admin');
  check('admin redirects to login when logged out', r.status === 302 && r.location.includes('/admin/login'));

  // 4. Login wrong + right
  r = await req('GET', '/admin/login'); csrf = csrfOf(r.text);
  r = await req('POST', '/admin/login', { _csrf: csrf, email: 'admin@universalcommunication.local', password: 'wrong' });
  check('wrong password rejected', r.status === 401);
  r = await req('GET', '/admin/login'); csrf = csrfOf(r.text);
  r = await req('POST', '/admin/login', { _csrf: csrf, email: 'admin@universalcommunication.local', password: 'ChangeMe@123' });
  check('admin login works', r.status === 302 && r.location === '/admin');
  r = await req('GET', '/admin'); csrf = csrfOf(r.text);
  check('dashboard loads', r.status === 200 && r.text.includes('Dashboard'));

  // 5. Create product stock 10
  const cats = await req('GET', '/admin/products/new');
  csrf = csrfOf(cats.text);
  // multipart not needed: use urlencoded (multer only on that route - use FormData)
  const fd = new FormData();
  fd.append('name', 'Test Charger'); fd.append('purchasePrice', '200');
  fd.append('sellingPrice', '400'); fd.append('stockQty', '10');
  fd.append('sku', 'TEST-001'); fd.append('isActive', 'on'); fd.append('showOnWebsite', 'on');
  let res = await fetch(base + '/admin/products?_csrf=' + csrf, { method: 'POST', headers: { cookie }, body: fd, redirect: 'manual' });
  check('product created', res.status === 302);
  const product = await Product.findOne({ sku: 'TEST-001' });
  check('product stock = 10', product && product.stockQty === 10);

  // 6. Search API
  r = await req('GET', '/admin/billing/search-items?q=Test%20Charger');
  check('billing search finds product', r.text.includes('Test Charger'));

  // 7. Create bill qty 3 + service + custom, partial payment
  r = await req('GET', '/admin/billing/new'); csrf = csrfOf(r.text);
  const svcMatch = r.text.match(/<option value="([a-f0-9]{24})" data-rate="2" data-name="Photocopy \/ Xerox">/);
  check('xerox service present in billing', !!svcMatch);
  const items = [
    { type: 'product', refId: product._id.toString(), qty: 3, rate: 400 },
    ...(svcMatch ? [{ type: 'service', refId: svcMatch[1], qty: 50, rate: 2 }] : []),
    { type: 'custom', name: 'Form filling charge', qty: 1, rate: 100 }
  ];
  r = await req('POST', '/admin/billing', {
    _csrf: csrf, itemsJson: JSON.stringify(items), customerName: 'Ramesh',
    customerMobile: '9000000001', discountType: 'amount', discountValue: '0',
    paymentMode: 'partial', amountReceived: '1000'
  });
  check('bill created (redirect to bill)', r.status === 302 && r.location.includes('/admin/bills/'));
  const bill = await Bill.findOne().sort({ createdAt: -1 });
  check('bill number format UC-YYYY-0001', /^UC-\d{4}-\d{4}$/.test(bill.billNumber), bill.billNumber);
  check('bill total = 1200+100+100 = 1400', bill.grandTotal === 1400, String(bill.grandTotal));
  check('bill balance due = 400', bill.balanceDue === 400 && bill.status === 'partial');
  const after = await Product.findById(product._id);
  check('stock decreased 10 -> 7', after.stockQty === 7);
  const cust = await Customer.findOne({ mobile: '9000000001' });
  check('customer udhaar = 400', cust && cust.pendingBalance === 400);

  // 8. Insufficient stock blocked
  r = await req('GET', '/admin/billing/new'); csrf = csrfOf(r.text);
  const billsBefore = await Bill.countDocuments();
  r = await req('POST', '/admin/billing', {
    _csrf: csrf, itemsJson: JSON.stringify([{ type: 'product', refId: product._id.toString(), qty: 99, rate: 400 }]),
    customerName: 'Walk-in', paymentMode: 'cash', amountReceived: ''
  });
  check('insufficient stock blocked', (await Bill.countDocuments()) === billsBefore &&
    (await Product.findById(product._id)).stockQty === 7);

  // 9. Print views
  r = await req('GET', `/admin/bills/${bill._id}/print?format=a4`);
  check('A4 print renders', r.status === 200 && r.text.includes(bill.billNumber));
  r = await req('GET', `/admin/bills/${bill._id}/print?format=thermal`);
  check('thermal print renders', r.status === 200 && r.text.includes('TOTAL'));

  // 10. Record pending payment -> udhaar cleared
  r = await req('GET', `/admin/bills/${bill._id}`); csrf = csrfOf(r.text);
  r = await req('POST', `/admin/bills/${bill._id}/payment`, { _csrf: csrf, amount: '400', mode: 'upi' });
  const bill2 = await Bill.findById(bill._id);
  const cust2 = await Customer.findOne({ mobile: '9000000001' });
  check('pending payment clears bill + udhaar', bill2.status === 'paid' && bill2.balanceDue === 0 && cust2.pendingBalance === 0);

  // 11. Cancel bill restores stock
  r = await req('GET', `/admin/bills/${bill._id}`); csrf = csrfOf(r.text);
  r = await req('POST', `/admin/bills/${bill._id}/cancel`, { _csrf: csrf, reason: 'test cancel' });
  const bill3 = await Bill.findById(bill._id);
  check('cancel restores stock 7 -> 10', bill3.status === 'cancelled' &&
    (await Product.findById(product._id)).stockQty === 10);

  // 12. Reports + public pages
  r = await req('GET', '/admin/reports');
  check('reports page loads', r.status === 200 && r.text.includes('Total Sale'));
  for (const p of ['/services', '/products', '/contact', '/sitemap.xml', '/robots.txt']) {
    r = await req('GET', p);
    check('public ' + p + ' 200', r.status === 200);
  }
  // 13. CSRF enforced
  r = await req('POST', '/admin/logout', {});
  check('POST without CSRF rejected', r.status === 403);

  server.close();
  await mongoose.disconnect();
  await mongod.stop();
  console.log(failures ? `\n${failures} FAILURE(S)` : '\nALL SMOKE TESTS PASSED');
  process.exit(failures ? 1 : 0);
}
main().catch(e => { console.error(e); process.exit(1); });
