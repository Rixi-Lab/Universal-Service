const crypto = require('crypto');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const { isCloudinaryConfigured, uploadBufferToCloudinary, deleteCloudinaryImage } = require('../config/cloudinary');

function requireAuth(req, res, next) {
  if (req.session && req.session.userId) return next();
  if (req.path.startsWith('/admin/billing/search') || req.xhr) return res.status(401).json({ error: 'Login required' });
  return res.redirect('/admin/login');
}
function requireAdmin(req, res, next) {
  if (req.session && req.session.role === 'admin') return next();
  return res.status(403).render('public/error', { title: 'Not allowed', message: 'Only admin can do this.' });
}
// Synchroniser-token CSRF protection (session based)
function csrf(req, res, next) {
  if (!req.session.csrfToken) req.session.csrfToken = crypto.randomBytes(32).toString('hex');
  res.locals.csrfToken = req.session.csrfToken;
  if (req.method === 'POST') {
    const sent = (req.body && req.body._csrf) || req.query._csrf || req.get('x-csrf-token');
    const expected = req.session.csrfToken;
    const ok = sent && expected && sent.length === expected.length &&
      crypto.timingSafeEqual(Buffer.from(sent), Buffer.from(expected));
    if (!ok) return res.status(403).send('Invalid CSRF token. Please go back and try again.');
  }
  next();
}
const uploadDir = path.join(__dirname, '..', 'public', 'uploads');
fs.mkdirSync(uploadDir, { recursive: true });
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const okExt = /\.(jpg|jpeg|png|webp)$/i.test(file.originalname);
    const okMime = ['image/jpeg', 'image/png', 'image/webp'].includes(file.mimetype);
    cb(okExt && okMime ? null : new Error('Only JPG, PNG or WEBP photo allowed (max 5 MB)'), okExt && okMime);
  }
});

let warnedFallback = false;
async function saveUpload(file, subfolder = 'misc') {
  if (!file || !file.buffer) return '';
  if (isCloudinaryConfigured()) {
    return await uploadBufferToCloudinary(file, subfolder);
  }
  if (!warnedFallback) {
    console.warn('Cloudinary env vars missing (CLOUDINARY_CLOUD_NAME / CLOUDINARY_API_KEY / CLOUDINARY_API_SECRET). Falling back to local public/uploads/.');
    warnedFallback = true;
  }
  const filename = Date.now() + '-' + crypto.randomBytes(8).toString('hex') + path.extname(file.originalname).toLowerCase();
  await fs.promises.writeFile(path.join(uploadDir, filename), file.buffer);
  return '/uploads/' + filename;
}

function deleteUpload(webPath) {
  if (!webPath) return;
  if (webPath.includes('res.cloudinary.com/')) {
    deleteCloudinaryImage(webPath);
    return;
  }
  if (!webPath.startsWith('/uploads/')) return;
  const fp = path.join(uploadDir, path.basename(webPath));
  fs.unlink(fp, () => {});
}
module.exports = { requireAuth, requireAdmin, csrf, upload, saveUpload, deleteUpload };
