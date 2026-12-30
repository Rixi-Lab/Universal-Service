const mongoose = require('mongoose');
const { Schema } = mongoose;

const userSchema = new Schema({
  name: { type: String, required: true, trim: true },
  email: { type: String, required: true, unique: true, lowercase: true, trim: true },
  passwordHash: { type: String, required: true },
  role: { type: String, enum: ['admin', 'staff'], default: 'admin' },
  isActive: { type: Boolean, default: true },
  lastLoginAt: Date
}, { timestamps: true });

const openingHourSchema = new Schema({
  day: String, open: { type: String, default: '09:00' },
  close: { type: String, default: '21:00' }, isClosed: { type: Boolean, default: false }
}, { _id: false });

const siteSettingsSchema = new Schema({
  key: { type: String, default: 'main', unique: true },
  shopName: { type: String, default: 'Universal Service' },
  tagline: { type: String, default: 'CSC Centre | Online Work | Printing | Mobile Repairing' },
  ownerName: { type: String, default: 'Vikash Pandey' },
  logo: String, heroImage: String, ownerPhoto: String, favicon: String,
  aboutText: { type: String, default: 'Universal Service is your nearby CSC centre for online work, printing, photocopy, mobile repairing and accessories.' },
  phone: { type: String, default: '' }, whatsapp: { type: String, default: '' },
  email: { type: String, default: '' },
  address: { type: String, default: 'Update address from admin panel' },
  mapLink: String,
  openingHours: [openingHourSchema],
  offerBanner: { text: { type: String, default: '' }, isActive: { type: Boolean, default: false } },
  socialLinks: { facebook: String, instagram: String, youtube: String },
  footerText: { type: String, default: '' },
  metaDescription: { type: String, default: 'Universal Service - CSC centre, online work, printing, photocopy, mobile repairing and accessories.' },
  gstin: String,
  upiId: { type: String, default: '9621280205@ybl', trim: true },
  billPrefix: { type: String, default: 'UC' },
  billFooterMessage: { type: String, default: 'Thank you! Visit again.' },
  gstEnabled: { type: Boolean, default: false },
  defaultPrintFormat: { type: String, enum: ['a4', 'a5', 'thermal', 'thermal58'], default: 'thermal' }
}, { timestamps: true });

const serviceSchema = new Schema({
  name: { type: String, required: true, trim: true },
  description: String, startingPrice: { type: Number, default: 0 },
  defaultRate: { type: Number, default: 0 }, photo: String,
  displayOrder: { type: Number, default: 0 },
  isActive: { type: Boolean, default: true },
  isBillable: { type: Boolean, default: true }
}, { timestamps: true });

const categorySchema = new Schema({
  name: { type: String, required: true, unique: true, trim: true },
  displayOrder: { type: Number, default: 0 }, isActive: { type: Boolean, default: true }
}, { timestamps: true });

const productSchema = new Schema({
  name: { type: String, required: true, trim: true },
  category: { type: Schema.Types.ObjectId, ref: 'Category' },
  brand: String,
  sku: { type: String, unique: true, sparse: true, trim: true },
  barcode: { type: String, trim: true },
  purchasePrice: { type: Number, default: 0, min: 0 },
  sellingPrice: { type: Number, required: true, min: 0 },
  mrp: { type: Number, default: 0, min: 0 },
  gstPercent: { type: Number, default: 0 },
  stockQty: { type: Number, default: 0 },
  lowStockAlert: { type: Number, default: 5, min: 0 },
  unit: { type: String, default: 'piece' },
  photo: String, description: String,
  isFeatured: { type: Boolean, default: false },
  showOnWebsite: { type: Boolean, default: true },
  isActive: { type: Boolean, default: true }
}, { timestamps: true });
productSchema.index({ name: 'text', brand: 'text', sku: 'text', barcode: 'text' });
productSchema.index({ category: 1, isActive: 1 });

const stockLogSchema = new Schema({
  product: { type: Schema.Types.ObjectId, ref: 'Product', required: true },
  type: { type: String, enum: ['purchase', 'sale', 'adjustment', 'cancel-restore'], required: true },
  qtyChange: Number, stockAfter: Number, purchasePrice: Number,
  supplier: String, reason: String,
  bill: { type: Schema.Types.ObjectId, ref: 'Bill' },
  createdBy: { type: Schema.Types.ObjectId, ref: 'User' }
}, { timestamps: true });
stockLogSchema.index({ product: 1, createdAt: -1 });

const customerSchema = new Schema({
  name: { type: String, required: true, trim: true },
  mobile: { type: String, unique: true, sparse: true, trim: true },
  address: String,
  totalPurchase: { type: Number, default: 0 },
  pendingBalance: { type: Number, default: 0 }
}, { timestamps: true });

const billItemSchema = new Schema({
  type: { type: String, enum: ['product', 'service', 'custom'] },
  refId: Schema.Types.ObjectId, name: String,
  qty: Number, rate: Number, gstPercent: { type: Number, default: 0 },
  amount: Number, purchasePriceSnapshot: { type: Number, default: 0 }
}, { _id: false });

const billSchema = new Schema({
  billNumber: { type: String, required: true, unique: true },
  customer: { type: Schema.Types.ObjectId, ref: 'Customer' },
  customerName: { type: String, default: 'Walk-in Customer' },
  customerMobile: String,
  items: [billItemSchema],
  subtotal: Number, discountType: { type: String, enum: ['amount', 'percent'], default: 'amount' },
  discountValue: { type: Number, default: 0 }, discountAmount: { type: Number, default: 0 },
  gstAmount: { type: Number, default: 0 }, cgst: { type: Number, default: 0 }, sgst: { type: Number, default: 0 },
  roundOff: { type: Number, default: 0 }, grandTotal: Number,
  paymentMode: { type: String, enum: ['cash', 'upi', 'card', 'credit', 'partial'], default: 'cash' },
  amountReceived: { type: Number, default: 0 }, balanceDue: { type: Number, default: 0 },
  status: { type: String, enum: ['paid', 'partial', 'credit', 'cancelled'], default: 'paid' },
  cancelReason: String,
  createdBy: { type: Schema.Types.ObjectId, ref: 'User' }
}, { timestamps: true });
billSchema.index({ createdAt: -1 }); billSchema.index({ customerMobile: 1 });

const paymentSchema = new Schema({
  bill: { type: Schema.Types.ObjectId, ref: 'Bill' },
  customer: { type: Schema.Types.ObjectId, ref: 'Customer' },
  amount: { type: Number, required: true }, mode: { type: String, default: 'cash' },
  note: String, receivedBy: { type: Schema.Types.ObjectId, ref: 'User' },
  date: { type: Date, default: Date.now }
}, { timestamps: true });

const enquirySchema = new Schema({
  name: { type: String, required: true }, phone: { type: String, required: true },
  message: { type: String, required: true }, isRead: { type: Boolean, default: false }
}, { timestamps: true });

const gallerySchema = new Schema({
  imagePath: { type: String, required: true }, caption: String,
  displayOrder: { type: Number, default: 0 }
}, { timestamps: true });

const counterSchema = new Schema({ name: { type: String, unique: true }, seq: { type: Number, default: 0 } });

module.exports = {
  User: mongoose.model('User', userSchema),
  SiteSettings: mongoose.model('SiteSettings', siteSettingsSchema),
  Service: mongoose.model('Service', serviceSchema),
  Category: mongoose.model('Category', categorySchema),
  Product: mongoose.model('Product', productSchema),
  StockLog: mongoose.model('StockLog', stockLogSchema),
  Customer: mongoose.model('Customer', customerSchema),
  Bill: mongoose.model('Bill', billSchema),
  Payment: mongoose.model('Payment', paymentSchema),
  Enquiry: mongoose.model('Enquiry', enquirySchema),
  GalleryImage: mongoose.model('GalleryImage', gallerySchema),
  Counter: mongoose.model('Counter', counterSchema)
};
