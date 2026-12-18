/**
 * ShieldBook Suite — Google Apps Script + Google Sheets Real Backend
 * Features:
 *  - LockService atomic concurrency for 10-minute temporary slot holds
 *  - Automatic expiry of abandoned awaiting_upi holds after 10 minutes
 *  - Strict Indian mobile (^[6-9]\d{9}$) and 12-digit numeric UTR verification
 *  - Instant Gmail alerts on private complaints and new slot holds
 */
var OWNER_ALERT_EMAIL = Session.getActiveUser().getEmail();
var HOLD_MS = 10 * 60 * 1000;

function doGet(e) {
  var action = (e && e.parameter && e.parameter.action) || 'getDashboard';
  var slug = (e && e.parameter && e.parameter.slug) || '';
  if (action === 'getDashboard') {
    return jsonResponse(readDashboard(slug));
  }
  return jsonResponse({ ok: false, error: 'Unsupported GET action: ' + action });
}

function doPost(e) {
  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    var payload = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    var action = payload.action;

    if (action === 'submitReview') {
      return jsonResponse(handleSubmitReview(payload));
    }
    if (action === 'createBooking') {
      return jsonResponse(handleCreateBooking(payload));
    }
    if (action === 'updateTicket') {
      return jsonResponse(updateSheetStatus('Reviews_Escalations', payload.id, 9, payload.status));
    }
    if (action === 'updateBooking') {
      return jsonResponse(updateBookingRow(payload));
    }
    return jsonResponse({ ok: false, error: 'Unsupported POST action: ' + action });
  } catch (err) {
    return jsonResponse({ ok: false, error: err.message });
  } finally {
    lock.releaseLock();
  }
}

function ensureSheet(name, headers) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheetByName(name);
  if (!sheet) {
    sheet = ss.insertSheet(name);
    sheet.appendRow(headers);
  }
  return sheet;
}

function expireStaleHolds(bookSheet) {
  var data = bookSheet.getDataRange().getValues();
  if (data.length <= 1) return;
  var now = Date.now();
  for (var i = 1; i < data.length; i++) {
    var status = String(data[i][12] || '');
    var expIso = String(data[i][13] || '');
    if (status === 'awaiting_upi' && expIso) {
      var expMs = Date.parse(expIso);
      if (!isNaN(expMs) && expMs <= now) {
        bookSheet.getRange(i + 1, 13).setValue('expired');
      }
    }
  }
}

function readDashboard(slug) {
  var revSheet = ensureSheet('Reviews_Escalations', [
    'id', 'slug', 'createdAt', 'rating', 'tags', 'customerName', 'customerPhone', 'message', 'routedTo', 'status'
  ]);
  var bookSheet = ensureSheet('Bookings', [
    'id', 'slug', 'createdAt', 'date', 'timeSlot', 'packageId', 'packageName', 'totalInr', 'advanceInr', 'customerName', 'customerPhone', 'utrRef', 'paymentStatus', 'holdExpiresAt'
  ]);
  expireStaleHolds(bookSheet);

  var reviews = sheetToObjects(revSheet).filter(function (r) {
    return !slug || !r.slug || r.slug === slug;
  }).map(function (r) {
    r.tags = r.tags ? String(r.tags).split('; ').filter(Boolean) : [];
    r.rating = Number(r.rating);
    return r;
  }).reverse();

  var bookings = sheetToObjects(bookSheet).filter(function (b) {
    return !slug || !b.slug || b.slug === slug;
  }).map(function (b) {
    b.totalInr = Number(b.totalInr);
    b.advanceInr = Number(b.advanceInr);
    return b;
  }).reverse();

  return { ok: true, reviews: reviews, bookings: bookings };
}

function validMobile(phone) {
  var digits = String(phone || '').replace(/\D/g, '');
  if (digits.length === 12 && digits.indexOf('91') === 0) digits = digits.slice(2);
  return /^[6-9]\d{9}$/.test(digits) ? digits : null;
}

function handleSubmitReview(p) {
  var rating = Number(p.rating || 5);
  var phone = '';
  if (rating < 4) {
    phone = validMobile(p.customerPhone);
    if (!p.customerName || String(p.customerName).trim().length < 2) {
      return { ok: false, error: 'Full name is required.' };
    }
    if (!phone) {
      return { ok: false, error: 'Valid 10-digit Indian mobile number is required.' };
    }
  }

  var sheet = ensureSheet('Reviews_Escalations', [
    'id', 'slug', 'createdAt', 'rating', 'tags', 'customerName', 'customerPhone', 'message', 'routedTo', 'status'
  ]);
  var id = p.id || ('REV-' + Math.floor(1000 + Math.random() * 9000));
  var routedTo = rating >= 4 ? 'google_maps' : 'private_shield';
  var status = rating >= 4 ? 'redirected' : 'open';
  var tags = Array.isArray(p.tags) ? p.tags.join('; ') : (p.tags || '');

  sheet.appendRow([
    id, p.slug || '', p.createdAt || new Date().toISOString(), rating,
    tags, String(p.customerName || 'Guest').trim(), phone, String(p.message || '').trim(), routedTo, status
  ]);

  if (rating < 4 && OWNER_ALERT_EMAIL) {
    MailApp.sendEmail({
      to: OWNER_ALERT_EMAIL,
      subject: '[ShieldBook Alert] ' + rating + '★ Private Feedback Caught (' + id + ')',
      body: 'Business: ' + (p.businessName || p.slug) + '\nRating: ' + rating + ' stars\nCustomer: ' +
        p.customerName + ' (' + phone + ')\nIssue:\n' + p.message
    });
  }
  return { ok: true, review: { id: id, routedTo: routedTo, status: status } };
}

function handleCreateBooking(p) {
  var mobile = validMobile(p.customerPhone);
  if (!p.customerName || String(p.customerName).trim().length < 2) {
    return { ok: false, error: 'Full name is required.' };
  }
  if (!mobile) {
    return { ok: false, error: 'Valid 10-digit Indian mobile number starting with 6-9 is required.' };
  }

  var sheet = ensureSheet('Bookings', [
    'id', 'slug', 'createdAt', 'date', 'timeSlot', 'packageId', 'packageName', 'totalInr', 'advanceInr', 'customerName', 'customerPhone', 'utrRef', 'paymentStatus', 'holdExpiresAt'
  ]);
  expireStaleHolds(sheet);

  var now = Date.now();
  var existing = sheetToObjects(sheet);
  var conflict = existing.some(function (b) {
    if (b.slug !== (p.slug || '') || String(b.date) !== String(p.date) || String(b.timeSlot) !== String(p.timeSlot)) {
      return false;
    }
    var st = String(b.paymentStatus || '');
    if (st === 'cancelled' || st === 'expired') return false;
    if (st === 'awaiting_upi' && b.holdExpiresAt && Date.parse(b.holdExpiresAt) <= now) return false;
    return true;
  });
  if (conflict) {
    return { ok: false, error: 'This slot (' + p.timeSlot + ' on ' + p.date + ') is already booked or on hold.' };
  }

  var id = p.id || ('SB-' + String(p.date || '').replace(/-/g, '') + '-' + Math.floor(100 + Math.random() * 900));
  var holdExpiresAt = p.holdExpiresAt || new Date(now + HOLD_MS).toISOString();
  var status = 'awaiting_upi';
  sheet.appendRow([
    id, p.slug || '', p.createdAt || new Date().toISOString(), p.date, p.timeSlot,
    p.packageId || '', p.packageName || '', Number(p.totalInr || 0), Number(p.advanceInr || 0),
    String(p.customerName).trim(), mobile, '', status, holdExpiresAt
  ]);

  if (OWNER_ALERT_EMAIL) {
    MailApp.sendEmail({
      to: OWNER_ALERT_EMAIL,
      subject: '[ShieldBook Slot Hold] ' + id + ' — ' + p.packageName,
      body: 'New 10-min slot hold for ' + (p.businessName || p.slug) + '\nSlot: ' + p.date + ' ' + p.timeSlot +
        '\nClient: ' + p.customerName + ' (' + mobile + ')\nAdvance Due: Rs ' + p.advanceInr
    });
  }
  return { ok: true, booking: { id: id, paymentStatus: status, holdExpiresAt: holdExpiresAt } };
}

function updateSheetStatus(sheetName, id, zeroBasedStatusCol, nextStatus) {
  var sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(sheetName);
  if (!sheet) return { ok: false, error: 'Sheet missing' };
  var data = sheet.getDataRange().getValues();
  for (var i = 1; i < data.length; i++) {
    if (String(data[i][0]) === String(id)) {
      sheet.getRange(i + 1, zeroBasedStatusCol + 1).setValue(nextStatus);
      return { ok: true };
    }
  }
  return { ok: false, error: 'Record ID not found: ' + id };
}

function updateBookingRow(p) {
  if (p.utrRef && !/^\d{12}$/.test(String(p.utrRef).trim())) {
    return { ok: false, error: 'UTR must be strictly 12 numeric digits.' };
  }
  var sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('Bookings');
  if (!sheet) return { ok: false, error: 'Bookings sheet missing' };
  expireStaleHolds(sheet);
  var data = sheet.getDataRange().getValues();
  for (var i = 1; i < data.length; i++) {
    if (String(data[i][0]) === String(p.id)) {
      var curStatus = String(data[i][12] || '');
      if (p.utrRef) {
        if (curStatus === 'expired' || curStatus === 'cancelled') {
          return { ok: false, error: 'This slot hold has expired or been cancelled.' };
        }
        sheet.getRange(i + 1, 12).setValue(String(p.utrRef).trim());
        sheet.getRange(i + 1, 13).setValue('utr_submitted');
      } else if (p.status) {
        sheet.getRange(i + 1, 13).setValue(p.status);
      }
      return { ok: true };
    }
  }
  return { ok: false, error: 'Booking ID not found: ' + p.id };
}

function sheetToObjects(sheet) {
  var values = sheet.getDataRange().getValues();
  if (values.length <= 1) return [];
  var headers = values[0];
  return values.slice(1).map(function (row) {
    var obj = {};
    for (var j = 0; j < headers.length; j++) obj[headers[j]] = row[j];
    return obj;
  });
}

function jsonResponse(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
