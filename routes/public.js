const express = require('express');
const rateLimit = require('express-rate-limit');
const { Service, Product, Category, GalleryImage, Enquiry } = require('../models');
const { getSettings, shopStatus, escRegex } = require('../utils');
const router = express.Router();
const enquiryLimiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 10, standardHeaders: true, legacyHeaders: false });

router.use(async (req, res, next) => {
  try {
    res.locals.settings = await getSettings();
    res.locals.status = shopStatus(res.locals.settings);
    res.locals.currentPath = req.path;
    const rawWa = (res.locals.settings.whatsapp || '').replace(/\D/g, '').slice(-10);
    res.locals.waBase = rawWa ? `https://wa.me/91${rawWa}` : '';
    next();
  } catch (e) { next(e); }
});

router.get('/', async (req, res, next) => {
  try {
    const [services, featured, gallery] = await Promise.all([
      Service.find({ isActive: true }).sort({ displayOrder: 1, name: 1 }),
      Product.find({ isActive: true, showOnWebsite: true, isFeatured: true }).limit(8),
      GalleryImage.find().sort({ displayOrder: 1, createdAt: -1 }).limit(12)
    ]);
    res.render('public/home', { title: res.locals.settings.shopName, services, featured, gallery, sent: req.query.sent });
  } catch (e) { next(e); }
});
router.get('/services', async (req, res, next) => {
  try {
    const services = await Service.find({ isActive: true }).sort({ displayOrder: 1, name: 1 });
    res.render('public/services', { title: 'Services - ' + res.locals.settings.shopName, services });
  } catch (e) { next(e); }
});
router.get('/products', async (req, res, next) => {
  try {
    const q = { isActive: true, showOnWebsite: true };
    if (req.query.category) q.category = req.query.category;
    if (req.query.search) q.name = new RegExp(escRegex(req.query.search), 'i');
    const [products, categories] = await Promise.all([
      Product.find(q).populate('category').sort({ name: 1 }).limit(200),
      Category.find({ isActive: true }).sort({ displayOrder: 1 })
    ]);
    res.render('public/products', { title: 'Products - ' + res.locals.settings.shopName, products, categories, query: req.query });
  } catch (e) { next(e); }
});
router.get('/contact', (req, res) => res.render('public/contact', { title: 'Contact - ' + res.locals.settings.shopName, sent: req.query.sent }));

router.post('/enquiry', enquiryLimiter, async (req, res, next) => {
  try {
    if (req.body.website) return res.redirect('/?sent=1'); // honeypot
    const name = String(req.body.name || '').trim().slice(0, 100);
    const phone = String(req.body.phone || '').trim().slice(0, 20);
    const message = String(req.body.message || '').trim().slice(0, 1000);
    if (!name || !phone || !message) return res.redirect('/contact?error=1');
    await Enquiry.create({ name, phone, message });
    res.redirect((req.body.from === 'contact' ? '/contact' : '/') + '?sent=1');
  } catch (e) { next(e); }
});
router.get('/robots.txt', (req, res) => res.type('text/plain').send('User-agent: *\nAllow: /\nDisallow: /admin/\nSitemap: /sitemap.xml\n'));
router.get('/sitemap.xml', (req, res) => {
  const base = req.protocol + '://' + req.get('host');
  const urls = ['/', '/services', '/products', '/contact'];
  res.type('application/xml').send('<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">' +
    urls.map(u => `<url><loc>${base}${u}</loc></url>`).join('') + '</urlset>');
});
module.exports = router;
