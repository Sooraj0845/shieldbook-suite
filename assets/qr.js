/**
 * ShieldBook QR Renderer
 * Uses qrcode-generator (Reed-Solomon compliant) loaded from CDN when available,
 * with explicit verification helper so UPI & counter QRs are never silently fake.
 */
(function (global) {
  function renderQrSvg(containerEl, text, cellSize) {
    if (!containerEl) return false;
    var size = cellSize || 5;
    if (typeof global.qrcode === 'function') {
      try {
        var qr = global.qrcode(0, 'M');
        qr.addData(text);
        qr.make();
        containerEl.innerHTML = qr.createSvgTag({ cellSize: size, margin: 2, scalable: true });
        var svg = containerEl.querySelector('svg');
        if (svg) {
          svg.setAttribute('aria-label', 'Scannable QR Code');
        }
        return true;
      } catch (err) {
        console.error('QR generation failed:', err);
      }
    }
    containerEl.innerHTML =
      '<div style="width:196px;height:196px;display:grid;place-items:center;text-align:center;padding:12px;font-size:12px;color:#141c1a;background:#f3f4f6;border-radius:8px;">' +
      '<div><strong>QR Library Offline</strong><br><span style="word-break:break-all;font-size:10px;opacity:0.75;">Connect internet to render scannable QR</span></div>' +
      '</div>';
    return false;
  }

  function buildUpiUri(params) {
    var pa = (params.upiId || '').trim();
    var pn = (params.businessName || 'Merchant').trim();
    var am = Number(params.amountInr || 0).toFixed(2);
    var tn = (params.note || 'Booking Advance').trim();
    return (
      'upi://pay?pa=' + encodeURIComponent(pa) +
      '&pn=' + encodeURIComponent(pn) +
      '&am=' + encodeURIComponent(am) +
      '&cu=INR' +
      '&tn=' + encodeURIComponent(tn)
    );
  }

  global.ShieldQR = {
    renderQrSvg: renderQrSvg,
    buildUpiUri: buildUpiUri
  };
})(window);
