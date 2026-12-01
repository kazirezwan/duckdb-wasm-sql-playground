"""End-to-end check: serve the built site, open it in a real Chromium, run every example query.

usage: python tests/e2e_playground.py _site   (CHROME_CHANNEL=chrome to use an installed Chrome)
Exits non-zero if DuckDB-WASM fails to start or any example query returns an error.
"""
import functools
import http.server
import os
import socketserver
import sys
import threading

from playwright.sync_api import sync_playwright


class Handler(http.server.SimpleHTTPRequestHandler):
    extensions_map = {**http.server.SimpleHTTPRequestHandler.extensions_map, ".wasm": "application/wasm", ".js": "text/javascript"}

    def log_message(self, *args):
        pass


def main(site: str) -> int:
    srv = socketserver.TCPServer(("127.0.0.1", 0), functools.partial(Handler, directory=site))
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    failures = 0
    with sync_playwright() as p:
        kwargs = {"channel": os.environ["CHROME_CHANNEL"]} if os.environ.get("CHROME_CHANNEL") else {}
        browser = p.chromium.launch(headless=True, **kwargs)
        page = browser.new_page()
        page.goto(f"http://127.0.0.1:{srv.server_address[1]}/")
        page.wait_for_function("document.getElementById('status').innerText.includes('ready') && document.body.dataset.runs", timeout=120_000)
        status = page.inner_text("#status")
        print("STATUS:", status)
        if os.environ.get("E2E_EXPECT_PARQUET") and "format: Parquet" not in status:
            print("FAIL  expected the Parquet path (DuckDB extension download) to work")
            failures += 1
        options = page.eval_on_selector_all("#examples option", "os => os.map(o => [o.value, o.textContent]).filter(o => o[0] !== '')")
        for value, title in options:
            before = page.evaluate("Number(document.body.dataset.runs || 0)")
            page.select_option("#examples", value)
            page.wait_for_function(f"Number(document.body.dataset.runs || 0) > {before}", timeout=60_000)
            err = page.query_selector("#results .err")
            if err:
                failures += 1
                print(f"FAIL  {title}: {err.inner_text()}")
            else:
                print(f"ok    {title}: {page.inner_text('#timing')}")
        browser.close()
    srv.shutdown()
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1] if len(sys.argv) > 1 else "_site"))
