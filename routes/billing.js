const express = require('express');
const mongoose = require('mongoose');
const QRCode = require('qrcode');
const { Product, Service, Customer, Bill, Payment, StockLog, Counter } = require('../models');
const { requireAuth, requireAdmin } = require('../middleware');
const { getSettings, money, num, escRegex, sendCsv, getNowIST, istDateStr } = require('../utils');
const router = express.Router();
router.use(requireAuth);
router.use(async (req, res, next) => {
  res.locals.settings = await getSettings();
  res.locals.userName = req.session.userName; res.locals.role = req.session.role; res.locals.path = req.path;
  res.locals.flash = req.session.flash; delete req.session.flash;
  next();
});
function flash(req, msg, type = 'success') { req.session.flash = { msg, type }; }

router.get('/billing/new', async (req, res, next) => {
  try {
    const services = await Service.find({ isActive: true, isBillable: true }).sort({ displayOrder: 1 });
    res.render('admin/billing', { title: 'New Bill', services });
  } catch (e) { next(e); }
});
router.get('/billing/search-items', async (req, res, next) => {
  try {
    const q = String(req.query.q || '').trim();
    const filter = { isActive: true };
    if (q) filter.$or = [{ name: new RegExp(escRegex(q), 'i') }, { sku: new RegExp(escRegex(q), 'i') }, { barcode: q }, { brand: new RegExp(escRegex(q), 'i') }];
    const products = await Product.find(filter).sort({ name: 1 }).limit(20)
      .select('name sellingPrice stockQty unit sku barcode gstPercent');
    res.json({ products });
  } catch (e) { next(e); }
});
router.get('/billing/search-customer', async (req, res, next) => {
  try {
    const q = String(req.query.q || '').trim();
    const customers = q ? await Customer.find({ $or: [{ mobile: new RegExp(escRegex(q)) }, { name: new RegExp(escRegex(q), 'i') }] }).limit(10) : [];
    res.json({ customers });
  } catch (e) { next(e); }
});

async function nextBillNumber(prefix) {
  const year = getNowIST().year;
  const counter = await Counter.findOneAndUpdate(
    { name: `bill-${year}` }, { $inc: { seq: 1 } }, { new: true, upsert: true });
  return `${prefix}-${year}-${String(counter.seq).padStart(4, '0')}`;
}

router.post('/billing', async (req, res, next) => {
  const deducted = []; // for compensating rollback
  try {
    const settings = res.locals.settings;
    let rawItems;
    try { rawItems = JSON.parse(req.body.itemsJson || '[]'); } catch { rawItems = []; }
    if (!Array.isArray(rawItems) || !rawItems.length) {
      flash(req, 'Please add at least one item to the bill.', 'error');
      return res.redirect('/admin/billing/new');
    }
    const override = req.body.overrideStock === 'on' && req.session.role === 'admin';
    const items = [];
    // Aggregate product quantities (same product may appear twice)
    const productQty = new Map();
    for (const raw of rawItems) {
      const qty = num(raw.qty); if (qty <= 0) continue;
      if (raw.type === 'product' && mongoose.isValidObjectId(raw.refId)) {
        productQty.set(raw.refId, (productQty.get(raw.refId) || 0) + qty);
      }
    }
    // Deduct stock atomically: conditional update only succeeds if enough stock.
    const productDocs = new Map();
    for (const [id, qty] of productQty) {
      const cond = override ? { _id: id, isActive: true } : { _id: id, isActive: true, stockQty: { $gte: qty } };
      const updated = await Product.findOneAndUpdate(cond, { $inc: { stockQty: -qty } }, { new: true });
      if (!updated) {
        // Roll back earlier deductions
        for (const d of deducted) await Product.findByIdAndUpdate(d.id, { $inc: { stockQty: d.qty } });
        const p = await Product.findById(id);
        flash(req, `Insufficient stock: only ${p ? p.stockQty : 0} left for "${p ? p.name : 'product'}", but ${qty} requested.`, 'error');
        return res.redirect('/admin/billing/new');
      }
      deducted.push({ id, qty });
      productDocs.set(id, updated);
    }
    // Build item snapshots; prices from DB for products/services unless admin edited rate
    for (const raw of rawItems) {
      const qty = num(raw.qty); if (qty <= 0) continue;
      if (raw.type === 'product' && productDocs.has(raw.refId)) {
        const p = productDocs.get(raw.refId);
        const rate = req.session.role === 'admin' && num(raw.rate) > 0 ? num(raw.rate) : p.sellingPrice;
        items.push({ type: 'product', refId: p._id, name: p.name, qty, rate: money(rate),
          gstPercent: settings.gstEnabled ? (p.gstPercent || 0) : 0,
          amount: money(qty * rate), purchasePriceSnapshot: p.purchasePrice || 0 });
      } else if (raw.type === 'service' && mongoose.isValidObjectId(raw.refId)) {
        const svc = await Service.findById(raw.refId);
        if (!svc) continue;
        const rate = num(raw.rate) >= 0 && raw.rate !== '' ? num(raw.rate) : svc.defaultRate;
        items.push({ type: 'service', refId: svc._id, name: svc.name, qty, rate: money(rate),
          gstPercent: 0, amount: money(qty * rate), purchasePriceSnapshot: 0 });
      } else if (raw.type === 'custom' && String(raw.name || '').trim()) {
        const rate = num(raw.rate);
        items.push({ type: 'custom', name: String(raw.name).trim().slice(0, 120), qty,
          rate: money(rate), gstPercent: 0, amount: money(qty * rate), purchasePriceSnapshot: 0 });
      }
    }
    if (!items.length) {
      for (const d of deducted) await Product.findByIdAndUpdate(d.id, { $inc: { stockQty: d.qty } });
      flash(req, 'No valid items found.', 'error');
      return res.redirect('/admin/billing/new');
    }
    // Server-side totals
    const subtotal = money(items.reduce((s, i) => s + i.amount, 0));
    const discountType = req.body.discountType === 'percent' ? 'percent' : 'amount';
    const discountValue = Math.max(0, num(req.body.discountValue));
    let discountAmount = discountType === 'percent' ? money(subtotal * discountValue / 100) : money(discountValue);
    discountAmount = Math.min(discountAmount, subtotal);
    // GST is treated as added on top of discounted product amount, per item rate
    let gstAmount = 0;
    if (settings.gstEnabled) {
      const taxableRatio = subtotal > 0 ? (subtotal - discountAmount) / subtotal : 0;
      gstAmount = money(items.reduce((s, i) => s + i.amount * taxableRatio * (i.gstPercent || 0) / 100, 0));
    }
    const beforeRound = money(subtotal - discountAmount + gstAmount);
    const grandTotal = Math.round(beforeRound);
    const roundOff = money(grandTotal - beforeRound);
    const paymentMode = ['cash','upi','card','credit','partial'].includes(req.body.paymentMode) ? req.body.paymentMode : 'cash';
    let amountReceived = money(Math.max(0, num(req.body.amountReceived)));
    if (paymentMode === 'credit') amountReceived = 0;
    if (['cash','upi','card'].includes(paymentMode) && req.body.amountReceived === '') amountReceived = grandTotal;
    amountReceived = Math.min(amountReceived, grandTotal);
    const balanceDue = money(grandTotal - amountReceived);
    const status = balanceDue <= 0 ? 'paid' : (amountReceived > 0 ? 'partial' : 'credit');

    // Customer (auto-save by mobile)
    const customerName = String(req.body.customerName || '').trim() || 'Walk-in Customer';
    const customerMobile = String(req.body.customerMobile || '').trim();
    let customer = null;
    if (customerMobile) {
      customer = await Customer.findOneAndUpdate({ mobile: customerMobile },
        { $setOnInsert: { name: customerName, mobile: customerMobile },
          $inc: { totalPurchase: grandTotal, pendingBalance: balanceDue } },
        { new: true, upsert: true });
      if (customer.name !== customerName && customerName !== 'Walk-in Customer') { customer.name = customerName; await customer.save(); }
    } else if (balanceDue > 0) {
      for (const d of deducted) await Product.findByIdAndUpdate(d.id, { $inc: { stockQty: d.qty } });
      flash(req, 'Customer mobile number is required for credit or partial bills.', 'error');
      return res.redirect('/admin/billing/new');
    }

    const bill = await Bill.create({
      billNumber: await nextBillNumber(settings.billPrefix || 'UC'),
      customer: customer ? customer._id : undefined,
      customerName, customerMobile, items, subtotal, discountType, discountValue,
      discountAmount, gstAmount, cgst: money(gstAmount / 2), sgst: money(gstAmount - money(gstAmount / 2)),
      roundOff, grandTotal, paymentMode, amountReceived, balanceDue, status,
      createdBy: req.session.userId
    });
    for (const d of deducted) {
      const p = productDocs.get(d.id);
      await StockLog.create({ product: d.id, type: 'sale', qtyChange: -d.qty, stockAfter: p.stockQty,
        bill: bill._id, reason: 'Bill ' + bill.billNumber, createdBy: req.session.userId });
    }
    if (amountReceived > 0) await Payment.create({ bill: bill._id, customer: customer ? customer._id : undefined,
      amount: amountReceived, mode: paymentMode === 'partial' ? (req.body.partialMode || 'cash') : paymentMode,
      note: 'Bill payment', receivedBy: req.session.userId });
    flash(req, `Bill ${bill.billNumber} created. Total: Rs. ${grandTotal}`);
    res.redirect('/admin/bills/' + bill._id + '?created=1');
  } catch (e) {
    for (const d of deducted) await Product.findByIdAndUpdate(d.id, { $inc: { stockQty: d.qty } }).catch(() => {});
    next(e);
  }
});

router.get('/bills', async (req, res, next) => {
  try {
    const q = {};
    if (req.session.role === 'staff') q.createdBy = req.session.userId;
    if (req.query.search) q.$or = [
      { billNumber: new RegExp(escRegex(req.query.search), 'i') },
      { customerName: new RegExp(escRegex(req.query.search), 'i') },
      { customerMobile: new RegExp(escRegex(req.query.search)) }];
    if (req.query.status) q.status = req.query.status;
    if (req.query.from || req.query.to) {
      q.createdAt = {};
      if (req.query.from) q.createdAt.$gte = new Date(req.query.from + 'T00:00:00+05:30');
      if (req.query.to) q.createdAt.$lte = new Date(req.query.to + 'T23:59:59.999+05:30');
    }
    const page = Math.max(1, num(req.query.page, 1)), per = 30;
    const [bills, total] = await Promise.all([
      Bill.find(q).sort({ createdAt: -1 }).skip((page - 1) * per).limit(per),
      Bill.countDocuments(q)]);
    res.render('admin/bills', { title: 'Bills', bills, query: req.query, page, pages: Math.ceil(total / per) || 1 });
  } catch (e) { next(e); }
});
router.get('/bills/export.csv', requireAdmin, async (req, res, next) => {
  try {
    const q = {};
    if (req.query.from || req.query.to) {
      q.createdAt = {};
      if (req.query.from) q.createdAt.$gte = new Date(req.query.from + 'T00:00:00+05:30');
      if (req.query.to) q.createdAt.$lte = new Date(req.query.to + 'T23:59:59.999+05:30');
    }
    const bills = await Bill.find(q).sort({ createdAt: 1 }).limit(5000);
    sendCsv(res, 'bills.csv', [['Bill Number','Date','Customer','Mobile','Subtotal','Discount','GST','Grand Total','Received','Balance Due','Payment Mode','Status'],
      ...bills.map(b => [b.billNumber, istDateStr(b.createdAt), b.customerName, b.customerMobile || '',
        b.subtotal, b.discountAmount, b.gstAmount, b.grandTotal, b.amountReceived, b.balanceDue, b.paymentMode, b.status])]);
  } catch (e) { next(e); }
});
router.get('/bills/:id', async (req, res, next) => {
  try {
    const bill = await Bill.findById(req.params.id);
    if (!bill) return res.status(404).render('public/error', { title: 'Not found', message: 'Bill not found.' });
    const payments = await Payment.find({ bill: bill._id }).sort({ createdAt: 1 });
    const waText = encodeURIComponent(`Universal Service\nBill ${bill.billNumber}\nTotal: Rs. ${bill.grandTotal}\nPaid: Rs. ${bill.amountReceived}\nBalance: Rs. ${bill.balanceDue}\nThank you!`);
    const waLink = bill.customerMobile ? `https://wa.me/91${bill.customerMobile.replace(/\D/g, '').slice(-10)}?text=${waText}` : `https://wa.me/?text=${waText}`;
    res.render('admin/bill-detail', { title: 'Bill ' + bill.billNumber, bill, payments, waLink, created: req.query.created });
  } catch (e) { next(e); }
});
router.get('/bills/:id/print', async (req, res, next) => {
  try {
    const bill = await Bill.findById(req.params.id);
    if (!bill) return res.status(404).send('Bill not found');
    const allowed = ['a4', 'a5', 'thermal', 'thermal58'];
    const reqFmt = String(req.query.format || '').toLowerCase();
    const defFmt = allowed.includes(res.locals.settings.defaultPrintFormat) ? res.locals.settings.defaultPrintFormat : 'thermal';
    const format = allowed.includes(reqFmt) ? reqFmt : defFmt;

    let upiQr = null;
    const upiId = String(res.locals.settings.upiId !== undefined ? res.locals.settings.upiId : '9621280205@ybl').trim().replace(/\s+/g, '');
    const qrAmount = bill.balanceDue > 0 ? money(bill.balanceDue) : money(bill.grandTotal);
    if (bill.paymentMode === 'upi' && bill.status !== 'cancelled' && upiId && qrAmount > 0) {
      const pn = encodeURIComponent(String(res.locals.settings.shopName || 'Universal Service').slice(0, 60));
      const am = qrAmount.toFixed(2);
      const tn = encodeURIComponent(`Bill ${bill.billNumber}`);
      const uri = `upi://pay?pa=${upiId}&pn=${pn}&am=${am}&cu=INR&tn=${tn}`;
      const svg = await QRCode.toString(uri, {
        type: 'svg',
        margin: 1,
        errorCorrectionLevel: 'M',
        color: { dark: '#000000', light: '#ffffff' }
      });
      upiQr = { svg, upiId, amount: qrAmount, isDue: bill.balanceDue > 0, uri };
    }

    res.render('print/bill-' + format, { bill, settings: res.locals.settings, upiQr });
  } catch (e) { next(e); }
});
router.post('/bills/:id/payment', async (req, res, next) => {
  try {
    const bill = await Bill.findById(req.params.id);
    if (!bill || bill.status === 'cancelled') { flash(req, 'Bill not found / cancelled.', 'error'); return res.redirect('/admin/bills'); }
    const amount = money(Math.min(Math.max(0, num(req.body.amount)), bill.balanceDue));
    if (amount <= 0) { flash(req, 'Enter correct amount.', 'error'); return res.redirect('/admin/bills/' + bill._id); }
    bill.amountReceived = money(bill.amountReceived + amount);
    bill.balanceDue = money(bill.balanceDue - amount);
    bill.status = bill.balanceDue <= 0 ? 'paid' : 'partial';
    await bill.save();
    await Payment.create({ bill: bill._id, customer: bill.customer, amount,
      mode: req.body.mode || 'cash', note: req.body.note || 'Pending payment', receivedBy: req.session.userId });
    if (bill.customer) await Customer.findByIdAndUpdate(bill.customer, { $inc: { pendingBalance: -amount } });
    flash(req, 'Payment recorded.');
    res.redirect('/admin/bills/' + bill._id);
  } catch (e) { next(e); }
});
router.post('/bills/:id/cancel', requireAdmin, async (req, res, next) => {
  try {
    const bill = await Bill.findById(req.params.id);
    if (!bill || bill.status === 'cancelled') { flash(req, 'Bill already cancelled / not found.', 'error'); return res.redirect('/admin/bills'); }
    for (const item of bill.items) {
      if (item.type === 'product' && item.refId) {
        const p = await Product.findByIdAndUpdate(item.refId, { $inc: { stockQty: item.qty } }, { new: true });
        if (p) await StockLog.create({ product: p._id, type: 'cancel-restore', qtyChange: item.qty,
          stockAfter: p.stockQty, bill: bill._id, reason: 'Bill cancelled ' + bill.billNumber, createdBy: req.session.userId });
      }
    }
    if (bill.customer) await Customer.findByIdAndUpdate(bill.customer,
      { $inc: { totalPurchase: -bill.grandTotal, pendingBalance: -bill.balanceDue } });
    bill.status = 'cancelled';
    bill.cancelReason = String(req.body.reason || '').trim();
    bill.balanceDue = 0;
    await bill.save();
    flash(req, `Bill ${bill.billNumber} cancelled and stock restored.`);
    res.redirect('/admin/bills/' + bill._id);
  } catch (e) { next(e); }
});
module.exports = router;
