/**
 * ShieldBook Unified Store & Cloud Backend Adapter
 * Works in 2 honest modes:
 *  1) Live Cloud Backend (`tenant.apiUrl` pointing to Google Apps Script Code.gs or Cloudflare Worker D1)
 *  2) Clean Browser Ledger Mode (localStorage + BroadcastChannel sync; optional ?demo=1 sample seed)
 */
(function (global) {
  var HOLD_DURATION_MS = 10 * 60 * 1000;

  var PRESETS = {
    clinic: {
      niche: 'clinic',
      label: 'Dental & Skin Clinic',
      businessName: 'SmileCraft Dental & Skin Studio',
      city: 'Patna',
      ownerWa: '919999999999',
      upiId: 'merchant@upi',
      gmapUrl: 'https://www.google.com/maps/search/?api=1&query=SmileCraft+Dental+Patna',
      advancePercent: 30,
      chips: ['Painless treatment', 'Zero waiting time', 'Doctor explained clearly', 'Spotless hygiene'],
      slots: ['10:00 AM', '11:00 AM', '12:00 PM', '04:00 PM', '05:30 PM', '07:00 PM'],
      packages: [
        { id: 'consult', name: 'Specialist Consultation + Digital Scan', duration: '30 mins', price: 500 },
        { id: 'scaling', name: 'Ultrasonic Scaling & Polishing', duration: '45 mins', price: 1499 },
        { id: 'hydrafacial', name: 'Medi-HydraFacial Glow Session', duration: '60 mins', price: 2999 }
      ]
    },
    salon: {
      niche: 'salon',
      label: 'Salon & Bridal Studio',
      businessName: 'Velvet Grace Bridal Atelier',
      city: 'Jaipur',
      ownerWa: '919999999999',
      upiId: 'merchant@upi',
      gmapUrl: 'https://www.google.com/maps/search/?api=1&query=Velvet+Grace+Salon+Jaipur',
      advancePercent: 40,
      chips: ['Makeup lasted all night', 'Warm & skilled stylists', 'Hygienic tools', 'Natural skin finish'],
      slots: ['10:30 AM', '12:00 PM', '02:00 PM', '03:30 PM', '05:00 PM', '06:30 PM'],
      packages: [
        { id: 'party', name: 'HD Party Makeup + Hair Styling', duration: '90 mins', price: 3500 },
        { id: 'keratin', name: 'Keratin Smooth & Hair Spa Ritual', duration: '120 mins', price: 4500 },
        { id: 'bridal-trial', name: 'Bridal Look Consultation & Trial', duration: '90 mins', price: 2500 }
      ]
    },
    photographer: {
      niche: 'photographer',
      label: 'Wedding Photographer',
      businessName: 'Katha Frames Studio',
      city: 'Lucknow',
      ownerWa: '919999999999',
      upiId: 'merchant@upi',
      gmapUrl: 'https://www.google.com/maps/search/?api=1&query=Katha+Frames+Studio+Lucknow',
      advancePercent: 25,
      chips: ['Natural candid shots', 'Fast gallery delivery', 'Friendly crew', 'Cinematic color grading'],
      slots: ['09:00 AM (Morning)', '02:00 PM (Pre-Wed)', '06:00 PM (Evening)', 'Full Day Hold'],
      packages: [
        { id: 'prewed', name: '1-Day Pre-Wedding Editorial Shoot', duration: '6 hrs', price: 18000 },
        { id: 'engagement', name: 'Engagement Candid + Traditional', duration: '5 hrs', price: 22000 },
        { id: 'portrait', name: 'Couple / Maternity Studio Session', duration: '2 hrs', price: 6500 }
      ]
    },
    banquet: {
      niche: 'banquet',
      label: 'Banquet & Wedding Hall',
      businessName: 'Utsav Courtyard & Banquet',
      city: 'Hajipur',
      ownerWa: '919999999999',
      upiId: 'merchant@upi',
      gmapUrl: 'https://www.google.com/maps/search/?api=1&query=Utsav+Banquet+Hajipur',
      advancePercent: 20,
      chips: ['Grand AC hall', 'Ample guest parking', 'Delicious catering', 'Helpful venue manager'],
      slots: ['10:00 AM Visit', '12:30 PM Visit', '03:30 PM Visit', '05:30 PM Visit', 'Day Event Hold', 'Night Event Hold'],
      packages: [
        { id: 'visit', name: 'VIP Venue Walkthrough & Tasting Hold', duration: '45 mins', price: 500 },
        { id: 'hall-date', name: 'Date Lock Token (250-Guest AC Hall)', duration: '24 hrs hold', price: 11000 },
        { id: 'engagement-pkg', name: 'Ring Ceremony Slot + Decor Base', duration: '6 hrs', price: 45000 }
      ]
    },
    coaching: {
      niche: 'coaching',
      label: 'Coaching & Gym',
      businessName: 'Apex Rankers & Fitness Hub',
      city: 'Delhi',
      ownerWa: '919999999999',
      upiId: 'merchant@upi',
      gmapUrl: 'https://www.google.com/maps/search/?api=1&query=Apex+Rankers+Delhi',
      advancePercent: 50,
      chips: ['Clear concept teaching', 'Supportive mentors', 'Clean equipment', 'Structured test series'],
      slots: ['07:00 AM', '09:00 AM', '11:00 AM', '04:00 PM', '06:00 PM', '07:30 PM'],
      packages: [
        { id: 'demo', name: '1-on-1 Assessment + Trial Pass', duration: '60 mins', price: 299 },
        { id: 'monthly', name: 'Monthly Guided Membership / Batch', duration: '30 days', price: 2499 },
        { id: 'bootcamp', name: '90-Day Intensive Transformation / Crash', duration: '90 days', price: 6999 }
      ]
    }
  };

  var channel = typeof BroadcastChannel === 'function' ? new BroadcastChannel('shieldbook_sync') : null;

  function escapeHtml(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function slugify(str) {
    return String(str || 'demo')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-|-$)/g, '') || 'demo';
  }

  function sanitizePhone(phone) {
    var digits = String(phone || '').replace(/\D/g, '');
    if (digits.length === 10) return '91' + digits;
    return digits || '919999999999';
  }

  function validateIndianMobile(phone) {
    var digits = String(phone || '').replace(/\D/g, '');
    if (digits.length === 12 && digits.indexOf('91') === 0) {
      digits = digits.slice(2);
    }
    return /^[6-9]\d{9}$/.test(digits) ? digits : null;
  }

  function validateUtr(utr) {
    var clean = String(utr || '').trim();
    return /^\d{12}$/.test(clean) ? clean : null;
  }

  function todayIso() {
    var d = new Date();
    var m = String(d.getMonth() + 1).padStart(2, '0');
    var day = String(d.getDate()).padStart(2, '0');
    return d.getFullYear() + '-' + m + '-' + day;
  }

  function isPastDate(dateStr) {
    if (!dateStr) return true;
    return String(dateStr) < todayIso();
  }

  function isSlotElapsedToday(slotLabel, dateStr, nowObj) {
    if (String(dateStr) !== todayIso()) return false;
    var now = nowObj || new Date();
    var nowMins = now.getHours() * 60 + now.getMinutes();

    var m = String(slotLabel || '').match(/(\d{1,2}):(\d{2})\s*(AM|PM)/i);
    if (m) {
      var hr = parseInt(m[1], 10);
      var min = parseInt(m[2], 10);
      var ap = m[3].toUpperCase();
      if (ap === 'PM' && hr < 12) hr += 12;
      if (ap === 'AM' && hr === 12) hr = 0;
      var slotMins = hr * 60 + min;
      return slotMins <= nowMins + 10;
    }

    var lower = String(slotLabel || '').toLowerCase();
    if (lower.indexOf('day event') !== -1) return nowMins >= 14 * 60;
    if (lower.indexOf('full day') !== -1) return nowMins >= 11 * 60;
    if (lower.indexOf('night event') !== -1) return nowMins >= 20 * 60;
    return false;
  }

  function getUrlParams() {
    var out = {};
    var qs = new URLSearchParams(global.location.search || '');
    qs.forEach(function (v, k) { out[k] = v; });
    return out;
  }

  function isAdminMode() {
    var p = getUrlParams();
    return p.admin === '1' || p.demo === '1' || /admin\.html$/i.test(global.location.pathname || '');
  }

  function isPlaceholderConfig(tenant) {
    var waPlaceholder = !tenant.ownerWa || tenant.ownerWa === '919999999999' || tenant.ownerWa.length < 12;
    var upiPlaceholder = !tenant.upiId || tenant.upiId.toLowerCase() === 'merchant@upi' || tenant.upiId.indexOf('@') === -1;
    return { waPlaceholder: waPlaceholder, upiPlaceholder: upiPlaceholder, any: waPlaceholder || upiPlaceholder };
  }

  function getTenant() {
    var p = getUrlParams();
    var nicheKey = PRESETS[p.niche] ? p.niche : (localStorage.getItem('sb_last_niche') || 'clinic');
    var base = JSON.parse(JSON.stringify(PRESETS[nicheKey]));
    var savedRaw = localStorage.getItem('sb_tenant_' + (p.biz ? slugify(p.biz) : 'active'));
    var saved = {};
    if (savedRaw) {
      try { saved = JSON.parse(savedRaw) || {}; } catch (_) {}
    }

    var tenant = {
      niche: p.niche && PRESETS[p.niche] ? p.niche : (saved.niche || base.niche),
      businessName: p.biz || saved.businessName || base.businessName,
      city: p.city || saved.city || base.city,
      ownerWa: sanitizePhone(p.wa || saved.ownerWa || base.ownerWa),
      upiId: (p.upi || saved.upiId || base.upiId).trim(),
      gmapUrl: p.gmap || saved.gmapUrl || base.gmapUrl,
      apiUrl: p.api !== undefined ? p.api : (saved.apiUrl || ''),
      advancePercent: Number(p.adv || saved.advancePercent || base.advancePercent),
      chips: (saved.niche === nicheKey && saved.chips) ? saved.chips : base.chips,
      slots: (saved.niche === nicheKey && saved.slots) ? saved.slots : base.slots,
      packages: (saved.niche === nicheKey && saved.packages) ? saved.packages : base.packages
    };
    tenant.slug = slugify(tenant.businessName + '-' + tenant.city);
    return tenant;
  }

  function saveTenant(t) {
    var clean = Object.assign({}, t);
    clean.ownerWa = sanitizePhone(clean.ownerWa);
    clean.upiId = String(clean.upiId || 'merchant@upi').trim();
    clean.slug = slugify(clean.businessName + '-' + clean.city);
    localStorage.setItem('sb_last_niche', clean.niche || 'clinic');
    localStorage.setItem('sb_tenant_active', JSON.stringify(clean));
    localStorage.setItem('sb_tenant_' + slugify(clean.businessName), JSON.stringify(clean));
    if (channel) channel.postMessage({ type: 'tenant_updated', slug: clean.slug });
    return clean;
  }

  function switchNiche(nicheKey) {
    var preset = PRESETS[nicheKey] || PRESETS.clinic;
    localStorage.setItem('sb_last_niche', nicheKey);
    var existing = getTenant();
    var next = JSON.parse(JSON.stringify(preset));
    next.apiUrl = existing.apiUrl || '';
    saveTenant(next);
    return next;
  }

  function buildQueryString(t, opts) {
    var qs = new URLSearchParams();
    qs.set('niche', t.niche);
    qs.set('biz', t.businessName);
    qs.set('city', t.city);
    qs.set('wa', t.ownerWa);
    qs.set('upi', t.upiId);
    qs.set('gmap', t.gmapUrl);
    if (t.apiUrl) qs.set('api', t.apiUrl);
    var params = getUrlParams();
    if ((opts && opts.includeAdmin) || params.admin === '1') qs.set('admin', '1');
    if (params.demo === '1') qs.set('demo', '1');
    return '?' + qs.toString();
  }

  function dbKey(slug) {
    return 'sb_db_' + (slug || 'default');
  }

  function readLocalDb(tenant) {
    var key = dbKey(tenant.slug);
    var raw = localStorage.getItem(key);
    if (raw) {
      try {
        var parsed = JSON.parse(raw);
        return pruneExpiredLocalHolds(tenant.slug, parsed);
      } catch (_) {}
    }
    var params = getUrlParams();
    if (params.demo === '1' && !tenant.apiUrl) {
      return seedSampleData(tenant);
    }
    return { reviews: [], bookings: [] };
  }

  function seedSampleData(tenant) {
    var tDay = todayIso();
    var seeded = {
      reviews: [
        {
          id: 'REV-1001',
          createdAt: new Date(Date.now() - 86400000).toISOString(),
          rating: 5,
          tags: [tenant.chips[0], tenant.chips[1]],
          customerName: 'Ananya Sharma',
          customerPhone: '9876500112',
          message: 'Quick turnaround and courteous team.',
          routedTo: 'google_maps',
          status: 'redirected'
        },
        {
          id: 'REV-1002',
          createdAt: new Date(Date.now() - 43200000).toISOString(),
          rating: 2,
          tags: ['Wait time'],
          customerName: 'Rohan Verma',
          customerPhone: '9835012345',
          message: 'Appointment started 25 minutes late without prior update.',
          routedTo: 'private_shield',
          status: 'open'
        }
      ],
      bookings: [
        {
          id: 'SB-' + tDay.replace(/-/g, '') + '-101',
          createdAt: new Date(Date.now() - 36000000).toISOString(),
          date: tDay,
          timeSlot: tenant.slots[tenant.slots.length - 1] || tenant.slots[0],
          packageId: tenant.packages[0].id,
          packageName: tenant.packages[0].name,
          totalInr: tenant.packages[0].price,
          advanceInr: Math.round((tenant.packages[0].price * tenant.advancePercent) / 100),
          customerName: 'Sample Booking',
          customerPhone: '9876543210',
          utrRef: '434918273612',
          paymentStatus: 'paid_verified',
          holdExpiresAt: ''
        }
      ]
    };
    saveLocalDb(tenant.slug, seeded);
    return seeded;
  }

  function pruneExpiredLocalHolds(slug, db) {
    var now = Date.now();
    var changed = false;
    var bookings = (db.bookings || []).map(function (b) {
      if (b.paymentStatus === 'awaiting_upi' && b.holdExpiresAt && Date.parse(b.holdExpiresAt) <= now) {
        changed = true;
        return Object.assign({}, b, { paymentStatus: 'expired' });
      }
      return b;
    });
    var next = { reviews: db.reviews || [], bookings: bookings };
    if (changed) saveLocalDb(slug, next);
    return next;
  }

  function isBookingActive(b, nowMs) {
    var now = nowMs || Date.now();
    if (!b || b.paymentStatus === 'cancelled' || b.paymentStatus === 'expired') return false;
    if (b.paymentStatus === 'awaiting_upi' && b.holdExpiresAt) {
      return Date.parse(b.holdExpiresAt) > now;
    }
    return true;
  }

  function saveLocalDb(slug, data) {
    localStorage.setItem(dbKey(slug), JSON.stringify(data));
    if (channel) channel.postMessage({ type: 'db_updated', slug: slug });
  }

  function callCloudApi(apiUrl, action, payload, method) {
    if (!apiUrl) return Promise.reject(new Error('No apiUrl configured'));
    var cleanUrl = apiUrl.trim();
    if (method === 'GET') {
      var sep = cleanUrl.indexOf('?') === -1 ? '?' : '&';
      var params = new URLSearchParams(Object.assign({ action: action }, payload || {}));
      return fetch(cleanUrl + sep + params.toString(), { method: 'GET' }).then(function (r) {
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return r.json();
      });
    }
    return fetch(cleanUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(Object.assign({ action: action }, payload || {}))
    }).then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    });
  }

  function getDashboardData(tenant) {
    if (tenant.apiUrl) {
      return callCloudApi(tenant.apiUrl, 'getDashboard', { slug: tenant.slug }, 'GET')
        .then(function (res) {
          if (res && res.ok) return { mode: 'cloud', reviews: res.reviews || [], bookings: res.bookings || [] };
          throw new Error((res && res.error) || 'Backend error');
        });
    }
    var db = readLocalDb(tenant);
    return Promise.resolve({ mode: 'sandbox', reviews: db.reviews || [], bookings: db.bookings || [] });
  }

  function submitReview(tenant, payload) {
    var rating = Number(payload.rating);
    if (rating < 4) {
      var validMob = validateIndianMobile(payload.customerPhone);
      if (!payload.customerName || String(payload.customerName).trim().length < 2) {
        return Promise.reject(new Error('Please enter your full name (at least 2 characters).'));
      }
      if (!validMob) {
        return Promise.reject(new Error('Please enter a valid 10-digit Indian mobile number starting with 6-9.'));
      }
      payload.customerPhone = validMob;
    }

    var record = {
      id: 'REV-' + Math.floor(1000 + Math.random() * 9000),
      slug: tenant.slug,
      businessName: tenant.businessName,
      createdAt: new Date().toISOString(),
      rating: rating,
      tags: payload.tags || [],
      customerName: String(payload.customerName || 'Walk-in Guest').trim(),
      customerPhone: payload.customerPhone || '',
      message: String(payload.message || '').trim(),
      routedTo: rating >= 4 ? 'google_maps' : 'private_shield',
      status: rating >= 4 ? 'redirected' : 'open'
    };

    if (tenant.apiUrl) {
      return callCloudApi(tenant.apiUrl, 'submitReview', record, 'POST').then(function (res) {
        if (!res || !res.ok) throw new Error((res && res.error) || 'Failed to save review');
        return Object.assign({ mode: 'cloud' }, record, res.review || {});
      });
    }

    var db = readLocalDb(tenant);
    db.reviews.unshift(record);
    saveLocalDb(tenant.slug, db);
    return Promise.resolve(Object.assign({ mode: 'sandbox' }, record));
  }

  function getSlotStateMap(tenant, dateStr) {
    return getDashboardData(tenant).then(function (data) {
      var now = Date.now();
      var map = {};
      (data.bookings || []).forEach(function (b) {
        if (b.date !== dateStr || !isBookingActive(b, now)) return;
        if (b.paymentStatus === 'awaiting_upi') {
          var minsLeft = b.holdExpiresAt ? Math.max(1, Math.ceil((Date.parse(b.holdExpiresAt) - now) / 60000)) : 10;
          map[b.timeSlot] = { state: 'held', minsLeft: minsLeft };
        } else {
          map[b.timeSlot] = { state: 'booked', minsLeft: 0 };
        }
      });
      return map;
    });
  }

  function createBooking(tenant, payload) {
    if (isPastDate(payload.date)) {
      return Promise.reject(new Error('Cannot book a past date. Please pick today or a future date.'));
    }
    if (isSlotElapsedToday(payload.timeSlot, payload.date)) {
      return Promise.reject(new Error('This time slot has already passed today. Pick an upcoming slot.'));
    }
    if (!payload.customerName || String(payload.customerName).trim().length < 2) {
      return Promise.reject(new Error('Please enter your full name (at least 2 characters).'));
    }
    var validMob = validateIndianMobile(payload.customerPhone);
    if (!validMob) {
      return Promise.reject(new Error('Please enter a valid 10-digit Indian mobile number (starts with 6-9).'));
    }

    var dateCompact = String(payload.date || todayIso()).replace(/-/g, '');
    var holdExpiresAt = new Date(Date.now() + HOLD_DURATION_MS).toISOString();
    var record = {
      id: 'SB-' + dateCompact + '-' + Math.floor(100 + Math.random() * 900),
      slug: tenant.slug,
      businessName: tenant.businessName,
      createdAt: new Date().toISOString(),
      date: payload.date,
      timeSlot: payload.timeSlot,
      packageId: payload.packageId,
      packageName: payload.packageName,
      totalInr: Number(payload.totalInr),
      advanceInr: Number(payload.advanceInr),
      customerName: String(payload.customerName).trim(),
      customerPhone: validMob,
      utrRef: '',
      paymentStatus: 'awaiting_upi',
      holdExpiresAt: holdExpiresAt
    };

    if (tenant.apiUrl) {
      return callCloudApi(tenant.apiUrl, 'createBooking', record, 'POST').then(function (res) {
        if (!res || !res.ok) throw new Error((res && res.error) || 'Slot could not be booked');
        return Object.assign({ mode: 'cloud' }, record, res.booking || {});
      });
    }

    var db = readLocalDb(tenant);
    var now = Date.now();
    var conflict = (db.bookings || []).some(function (b) {
      return b.date === record.date && b.timeSlot === record.timeSlot && isBookingActive(b, now);
    });
    if (conflict) {
      return Promise.reject(new Error('This slot (' + record.timeSlot + ' on ' + record.date + ') is already booked or on a 10-min payment hold.'));
    }
    db.bookings.unshift(record);
    saveLocalDb(tenant.slug, db);
    return Promise.resolve(Object.assign({ mode: 'sandbox' }, record));
  }

  function submitBookingUtr(tenant, bookingId, utrRaw) {
    var cleanUtr = validateUtr(utrRaw);
    if (!cleanUtr) {
      return Promise.reject(new Error('Enter a valid 12-digit numeric UPI UTR / Transaction Reference ID.'));
    }
    if (!tenant.apiUrl) {
      var db = readLocalDb(tenant);
      var target = (db.bookings || []).find(function (b) { return b.id === bookingId; });
      if (!target || target.paymentStatus === 'expired' || target.paymentStatus === 'cancelled') {
        return Promise.reject(new Error('This 10-minute slot hold has expired or been cancelled. Please select an open slot again.'));
      }
    }
    return updateRecordStatus(tenant, 'booking', bookingId, 'utr_submitted', { utrRef: cleanUtr });
  }

  function updateRecordStatus(tenant, kind, id, nextStatus, extra) {
    if (tenant.apiUrl) {
      return callCloudApi(
        tenant.apiUrl,
        kind === 'review' ? 'updateTicket' : 'updateBooking',
        Object.assign({ slug: tenant.slug, id: id, status: nextStatus }, extra || {}),
        'POST'
      );
    }
    var db = readLocalDb(tenant);
    if (kind === 'review') {
      db.reviews = db.reviews.map(function (r) {
        return r.id === id ? Object.assign({}, r, { status: nextStatus }) : r;
      });
    } else {
      db.bookings = db.bookings.map(function (b) {
        return b.id === id ? Object.assign({}, b, { paymentStatus: nextStatus }, extra || {}) : b;
      });
    }
    saveLocalDb(tenant.slug, db);
    return Promise.resolve({ ok: true, mode: 'sandbox' });
  }

  function showToast(msg) {
    var existing = document.getElementById('sb-toast');
    if (existing) existing.remove();
    var el = document.createElement('div');
    el.id = 'sb-toast';
    el.className = 'toast';
    el.textContent = msg;
    document.body.appendChild(el);
    setTimeout(function () { if (el.parentNode) el.remove(); }, 3500);
  }

  function exportCsv(filename, rows) {
    if (!rows || !rows.length) { showToast('No records to export yet.'); return; }
    var keys = Object.keys(rows[0]);
    var lines = [keys.join(',')].concat(rows.map(function (row) {
      return keys.map(function (k) {
        var val = Array.isArray(row[k]) ? row[k].join('; ') : String(row[k] == null ? '' : row[k]);
        return '"' + val.replace(/"/g, '""') + '"';
      }).join(',');
    }));
    var blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  global.ShieldStore = {
    HOLD_DURATION_MS: HOLD_DURATION_MS,
    PRESETS: PRESETS,
    escapeHtml: escapeHtml,
    sanitizePhone: sanitizePhone,
    validateIndianMobile: validateIndianMobile,
    validateUtr: validateUtr,
    todayIso: todayIso,
    isPastDate: isPastDate,
    isSlotElapsedToday: isSlotElapsedToday,
    isAdminMode: isAdminMode,
    isPlaceholderConfig: isPlaceholderConfig,
    isBookingActive: isBookingActive,
    getTenant: getTenant,
    saveTenant: saveTenant,
    switchNiche: switchNiche,
    seedSampleData: seedSampleData,
    buildQueryString: buildQueryString,
    getDashboardData: getDashboardData,
    submitReview: submitReview,
    getSlotStateMap: getSlotStateMap,
    createBooking: createBooking,
    submitBookingUtr: submitBookingUtr,
    updateRecordStatus: updateRecordStatus,
    showToast: showToast,
    exportCsv: exportCsv,
    onSync: function (cb) { if (channel) channel.addEventListener('message', cb); }
  };
})(window);
