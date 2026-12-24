#!/usr/bin/env python3
# Copyright (c) 2026 The Sequentia developers
# Distributed under the MIT software license, see the accompanying
# file COPYING or http://www.opensource.org/licenses/mit-license.php.
"""Read-only JSON feed for the Sequentia staking pool board.

The board is a static page; this is the one thing it needs that a static page
cannot do, which is talk to a node. It exposes exactly two RPCs, `listpools`
and `getblockchaininfo`, over plain HTTP as `GET /pools.json`, and nothing
else: no wallet, no method the caller chooses, no parameter that reaches the
node unchecked. A public page must not be a proxy to an RPC socket, so this is
a fixed pair of queries rather than a forwarder.

`listpools` walks the whole stake registry and a window of the block index,
which is cheap but not free, and a public board is polled by every viewer at
once. The response is therefore cached for SEQ_POOLS_TTL seconds and refreshed
at most once at a time. The cache lock covers only the stored bytes: it is
never held across the node call. A viewer who already has a fresh answer, or a
recent one while that single refresh is running, is served at once, so a slow
node cannot be turned into a queue of blocked viewers. A viewer with nothing
cached waits for the refresh already in flight and receives that attempt's
result, the body or the error, instead of starting another call. How old the
cached answer is is measured on a monotonic clock, so a step in the wall clock
does not expire it and does not keep it forever.

`getblockchaininfo` rides along on the same refresh. The page needs the chain
name (SEQ on mainnet, tSEQ otherwise) and whether this node is actually at the
live tip. A follower that is still downloading, behind the headers it has
seen, whose pool list does not match that tip, or sitting on an old tip would
otherwise keep serving a fee-change notice that is already out of date,
stamped as if it had just been read. A tip timestamp more than two hours ahead
of the clock is treated the same way.

Configuration, all optional:
  SEQ_RPC_URL       node RPC endpoint (default http://127.0.0.1:18776)
  SEQ_RPC_COOKIE    path to the node's .cookie file (preferred over user/pass)
  SEQ_RPC_USER      RPC username, when not using a cookie
  SEQ_RPC_PASSWORD  RPC password, when not using a cookie
  SEQ_POOLS_WINDOW  blocks to measure production reliability over (default 500)
  SEQ_POOLS_TTL     seconds to cache the answer for (default 15)
  SEQ_POOLS_PORT    listen port (default 8091)
  SEQ_POOLS_BIND    listen address (default 127.0.0.1; keep it loopback behind
                    a front-end server)
  SEQ_POOLS_PAGE    directory holding index.html (default: next to this file)
  SEQ_POOLS_WORKERS maximum concurrent request workers (default 32)

Run it and leave it open:  python3 pool-board-server.py
"""

import http.server
import json
import os
import socketserver
import threading
import time
import urllib.error
import urllib.request
from base64 import b64encode
from pathlib import Path

RPC_URL = os.environ.get("SEQ_RPC_URL", "http://127.0.0.1:18776")
RPC_COOKIE = os.environ.get("SEQ_RPC_COOKIE", "")
RPC_USER = os.environ.get("SEQ_RPC_USER", "")
RPC_PASSWORD = os.environ.get("SEQ_RPC_PASSWORD", "")
WINDOW = int(os.environ.get("SEQ_POOLS_WINDOW", "500"))
TTL = float(os.environ.get("SEQ_POOLS_TTL", "15"))
PORT = int(os.environ.get("SEQ_POOLS_PORT", "8091"))
BIND = os.environ.get("SEQ_POOLS_BIND", "127.0.0.1")
PAGE_DIR = Path(os.environ.get("SEQ_POOLS_PAGE", Path(__file__).resolve().parent))
WORKERS = max(1, int(os.environ.get("SEQ_POOLS_WORKERS", "32")))

#: How long a stale answer may still be served when the node is unreachable. A
#: board frozen for a few minutes, stamped with when it was read, is far more
#: useful than an error page: the reader can still see which pools announced a
#: change, which is the time-critical part. The page flags a reading this old.
STALE_OK = 300.0

#: Headers may lead the validated tip by this many blocks before the feed calls
#: the node behind. A block or two in flight is normal; more is a stall.
HEADER_LAG_MAX = 2

#: A tip older than this many of the chain's own block intervals is not the
#: live chain, even when the node believes it is caught up to its headers.
TIP_LAG_BLOCKS = 10

#: A block timestamp further ahead than this is not a live tip. Bitcoin rejects
#: a block more than two hours ahead of the clock; the same bound keeps a
#: skewed clock from looking caught up.
MAX_FUTURE_SKEW = 7200

#: How long a reader with an empty cache waits for the one refresh already
#: running. The node call gives up after 20 seconds. Waiting a little longer
#: lets every reader hear that result instead of placing another call.
FLIGHT_WAIT = 25.0

#: An idle connection, or a client that never finishes its headers, holds one
#: worker and one file descriptor. Ten seconds is long enough for a real
#: request and short enough that it cannot sit there.
HANDLER_TIMEOUT = 10

#: The page is one inline document. Nothing else may frame it. Same-origin
#: vendor modules load on demand for mobile wallet pairing; connect-src allows
#: the local sequentia-connect loopback daemon and Nostr Connect pairing relays.
HTML_CSP = (
    "default-src 'none'; base-uri 'none'; form-action 'none'; "
    "script-src 'self' 'unsafe-inline'; style-src 'unsafe-inline'; "
    "img-src 'self'; connect-src 'self' http://127.0.0.1:* http://localhost:* "
    "wss://relay.primal.net wss://relay.damus.io; frame-ancestors 'none'"
)


def _auth_header():
    """Basic-auth value for the node, from the cookie file or user/password.

    The cookie is read on every miss rather than cached: the node rewrites it on
    every restart, and a feed that keeps serving errors until someone restarts
    it too is a worse failure than one extra file read per cache miss."""
    if RPC_COOKIE:
        secret = Path(RPC_COOKIE).read_text().strip()
    elif RPC_USER:
        secret = f"{RPC_USER}:{RPC_PASSWORD}"
    else:
        return None
    return "Basic " + b64encode(secret.encode()).decode()


def rpc(method, params):
    body = json.dumps({"jsonrpc": "1.0", "id": "pool-board",
                       "method": method, "params": params}).encode()
    req = urllib.request.Request(RPC_URL, data=body,
                                 headers={"Content-Type": "application/json"})
    auth = _auth_header()
    if auth:
        req.add_header("Authorization", auth)
    try:
        with urllib.request.urlopen(req, timeout=20) as resp:
            payload = json.load(resp)
    except urllib.error.HTTPError as e:
        # The node reports an RPC-level refusal with a non-2xx status AND a JSON
        # body; the body is the useful half, so prefer it over "HTTP 500".
        try:
            payload = json.load(e)
        except Exception:
            raise RuntimeError(f"node returned HTTP {e.code}") from None
    if payload.get("error"):
        raise RuntimeError(payload["error"].get("message", str(payload["error"])))
    return payload["result"]


def _as_int(value):
    """A JSON number that is not a boolean. True is an int in Python, and it
    is not a block height."""
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        return None
    return int(value)


def _chain_status(info, now, block_seconds, height=None):
    """Sync fields from a getblockchaininfo result and the listpools height.

    `time` is the tip block's own timestamp. `mediantime` lags the tip by
    design, so it is only a fallback when the node did not report `time`.
    A result that cannot say where the node is is not synced: the page must
    not treat a silent feed as a live one.

    `height` is the block the pool list was built at. It comes from a second
    RPC, so it can lag `blocks` and `headers` or run ahead of them. A pool
    list that does not match the tip is not a live reading."""
    blocks = _as_int(info.get("blocks"))
    headers = _as_int(info.get("headers"))
    snapshot = _as_int(height)
    tip = _as_int(info.get("time"))
    if tip is None:
        tip = _as_int(info.get("mediantime"))
    ibd = info.get("initialblockdownload")
    ibd_flag = ibd if isinstance(ibd, bool) else None
    chain = info.get("chain") if isinstance(info.get("chain"), str) else ""
    if isinstance(block_seconds, (int, float)) and not isinstance(block_seconds, bool) and block_seconds > 0:
        cadence = block_seconds
    else:
        cadence = 60
    lagging = blocks is not None and headers is not None and (headers - blocks) > HEADER_LAG_MAX
    # listpools and getblockchaininfo are separate calls. A pool list that has
    # fallen behind the tip, or moved ahead of it, is a stale snapshot even
    # when blocks and headers already agree.
    if snapshot is not None and blocks is not None and (blocks - snapshot) > HEADER_LAG_MAX:
        lagging = True
    if snapshot is not None and headers is not None and (headers - snapshot) > HEADER_LAG_MAX:
        lagging = True
    if snapshot is not None and blocks is not None and snapshot > blocks + HEADER_LAG_MAX:
        lagging = True
    tip_stale = False
    if tip is not None and ((now - tip) > TIP_LAG_BLOCKS * cadence or (tip - now) > MAX_FUTURE_SKEW):
        tip_stale = True
    known = (blocks is not None and headers is not None and tip is not None
             and ibd_flag is not None and chain != "")
    synced = bool(known and not ibd_flag and not lagging and not tip_stale)
    return {
        "blocks": blocks,
        "headers": headers,
        "initialblockdownload": ibd_flag,
        "tip_time": tip,
        "chain": chain,
        "synced": synced,
        "stale": not synced,
    }


class _Flight:
    """One refresh. Cold-cache readers wait on it and take its result."""

    def __init__(self):
        self.done = threading.Event()
        self.body = None
        self.error = None


_lock = threading.Lock()
_refresh_lock = threading.Lock()
_inflight = None
# `at` is time.monotonic(). generated_at in the JSON stays wall-clock time.
_cache = {"at": 0.0, "body": None}


def _cache_get():
    with _lock:
        return _cache["body"], _cache["at"]


def _cache_put(mono, body):
    with _lock:
        _cache["at"], _cache["body"] = mono, body


def _fresh_locked(max_age):
    """Cached body if it is younger than max_age. Caller holds _lock."""
    body = _cache["body"]
    if body is not None and time.monotonic() - _cache["at"] < max_age:
        return body
    return None


def _cached(max_age):
    with _lock:
        return _fresh_locked(max_age)


def _load_from_node():
    """One listpools and one getblockchaininfo. Caller holds the refresh lock,
    not the cache lock, and no other refresh is in flight."""
    data = rpc("listpools", [None, WINDOW, False, True])
    info = rpc("getblockchaininfo", [])
    if not isinstance(data, dict) or not isinstance(info, dict):
        raise RuntimeError("node returned no object")
    # Copy before adding our fields so a caller-supplied dict is not mutated.
    data = dict(data)
    now = time.time()
    data.update(_chain_status(info, now, data.get("block_seconds"), data.get("height")))
    data["generated_at"] = int(now)
    body = json.dumps(data).encode()
    _cache_put(time.monotonic(), body)
    return body


def _refresh():
    try:
        return _load_from_node()
    except Exception:
        cached = _cached(STALE_OK)
        if cached is not None:
            return cached
        raise


def _wait_flight(flight):
    """Wait for the refresh already running and return its body or its error.

    The wait is bounded. Timing out raises, and does not start another call."""
    if not flight.done.wait(FLIGHT_WAIT):
        raise RuntimeError("pool data unavailable")
    if flight.error is not None:
        raise flight.error
    if flight.body is not None:
        return flight.body
    raise RuntimeError("pool data unavailable")


def pools_json():
    """The board's payload, cached.

    At most one refresh runs. A reader who already has a fresh answer, or a
    recent one while that refresh is running, is served at once. A reader with
    nothing cached waits for that same attempt and receives its body or its
    error. The wait is bounded. The cache lock is not held across the node
    call."""
    global _inflight
    fresh = _cached(TTL)
    if fresh is not None:
        return fresh

    with _lock:
        fresh = _fresh_locked(TTL)
        if fresh is not None:
            return fresh
        flight = _inflight
        if flight is not None:
            stale = _fresh_locked(STALE_OK)
            if stale is not None:
                return stale
            leader = False
        else:
            flight = _Flight()
            _inflight = flight
            leader = True

    if not leader:
        return _wait_flight(flight)

    try:
        _refresh_lock.acquire()
        try:
            fresh = _cached(TTL)
            if fresh is not None:
                flight.body = fresh
                return fresh
            try:
                flight.body = _refresh()
                return flight.body
            except Exception as e:
                flight.error = e
                raise
        finally:
            _refresh_lock.release()
    finally:
        # Signal before clearing, so a reader who finds this flight waits on
        # an attempt that already has a result, rather than starting another.
        flight.done.set()
        with _lock:
            if _inflight is flight:
                _inflight = None


class Handler(http.server.BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    server_version = "sequentia-pool-board"
    sys_version = ""
    timeout = HANDLER_TIMEOUT

    def _send(self, code, body, ctype, cache=True):
        html = ctype.startswith("text/html")
        self.close_connection = True
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        # Read-only public data. The board may be served from the site root
        # while this runs on another port or host.
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Cache-Control",
                         f"public, max-age={int(TTL)}" if cache else "no-store")
        # One request per connection, so an idle client cannot keep a worker.
        self.send_header("Connection", "close")
        if html:
            self.send_header("Content-Security-Policy", HTML_CSP)
            self.send_header("X-Frame-Options", "DENY")
            self.send_header("X-Content-Type-Options", "nosniff")
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(body)

    def do_GET(self):
        path = self.path.split("?", 1)[0].rstrip("/") or "/"
        if path in ("/pools.json", "/pools/pools.json"):
            try:
                self._send(200, pools_json(), "application/json")
            except Exception as e:
                # Never hand a public caller the node's URL, its credentials or a
                # stack trace; the operator gets the detail from this process's log.
                self._send(503, json.dumps({"error": "pool data unavailable"}).encode(),
                           "application/json", cache=False)
                self.log_error("listpools failed: %s", e)
            return
        if path in ("/", "/index.html", "/pools", "/pools/index.html"):
            index = PAGE_DIR / "index.html"
            if index.is_file():
                self._send(200, index.read_bytes(), "text/html; charset=utf-8")
            else:
                self._send(404, b"board page not found; set SEQ_POOLS_PAGE",
                           "text/plain", cache=False)
            return
        if path == "/healthz":
            self._send(200, b"ok", "text/plain", cache=False)
            return
        self._send(404, b"not found", "text/plain", cache=False)

    # HEAD is what uptime checks use, and BaseHTTPRequestHandler answers 501
    # without this. _send omits the body for it.
    do_HEAD = do_GET

    def log_message(self, fmt, *args):
        pass  # a public board's access log belongs to the front-end server


class Server(socketserver.ThreadingTCPServer):
    allow_reuse_address = True
    # Workers are not daemons. server_close joins them, so a response that is
    # already being written is finished rather than dropped on the floor.
    daemon_threads = False
    # The accept queue is small on purpose. Past WORKERS the connection is
    # refused in process_request, rather than parked on a new thread.
    request_queue_size = 16

    def __init__(self, server_address, RequestHandlerClass, bind_and_activate=True):
        super().__init__(server_address, RequestHandlerClass, bind_and_activate)
        self._slots = threading.BoundedSemaphore(WORKERS)
        self._workers = set()
        self._workers_lock = threading.Lock()

    def process_request(self, request, client_address):
        if not self._slots.acquire(blocking=False):
            self._reject_busy(request)
            return
        t = threading.Thread(target=self._serve_one,
                             args=(request, client_address))
        t.daemon = self.daemon_threads
        try:
            with self._workers_lock:
                self._workers.add(t)
            try:
                t.start()
            except Exception:
                with self._workers_lock:
                    self._workers.discard(t)
                raise
        except Exception:
            self._slots.release()
            self.shutdown_request(request)
            raise

    def _serve_one(self, request, client_address):
        try:
            self.process_request_thread(request, client_address)
        finally:
            self._slots.release()
            with self._workers_lock:
                self._workers.discard(threading.current_thread())

    def _drain_workers(self):
        current = threading.current_thread()
        with self._workers_lock:
            workers = [t for t in self._workers if t is not current]
        for worker in workers:
            worker.join()

    def server_close(self):
        try:
            super().server_close()
        finally:
            self._drain_workers()

    def _reject_busy(self, request):
        body = b'{"error":"pool board busy"}'
        raw = (
            b"HTTP/1.1 503 Service Unavailable\r\n"
            b"Content-Type: application/json\r\n"
            b"Cache-Control: no-store\r\n"
            b"Connection: close\r\n"
            b"Content-Length: " + str(len(body)).encode() + b"\r\n"
            b"\r\n" + body
        )
        try:
            request.settimeout(2)
            request.sendall(raw)
        except Exception:
            pass
        finally:
            try:
                request.close()
            except Exception:
                pass


def main():
    print(f"pool board on http://{BIND}:{PORT}/  (feed at /pools.json, node {RPC_URL})")
    server = Server((BIND, PORT), Handler)
    try:
        server.serve_forever()
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
