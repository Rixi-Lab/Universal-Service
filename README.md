# Universal Service

Shop website + admin panel + store billing/stock system for **Universal Service**
(owner: Vikash Pandey), built by **Rixi Lab Technologies**.

CSC centre / online work / printing / photocopy / mobile repairing /
mobile & computer accessories.

## Features

- **Public website:** Home, Services, Products, Contact, enquiry form.
  All content (shop name, photos, phone, WhatsApp, address, timings, offers,
  services, gallery) is editable from the admin panel - no code change needed.
- **Admin panel:** Dashboard, website customization with photo uploads,
  gallery, services, categories, products & stock (low-stock alerts, stock
  history), customers & udhaar (credit) tracking, enquiries, reports.
- **Billing (POS):** Search/add products, services (e.g. Xerox per page) and
  custom items; discount (Rs. or %); optional GST with CGST/SGST split;
  cash/UPI/card/partial/credit payment; auto bill number (UC-2026-0001);
  stock auto-deducts and billing is blocked if stock is insufficient
  (admin can override with a checkbox); A4 + 80mm thermal print;
  WhatsApp bill share; bill history, reprint, cancel (stock restored),
  pending payment recording; CSV export.
- **Reports:** Daily/monthly sales, payment-mode totals, top products,
  category-wise sales, profit estimate, service income, stock value,
  low-stock and credit lists, CSV export.
- **Roles:** Admin (full access) and Staff (billing + stock view + own bills;
  cannot change website settings, see reports, or cancel bills).

## Tech Stack

Node.js + Express, EJS + plain CSS + vanilla JS, MongoDB + Mongoose,
express-session + connect-mongo, bcrypt, multer, helmet, express-rate-limit,
custom synchroniser-token CSRF protection, dotenv.

## Setup (local)

Prerequisite: Node.js 18+ and MongoDB running locally (or a MongoDB Atlas URI).

```bash
cd universal-communication
npm install
cp .env.example .env     # then edit .env values
npm run seed             # creates admin user + default services/products
npm start
```

Open http://localhost:3000  (website)
Admin: http://localhost:3000/admin/login

### Default login (change immediately)

- Email: `admin@universalcommunication.local`
- Password: whatever you set as `ADMIN_PASSWORD` in `.env`
  (sample `.env` uses `ChangeMe@123`)

After first login: change the password from **Account & Bill Settings**, and
fill real shop phone/address/timings from **Website Settings**. Sample
products (SKU SAMPLE-xxx) are only for testing - delete or edit them.

## .env values

| Key | Meaning |
|---|---|
| PORT | Server port (default 3000) |
| NODE_ENV | `development` or `production` |
| MONGODB_URI | MongoDB connection string |
| SESSION_SECRET | Long random secret (app refuses to start without it) |
| ADMIN_NAME / ADMIN_EMAIL / ADMIN_PASSWORD | Used only by `npm run seed` |

Generate a secret: `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`

## Deployment (VPS / Node hosting)

```bash
npm install --omit=dev
# set .env with NODE_ENV=production, strong SESSION_SECRET, Atlas/VPS Mongo URI
npm run seed
npm start            # or: pm2 start server.js --name universal-communication
```

- Put HTTPS in front (Nginx/Caddy reverse proxy or platform SSL).
  In production, session cookies are Secure-only.
- MongoDB Atlas free tier is enough to start.
- `public/uploads/` must persist across deploys (volume or cloud storage later).
- Take daily DB backups (Atlas backup or `mongodump` cron).

## Security notes

- Every `/admin` route (except login) requires login, checked server-side,
  including AJAX endpoints. No public registration, no password-reset route.
- bcrypt password hashing (cost 12), generic login errors, login rate limit
  (10 tries / 15 min), session regeneration on login.
- CSRF token on all POST forms/AJAX; SameSite=Lax, httpOnly cookies.
- Uploads: JPG/PNG/WEBP only, 5 MB max, random filenames.
- Bill totals are always calculated on the server.
- Stock deduction uses atomic conditional updates
  (`findOneAndUpdate` with `stockQty >= qty`) with compensating rollback if a
  later item fails, so it works on standalone MongoDB without a replica set.
  Cancelled bills are kept for audit and restore stock.

## Project structure

```
server.js / app.js        entry + express setup
config/db.js              MongoDB connection
models/index.js           all Mongoose models
middleware/index.js       auth, CSRF, uploads
routes/public.js          public website + enquiry
routes/admin.js           login, dashboard, settings, gallery, services,
                          categories, products/stock, customers, enquiries
routes/billing.js         billing POS, bills, print, payments, cancel
routes/reports.js         reports + CSV
views/                    EJS templates (public, admin, print)
public/css, public/js     styles + billing screen JS
scripts/seed.js           first-time setup data
tests/smoke.js            automated smoke test (in-memory MongoDB)
```

## Test

```bash
npm test
```

Runs the app against an in-memory MongoDB (mongodb-memory-server), seeds data,
and checks: home page, admin login, product creation, bill creation with stock
deduction, insufficient-stock block, service/custom items, partial payment +
udhaar clearing, bill cancel restoring stock, print views, enquiry flow,
and that admin pages redirect when logged out.

---
Website by Rixi Lab Technologies
