# ShieldBook Suite — Smart QR Review Shield & Instant UPI Slot Booking

**ShieldBook** is a multi-tenant Indian SMB micro-SaaS built for Clinics, Bridal Salons, Wedding Photographers, Banquet Halls, and Coaching/Gym businesses. Instead of competing in the saturated static brochure-website market, ShieldBook solves two immediate revenue & reputation problems:

1. **Module 1 (`review.html`) — Smart QR Review Shield + Counter Standee:**
   - **4★ / 5★ ratings:** Generates 1-tap natural highlight chips and routes customers straight to the business's Google Maps Review box.
   - **1★ – 3★ ratings:** Captures complaints privately in the database and triggers a direct Owner Email / WhatsApp priority ticket instead of letting angry feedback leak publicly.
   - **Standee Studio (`admin.html`):** Generates printable A5 QR Counter Standees (`Print / Save PDF`).

2. **Module 2 (`book.html`) — 1-Tap Slot Lock + Dynamic UPI QR & PDF Invoice:**
   - Checks occupied slots from the database (`bookings`) and prevents double-bookings.
   - Generates an exact-amount scannable `upi://pay` QR code + mobile UPI deep link + UTR reference capture + printable formal PDF receipt + WhatsApp ticket.

3. **Prospect Pitch Generator (`admin.html`):**
   - Customize business name, niche, city, WhatsApp, UPI ID, and Google Maps URL in 15 seconds via URL parameters (`?biz=...&niche=...`) to send prospects a **live working demo branded for their own business**.

## Two ₹0/Month Real Cloud Backends Included

### Option A: Google Sheets + Gmail Alerts (`backend/Code.gs`) — 3-Min Client Setup
1. Create a Google Sheet for the client.
2. Open **Extensions → Apps Script**, paste `backend/Code.gs`.
3. Click **Deploy → New deployment → Web app** (`Execute as: Me`, `Who has access: Anyone`).
4. Paste the Web App URL into `admin.html` → **Prospect Pitch Generator → Optional Cloud Backend URL** (`?api=...`). Every 1–3★ escalation and new booking now saves to Google Sheets and emails the owner automatically.

### Option B: Cloudflare Workers + D1 SQLite (`backend/cloudflare-worker.js` + `backend/schema.sql`)
1. Run `npx wrangler d1 create shieldbook-db` and add the binding in `backend/wrangler.toml`.
2. Run `npx wrangler d1 execute shieldbook-db --file=./backend/schema.sql`.
3. Deploy via `npx wrangler deploy`.

## Verify Locally
```bash
python tests/verify_suite.py
```
