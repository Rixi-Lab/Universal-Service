const express = require('express');
const bcrypt = require('bcrypt');
const rateLimit = require('express-rate-limit');
const mongoose = require('mongoose');
const { User, Service, Category, Product, StockLog, Customer, Bill, Payment, Enquiry, GalleryImage } = require('../models');
const { requireAuth, requireAdmin, upload, saveUpload, deleteUpload } = require('../middleware');
const { getSettings, defaultHours, money, num, escRegex, getISTDayStart, getISTMonthStart } = require('../utils');
const router = express.Router();
const loginLimiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 10, standardHeaders: true, legacyHeaders: false,
  message: 'Too many login tries. Wait 15 minutes.' });

function flash(req, msg, type = 'success') { req.session.flash = { msg, type }; }
router.use((req, res, next) => { res.locals.flash = req.session.flash; delete req.session.flash; next(); });

router.get('/login', (req, res) => {
  if (req.session.userId) return res.redirect('/admin');
  res.render('admin/login', { title: 'Admin Login', error: null });
});
router.post('/login', loginLimiter, async (req, res, next) => {
  try {
    const email = String(req.body.email || '').toLowerCase().trim();
    const user = await User.findOne({ email, isActive: true });
    const ok = user && await bcrypt.compare(String(req.body.password || ''), user.passwordHash);
    if (!ok) return res.status(401).render('admin/login', { title: 'Admin Login', error: 'Invalid email or password' });
    const csrfToken = req.session.csrfToken;
    req.session.regenerate(err => {
      if (err) return next(err);
      req.session.userId = user._id.toString();
      req.session.userName = user.name;
      req.session.role = user.role;
      req.session.csrfToken = csrfToken;
      user.lastLoginAt = new Date(); user.save().catch(() => {});
      res.redirect('/admin');
    });
  } catch (e) { next(e); }
});
router.post('/logout', requireAuth, (req, res) => req.session.destroy(() => res.redirect('/admin/login')));

router.use(requireAuth);
router.use(async (req, res, next) => {
  res.locals.settings = await getSettings();
  res.locals.userName = req.session.userName; res.locals.role = req.session.role;
  res.locals.path = req.path;
  next();
});

router.get('/', async (req, res, next) => {
  try {
    const dayStart = getISTDayStart();
    const monthStart = getISTMonthStart();
    const agg = async from => (await Bill.aggregate([
      { $match: { status: { $ne: 'cancelled' }, createdAt: { $gte: from } } },
      { $group: { _id: null, total: { $sum: '$grandTotal' }, count: { $sum: 1 } } }]))[0] || { total: 0, count: 0 };
    const [today, month, lowStock, recentBills, creditCustomers, unread] = await Promise.all([
      agg(dayStart), agg(monthStart),
      Product.find({ isActive: true, $expr: { $lte: ['$stockQty', '$lowStockAlert'] } }).sort({ stockQty: 1 }).limit(20),
      Bill.find().sort({ createdAt: -1 }).limit(10),
      Customer.find({ pendingBalance: { $gt: 0 } }).sort({ pendingBalance: -1 }).limit(10),
      Enquiry.countDocuments({ isRead: false })
    ]);
    const pendingTotal = creditCustomers.reduce((s, c) => s + c.pendingBalance, 0);
    res.render('admin/dashboard', { title: 'Dashboard', today, month, lowStock, recentBills, creditCustomers, pendingTotal, unread });
  } catch (e) { next(e); }
});

// ---- Website settings ----
router.get('/settings/website', requireAdmin, (req, res) =>
  res.render('admin/website-settings', { title: 'Website Settings', hours: res.locals.settings.openingHours?.length ? res.locals.settings.openingHours : defaultHours() }));
router.post('/settings/website', requireAdmin,
  upload.fields([{ name: 'logo' }, { name: 'heroImage' }, { name: 'ownerPhoto' }, { name: 'favicon' }]),
  async (req, res, next) => {
    try {
      const s = res.locals.settings, b = req.body;
      ['shopName','tagline','ownerName','aboutText','phone','whatsapp','email','address','mapLink','footerText','metaDescription']
        .forEach(f => { if (b[f] !== undefined) s[f] = String(b[f]).trim(); });
      s.offerBanner = { text: String(b.offerText || '').trim(), isActive: b.offerActive === 'on' };
      s.socialLinks = { facebook: b.facebook || '', instagram: b.instagram || '', youtube: b.youtube || '' };
      const days = ['Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday'];
      s.openingHours = days.map((day, i) => ({
        day, open: b['open_' + i] || '09:00', close: b['close_' + i] || '21:00', isClosed: b['closed_' + i] === 'on'
      }));
      for (const f of ['logo','heroImage','ownerPhoto','favicon']) {
        if (req.files && req.files[f] && req.files[f][0]) {
          const oldUrl = s[f];
          s[f] = await saveUpload(req.files[f][0], 'settings');
          if (oldUrl) deleteUpload(oldUrl);
        }
      }
      await s.save(); flash(req, 'Website updated. Changes are live on home page.');
      res.redirect('/admin/settings/website');
    } catch (e) { next(e); }
  });

// ---- Account / bill settings + staff ----
router.get('/settings/account', requireAdmin, async (req, res, next) => {
  try {
    const [me, staff] = await Promise.all([User.findById(req.session.userId), User.find().sort({ createdAt: 1 })]);
    res.render('admin/account-settings', { title: 'Account & Bill Settings', me, staff });
  } catch (e) { next(e); }
});
router.post('/settings/account', requireAdmin, async (req, res, next) => {
  try {
    const s = res.locals.settings, b = req.body;
    s.gstin = String(b.gstin || '').trim();
    const rawUpi = String(b.upiId !== undefined ? b.upiId : (s.upiId || '')).trim().replace(/\s+/g, '');
    if (rawUpi && !/^[a-zA-Z0-9._-]+@[a-zA-Z0-9._-]+$/.test(rawUpi)) {
      flash(req, 'Please enter a valid UPI ID (e.g., 9621280205@ybl).', 'error');
      return res.redirect('/admin/settings/account');
    }
    s.upiId = rawUpi;
    s.billPrefix = String(b.billPrefix || 'UC').trim().toUpperCase().slice(0, 6) || 'UC';
    s.billFooterMessage = String(b.billFooterMessage || '').trim();
    s.gstEnabled = b.gstEnabled === 'on';
    s.defaultPrintFormat = ['a4', 'a5', 'thermal', 'thermal58'].includes(b.defaultPrintFormat) ? b.defaultPrintFormat : 'thermal';
    await s.save();
    const me = await User.findById(req.session.userId);
    if (b.name) { me.name = String(b.name).trim(); req.session.userName = me.name; }
    if (b.email) me.email = String(b.email).toLowerCase().trim();
    if (b.newPassword) {
      if (!(await bcrypt.compare(String(b.currentPassword || ''), me.passwordHash))) {
        flash(req, 'Current password is wrong. Password not changed.', 'error');
        await me.save(); return res.redirect('/admin/settings/account');
      }
      if (String(b.newPassword).length < 8) { flash(req, 'New password must be at least 8 characters.', 'error'); return res.redirect('/admin/settings/account'); }
      me.passwordHash = await bcrypt.hash(String(b.newPassword), 12);
    }
    await me.save(); flash(req, 'Settings saved.');
    res.redirect('/admin/settings/account');
  } catch (e) { next(e); }
});
router.post('/staff', requireAdmin, async (req, res, next) => {
  try {
    const email = String(req.body.email || '').toLowerCase().trim();
    if (await User.findOne({ email })) { flash(req, 'This email already exists.', 'error'); return res.redirect('/admin/settings/account'); }
    if (String(req.body.password || '').length < 8) { flash(req, 'Staff password must be at least 8 characters.', 'error'); return res.redirect('/admin/settings/account'); }
    await User.create({ name: String(req.body.name || '').trim(), email,
      passwordHash: await bcrypt.hash(String(req.body.password), 12), role: 'staff' });
    flash(req, 'Staff login created.'); res.redirect('/admin/settings/account');
  } catch (e) { next(e); }
});
router.post('/staff/:id/toggle', requireAdmin, async (req, res, next) => {
  try {
    const u = await User.findById(req.params.id);
    if (u && u._id.toString() !== req.session.userId) { u.isActive = !u.isActive; await u.save(); }
    res.redirect('/admin/settings/account');
  } catch (e) { next(e); }
});

// ---- Gallery ----
router.get('/gallery', requireAdmin, async (req, res, next) => {
  try { res.render('admin/gallery', { title: 'Gallery Photos', images: await GalleryImage.find().sort({ displayOrder: 1, createdAt: -1 }) }); }
  catch (e) { next(e); }
});
router.post('/gallery', requireAdmin, upload.array('photos', 10), async (req, res, next) => {
  try {
    for (const f of (req.files || [])) {
      const url = await saveUpload(f, 'gallery');
      await GalleryImage.create({ imagePath: url, caption: req.body.caption || '', displayOrder: num(req.body.displayOrder) });
    }
    flash(req, 'Photo uploaded.'); res.redirect('/admin/gallery');
  } catch (e) { next(e); }
});
router.post('/gallery/:id/delete', requireAdmin, async (req, res, next) => {
  try {
    const img = await GalleryImage.findByIdAndDelete(req.params.id);
    if (img) deleteUpload(img.imagePath);
    flash(req, 'Photo deleted.'); res.redirect('/admin/gallery');
  } catch (e) { next(e); }
});
router.post('/gallery/:id/order', requireAdmin, async (req, res, next) => {
  try { await GalleryImage.findByIdAndUpdate(req.params.id, { displayOrder: num(req.body.displayOrder), caption: req.body.caption || '' }); res.redirect('/admin/gallery'); }
  catch (e) { next(e); }
});

// ---- Services ----
router.get('/services', async (req, res, next) => {
  try { res.render('admin/services', { title: 'Services', services: await Service.find().sort({ displayOrder: 1, name: 1 }), edit: null }); }
  catch (e) { next(e); }
});
router.get('/services/:id/edit', requireAdmin, async (req, res, next) => {
  try { res.render('admin/services', { title: 'Edit Service', services: await Service.find().sort({ displayOrder: 1 }), edit: await Service.findById(req.params.id) }); }
  catch (e) { next(e); }
});
const serviceFields = b => ({ name: String(b.name || '').trim(), description: b.description || '',
  startingPrice: num(b.startingPrice), defaultRate: num(b.defaultRate), displayOrder: num(b.displayOrder),
  isActive: b.isActive === 'on', isBillable: b.isBillable === 'on' });
router.post('/services', requireAdmin, upload.single('photo'), async (req, res, next) => {
  try {
    const data = serviceFields(req.body);
    if (req.file) data.photo = await saveUpload(req.file, 'services');
    await Service.create(data); flash(req, 'Service added.'); res.redirect('/admin/services');
  } catch (e) { next(e); }
});
router.post('/services/:id', requireAdmin, upload.single('photo'), async (req, res, next) => {
  try {
    const svc = await Service.findById(req.params.id);
    Object.assign(svc, serviceFields(req.body));
    if (req.file) { const oldUrl = svc.photo; svc.photo = await saveUpload(req.file, 'services'); if (oldUrl) deleteUpload(oldUrl); }
    await svc.save(); flash(req, 'Service updated.'); res.redirect('/admin/services');
  } catch (e) { next(e); }
});
router.post('/services/:id/delete', requireAdmin, async (req, res, next) => {
  try { const s = await Service.findByIdAndDelete(req.params.id); if (s) deleteUpload(s.photo); flash(req, 'Service deleted.'); res.redirect('/admin/services'); }
  catch (e) { next(e); }
});

// ---- Categories ----
router.get('/categories', requireAdmin, async (req, res, next) => {
  try { res.render('admin/categories', { title: 'Categories', categories: await Category.find().sort({ displayOrder: 1, name: 1 }) }); }
  catch (e) { next(e); }
});
router.post('/categories', requireAdmin, async (req, res, next) => {
  try { await Category.create({ name: String(req.body.name || '').trim(), displayOrder: num(req.body.displayOrder) }); flash(req, 'Category added.'); }
  catch (e) { flash(req, 'Category already exists or name empty.', 'error'); }
  res.redirect('/admin/categories');
});
router.post('/categories/:id/delete', requireAdmin, async (req, res, next) => {
  try {
    if (await Product.exists({ category: req.params.id })) flash(req, 'Products are in this category. Move them first.', 'error');
    else { await Category.findByIdAndDelete(req.params.id); flash(req, 'Category deleted.'); }
    res.redirect('/admin/categories');
  } catch (e) { next(e); }
});

// ---- Products & stock ----
router.get('/products', async (req, res, next) => {
  try {
    const q = {};
    if (req.query.search) q.$or = [{ name: new RegExp(escRegex(req.query.search), 'i') }, { sku: new RegExp(escRegex(req.query.search), 'i') }, { barcode: req.query.search }];
    if (req.query.category) q.category = req.query.category;
    if (req.query.low === '1') q.$expr = { $lte: ['$stockQty', '$lowStockAlert'] };
    const sortMap = { name: { name: 1 }, stock: { stockQty: 1 }, price: { sellingPrice: 1 } };
    const page = Math.max(1, num(req.query.page, 1)), per = 30;
    const [products, total, categories] = await Promise.all([
      Product.find(q).populate('category').sort(sortMap[req.query.sort] || { name: 1 }).skip((page - 1) * per).limit(per),
      Product.countDocuments(q), Category.find().sort({ displayOrder: 1 })
    ]);
    res.render('admin/products', { title: 'Products & Stock', products, categories, query: req.query, page, pages: Math.ceil(total / per) || 1 });
  } catch (e) { next(e); }
});
router.get('/products/new', requireAdmin, async (req, res, next) => {
  try { res.render('admin/product-form', { title: 'Add Product', product: null, categories: await Category.find() }); } catch (e) { next(e); }
});
router.get('/products/:id/edit', requireAdmin, async (req, res, next) => {
  try { res.render('admin/product-form', { title: 'Edit Product', product: await Product.findById(req.params.id), categories: await Category.find() }); } catch (e) { next(e); }
});
const productFields = b => ({ name: String(b.name || '').trim(),
  category: mongoose.isValidObjectId(b.category) ? b.category : undefined,
  brand: b.brand || '', sku: (b.sku || '').trim() || undefined, barcode: (b.barcode || '').trim(),
  purchasePrice: num(b.purchasePrice), sellingPrice: num(b.sellingPrice), mrp: num(b.mrp),
  gstPercent: num(b.gstPercent), lowStockAlert: num(b.lowStockAlert, 5), unit: b.unit || 'piece',
  description: b.description || '', isFeatured: b.isFeatured === 'on',
  showOnWebsite: b.showOnWebsite === 'on', isActive: b.isActive === 'on' });
router.post('/products', requireAdmin, upload.single('photo'), async (req, res, next) => {
  try {
    const data = productFields(req.body);
    data.stockQty = num(req.body.stockQty);
    if (req.file) data.photo = await saveUpload(req.file, 'products');
    const p = await Product.create(data);
    if (data.stockQty) await StockLog.create({ product: p._id, type: 'purchase', qtyChange: data.stockQty,
      stockAfter: data.stockQty, purchasePrice: data.purchasePrice, reason: 'Opening stock', createdBy: req.session.userId });
    flash(req, 'Product added.'); res.redirect('/admin/products');
  } catch (e) {
    if (e.code === 11000) { flash(req, 'SKU already used by another product.', 'error'); return res.redirect('/admin/products/new'); }
    next(e);
  }
});
router.post('/products/:id', requireAdmin, upload.single('photo'), async (req, res, next) => {
  try {
    const p = await Product.findById(req.params.id);
    Object.assign(p, productFields(req.body));
    if (req.file) { const oldUrl = p.photo; p.photo = await saveUpload(req.file, 'products'); if (oldUrl) deleteUpload(oldUrl); }
    await p.save(); flash(req, 'Product updated.'); res.redirect('/admin/products');
  } catch (e) {
    if (e.code === 11000) { flash(req, 'SKU already used by another product.', 'error'); return res.redirect('/admin/products/' + req.params.id + '/edit'); }
    next(e);
  }
});
router.post('/products/:id/delete', requireAdmin, async (req, res, next) => {
  try {
    const used = await Bill.exists({ 'items.refId': req.params.id });
    if (used) { await Product.findByIdAndUpdate(req.params.id, { isActive: false, showOnWebsite: false }); flash(req, 'Product is used in bills, so it was deactivated (not deleted).'); }
    else { const p = await Product.findByIdAndDelete(req.params.id); if (p) deleteUpload(p.photo); flash(req, 'Product deleted.'); }
    res.redirect('/admin/products');
  } catch (e) { next(e); }
});
router.post('/products/:id/stock', requireAdmin, async (req, res, next) => {
  try {
    const qty = num(req.body.qty);
    const type = req.body.type === 'adjustment' ? 'adjustment' : 'purchase';
    const p = await Product.findByIdAndUpdate(req.params.id,
      { $inc: { stockQty: qty }, ...(type === 'purchase' && num(req.body.purchasePrice) ? { purchasePrice: num(req.body.purchasePrice) } : {}) },
      { new: true });
    await StockLog.create({ product: p._id, type, qtyChange: qty, stockAfter: p.stockQty,
      purchasePrice: num(req.body.purchasePrice), supplier: req.body.supplier || '',
      reason: req.body.reason || (type === 'purchase' ? 'Stock purchase' : 'Manual correction'), createdBy: req.session.userId });
    flash(req, `Stock updated. Now ${p.stockQty} ${p.unit} in stock.`);
    res.redirect('/admin/products');
  } catch (e) { next(e); }
});
router.get('/products/:id/stock-log', async (req, res, next) => {
  try {
    const [product, logs] = await Promise.all([Product.findById(req.params.id),
      StockLog.find({ product: req.params.id }).sort({ createdAt: -1 }).limit(100)]);
    res.render('admin/stock-log', { title: 'Stock History', product, logs });
  } catch (e) { next(e); }
});

// ---- Customers & credit ----
router.get('/customers', async (req, res, next) => {
  try {
    const q = req.query.search ? { $or: [{ name: new RegExp(escRegex(req.query.search), 'i') }, { mobile: new RegExp(escRegex(req.query.search)) }] } : {};
    res.render('admin/customers', { title: 'Customers & Credit', customers: await Customer.find(q).sort({ pendingBalance: -1, name: 1 }).limit(200), query: req.query });
  } catch (e) { next(e); }
});
router.post('/customers', async (req, res, next) => {
  try {
    await Customer.create({ name: String(req.body.name || '').trim(), mobile: String(req.body.mobile || '').trim() || undefined, address: req.body.address || '' });
    flash(req, 'Customer added.');
  } catch (e) { flash(req, 'Customer with this mobile already exists.', 'error'); }
  res.redirect('/admin/customers');
});
router.get('/customers/:id', async (req, res, next) => {
  try {
    const [customer, bills, payments] = await Promise.all([
      Customer.findById(req.params.id),
      Bill.find({ customer: req.params.id }).sort({ createdAt: -1 }).limit(50),
      Payment.find({ customer: req.params.id }).sort({ createdAt: -1 }).limit(50)]);
    res.render('admin/customer-detail', { title: 'Customer Detail', customer, bills, payments });
  } catch (e) { next(e); }
});
router.post('/customers/:id/payment', async (req, res, next) => {
  try {
    const amount = money(num(req.body.amount));
    if (amount <= 0) { flash(req, 'Enter correct amount.', 'error'); return res.redirect('/admin/customers/' + req.params.id); }
    const customer = await Customer.findById(req.params.id);
    // Apply to oldest pending bills first
    let left = amount;
    const pending = await Bill.find({ customer: customer._id, balanceDue: { $gt: 0 }, status: { $in: ['partial', 'credit'] } }).sort({ createdAt: 1 });
    for (const bill of pending) {
      if (left <= 0) break;
      const pay = Math.min(left, bill.balanceDue);
      bill.balanceDue = money(bill.balanceDue - pay);
      bill.amountReceived = money(bill.amountReceived + pay);
      bill.status = bill.balanceDue <= 0 ? 'paid' : 'partial';
      await bill.save();
      await Payment.create({ bill: bill._id, customer: customer._id, amount: pay, mode: req.body.mode || 'cash', note: req.body.note || 'Credit payment', receivedBy: req.session.userId });
      left = money(left - pay);
    }
    if (left > 0) await Payment.create({ customer: customer._id, amount: left, mode: req.body.mode || 'cash', note: req.body.note || 'Advance / extra payment', receivedBy: req.session.userId });
    customer.pendingBalance = money(Math.max(0, customer.pendingBalance - amount));
    await customer.save();
    flash(req, 'Payment recorded. Pending balance: Rs. ' + customer.pendingBalance);
    res.redirect('/admin/customers/' + customer._id);
  } catch (e) { next(e); }
});

// ---- Enquiries ----
router.get('/enquiries', async (req, res, next) => {
  try { res.render('admin/enquiries', { title: 'Website Enquiries', enquiries: await Enquiry.find().sort({ createdAt: -1 }).limit(200) }); }
  catch (e) { next(e); }
});
router.post('/enquiries/:id/read', async (req, res, next) => {
  try { const e = await Enquiry.findById(req.params.id); if (e) { e.isRead = !e.isRead; await e.save(); } res.redirect('/admin/enquiries'); }
  catch (e) { next(e); }
});
router.post('/enquiries/:id/delete', requireAdmin, async (req, res, next) => {
  try { await Enquiry.findByIdAndDelete(req.params.id); res.redirect('/admin/enquiries'); } catch (e) { next(e); }
});

module.exports = router;
