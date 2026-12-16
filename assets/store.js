/**
 * ShieldBook Unified Store & Cloud Backend Adapter
 * Works in 2 honest modes:
 *  1) Live Cloud Backend (`tenant.apiUrl` pointing to Google Apps Script Code.gs or Cloudflare Worker D1)
 *  2) Interactive Sandbox Mode (localStorage + BroadcastChannel cross-tab live sync)
 */
(function (global) {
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

  function todayIso() {
    var d = new Date();
    var m = String(d.getMonth() + 1).padStart(2, '0');
    var day = String(d.getDate()).padStart(2, '0');
    return d.getFullYear() + '-' + m + '-' + day;
  }

  function getUrlParams() {
    var out = {};
    var qs = new URLSearchParams(global.location.search || '');
    qs.forEach(function (v, k) { out[k] = v; });
    return out;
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
      upiId: p.upi || saved.upiId || base.upiId,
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

  function buildQueryString(t) {
    var qs = new URLSearchParams();
    qs.set('niche', t.niche);
    qs.set('biz', t.businessName);
    qs.set('city', t.city);
    qs.set('wa', t.ownerWa);
    qs.set('upi', t.upiId);
    qs.set('gmap', t.gmapUrl);
    if (t.apiUrl) qs.set('api', t.apiUrl);
    return '?' + qs.toString();
  }

  function dbKey(slug) {
    return 'sb_db_' + (slug || 'default');
  }

  function seedDbIfEmpty(tenant) {
    var key = dbKey(tenant.slug);
    var raw = localStorage.getItem(key);
    if (raw) {
      try { return JSON.parse(raw); } catch (_) {}
    }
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
          timeSlot: tenant.slots[1] || tenant.slots[0],
          packageId: tenant.packages[0].id,
          packageName: tenant.packages[0].name,
          totalInr: tenant.packages[0].price,
          advanceInr: Math.round((tenant.packages[0].price * tenant.advancePercent) / 100),
          customerName: 'Priya Singh',
          customerPhone: '9123456780',
          utrRef: 'UPI434918273',
          paymentStatus: 'paid_verified'
        }
      ]
    };
    localStorage.setItem(key, JSON.stringify(seeded));
    return seeded;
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
    var db = seedDbIfEmpty(tenant);
    return Promise.resolve({ mode: 'sandbox', reviews: db.reviews || [], bookings: db.bookings || [] });
  }

  function submitReview(tenant, payload) {
    var record = {
      id: 'REV-' + Math.floor(1000 + Math.random() * 9000),
      slug: tenant.slug,
      businessName: tenant.businessName,
      createdAt: new Date().toISOString(),
      rating: Number(payload.rating),
      tags: payload.tags || [],
      customerName: payload.customerName || 'Walk-in Guest',
      customerPhone: payload.customerPhone || '',
      message: payload.message || '',
      routedTo: Number(payload.rating) >= 4 ? 'google_maps' : 'private_shield',
      status: Number(payload.rating) >= 4 ? 'redirected' : 'open'
    };

    if (tenant.apiUrl) {
      return callCloudApi(tenant.apiUrl, 'submitReview', record, 'POST').then(function (res) {
        if (!res || !res.ok) throw new Error((res && res.error) || 'Failed to save review');
        return Object.assign({ mode: 'cloud' }, record, res.review || {});
      });
    }

    var db = seedDbIfEmpty(tenant);
    db.reviews.unshift(record);
    saveLocalDb(tenant.slug, db);
    return Promise.resolve(Object.assign({ mode: 'sandbox' }, record));
  }

  function getBookedSlots(tenant, dateStr) {
    return getDashboardData(tenant).then(function (data) {
      return (data.bookings || [])
        .filter(function (b) { return b.date === dateStr && b.paymentStatus !== 'cancelled'; })
        .map(function (b) { return b.timeSlot; });
    });
  }

  function createBooking(tenant, payload) {
    var dateCompact = String(payload.date || todayIso()).replace(/-/g, '');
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
      customerName: payload.customerName,
      customerPhone: payload.customerPhone,
      utrRef: payload.utrRef || '',
      paymentStatus: payload.utrRef ? 'utr_submitted' : 'awaiting_upi'
    };

    if (tenant.apiUrl) {
      return callCloudApi(tenant.apiUrl, 'createBooking', record, 'POST').then(function (res) {
        if (!res || !res.ok) throw new Error((res && res.error) || 'Slot could not be booked');
        return Object.assign({ mode: 'cloud' }, record, res.booking || {});
      });
    }

    var db = seedDbIfEmpty(tenant);
    var conflict = (db.bookings || []).some(function (b) {
      return b.date === record.date && b.timeSlot === record.timeSlot && b.paymentStatus !== 'cancelled';
    });
    if (conflict) {
      return Promise.reject(new Error('This slot (' + record.timeSlot + ' on ' + record.date + ') is already booked. Pick another slot.'));
    }
    db.bookings.unshift(record);
    saveLocalDb(tenant.slug, db);
    return Promise.resolve(Object.assign({ mode: 'sandbox' }, record));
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
    var db = seedDbIfEmpty(tenant);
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
    setTimeout(function () { if (el.parentNode) el.remove(); }, 3200);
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
    PRESETS: PRESETS,
    escapeHtml: escapeHtml,
    sanitizePhone: sanitizePhone,
    todayIso: todayIso,
    getTenant: getTenant,
    saveTenant: saveTenant,
    switchNiche: switchNiche,
    buildQueryString: buildQueryString,
    getDashboardData: getDashboardData,
    submitReview: submitReview,
    getBookedSlots: getBookedSlots,
    createBooking: createBooking,
    updateRecordStatus: updateRecordStatus,
    showToast: showToast,
    exportCsv: exportCsv,
    onSync: function (cb) { if (channel) channel.addEventListener('message', cb); }
  };
})(window);
