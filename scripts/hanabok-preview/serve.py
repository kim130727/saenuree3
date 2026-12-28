"""Serve only the four compiled, local demo directories."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread

root = Path(__file__).resolve().parents[2] / "backups" / "hb-preview"
directories = ("host/frontend/dist", "office/dist-demo", "erp/dist-demo", "members/dist-demo")
servers = []
for port, directory in enumerate(directories, 4176):
    path = root / directory
    if not (path / "index.html").is_file():
        raise SystemExit(f"Missing build in {path}")
    handler = partial(SimpleHTTPRequestHandler, directory=str(path))
    servers.append(ThreadingHTTPServer(("127.0.0.1", port), handler))
for server in servers[1:]:
    Thread(target=server.serve_forever, daemon=True).start()
print("http://127.0.0.1:4176", flush=True)
servers[0].serve_forever()
