#!/usr/bin/env python3
"""Tiny local web server for the TEXMIN · Re-spect site (no internet needed).
Run:  python3 serve.py [port]      then open  http://localhost:8080
(localhost is a 'secure context', so Web Serial / Bluetooth work and the service worker installs.)"""
import http.server, socketserver, sys, os, webbrowser, threading

PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 8080
os.chdir(os.path.dirname(os.path.abspath(__file__)))

class H(http.server.SimpleHTTPRequestHandler):
    extensions_map = {**http.server.SimpleHTTPRequestHandler.extensions_map,
                      '.webmanifest': 'application/manifest+json', '.js': 'text/javascript', '.webp': 'image/webp', '.ino': 'text/plain'}
    def end_headers(self):
        self.send_header('Cache-Control', 'no-cache')
        super().end_headers()
    def log_message(self, *a): pass

socketserver.TCPServer.allow_reuse_address = True
with socketserver.ThreadingTCPServer(('127.0.0.1', PORT), H) as srv:
    url = f'http://localhost:{PORT}'
    print(f'TEXMIN · Team Re-spect running at {url}   (Ctrl+C to stop)')
    threading.Timer(0.8, lambda: webbrowser.open(url)).start()
    try: srv.serve_forever()
    except KeyboardInterrupt: print('\nstopped')
