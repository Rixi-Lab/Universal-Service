require('dotenv').config();
const express = require('express');
const path = require('path');
const helmet = require('helmet');
const session = require('express-session');
const MongoStore = require('connect-mongo');
const { csrf } = require('./middleware');
const { getMongoUri } = require('./config/db');
const { formatTime12, formatDateTimeIST, amountInWords } = require('./utils');

if (!process.env.SESSION_SECRET || process.env.SESSION_SECRET.length < 16) {
  console.error('ERROR: SESSION_SECRET missing/short in .env. App will not start. Set a long random secret.');
  process.exit(1);
}
let mongoUri;
try {
  mongoUri = getMongoUri();
} catch (err) {
  console.error('ERROR:', err.message);
  process.exit(1);
}
const app = express();
app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));
app.set('trust proxy', 1);
app.use(helmet({ contentSecurityPolicy: false })); // inline print styles/scripts used; other headers on
app.use(express.urlencoded({ extended: true, limit: '1mb' }));
app.use(express.json({ limit: '1mb' }));
app.use(express.static(path.join(__dirname, 'public')));
app.use(session({
  secret: process.env.SESSION_SECRET,
  resave: false, saveUninitialized: true,
  store: MongoStore.create({ mongoUrl: mongoUri, collectionName: 'sessions' }),
  cookie: { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', maxAge: 1000 * 60 * 60 * 12 }
}));
app.use(csrf);
app.locals.moneyFmt = n => 'Rs. ' + Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 });
app.locals.dateFmt = formatDateTimeIST;
app.locals.timeFmt = formatTime12;
app.locals.amountInWords = amountInWords;

app.use('/', require('./routes/public'));
app.use('/admin', require('./routes/admin'));
app.use('/admin', require('./routes/billing'));
app.use('/admin', require('./routes/reports'));

app.use((req, res) => res.status(404).render('public/error', { title: 'Page not found', message: 'The page you are looking for could not be found.' }));
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  console.error(err);
  const status = err.code === 'LIMIT_FILE_SIZE' ? 400 : (err.status || 500);
  res.status(status).render('public/error', { title: 'Error', message: status === 500 ? 'Something went wrong. Please try again.' : err.message });
});
module.exports = app;
