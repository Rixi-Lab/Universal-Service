const cloudinary = require('cloudinary').v2;

function isCloudinaryConfigured() {
  if (process.env.CLOUDINARY_URL) return true;
  return Boolean(
    process.env.CLOUDINARY_CLOUD_NAME &&
    process.env.CLOUDINARY_API_KEY &&
    process.env.CLOUDINARY_API_SECRET
  );
}

let configured = false;
function ensureConfigured() {
  if (configured || !isCloudinaryConfigured()) return isCloudinaryConfigured();
  if (!process.env.CLOUDINARY_URL) {
    cloudinary.config({
      cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
      api_key: process.env.CLOUDINARY_API_KEY,
      api_secret: process.env.CLOUDINARY_API_SECRET,
      secure: true
    });
  } else {
    cloudinary.config({ secure: true });
  }
  configured = true;
  return true;
}

function getBaseFolder() {
  return String(process.env.CLOUDINARY_FOLDER || 'universal-communication').replace(/^\/+|\/+$/g, '');
}

function uploadBufferToCloudinary(file, subfolder = 'misc') {
  return new Promise((resolve, reject) => {
    if (!ensureConfigured()) {
      return reject(new Error('Cloudinary credentials missing in .env'));
    }
    const folder = `${getBaseFolder()}/${String(subfolder || 'misc').replace(/^\/+|\/+$/g, '')}`;
    const stream = cloudinary.uploader.upload_stream(
      {
        folder,
        resource_type: 'image',
        transformation: [{ quality: 'auto', fetch_format: 'auto' }]
      },
      (err, result) => {
        if (err) return reject(err);
        resolve(result.secure_url);
      }
    );
    stream.end(file.buffer);
  });
}

function extractPublicId(url) {
  if (!url || typeof url !== 'string' || !url.includes('res.cloudinary.com/')) return null;
  const marker = '/upload/';
  const idx = url.indexOf(marker);
  if (idx === -1) return null;
  let rest = url.slice(idx + marker.length).split('?')[0];
  // Remove optional transformation segments and version (e.g. q_auto,f_auto/v123456789/)
  rest = rest.replace(/^(?:[^/]*,[^/]*\/)+/, '');
  rest = rest.replace(/^v\d+\//, '');
  // Remove file extension
  const lastDot = rest.lastIndexOf('.');
  return lastDot > 0 ? rest.slice(0, lastDot) : rest;
}

async function deleteCloudinaryImage(url) {
  const publicId = extractPublicId(url);
  if (!publicId || !ensureConfigured()) return;
  try {
    await cloudinary.uploader.destroy(publicId, { resource_type: 'image' });
  } catch (err) {
    console.error('Cloudinary delete failed:', err.message);
  }
}

module.exports = {
  isCloudinaryConfigured,
  uploadBufferToCloudinary,
  deleteCloudinaryImage,
  extractPublicId
};
