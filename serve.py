#!/usr/bin/env python3
"""Local server of GPX Cinematic:  python3 serve.py  then open http://localhost:5178/

Serves the page, and carries its requests to fish.audio's MCP server, which
speaks the narration with the credits of a fish.audio plan (tab "Text & voice")
and does not answer web pages directly. It also reads, never writes, the photo
folders listed in other-photos.txt (one path per line), for the tab "Photos &
videos". Nothing else goes through here, nothing is written, and the sign-in is neither kept nor logged.
Only this computer can reach it. No dependency: Python 3 is enough.
"""
import http.client
import http.server
import json
import os
import re
import socket
import ssl
import sys
import urllib.parse

PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 5178
ROOT = os.path.dirname(os.path.abspath(__file__))
MCP = os.environ.get('GPXCINE_MCP', 'https://api.fish.audio/mcp')    # another address for tests only
HOSTS = {f'localhost:{PORT}', f'127.0.0.1:{PORT}'}
PASS = ('Authorization', 'Content-Type', 'Accept', 'Mcp-Session-Id', 'MCP-Protocol-Version')
MAX_BODY = 2_000_000
MAX_AUDIO = 200_000_000
MEDIA = re.compile(r'\.(jpe?g|png|webp|heic|heif|mp4|mov|m4v|webm)$', re.I)
APP = re.compile(r'/(index\.html|favicon\.ico|(lib|src)/[\w-]+(\.[\w-]+)*\.(js|css))?')     # the only files of this folder that are served
audio_urls = set()                       # links fish.audio gave us: the only ones we fetch

TLS = ssl.create_default_context()
if not TLS.get_ca_certs() and os.path.exists('/etc/ssl/cert.pem'):
    TLS.load_verify_locations('/etc/ssl/cert.pem')       # python.org builds on a Mac


def connect(url):
    u = urllib.parse.urlsplit(url)
    if u.scheme == 'https':
        c = http.client.HTTPSConnection(u.hostname, u.port, timeout=120, context=TLS)
    else:
        c = http.client.HTTPConnection(u.hostname, u.port, timeout=120)
    return c, (u.path or '/') + (f'?{u.query}' if u.query else '')


def photo_roots():
    try:
        with open(os.path.join(ROOT, 'other-photos.txt'), encoding='utf-8') as f:
            lines = [s.strip() for s in f]
    except OSError:
        return []
    return [os.path.realpath(os.path.expanduser(s)) for s in lines if s and not s.startswith('#')]


def photo_list():
    out = []
    for i, root in enumerate(photo_roots()):
        files = []
        for d, dirs, names in os.walk(root):
            dirs[:] = sorted(x for x in dirs if not x.startswith('.'))
            for n in sorted(names):
                if MEDIA.search(n) and not n.startswith('.'):
                    st = os.stat(os.path.join(d, n))
                    files.append({'path': os.path.relpath(os.path.join(d, n), root), 'size': st.st_size, 'mtime': st.st_mtime_ns // 1_000_000})
        out.append({'id': i, 'name': os.path.basename(root), 'found': os.path.isdir(root), 'files': files})
    return out


class Handler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *a, **k):
        super().__init__(*a, directory=ROOT, **k)

    def end_headers(self):
        self.send_header('Cache-Control', 'no-cache')    # a plain reload shows the new version
        super().end_headers()

    def log_message(self, fmt, *args):
        if self.command == 'POST' or not str(args[1] if len(args) > 1 else '').startswith(('2', '3')):
            super().log_message(fmt, *args)

    def local(self):
        """Refuses other sites, and names pointed at this computer."""
        origin = self.headers.get('Origin')
        if self.headers.get('Host') in HOSTS and (origin is None or origin in {'http://' + h for h in HOSTS}):
            return True
        self.send_error(403)
        return False

    def do_GET(self):
        if not self.local():
            return
        if self.path == '/fish/ready':
            self.send_response(204)
            self.end_headers()
            return
        if self.path.startswith('/photos/'):
            self.photos()
            return
        if self.app_file():
            super().do_GET()

    def app_file(self):
        """Only the app itself: not .git, nor other-photos.txt, nor a list of the folder."""
        if APP.fullmatch(urllib.parse.urlsplit(self.path).path):
            return True
        self.send_error(404)
        return False

    def photos(self):
        """The folders of other-photos.txt, for this page only."""
        if self.headers.get('Sec-Fetch-Site') != 'same-origin':
            self.send_error(403)
            return
        u = urllib.parse.urlsplit(self.path)
        try:
            if u.path == '/photos/list':
                data = json.dumps(photo_list()).encode()
                self.send_response(200)
                self.send_header('Content-Type', 'application/json')
                self.send_header('Content-Length', str(len(data)))
                self.end_headers()
                self.wfile.write(data)
                return
            q = urllib.parse.parse_qs(u.query)
            root = photo_roots()[int(q['id'][0])]
            file = os.path.realpath(os.path.join(root, q['path'][0]))
            if u.path != '/photos/file' or not file.startswith(root + os.sep) or not MEDIA.search(file):
                raise ValueError
            f = open(file, 'rb')
        except (OSError, KeyError, IndexError, ValueError):
            self.send_error(404)
            return
        with f:
            size = os.fstat(f.fileno()).st_size
            first, last = 0, size - 1
            part = re.fullmatch(r'bytes=(\d*)-(\d*)', self.headers.get('Range') or '')      # one piece at a time: videos are read that way
            if part and any(part.groups()):
                a, b = part.groups()
                first, last = (int(a), min(int(b), size - 1) if b else size - 1) if a else (max(0, size - int(b)), size - 1)
                if first > last:
                    self.send_response(416)
                    self.send_header('Content-Range', f'bytes */{size}')
                    self.send_header('Content-Length', '0')
                    self.end_headers()
                    return
                self.send_response(206)
                self.send_header('Content-Range', f'bytes {first}-{last}/{size}')
            else:
                self.send_response(200)
            self.send_header('Accept-Ranges', 'bytes')
            self.send_header('Content-Type', self.guess_type(file))
            self.send_header('Content-Length', str(last - first + 1))
            self.end_headers()
            f.seek(first)
            left = last - first + 1
            try:
                while left > 0 and (data := f.read(min(left, 1 << 20))):
                    self.wfile.write(data)
                    left -= len(data)
            except (BrokenPipeError, ConnectionResetError):
                self.close_connection = True

    def do_HEAD(self):
        if self.local() and self.app_file():
            super().do_HEAD()

    def do_POST(self):
        if not self.local():
            return
        if self.headers.get('Origin') is None or self.path not in ('/fish/mcp', '/fish/audio'):
            self.send_error(404)
            return
        try:
            size = int(self.headers.get('Content-Length') or 0)
        except ValueError:
            size = -1
        if not 0 <= size <= MAX_BODY:
            self.send_error(413)
            return
        body = self.rfile.read(size)
        self.close_connection = True
        try:
            if self.path == '/fish/mcp':
                self.relay_mcp(body)
            else:
                self.relay_audio(body.decode('utf-8', 'replace'))
        except (BrokenPipeError, ConnectionResetError):
            pass                                         # the page stopped waiting
        except (OSError, http.client.HTTPException) as e:
            print('fish.audio:', e, file=sys.stderr)
            try:
                self.send_error(502, 'fish.audio cannot be reached')
            except OSError:
                pass

    def relay_mcp(self, body):
        headers = {k: self.headers[k] for k in PASS if self.headers.get(k)}
        headers['User-Agent'] = 'GPX-Cinematic/1.0'
        c, path = connect(MCP)
        try:
            c.request('POST', path, body, headers)
            r = c.getresponse()
            self.send_response(r.status)
            for k in ('Content-Type', 'Mcp-Session-Id'):
                if r.getheader(k):
                    self.send_header(k, r.getheader(k))
            self.end_headers()
            seen = b''
            while chunk := r.read1(65536):
                self.wfile.write(chunk)
                self.wfile.flush()
                seen += chunk
            text = seen.decode('utf-8', 'replace').replace('\\/', '/')
            text = re.sub(r'\\+u0026', '&', text)
            audio_urls.update(re.findall(r'https://[^\s"\'<>)\]\\]+', text))
        finally:
            c.close()

    def relay_audio(self, url):
        if url not in audio_urls:
            self.send_error(403)
            return
        for _ in range(4):
            c, path = connect(url)
            c.request('GET', path, headers={'User-Agent': 'GPX-Cinematic/1.0'})
            r = c.getresponse()
            to = r.getheader('Location')
            if r.status in (301, 302, 303, 307, 308) and to:
                c.close()
                url = urllib.parse.urljoin(url, to)
                if not url.startswith('https://'):
                    break
                continue
            data = r.read(MAX_AUDIO)
            c.close()
            self.send_response(r.status)
            self.send_header('Content-Type', r.getheader('Content-Type') or 'audio/mpeg')
            self.send_header('Content-Length', str(len(data)))
            self.end_headers()
            self.wfile.write(data)
            return
        self.send_error(502)


class Server(http.server.ThreadingHTTPServer):
    daemon_threads = True
    allow_reuse_address = True


if __name__ == '__main__':
    busy = f'Port {PORT} is already used, probably by the previous server: stop it (Ctrl+C in its window), then try again.'
    for host in ('127.0.0.1', '::1'):    # another server may listen on all addresses and answer instead of this one
        try:
            socket.create_connection((host, PORT), 0.5).close()
            sys.exit(busy)
        except OSError:
            pass
    try:
        server = Server(('127.0.0.1', PORT), Handler)
    except OSError:
        sys.exit(busy)
    print(f'GPX Cinematic: http://localhost:{PORT}/   (Ctrl+C to stop)')
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
