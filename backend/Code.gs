/**
 * ShieldBook Suite — Google Apps Script + Google Sheets Real Backend
 * Deploy: Extensions -> Apps Script -> Paste -> Deploy -> Web app (Execute as: Me, Who has access: Anyone)
 */
var OWNER_ALERT_EMAIL = Session.getActiveUser().getEmail(); // Defaults to Sheet owner's Gmail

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

function readDashboard(slug) {
  var revSheet = ensureSheet('Reviews_Escalations', [
    'id', 'slug', 'createdAt', 'rating', 'tags', 'customerName', 'customerPhone', 'message', 'routedTo', 'status'
  ]);
  var bookSheet = ensureSheet('Bookings', [
    'id', 'slug', 'createdAt', 'date', 'timeSlot', 'packageId', 'packageName', 'totalInr', 'advanceInr', 'customerName', 'customerPhone', 'utrRef', 'paymentStatus'
  ]);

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

function handleSubmitReview(p) {
  var sheet = ensureSheet('Reviews_Escalations', [
    'id', 'slug', 'createdAt', 'rating', 'tags', 'customerName', 'customerPhone', 'message', 'routedTo', 'status'
  ]);
  var id = p.id || ('REV-' + Math.floor(1000 + Math.random() * 9000));
  var rating = Number(p.rating || 5);
  var routedTo = rating >= 4 ? 'google_maps' : 'private_shield';
  var status = rating >= 4 ? 'redirected' : 'open';
  var tags = Array.isArray(p.tags) ? p.tags.join('; ') : (p.tags || '');

  sheet.appendRow([
    id, p.slug || '', p.createdAt || new Date().toISOString(), rating,
    tags, p.customerName || 'Guest', p.customerPhone || '', p.message || '', routedTo, status
  ]);

  if (rating < 4 && OWNER_ALERT_EMAIL) {
    MailApp.sendEmail({
      to: OWNER_ALERT_EMAIL,
      subject: '[ShieldBook Alert] ' + rating + '★ Private Feedback Caught (' + id + ')',
      body: 'Business: ' + (p.businessName || p.slug) + '\nRating: ' + rating + ' stars\nCustomer: ' +
        p.customerName + ' (' + p.customerPhone + ')\nIssue:\n' + p.message
    });
  }
  return { ok: true, review: { id: id, routedTo: routedTo, status: status } };
}

function handleCreateBooking(p) {
  var sheet = ensureSheet('Bookings', [
    'id', 'slug', 'createdAt', 'date', 'timeSlot', 'packageId', 'packageName', 'totalInr', 'advanceInr', 'customerName', 'customerPhone', 'utrRef', 'paymentStatus'
  ]);
  var existing = sheetToObjects(sheet);
  var conflict = existing.some(function (b) {
    return (b.slug === (p.slug || '')) &&
      String(b.date) === String(p.date) &&
      String(b.timeSlot) === String(p.timeSlot) &&
      String(b.paymentStatus) !== 'cancelled';
  });
  if (conflict) {
    return { ok: false, error: 'This slot (' + p.timeSlot + ' on ' + p.date + ') is already booked.' };
  }

  var id = p.id || ('SB-' + String(p.date || '').replace(/-/g, '') + '-' + Math.floor(100 + Math.random() * 900));
  var status = p.utrRef ? 'utr_submitted' : 'awaiting_upi';
  sheet.appendRow([
    id, p.slug || '', p.createdAt || new Date().toISOString(), p.date, p.timeSlot,
    p.packageId || '', p.packageName || '', Number(p.totalInr || 0), Number(p.advanceInr || 0),
    p.customerName || '', p.customerPhone || '', p.utrRef || '', status
  ]);

  if (OWNER_ALERT_EMAIL) {
    MailApp.sendEmail({
      to: OWNER_ALERT_EMAIL,
      subject: '[ShieldBook Booking] ' + id + ' — ' + p.packageName,
      body: 'New slot locked for ' + (p.businessName || p.slug) + '\nSlot: ' + p.date + ' ' + p.timeSlot +
        '\nClient: ' + p.customerName + ' (' + p.customerPhone + ')\nAdvance Due: Rs ' + p.advanceInr
    });
  }
  return { ok: true, booking: { id: id, paymentStatus: status } };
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
  var sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('Bookings');
  if (!sheet) return { ok: false, error: 'Bookings sheet missing' };
  var data = sheet.getDataRange().getValues();
  for (var i = 1; i < data.length; i++) {
    if (String(data[i][0]) === String(p.id)) {
      if (p.utrRef) sheet.getRange(i + 1, 12).setValue(p.utrRef);
      if (p.status) sheet.getRange(i + 1, 13).setValue(p.status);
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
