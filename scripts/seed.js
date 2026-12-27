require('dotenv').config();
const bcrypt = require('bcrypt');
const connectDB = require('../config/db');
const mongoose = require('mongoose');
const { User, SiteSettings, Service, Category, Product } = require('../models');
const { defaultHours } = require('../utils');

async function seed() {
  await connectDB();
  const email = (process.env.ADMIN_EMAIL || 'admin@universalcommunication.local').toLowerCase();
  const password = process.env.ADMIN_PASSWORD || 'ChangeMe@123';
  if (!(await User.findOne({ email }))) {
    await User.create({ name: process.env.ADMIN_NAME || 'Vikash Pandey', email,
      passwordHash: await bcrypt.hash(password, 12), role: 'admin' });
    console.log('Admin created:', email);
  } else console.log('Admin already exists:', email);

  if (!(await SiteSettings.findOne({ key: 'main' }))) {
    await SiteSettings.create({ key: 'main', openingHours: defaultHours(),
      phone: '', whatsapp: '', address: 'Update address from admin panel (Website Settings)' });
    console.log('Default website settings created');
  }
  const services = [
    ['CSC Services / Online Work', 'All CSC and online services at one place.', 0, 0],
    ['Online Form Filling', 'Exam, job, admission and government form filling.', 50, 50],
    ['Printing', 'Black & white and colour printing.', 5, 5],
    ['Photocopy / Xerox', 'Fast photocopy / xerox service.', 2, 2],
    ['Mobile Repairing', 'Mobile repairing by expert technician.', 0, 0],
    ['Mobile Accessories', 'Charger, cable, cover, tempered glass, earphones and more.', 0, 0],
    ['Computer Accessories', 'Mouse, keyboard, pendrive, cables and more.', 0, 0]
  ];
  for (let i = 0; i < services.length; i++) {
    const [name, description, startingPrice, defaultRate] = services[i];
    await Service.updateOne({ name }, { $setOnInsert: { name, description, startingPrice, defaultRate, displayOrder: i + 1, isActive: true, isBillable: true } }, { upsert: true });
  }
  const cats = {};
  for (const [i, name] of ['Mobile Accessories', 'Computer Accessories', 'Other'].entries()) {
    cats[name] = await Category.findOneAndUpdate({ name }, { $setOnInsert: { name, displayOrder: i + 1 } }, { upsert: true, new: true });
  }
  const sample = [
    ['Sample - Fast Charger 25W', 'Mobile Accessories', 299, 499, 20, 'SAMPLE-001'],
    ['Sample - USB Cable Type-C', 'Mobile Accessories', 99, 199, 50, 'SAMPLE-002'],
    ['Sample - Tempered Glass', 'Mobile Accessories', 49, 149, 100, 'SAMPLE-003'],
    ['Sample - Wired Earphones', 'Mobile Accessories', 149, 299, 30, 'SAMPLE-004'],
    ['Sample - Computer Mouse', 'Computer Accessories', 199, 349, 15, 'SAMPLE-005'],
    ['Sample - Pendrive 32GB', 'Computer Accessories', 279, 449, 12, 'SAMPLE-006']
  ];
  for (const [name, cat, purchasePrice, sellingPrice, stockQty, sku] of sample) {
    await Product.updateOne({ sku }, { $setOnInsert: { name, category: cats[cat]._id, purchasePrice,
      sellingPrice, mrp: sellingPrice, stockQty, lowStockAlert: 5, sku, isFeatured: true, showOnWebsite: true, isActive: true } }, { upsert: true });
  }
  console.log('Seed complete. Login:', email, '/ (password from .env ADMIN_PASSWORD)');
}
if (require.main === module) {
  seed().then(() => mongoose.disconnect()).catch(e => { console.error(e); process.exit(1); });
}
module.exports = seed;
