const mongoose = require('mongoose');

function getDbMode() {
  return String(process.env.DB_MODE || 'local').trim().toLowerCase() === 'atlas' ? 'atlas' : 'local';
}

function getMongoUri() {
  const mode = getDbMode();
  if (mode === 'atlas') {
    const atlasUri = (process.env.MONGODB_ATLAS_URI || '').trim();
    if (!atlasUri) throw new Error('DB_MODE is set to "atlas", but MONGODB_ATLAS_URI is empty in .env');
    return atlasUri;
  }
  const localUri = (process.env.MONGODB_URI || '').trim();
  if (!localUri) throw new Error('MONGODB_URI is missing in .env');
  return localUri;
}

async function connectDB() {
  const mode = getDbMode();
  const uri = getMongoUri();
  await mongoose.connect(uri);
  console.log(`MongoDB connected (${mode === 'atlas' ? 'Atlas' : 'Local'})`);
}

connectDB.getMongoUri = getMongoUri;
connectDB.getDbMode = getDbMode;
module.exports = connectDB;
