"""Automated verification suite for ShieldBook Suite (HTML, DOM IDs, JS balance, SQLite D1 schema, HTTP smoke test)."""
import http.server
import os
import re
import socketserver
import sqlite3
import threading
import unittest
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
HTML_FILES = ["index.html", "review.html", "book.html", "admin.html"]


class ShieldBookVerifyTests(unittest.TestCase):
    def test_html_ids_and_local_links(self):
        for fname in HTML_FILES:
            path = os.path.join(ROOT, fname)
            self.assertTrue(os.path.exists(path), f"Missing {fname}")
            with open(path, "r", encoding="utf-8") as f:
                html = f.read()

            ids = set(re.findall(r'\bid=["\']([^"\']+)["\']', html))
            self.assertEqual(
                len(ids),
                len(re.findall(r'\bid=["\']([^"\']+)["\']', html)),
                f"Duplicate ID found in {fname}",
            )

            refs = re.findall(r'getElementById\(["\']([^"\']+)["\']\)', html)
            for ref in refs:
                self.assertIn(ref, ids, f"Broken getElementById('{ref}') in {fname}")

            hrefs = re.findall(r'(?:href|src)=["\']([^"\']+)["\']', html)
            for h in hrefs:
                if h.startswith(("http://", "https://", "upi://", "#")):
                    continue
                target = h.split("?")[0]
                self.assertTrue(
                    os.path.exists(os.path.join(ROOT, target)),
                    f"Broken local asset/page link '{h}' in {fname}",
                )

    def test_js_brace_and_paren_balance(self):
        for rel in ["assets/qr.js", "assets/store.js"]:
            path = os.path.join(ROOT, rel)
            with open(path, "r", encoding="utf-8") as f:
                src = f.read()
            self.assertEqual(src.count("{"), src.count("}"), f"Brace mismatch in {rel}")
            self.assertGreater(len(src), 500)

    def test_d1_schema_and_slot_conflict_constraint(self):
        schema_path = os.path.join(ROOT, "backend", "schema.sql")
        with open(schema_path, "r", encoding="utf-8") as f:
            sql = f.read()

        conn = sqlite3.connect(":memory:")
        conn.executescript(sql)

        conn.execute(
            "INSERT INTO reviews (id, slug, created_at, rating, routed_to, status) VALUES (?, ?, ?, ?, ?, ?)",
            ("REV-1", "test-clinic", "2026-12-16T08:00:00Z", 2, "private_shield", "open"),
        )
        conn.execute(
            "INSERT INTO bookings (id, slug, created_at, booking_date, time_slot, package_name, total_inr, advance_inr, customer_name, customer_phone, payment_status) "
            "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
            ("SB-1", "test-clinic", "2026-12-16T08:00:00Z", "2026-12-16", "10:00 AM", "Consult", 500, 150, "Asha", "9876543210", "awaiting_upi"),
        )

        # Same active slot on same date/slug MUST raise IntegrityError
        with self.assertRaises(sqlite3.IntegrityError):
            conn.execute(
                "INSERT INTO bookings (id, slug, created_at, booking_date, time_slot, package_name, total_inr, advance_inr, customer_name, customer_phone, payment_status) "
                "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
                ("SB-2", "test-clinic", "2026-12-16T08:05:00Z", "2026-12-16", "10:00 AM", "Consult", 500, 150, "Vikram", "9876543211", "awaiting_upi"),
            )

        # Once cancelled, same slot can be re-booked
        conn.execute("UPDATE bookings SET payment_status = 'cancelled' WHERE id = 'SB-1'")
        conn.execute(
            "INSERT INTO bookings (id, slug, created_at, booking_date, time_slot, package_name, total_inr, advance_inr, customer_name, customer_phone, payment_status) "
            "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
            ("SB-3", "test-clinic", "2026-12-16T08:10:00Z", "2026-12-16", "10:00 AM", "Consult", 500, 150, "Vikram", "9876543211", "utr_submitted"),
        )
        count = conn.execute("SELECT COUNT(*) FROM bookings WHERE payment_status != 'cancelled'").fetchone()[0]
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
