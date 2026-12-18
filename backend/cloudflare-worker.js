/**
 * ShieldBook Suite — Cloudflare Workers + D1 SQLite Backend
 */
const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type'
};

const HOLD_MS = 10 * 60 * 1000;

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json', ...CORS_HEADERS }
  });
}

function validateIndianMobile(phone) {
  let digits = String(phone || '').replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('91')) digits = digits.slice(2);
  return /^[6-9]\d{9}$/.test(digits) ? digits : null;
}

async function expireStaleHolds(env) {
  const nowIso = new Date().toISOString();
  await env.DB.prepare(
    `UPDATE bookings SET payment_status = 'expired'
     WHERE payment_status = 'awaiting_upi' AND hold_expires_at != '' AND hold_expires_at <= ?`
  ).bind(nowIso).run();
}

export default {
  async fetch(request, env) {
    if (request.method === 'OPTIONS') {
      return new Response(null, { headers: CORS_HEADERS });
    }

    const url = new URL(request.url);
    if (request.method === 'GET') {
      const action = url.searchParams.get('action') || 'getDashboard';
      const slug = url.searchParams.get('slug') || '';
      if (action !== 'getDashboard') {
        return json({ ok: false, error: 'Unsupported GET action' }, 400);
      }
      await expireStaleHolds(env);

      const { results: reviews } = await env.DB.prepare(
        `SELECT id, slug, created_at AS createdAt, rating, tags, customer_name AS customerName,
                customer_phone AS customerPhone, message, routed_to AS routedTo, status
         FROM reviews WHERE (? = '' OR slug = ?) ORDER BY created_at DESC LIMIT 200`
      ).bind(slug, slug).all();

      const { results: bookings } = await env.DB.prepare(
        `SELECT id, slug, created_at AS createdAt, booking_date AS date, time_slot AS timeSlot,
                package_id AS packageId, package_name AS packageName, total_inr AS totalInr,
                advance_inr AS advanceInr, customer_name AS customerName, customer_phone AS customerPhone,
                utr_ref AS utrRef, payment_status AS paymentStatus, hold_expires_at AS holdExpiresAt
         FROM bookings WHERE (? = '' OR slug = ?) ORDER BY created_at DESC LIMIT 200`
      ).bind(slug, slug).all();

      return json({
        ok: true,
        reviews: reviews.map((r) => ({ ...r, tags: r.tags ? r.tags.split('; ').filter(Boolean) : [] })),
        bookings
      });
    }

    if (request.method === 'POST') {
      const p = await request.json();
      if (p.action === 'submitReview') {
        const rating = Number(p.rating || 5);
        let phone = String(p.customerPhone || '');
        if (rating < 4) {
          const valid = validateIndianMobile(phone);
          if (!p.customerName || String(p.customerName).trim().length < 2) {
            return json({ ok: false, error: 'Full name is required.' }, 400);
          }
          if (!valid) {
            return json({ ok: false, error: 'Valid 10-digit Indian mobile number is required.' }, 400);
          }
          phone = valid;
        }
        const routedTo = rating >= 4 ? 'google_maps' : 'private_shield';
        const status = rating >= 4 ? 'redirected' : 'open';
        const id = p.id || `REV-${Date.now()}`;
        const tags = Array.isArray(p.tags) ? p.tags.join('; ') : (p.tags || '');
        await env.DB.prepare(
          `INSERT INTO reviews (id, slug, created_at, rating, tags, customer_name, customer_phone, message, routed_to, status)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).bind(
          id, p.slug || '', p.createdAt || new Date().toISOString(), rating, tags,
          String(p.customerName || 'Guest').trim(), phone, String(p.message || '').trim(), routedTo, status
        ).run();
        return json({ ok: true, review: { id, routedTo, status } });
      }

      if (p.action === 'createBooking') {
        const valid = validateIndianMobile(p.customerPhone);
        if (!p.customerName || String(p.customerName).trim().length < 2) {
          return json({ ok: false, error: 'Full name is required.' }, 400);
        }
        if (!valid) {
          return json({ ok: false, error: 'Valid 10-digit Indian mobile number starting with 6-9 is required.' }, 400);
        }

        await expireStaleHolds(env);
        const id = p.id || `SB-${Date.now()}`;
        const holdExpiresAt = p.holdExpiresAt || new Date(Date.now() + HOLD_MS).toISOString();
        const status = 'awaiting_upi';
        try {
          await env.DB.prepare(
            `INSERT INTO bookings (id, slug, created_at, booking_date, time_slot, package_id, package_name,
              total_inr, advance_inr, customer_name, customer_phone, utr_ref, payment_status, hold_expires_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          ).bind(
            id, p.slug || '', p.createdAt || new Date().toISOString(), p.date, p.timeSlot,
            p.packageId || '', p.packageName || '', Number(p.totalInr || 0), Number(p.advanceInr || 0),
            String(p.customerName).trim(), valid, '', status, holdExpiresAt
          ).run();
          return json({ ok: true, booking: { id, paymentStatus: status, holdExpiresAt } });
        } catch (err) {
          if (String(err.message || '').includes('UNIQUE')) {
            return json({ ok: false, error: `Slot ${p.timeSlot} on ${p.date} is already booked or on hold.` }, 409);
          }
          return json({ ok: false, error: err.message }, 500);
        }
      }

      if (p.action === 'updateTicket') {
        await env.DB.prepare(`UPDATE reviews SET status = ? WHERE id = ?`).bind(p.status, p.id).run();
        return json({ ok: true });
      }

      if (p.action === 'updateBooking') {
        await expireStaleHolds(env);
        if (p.utrRef) {
          const cleanUtr = String(p.utrRef).trim();
          if (!/^\d{12}$/.test(cleanUtr)) {
            return json({ ok: false, error: 'UTR must be strictly 12 numeric digits.' }, 400);
          }
          const res = await env.DB.prepare(
            `UPDATE bookings SET payment_status = 'utr_submitted', utr_ref = ?
             WHERE id = ? AND payment_status NOT IN ('expired', 'cancelled')`
          ).bind(cleanUtr, p.id).run();
          if (!res.meta || res.meta.changes === 0) {
            return json({ ok: false, error: 'This slot hold has expired or been cancelled.' }, 409);
          }
        } else {
          await env.DB.prepare(`UPDATE bookings SET payment_status = ? WHERE id = ?`).bind(p.status, p.id).run();
        }
        return json({ ok: true });
      }

      return json({ ok: false, error: 'Unsupported POST action' }, 400);
    }

    return json({ ok: false, error: 'Method not allowed' }, 405);
  }
};
