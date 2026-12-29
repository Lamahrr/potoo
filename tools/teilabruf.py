"""A web server that answers Range requests, which seeking in a video needs: teilabruf.py PORT FOLDER"""
import http.server, os, re, sys

class H(http.server.SimpleHTTPRequestHandler):
    def log_message(self,*a):pass
    def do_GET(self):
        m=re.match(r'bytes=(\d+)-(\d*)',self.headers.get('Range',''));p=self.translate_path(self.path)
        if not m or not os.path.isfile(p): return super().do_GET()
        n=os.path.getsize(p);a=int(m[1]);b=min(int(m[2] or n-1),n-1)
        self.send_response(206);self.send_header('Content-Type',self.guess_type(p));self.send_header('Accept-Ranges','bytes');self.send_header('Content-Range',f'bytes {a}-{b}/{n}');self.send_header('Content-Length',str(b-a+1));self.end_headers()
        with open(p,'rb') as f:
            f.seek(a)
            try:self.wfile.write(f.read(b-a+1))
            except OSError:pass
    def end_headers(self):
        self.send_header('Cache-Control','no-store');super().end_headers()
http.server.ThreadingHTTPServer(('127.0.0.1',int(sys.argv[1])),lambda *a:H(*a,directory=sys.argv[2])).serve_forever()
