const express = require('express');
const { Bill, Product, Customer, Payment } = require('../models');
const { requireAuth, requireAdmin } = require('../middleware');
const { getSettings, money, dateRange, sendCsv, istDateStr, IST_TZ } = require('../utils');
const router = express.Router();
router.use(requireAuth, requireAdmin);
router.use(async (req, res, next) => {
  res.locals.settings = await getSettings();
  res.locals.userName = req.session.userName; res.locals.role = req.session.role; res.locals.path = req.path;
  res.locals.flash = req.session.flash; delete req.session.flash;
  next();
});

async function buildReport(from, to) {
  const bills = await Bill.find({ status: { $ne: 'cancelled' }, createdAt: { $gte: from, $lte: to } }).sort({ createdAt: 1 });
  const totalSales = money(bills.reduce((s, b) => s + b.grandTotal, 0));
  const totalReceived = money(bills.reduce((s, b) => s + b.amountReceived, 0));
  const totalPending = money(bills.reduce((s, b) => s + b.balanceDue, 0));
  const byMode = {};
  const payments = await Payment.find({ createdAt: { $gte: from, $lte: to } });
  payments.forEach(p => { byMode[p.mode] = money((byMode[p.mode] || 0) + p.amount); });
  const daily = {};
  bills.forEach(b => {
    const d = istDateStr(b.createdAt);
    daily[d] = daily[d] || { date: d, bills: 0, total: 0 };
    daily[d].bills++; daily[d].total = money(daily[d].total + b.grandTotal);
  });
  const productSales = {}; let productProfit = 0, serviceIncome = 0;
  bills.forEach(b => b.items.forEach(i => {
    if (i.type === 'product') {
      productSales[i.name] = productSales[i.name] || { name: i.name, qty: 0, amount: 0 };
      productSales[i.name].qty += i.qty;
      productSales[i.name].amount = money(productSales[i.name].amount + i.amount);
      productProfit = money(productProfit + (i.rate - (i.purchasePriceSnapshot || 0)) * i.qty);
    } else serviceIncome = money(serviceIncome + i.amount);
  }));
  const topProducts = Object.values(productSales).sort((a, b) => b.amount - a.amount).slice(0, 15);
  // Category-wise (current product category mapping by name)
  const products = await Product.find({ isActive: true }).populate('category');
  const catByName = {}; products.forEach(p => { catByName[p.name] = p.category ? p.category.name : 'Other'; });
  const byCategory = {};
  Object.values(productSales).forEach(p => {
    const c = catByName[p.name] || 'Other';
    byCategory[c] = money((byCategory[c] || 0) + p.amount);
  });
  const stockValuePurchase = money(products.reduce((s, p) => s + p.stockQty * p.purchasePrice, 0));
  const stockValueSelling = money(products.reduce((s, p) => s + p.stockQty * p.sellingPrice, 0));
  const lowStock = products.filter(p => p.stockQty <= p.lowStockAlert);
  const creditCustomers = await Customer.find({ pendingBalance: { $gt: 0 } }).sort({ pendingBalance: -1 });
  const creditTotal = money(creditCustomers.reduce((s, c) => s + c.pendingBalance, 0));
  // Monthly (last 6 months, IST)
  const monthly = await Bill.aggregate([
    { $match: { status: { $ne: 'cancelled' } } },
    { $group: { _id: { y: { $year: { date: '$createdAt', timezone: IST_TZ } }, m: { $month: { date: '$createdAt', timezone: IST_TZ } } }, total: { $sum: '$grandTotal' }, count: { $sum: 1 } } },
    { $sort: { '_id.y': -1, '_id.m': -1 } }, { $limit: 6 }]);
  return { bills, totalSales, totalReceived, totalPending, byMode,
    daily: Object.values(daily), topProducts, byCategory, productProfit,
    serviceIncome, stockValuePurchase, stockValueSelling, lowStock,
    creditCustomers, creditTotal, monthly };
}

router.get('/reports', async (req, res, next) => {
  try {
    const { from, to } = dateRange(req);
    const report = await buildReport(from, to);
    res.render('admin/reports', { title: 'Reports', report, from: istDateStr(from), to: istDateStr(to) });
  } catch (e) { next(e); }
});
router.get('/reports/export.csv', async (req, res, next) => {
  try {
    const { from, to } = dateRange(req);
    const r = await buildReport(from, to);
    const rows = [['Universal Service - Sales Report'], ['From', istDateStr(from)], ['To', istDateStr(to)],
      ['Total Sales', r.totalSales], ['Total Received', r.totalReceived], ['Pending', r.totalPending],
      ['Product Profit Estimate', r.productProfit], ['Service Income', r.serviceIncome], [],
      ['Date','Bills','Sales'], ...r.daily.map(d => [d.date, d.bills, d.total]), [],
      ['Top Product','Qty Sold','Amount'], ...r.topProducts.map(p => [p.name, p.qty, p.amount]), [],
      ['Customer','Mobile','Pending Balance'], ...r.creditCustomers.map(c => [c.name, c.mobile || '', c.pendingBalance])];
    sendCsv(res, 'sales-report.csv', rows);
  } catch (e) { next(e); }
});
module.exports = router;
