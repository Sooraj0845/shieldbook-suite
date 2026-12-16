"""Automated verification suite for ShieldBook Suite."""
import http.server
import os
import re
import socketserver
import sqlite3
import threading
import unittest
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
HTML_FILES = [
    "index.html",
    "review.html",
    "book.html",
    "admin.html",
    "privacy.html",
    "terms.html",
    "refund.html",
]


class ShieldBookVerifyTests(unittest.TestCase):
    def test_html_ids_and_local_links(self):
        for fname in HTML_FILES:
            path = os.path.join(ROOT, fname)
            self.assertTrue(os.path.exists(path), f"Missing {fname}")
            with open(path, "r", encoding="utf-8") as f:
                html = f.read()

            raw_ids = re.findall(r'\bid=["\']([^"\']+)["\']', html)
            self.assertEqual(len(set(raw_ids)), len(raw_ids), f"Duplicate ID found in {fname}")
            ids = set(raw_ids)

            refs = re.findall(r'getElementById\(["\']([^"\']+)["\']\)', html)
            for ref in refs:
                self.assertIn(ref, ids, f"Broken getElementById('{ref}') in {fname}")

            hrefs = re.findall(r'(?:href|src)=["\']([^"\']+)["\']', html)
            for h in hrefs:
                if h.startswith(("http://", "https://", "upi://", "javascript:", "#")):
                    continue
                target = h.split("?")[0]
                self.assertTrue(
                    os.path.exists(os.path.join(ROOT, target)),
                    f"Broken local asset/page link '{h}' in {fname}",
                )

    def test_public_pages_have_legal_links_and_no_dev_jargon(self):
        for fname in ["index.html", "review.html", "book.html"]:
            with open(os.path.join(ROOT, fname), "r", encoding="utf-8") as f:
                html = f.read()
            self.assertIn("privacy.html", html)
            self.assertIn("terms.html", html)
            self.assertIn("refund.html", html)
            self.assertNotIn("Code.gs", html)
            self.assertNotIn("Cloudflare Worker", html)
            self.assertNotIn("SANDBOX DEMO", html)

    def test_book_page_has_strict_validations_and_no_hardcoded_values(self):
        with open(os.path.join(ROOT, "book.html"), "r", encoding="utf-8") as f:
            html = f.read()
        self.assertIn('pattern="[6-9][0-9]{9}"', html)
        self.assertIn('pattern="[0-9]{12}"', html)
        self.assertIn("UTR SUBMITTED (PENDING VERIFICATION)", html)
        self.assertNotIn('value="Raj Kumar"', html)
        self.assertNotIn('value="6207871425"', html)

    def test_js_brace_and_validation_helpers(self):
        for rel in ["assets/qr.js", "assets/store.js"]:
            path = os.path.join(ROOT, rel)
            with open(path, "r", encoding="utf-8") as f:
                src = f.read()
            self.assertEqual(src.count("{"), src.count("}"), f"Brace mismatch in {rel}")
            self.assertGreater(len(src), 500)

        with open(os.path.join(ROOT, "assets", "store.js"), "r", encoding="utf-8") as f:
            store_src = f.read()
        self.assertIn("HOLD_DURATION_MS = 10 * 60 * 1000", store_src)
        self.assertIn("isSlotElapsedToday", store_src)
        self.assertIn("validateIndianMobile", store_src)
        self.assertIn("validateUtr", store_src)
        self.assertIn("/^[6-9]\\d{9}$/", store_src)
        self.assertIn("/^\\d{12}$/", store_src)

    def test_d1_schema_and_hold_expiry_slot_conflict(self):
        schema_path = os.path.join(ROOT, "backend", "schema.sql")
        with open(schema_path, "r", encoding="utf-8") as f:
            sql = f.read()

        conn = sqlite3.connect(":memory:")
        conn.executescript(sql)

        # Insert active 10-min hold
        conn.execute(
            "INSERT INTO bookings (id, slug, created_at, booking_date, time_slot, package_name, total_inr, advance_inr, customer_name, customer_phone, payment_status, hold_expires_at) "
            "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
            ("SB-1", "test-clinic", "2026-12-16T08:00:00Z", "2026-12-16", "10:00 AM", "Consult", 500, 150, "Asha", "9876543210", "awaiting_upi", "2026-12-16T08:10:00Z"),
        )

        # Second concurrent buyer cannot steal an active held slot
        with self.assertRaises(sqlite3.IntegrityError):
            conn.execute(
                "INSERT INTO bookings (id, slug, created_at, booking_date, time_slot, package_name, total_inr, advance_inr, customer_name, customer_phone, payment_status, hold_expires_at) "
                "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
                ("SB-2", "test-clinic", "2026-12-16T08:05:00Z", "2026-12-16", "10:00 AM", "Consult", 500, 150, "Vikram", "9876543211", "awaiting_upi", "2026-12-16T08:15:00Z"),
            )

        # Once hold expires, slot frees up cleanly for the next user
        conn.execute("UPDATE bookings SET payment_status = 'expired' WHERE id = 'SB-1'")
        conn.execute(
            "INSERT INTO bookings (id, slug, created_at, booking_date, time_slot, package_name, total_inr, advance_inr, customer_name, customer_phone, payment_status, hold_expires_at) "
            "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
            ("SB-3", "test-clinic", "2026-12-16T08:11:00Z", "2026-12-16", "10:00 AM", "Consult", 500, 150, "Vikram", "9876543211", "utr_submitted", ""),
        )
        count = conn.execute("SELECT COUNT(*) FROM bookings WHERE payment_status NOT IN ('cancelled', 'expired')").fetchone()[0]
        self.assertEqual(count, 1)
        conn.close()

    def test_local_http_smoke(self):
        class QuietHandler(http.server.SimpleHTTPRequestHandler):
            def __init__(self, *args, **kwargs):
                super().__init__(*args, directory=ROOT, **kwargs)
            def log_message(self, format, *args):
                pass

        opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
        with socketserver.TCPServer(("127.0.0.1", 0), QuietHandler) as httpd:
            port = httpd.server_address[1]
            thread = threading.Thread(target=httpd.serve_forever, daemon=True)
            thread.start()
            try:
                for route in HTML_FILES + ["assets/styles.css", "assets/store.js", "assets/qr.js"]:
                    with opener.open(f"http://127.0.0.1:{port}/{route}") as resp:
                        self.assertEqual(resp.status, 200)
                        body = resp.read().decode("utf-8")
                        self.assertGreater(len(body), 200)
            finally:
                httpd.shutdown()


if __name__ == "__main__":
    unittest.main(verbosity=2)
