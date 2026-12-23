"""Serves the workshop on this computer only, and saves the pictures that the page draws."""
import http.server
import os
import re

os.chdir(os.path.join(os.path.dirname(os.path.abspath(__file__)), ".work"))


class Workshop(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def do_POST(self):
        m = re.fullmatch(r"/save/((?:frames|png|seq)/[a-z0-9-]+\.(?:jpg|png))", self.path)
        size = int(self.headers.get("Content-Length", 0))
        if not m or size > 30_000_000:
            return self.send_error(400)
        with open(m[1], "wb") as f:
            f.write(self.rfile.read(size))
        self.send_response(204)
        self.end_headers()

    def log_message(self, *args):
        pass


print("http://127.0.0.1:8099/page.html?do=stills")
http.server.ThreadingHTTPServer(("127.0.0.1", 8099), Workshop).serve_forever()
