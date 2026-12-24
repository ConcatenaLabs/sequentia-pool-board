#!/usr/bin/env python3
# Copyright (c) 2026 The Sequentia developers
# Distributed under the MIT software license, see the accompanying
# file COPYING or http://www.opensource.org/licenses/mit-license.php.
"""Tests for the pool board feed. Plain stdlib, no pytest: python3 test_pool_board_server.py

What matters here is not that the server returns JSON, but the four things that
would hurt a public page if they broke:

  * the cache actually caches, including under a burst of concurrent viewers,
    because listpools walks the whole stake registry;
  * a node outage degrades to a stale-but-stamped board rather than an error;
  * no caller input reaches the node and no internal detail reaches the caller;
  * the feed carries every field index.html renders.
"""

import importlib.util
import io
import json
import re
import socket
import sys
import threading
import time
import unittest
import urllib.request
from contextlib import redirect_stdout
from pathlib import Path

HERE = Path(__file__).resolve().parent


def load_server(**env):
    """Import pool-board-server.py fresh, with the given environment."""
    import os
    old = {k: os.environ.get(k) for k in env}
    os.environ.update({k: str(v) for k, v in env.items()})
    try:
        spec = importlib.util.spec_from_file_location(
            "pool_board_server_%d" % time.monotonic_ns(), HERE / "pool-board-server.py")
        mod = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(mod)
        return mod
    finally:
        for k, v in old.items():
            if v is None:
                os.environ.pop(k, None)
            else:
                os.environ[k] = v


#: A payload shaped exactly like the node's listpools answer.
SAMPLE = {
    "height": 96000,
    "network_weight": 8000000000000,
    "min_stake": 4000000000000,
    "notice_blocks": 2880,
    "block_seconds": 60,
    "window": 500,
    "declared_pools": 1,
    "stakers": 2,
    "pools": [{
        "signer": "02" + "ab" * 32,
        "declared": True,
        "weight": 5000000000000,
        "own_weight": 1000000000000,
        "delegated_weight": 4000000000000,
        "delegators": 3,
        "network_share": 0.625,
        "eligible": True,
        "committee_ready": True,
        "blocks_produced": 310,
        "blocks_expected": 312.5,
        "reliability": 0.992,
        "last_block_height": 95998,
        "last_block_time": 1790000000,
        "payout": "pays one delegator per block ... operator commission 5.00%",
        "policy_in_force": {"activation": 90000, "mode": "lottery", "commission_bp": 500},
        "policy_pending": [{"activation": 99000, "mode": "lottery",
                            "commission_bp": 1000, "blocks_away": 3000}],
    }, {
        # A staker producing for itself. The feed carries it so a wallet can
        # look it up; the page must NOT list it as a pool.
        "signer": "03" + "cd" * 32,
        "declared": False,
        "weight": 3000000000000, "own_weight": 3000000000000, "delegated_weight": 0,
        "delegators": 0, "network_share": 0.375, "eligible": True,
        "committee_ready": True, "blocks_produced": 180, "blocks_expected": 187.5,
        "reliability": 0.96,
        "payout": "no policy committed: this pool keeps everything the blocks it produces earn",
        "policy_pending": [],
    }],
}


class TestCache(unittest.TestCase):
    def test_caches_within_ttl(self):
        mod = load_server(SEQ_POOLS_TTL=60)
        calls = []
        mod.rpc = lambda m, p: (calls.append((m, p)), SAMPLE)[1]
        first = json.loads(mod.pools_json())
        for _ in range(20):
            mod.pools_json()
        self.assertEqual([c[0] for c in calls], ["listpools", "getblockchaininfo"],
                         "one refresh asks the node twice, then the cache serves everyone else")
        self.assertEqual(first["height"], SAMPLE["height"])

    def test_refetches_after_ttl(self):
        mod = load_server(SEQ_POOLS_TTL=0)
        calls = []
        mod.rpc = lambda m, p: (calls.append(m), SAMPLE)[1]
        mod.pools_json()
        mod.pools_json()
        self.assertEqual(calls, ["listpools", "getblockchaininfo",
                                 "listpools", "getblockchaininfo"])

    def test_concurrent_burst_costs_one_call(self):
        """A crowd arriving at an empty cache must still cost one refresh.
        The cache lock stays free during the node call; a single in-flight
        refresh is what collapses the burst."""
        mod = load_server(SEQ_POOLS_TTL=60)
        calls = []

        def slow_rpc(m, p):
            calls.append(m)
            time.sleep(0.2)   # a real listpools on a large registry
            if m == "getblockchaininfo":
                return chain_info()
            return dict(SAMPLE)

        mod.rpc = slow_rpc
        threads = [threading.Thread(target=mod.pools_json) for _ in range(12)]
        for t in threads:
            t.start()
        for t in threads:
            t.join()
        self.assertEqual(calls, ["listpools", "getblockchaininfo"],
                         "a burst of viewers stampeded the node")

    def test_cold_failure_is_shared_by_waiting_readers(self):
        """Eight readers on an empty cache share one failing call.

        They receive that failure together. None of them places another."""
        mod = load_server(SEQ_POOLS_TTL=60)
        calls = []
        release = threading.Event()
        arrived = []
        arrived_lock = threading.Lock()

        def fail(method, params):
            calls.append(method)
            if method == "listpools" and calls.count("listpools") == 1:
                if not release.wait(3):
                    raise RuntimeError("refresh was never released")
            time.sleep(0.3)
            raise RuntimeError("connection refused")

        mod.rpc = fail
        real = mod.pools_json

        def wrapped():
            with arrived_lock:
                arrived.append(1)
            return real()

        errors = []

        def reader():
            try:
                wrapped()
            except Exception as exc:
                errors.append(exc)

        threads = [threading.Thread(target=reader) for _ in range(8)]
        for t in threads:
            t.start()
        deadline = time.time() + 2
        while time.time() < deadline and len(arrived) < 8:
            time.sleep(0.01)
        self.assertEqual(len(arrived), 8, "not every reader reached the feed")
        time.sleep(0.15)
        self.assertTrue(all(t.is_alive() for t in threads), "a reader finished before the refresh did")
        self.assertEqual(calls, ["listpools"], "a waiting reader called the node")
        started = time.monotonic()
        release.set()
        for t in threads:
            t.join(3)
            self.assertFalse(t.is_alive(), "a reader was still blocked")
        self.assertLess(time.monotonic() - started, 1.2,
                        "readers did not share the one failure")
        self.assertEqual(calls, ["listpools"])
        self.assertEqual(len(errors), 8)
        self.assertTrue(all(err is errors[0] for err in errors))
        self.assertEqual(str(errors[0]), "connection refused")
        # The shared failure is not cached. A later reader may try again.
        with self.assertRaises(RuntimeError) as caught:
            mod.pools_json()
        self.assertEqual(str(caught.exception), "connection refused")
        self.assertIsNot(caught.exception, errors[0])
        self.assertEqual(calls, ["listpools", "listpools"])

    def test_flight_wait_does_not_start_a_second_call(self):
        mod = load_server(SEQ_POOLS_TTL=60)
        mod.FLIGHT_WAIT = 0.2
        calls = []
        release = threading.Event()

        def hang(method, params):
            calls.append(method)
            if not release.wait(3):
                raise RuntimeError("hung refresh was never released")
            raise RuntimeError("late")

        mod.rpc = hang
        leader_errors = []
        follower_errors = []

        def reader(box):
            try:
                mod.pools_json()
            except Exception as exc:
                box.append(exc)

        leader = threading.Thread(target=reader, args=(leader_errors,))
        follower = threading.Thread(target=reader, args=(follower_errors,))
        leader.start()
        deadline = time.time() + 2
        while time.time() < deadline and not calls:
            time.sleep(0.01)
        self.assertEqual(calls, ["listpools"])
        follower.start()
        follower.join(1.5)
        try:
            self.assertFalse(follower.is_alive(), "the waiter was still blocked")
            self.assertEqual(calls, ["listpools"], "the waiter started its own call")
            self.assertEqual(len(follower_errors), 1)
            self.assertIn("unavailable", str(follower_errors[0]))
            self.assertFalse(leader_errors, "the leader finished before it was released")
        finally:
            release.set()
            leader.join(2)
            follower.join(1)
        self.assertFalse(leader.is_alive())
        self.assertEqual(len(leader_errors), 1)
        self.assertEqual(str(leader_errors[0]), "late")

    def test_cache_age_uses_a_monotonic_clock(self):
        mod = load_server(SEQ_POOLS_TTL=60)
        calls = []

        def rpc(method, params):
            calls.append(method)
            if method == "getblockchaininfo":
                return chain_info()
            return dict(SAMPLE)

        mod.rpc = rpc
        first = mod.pools_json()
        original = time.time
        mod.time.time = lambda: original() + 100000
        try:
            self.assertEqual(mod.pools_json(), first,
                             "a wall-clock jump expired a fresh cache entry")
            self.assertEqual(calls, ["listpools", "getblockchaininfo"])
        finally:
            mod.time.time = original
        body = json.loads(first)
        self.assertGreaterEqual(body["generated_at"], int(original()) - 5)
        self.assertLessEqual(body["generated_at"], int(original()) + 5)

    def test_stale_window_ignores_wall_clock_jumps(self):
        mod = load_server(SEQ_POOLS_TTL=0)
        mod.rpc = lambda m, p: chain_info() if m == "getblockchaininfo" else dict(SAMPLE)
        fresh = mod.pools_json()

        def down(method, params):
            raise RuntimeError("connection refused")

        mod.rpc = down
        original = time.time
        mod.time.time = lambda: original() + 100000
        try:
            self.assertEqual(mod.pools_json(), fresh,
                             "a wall-clock jump dropped a reading still inside the stale window")
        finally:
            mod.time.time = original

    def test_only_fixed_queries_are_ever_called(self):
        mod = load_server(SEQ_POOLS_TTL=0, SEQ_POOLS_WINDOW=123)
        seen = []

        def rpc(m, p):
            seen.append((m, p))
            if m == "getblockchaininfo":
                return chain_info()
            if m == "listpools":
                return dict(SAMPLE)
            raise AssertionError("unexpected method %s" % m)

        mod.rpc = rpc
        mod.pools_json()
        self.assertEqual(seen, [
            ("listpools", [None, 123, False, True]),
            ("getblockchaininfo", []),
        ], "the feed must issue two fixed queries and nothing the caller chose")
        # include_undeclared is the last argument and is deliberately true: the
        # PAGE lists only declared pools, but a wallet reading this same feed has
        # to describe the signer its stake is lent to, which may have declared
        # nothing. Flipping it would silently make that lookup fail.
        self.assertIs(seen[0][1][3], True)

    def test_cache_lock_is_not_held_across_the_node_call(self):
        mod = load_server(SEQ_POOLS_TTL=0)

        def probe(m, p):
            held = not mod._lock.acquire(blocking=False)
            if not held:
                mod._lock.release()
            self.assertFalse(held, "the cache lock must not be held across the node call")
            self.assertFalse(mod._refresh_lock.acquire(blocking=False),
                             "a second refresh must not run beside the one in flight")
            if m == "getblockchaininfo":
                return chain_info()
            return dict(SAMPLE)

        mod.rpc = probe
        json.loads(mod.pools_json())

    def test_readers_are_served_while_a_refresh_runs(self):
        """A slow node must not queue viewers behind the refresh when a recent
        answer is already in hand."""
        mod = load_server(SEQ_POOLS_TTL=0)
        mod.rpc = lambda m, p: chain_info() if m == "getblockchaininfo" else dict(SAMPLE)
        primed = mod.pools_json()
        entered = threading.Event()
        release = threading.Event()
        calls = []

        def slow(m, p):
            calls.append(m)
            if m == "listpools":
                entered.set()
                self.assertTrue(release.wait(3), "refresh was never released")
            if m == "getblockchaininfo":
                return chain_info()
            return dict(SAMPLE)

        mod.rpc = slow
        holder = threading.Thread(target=mod.pools_json)
        holder.start()
        self.assertTrue(entered.wait(2), "refresh never reached the node")
        started = time.time()
        got = mod.pools_json()
        self.assertLess(time.time() - started, 0.3,
                        "a concurrent reader waited on the node")
        self.assertEqual(got, primed, "the reader must get the answer already in hand")
        release.set()
        holder.join(3)
        self.assertFalse(holder.is_alive())
        self.assertEqual(calls, ["listpools", "getblockchaininfo"])

    def test_generated_at_is_stamped(self):
        mod = load_server(SEQ_POOLS_TTL=60)
        mod.rpc = lambda m, p: SAMPLE
        self.assertIn("generated_at", json.loads(mod.pools_json()),
                      "the page tells the reader how old the reading is")


class TestOutage(unittest.TestCase):
    def test_serves_stale_when_node_is_down(self):
        mod = load_server(SEQ_POOLS_TTL=0)
        state = {"up": True}

        def flaky(m, p):
            if not state["up"]:
                raise RuntimeError("connection refused")
            return SAMPLE

        mod.rpc = flaky
        good = json.loads(mod.pools_json())
        state["up"] = False
        stale = json.loads(mod.pools_json())
        self.assertEqual(stale["generated_at"], good["generated_at"],
                         "a brief node outage should freeze the board, not break it")

    def test_raises_once_stale_window_passes(self):
        mod = load_server(SEQ_POOLS_TTL=0)
        mod.STALE_OK = 0
        mod.rpc = lambda m, p: SAMPLE
        mod.pools_json()

        def down(m, p):
            raise RuntimeError("connection refused")

        mod.rpc = down
        with self.assertRaises(RuntimeError):
            mod.pools_json()

    def test_cold_start_outage_raises(self):
        mod = load_server(SEQ_POOLS_TTL=60)

        def down(m, p):
            raise RuntimeError("connection refused")

        mod.rpc = down
        with self.assertRaises(RuntimeError):
            mod.pools_json()


class TestHttp(unittest.TestCase):
    """Drive the real handler over a real socket, which is the only way to catch
    a routing or header mistake."""

    def setUp(self):
        self.mod = load_server(SEQ_POOLS_TTL=60, SEQ_POOLS_PORT=0)
        self.mod.rpc = lambda m, p: SAMPLE
        self.srv = self.mod.Server(("127.0.0.1", 0), self.mod.Handler)
        self.port = self.srv.server_address[1]
        threading.Thread(target=self.srv.serve_forever, daemon=True).start()

    def tearDown(self):
        self.srv.shutdown()
        self.srv.server_close()

    def get(self, path, method="GET"):
        req = urllib.request.Request(f"http://127.0.0.1:{self.port}{path}", method=method)
        try:
            with urllib.request.urlopen(req, timeout=10) as r:
                return r.status, r.read(), dict(r.headers)
        except urllib.error.HTTPError as e:
            return e.code, e.read(), dict(e.headers)

    def test_feed_routes(self):
        for path in ("/pools.json", "/pools/pools.json", "/pools.json?cachebust=1"):
            status, body, headers = self.get(path)
            self.assertEqual(status, 200, path)
            self.assertEqual(json.loads(body)["height"], SAMPLE["height"])
            self.assertEqual(headers.get("Access-Control-Allow-Origin"), "*")

    def test_page_routes(self):
        for path in ("/", "/index.html", "/pools/", "/pools/index.html"):
            status, body, _ = self.get(path)
            self.assertEqual(status, 200, path)
            self.assertIn(b"<title>", body)

    def test_head_is_answered(self):
        status, body, _ = self.get("/healthz", method="HEAD")
        self.assertEqual(status, 200)
        self.assertEqual(body, b"", "HEAD must not carry a body")

    def test_unknown_path_is_404(self):
        self.assertEqual(self.get("/../etc/passwd")[0], 404)
        self.assertEqual(self.get("/wallet")[0], 404)

    def test_node_failure_leaks_nothing(self):
        def down(m, p):
            raise RuntimeError("connect to http://user:hunter2@127.0.0.1:7041 refused")

        self.mod.rpc = down
        self.mod._cache["body"] = None
        status, body, _ = self.get("/pools.json")
        self.assertEqual(status, 503)
        self.assertNotIn(b"hunter2", body)
        self.assertNotIn(b"7041", body)
        self.assertEqual(json.loads(body), {"error": "pool data unavailable"})

    def test_connections_are_closed(self):
        for path in ("/", "/pools.json", "/healthz"):
            status, body, headers = self.get(path)
            self.assertEqual(status, 200, path)
            self.assertEqual(headers.get("Connection"), "close", path)
        sock = socket.create_connection(("127.0.0.1", self.port), timeout=2)
        try:
            sock.sendall(b"GET /healthz HTTP/1.1\r\nHost: localhost\r\n"
                         b"Connection: keep-alive\r\n\r\n")
            sock.settimeout(2)
            head, rest = _read_response(sock)
            self.assertIn(b"Connection: close", head)
            self.assertEqual(rest, b"ok")
            self.assertEqual(sock.recv(64), b"", "the server left the connection open")
        finally:
            sock.close()

    def test_html_has_framing_protections(self):
        for path in ("/", "/index.html", "/pools/", "/pools/index.html"):
            status, body, headers = self.get(path)
            self.assertEqual(status, 200, path)
            self.assertIn(b"<title>", body)
            lower = {k.lower(): v for k, v in headers.items()}
            csp = lower.get("content-security-policy", "")
            for directive in ("default-src 'none'", "base-uri 'none'", "form-action 'none'",
                              "script-src 'self' 'unsafe-inline'",
                              "style-src 'unsafe-inline'", "img-src 'self'",
                              "connect-src 'self' http://127.0.0.1:* http://localhost:* "
                              "wss://relay.primal.net wss://relay.damus.io",
                              "frame-ancestors 'none'"):
                self.assertIn(directive, csp, path)
            self.assertEqual(lower.get("x-frame-options"), "DENY", path)
            self.assertEqual(lower.get("x-content-type-options"), "nosniff", path)
        status, body, headers = self.get("/", method="HEAD")
        self.assertEqual(status, 200)
        self.assertEqual(body, b"")
        lower = {k.lower(): v for k, v in headers.items()}
        self.assertEqual(lower.get("x-frame-options"), "DENY")
        self.assertIn("frame-ancestors 'none'", lower.get("content-security-policy", ""))

    def test_feed_reports_sync_over_http(self):
        install_node(self.mod, chain_info(chain="test"))
        self.mod._cache["body"] = None
        status, body, _ = self.get("/pools.json")
        self.assertEqual(status, 200)
        payload = json.loads(body)
        self.assertEqual(payload["chain"], "test")
        self.assertIn("blocks", payload)
        self.assertIn("headers", payload)
        self.assertIn("initialblockdownload", payload)
        self.assertIn("tip_time", payload)
        self.assertIs(payload["synced"], True)
        self.assertIs(payload["stale"], False)


class TestPageContract(unittest.TestCase):
    """The page renders a fixed set of fields. If the node's listpools is renamed
    on one side only, a column silently empties on a public page; this is what
    catches that."""

    def test_page_reads_only_fields_the_feed_provides(self):
        page = (HERE / "index.html").read_text()
        provided = set(SAMPLE) | {
            "generated_at", "blocks", "headers", "initialblockdownload",
            "tip_time", "chain", "synced", "stale",
        }
        for field in ("height", "network_weight", "min_stake", "notice_blocks",
                      "block_seconds", "window", "pools", "generated_at",
                      "declared_pools", "stakers",
                      "blocks", "headers", "initialblockdownload", "tip_time",
                      "chain", "synced", "stale"):
            self.assertIn(field, provided)
            self.assertIn(field, page, "index.html no longer reads %s" % field)

        pool_fields = set(SAMPLE["pools"][0])
        for field in ("signer", "declared", "weight", "own_weight", "delegated_weight",
                      "delegators", "network_share", "eligible", "committee_ready",
                      "blocks_produced", "blocks_expected", "reliability", "payout",
                      "last_block_height", "last_block_time",
                      "policy_in_force", "policy_pending"):
            self.assertIn(field, pool_fields)
            self.assertIn(field, page, "index.html no longer reads pool.%s" % field)

    def test_page_fetches_the_path_the_deploy_serves(self):
        page = (HERE / "index.html").read_text()
        self.assertIn("/pools/pools.json", page)
        self.assertIn("/pools/economics.json", page)
        readme = (HERE / "README.md").read_text()
        self.assertIn("/pools/pools.json", readme, "README must document the path the page fetches")
        self.assertIn("/pools/economics.json", readme, "README must document the economics feed path")

    def test_economics_panel_contract_and_safety(self):
        page = (HERE / "index.html").read_text()
        for field in ("real_apy_pct", "accrued_24h_run_rate", "distributed_24h",
                      "breakdown_24h", "seqdex_5bps", "levo_real_400bps", "base_tx_fees",
                      "simulated_total_apy_pct", "levo_simulated_component_24h",
                      "price_status", "staked_tvl_usd", "total_staked_tseq",
                      "pending", "by_asset", "recent_drips",
                      "btc_l1_payout", "pending_sats", "rollover_recipients",
                      "rollover_sats", "all_time_paid_sats", "max_batch_sats",
                      "max_day_sats", "recent_batches"):
            self.assertIn(field, page, "index.html missing economics field %s" % field)
        self.assertIn("/^[0-9a-f]{64}$/i", page, "txid links must validate 64-hex txids")
        self.assertIn("https://sequentiatestnet.com/explorer/tx/", page)
        self.assertIn("https://mempool.space/testnet4/tx/", page)
        self.assertIn("real_by_asset", page)
        self.assertIn("AbortController", page)
        self.assertIn("econReqId", page)
        self.assertIn("Object.hasOwn", page)
        self.assertNotIn("\u2014", page, "public copy must avoid em dashes")
        readme = (HERE / "README.md").read_text()
        self.assertNotIn("Access-Control-Allow-Origin *", readme,
                         "README Caddy snippet should serve sanitized economics.json same-origin")

    def test_page_is_self_contained(self):
        """No external CSS, JS or images: the board must render with only the
        site's own assets, which is also what keeps it deployable anywhere."""
        page = (HERE / "index.html").read_text()
        for m in re.findall(r'(?:src|href)="([^"]+)"', page):
            self.assertFalse(m.startswith("http://") or m.startswith("https://")
                             or m.startswith("//"),
                             "external asset in the board page: %s" % m)

    def test_page_escapes_node_supplied_text(self):
        """Signer keys, payout strings, and feed values come from the chain.
        The page must render strictly via DOM nodes and textContent with zero
        innerHTML or insertAdjacentHTML writes, and follow Sequentia copy rules."""
        page = (HERE / "index.html").read_text()
        self.assertNotIn("innerHTML", page, "index.html must never use innerHTML")
        self.assertNotIn("insertAdjacentHTML", page, "index.html must never use insertAdjacentHTML")
        self.assertNotIn("sbtc", page.lower(), "index.html must never mention SBTC")
        self.assertIn("Sequence (tSEQ on testnet)", page, "official Sequence token name must be preserved")
        self.assertIn("Sequence (SEQ)", page, "mainnet Sequence token name must be preserved")
        for tok in ("sequentia-wallet-extension", "sequentia-web-wallet",
                    "sequentia-connect", "nostrconnect://", "BroadcastChannel",
                    "delegateToPool", "undelegatePool", "getDelegationState",
                    "claimPoolRewards", "started_at", "poolSigner", "stakedAtoms",
                    "liquidTseqAtoms", "recordAtoms", "stakerPubkey",
                    "seqpools_local_session", "seqpools_local_url",
                    "/^0[23][0-9a-f]{64}$/i"):
            self.assertIn(tok, page, "index.html missing wallet/economics contract %s" % tok)
        self.assertNotIn("seqdex.local.", page, "pool board must not share seqdex localStorage keys")

    def test_page_does_not_identify_a_pool_by_its_opening(self):
        page = (HERE / "index.html").read_text()
        self.assertNotIn("const shortKey", page)
        self.assertNotIn("const TICKER", page)
        self.assertIn("slice(-KEY_EDGE)", page)
        self.assertIn("opening characters alone do not identify a pool", page)
        self.assertNotRegex(page, r"slice\(0,\s*12\)\s*\+\s*'…'\s*;")
        # The notice and the row both read the chain fields the feed adds.
        for field in ("d.chain", "d.initialblockdownload", "d.tip_time",
                      "d.headers", "d.synced", "d.stale", "d.blocks"):
            self.assertIn(field, page, "index.html no longer reads %s" % field)
        mod = load_server()
        self.assertIn("HEADER_LAG_MAX = %d" % mod.HEADER_LAG_MAX, page)
        self.assertIn("TIP_LAG_BLOCKS = %d" % mod.TIP_LAG_BLOCKS, page)
        self.assertIn("READING_MAX_AGE = 90", page)
        self.assertIn("MAX_FUTURE_SKEW = %d" % mod.MAX_FUTURE_SKEW, page)
        self.assertEqual(mod.MAX_FUTURE_SKEW, 7200)


def _read_response(sock):
    """One HTTP response from a socket the caller already wrote a request to."""
    buf = b""
    while b"\r\n\r\n" not in buf:
        chunk = sock.recv(1024)
        if not chunk:
            return buf, b""
        buf += chunk
    head, rest = buf.split(b"\r\n\r\n", 1)
    length = 0
    for line in head.split(b"\r\n"):
        if line.lower().startswith(b"content-length:"):
            length = int(line.split(b":", 1)[1].strip())
    while len(rest) < length:
        chunk = sock.recv(1024)
        if not chunk:
            break
        rest += chunk
    return head, rest[:length]


def chain_info(**over):
    """A getblockchaininfo result for a node that is caught up right now."""
    now = int(time.time())
    info = {
        "chain": "test",
        "blocks": SAMPLE["height"],
        "headers": SAMPLE["height"],
        "time": now,
        "mediantime": now - 300,
        "initialblockdownload": False,
    }
    info.update(over)
    return info


def install_node(mod, info=None, pools=None):
    """Point mod.rpc at two fixed answers. Returns the list of calls."""
    info = chain_info() if info is None else info
    pools = SAMPLE if pools is None else pools
    seen = []

    def rpc(method, params):
        seen.append((method, params))
        if method == "getblockchaininfo":
            return dict(info)
        if method == "listpools":
            return json.loads(json.dumps(pools))
        raise AssertionError("unexpected method %s" % method)

    mod.rpc = rpc
    return seen


class TestChainStatus(unittest.TestCase):
    def test_synced_node_is_marked_synced(self):
        mod = load_server()
        now = 1_700_000_000
        status = mod._chain_status(chain_info(time=now, mediantime=now - 300), now, 60)
        self.assertEqual(status["blocks"], SAMPLE["height"])
        self.assertEqual(status["headers"], SAMPLE["height"])
        self.assertIs(status["initialblockdownload"], False)
        self.assertEqual(status["tip_time"], now)
        self.assertEqual(status["chain"], "test")
        self.assertIs(status["synced"], True)
        self.assertIs(status["stale"], False)

    def test_bounds(self):
        mod = load_server()
        now = 1_700_000_000
        # Exactly ten intervals, and exactly two headers ahead, are still current.
        on_time = mod._chain_status(
            chain_info(blocks=100, headers=102, time=now - 10 * 60), now, 60)
        self.assertIs(on_time["synced"], True)
        late = mod._chain_status(
            chain_info(blocks=100, headers=102, time=now - 10 * 60 - 1), now, 60)
        self.assertIs(late["synced"], False)
        self.assertIs(late["stale"], True)
        behind = mod._chain_status(
            chain_info(blocks=100, headers=103, time=now), now, 60)
        self.assertIs(behind["synced"], False)
        self.assertEqual(behind["headers"] - behind["blocks"], 3)

    def test_initial_block_download_is_stale(self):
        mod = load_server()
        now = 1_700_000_000
        status = mod._chain_status(
            chain_info(initialblockdownload=True, time=now), now, 60)
        self.assertIs(status["initialblockdownload"], True)
        self.assertIs(status["synced"], False)
        self.assertIs(status["stale"], True)

    def test_missing_tip_time_falls_back_to_mediantime(self):
        mod = load_server()
        now = 1_700_000_000
        status = mod._chain_status(
            chain_info(time=None, mediantime=now), now, 60)
        self.assertEqual(status["tip_time"], now)
        self.assertIs(status["synced"], True)

    def test_unknown_chain_status_is_not_synced(self):
        mod = load_server()
        status = mod._chain_status({}, 1_700_000_000, 60)
        self.assertIs(status["synced"], False)
        self.assertIs(status["stale"], True)
        self.assertIsNone(status["blocks"])
        self.assertIsNone(status["headers"])
        self.assertIsNone(status["tip_time"])
        self.assertIsNone(status["initialblockdownload"])
        self.assertEqual(status["chain"], "")

    def test_boolean_is_not_a_block_height(self):
        mod = load_server()
        now = 1_700_000_000
        status = mod._chain_status(chain_info(blocks=True, time=now), now, 60)
        self.assertIsNone(status["blocks"])
        self.assertIs(status["synced"], False)

    def test_feed_carries_the_chain_status(self):
        mod = load_server(SEQ_POOLS_TTL=60, SEQ_POOLS_WINDOW=123)
        info = chain_info(chain="sequentia", blocks=50, headers=50)
        pools = json.loads(json.dumps(SAMPLE))
        pools["height"] = 50
        seen = install_node(mod, info, pools)
        body = json.loads(mod.pools_json())
        self.assertEqual(seen, [
            ("listpools", [None, 123, False, True]),
            ("getblockchaininfo", []),
        ])
        self.assertEqual(body["chain"], "sequentia")
        self.assertEqual(body["blocks"], 50)
        self.assertEqual(body["headers"], 50)
        self.assertIs(body["initialblockdownload"], False)
        self.assertEqual(body["tip_time"], info["time"])
        self.assertIs(body["synced"], True)
        self.assertIs(body["stale"], False)
        self.assertIn("generated_at", body)
        self.assertEqual(body["height"], 50)
        mod.pools_json()
        self.assertEqual(len(seen), 2, "a second viewer must not call the node")

    def test_feed_does_not_mutate_the_node_result(self):
        mod = load_server(SEQ_POOLS_TTL=0)
        raw = json.loads(json.dumps(SAMPLE))

        def rpc(m, p):
            if m == "listpools":
                return raw
            if m == "getblockchaininfo":
                return chain_info()
            raise AssertionError(m)

        mod.rpc = rpc
        mod.pools_json()
        self.assertNotIn("generated_at", raw)
        self.assertNotIn("synced", raw)
        self.assertNotIn("chain", raw)

    def test_ibd_is_stale_on_the_feed(self):
        mod = load_server(SEQ_POOLS_TTL=0)
        install_node(mod, chain_info(initialblockdownload=True))
        body = json.loads(mod.pools_json())
        self.assertIs(body["initialblockdownload"], True)
        self.assertIs(body["stale"], True)
        self.assertIs(body["synced"], False)

    def test_header_lag_is_stale_on_the_feed(self):
        mod = load_server(SEQ_POOLS_TTL=0)
        pools = json.loads(json.dumps(SAMPLE))
        pools["height"] = 1000
        install_node(mod, chain_info(blocks=1000, headers=1003), pools)
        body = json.loads(mod.pools_json())
        self.assertIs(body["stale"], True)
        self.assertIs(body["synced"], False)
        self.assertEqual(body["blocks"], 1000)
        self.assertEqual(body["headers"], 1003)
        self.assertEqual(body["height"], 1000)

    def test_snapshot_height_must_match_the_tip(self):
        mod = load_server()
        now = 1_700_000_000
        current = mod._chain_status(
            chain_info(blocks=96100, headers=96100, time=now), now, 60, height=96098)
        self.assertIs(current["synced"], True)
        self.assertIs(current["stale"], False)
        behind = mod._chain_status(
            chain_info(blocks=96100, headers=96100, time=now), now, 60, height=96000)
        self.assertIs(behind["synced"], False)
        self.assertIs(behind["stale"], True)
        ahead = mod._chain_status(
            chain_info(blocks=100, headers=100, time=now), now, 60, height=103)
        self.assertIs(ahead["synced"], False)
        self.assertIs(ahead["stale"], True)
        self.assertIs(mod._chain_status(
            chain_info(blocks=100, headers=100, time=now), now, 60, height=102)["synced"], True)

    def test_snapshot_lag_is_stale_on_the_feed(self):
        mod = load_server(SEQ_POOLS_TTL=0)
        pools = json.loads(json.dumps(SAMPLE))
        pools["height"] = 96000
        install_node(mod, chain_info(blocks=96100, headers=96100), pools)
        body = json.loads(mod.pools_json())
        self.assertEqual(body["height"], 96000)
        self.assertEqual(body["blocks"], 96100)
        self.assertEqual(body["headers"], 96100)
        self.assertIs(body["stale"], True)
        self.assertIs(body["synced"], False)

    def test_future_tip_beyond_two_hours_is_stale(self):
        mod = load_server()
        now = 1_700_000_000
        height = SAMPLE["height"]
        on_limit = mod._chain_status(
            chain_info(blocks=height, headers=height, time=now + mod.MAX_FUTURE_SKEW),
            now, 60, height=height)
        self.assertIs(on_limit["synced"], True)
        past = mod._chain_status(
            chain_info(blocks=height, headers=height, time=now + mod.MAX_FUTURE_SKEW + 1),
            now, 60, height=height)
        self.assertEqual(past["tip_time"], now + mod.MAX_FUTURE_SKEW + 1)
        self.assertIs(past["synced"], False)
        self.assertIs(past["stale"], True)

    def test_old_tip_is_stale_on_the_feed(self):
        mod = load_server(SEQ_POOLS_TTL=0)
        old = int(time.time()) - 11 * 60
        install_node(mod, chain_info(time=old))
        body = json.loads(mod.pools_json())
        self.assertEqual(body["tip_time"], old)
        self.assertIs(body["stale"], True)
        self.assertIs(body["synced"], False)

    def test_chain_failure_reuses_the_previous_reading(self):
        mod = load_server(SEQ_POOLS_TTL=0)
        phase = {"down": False}

        def rpc(m, p):
            if phase["down"] and m == "getblockchaininfo":
                raise RuntimeError("timed out talking to http://user:hunter2@127.0.0.1:18411")
            if m == "getblockchaininfo":
                return chain_info()
            return json.loads(json.dumps(SAMPLE))

        mod.rpc = rpc
        first = mod.pools_json()
        phase["down"] = True
        second = mod.pools_json()
        self.assertEqual(second, first)

    def test_chain_failure_without_a_reading_raises(self):
        mod = load_server(SEQ_POOLS_TTL=60)

        def rpc(m, p):
            if m == "getblockchaininfo":
                raise RuntimeError("connection refused")
            return json.loads(json.dumps(SAMPLE))

        mod.rpc = rpc
        with self.assertRaises(RuntimeError):
            mod.pools_json()


class TestGuards(unittest.TestCase):
    def test_handler_timeout_is_finite(self):
        mod = load_server()
        self.assertEqual(mod.Handler.timeout, mod.HANDLER_TIMEOUT)
        self.assertEqual(mod.Handler.timeout, 10)
        self.assertIsNotNone(mod.Handler.timeout)
        self.assertEqual(mod.WORKERS, 32)

    def test_worker_count_has_a_floor(self):
        mod = load_server(SEQ_POOLS_WORKERS=0)
        self.assertEqual(mod.WORKERS, 1)

    def _serve(self, mod):
        srv = mod.Server(("127.0.0.1", 0), mod.Handler)
        threading.Thread(target=srv.serve_forever, daemon=True).start()
        return srv

    def test_over_capacity_is_rejected(self):
        mod = load_server(SEQ_POOLS_TTL=0, SEQ_POOLS_WORKERS=1)
        entered = threading.Event()
        release = threading.Event()

        def rpc(m, p):
            if m == "listpools":
                entered.set()
                self.assertTrue(release.wait(5), "refresh was never released")
                return json.loads(json.dumps(SAMPLE))
            if m == "getblockchaininfo":
                return chain_info()
            raise AssertionError(m)

        mod.rpc = rpc
        srv = self._serve(mod)
        port = srv.server_address[1]
        box = []

        def fetch():
            req = urllib.request.Request(f"http://127.0.0.1:{port}/pools.json")
            try:
                with urllib.request.urlopen(req, timeout=5) as r:
                    box.append((r.status, r.read()))
            except urllib.error.HTTPError as e:
                box.append((e.code, e.read()))
            except Exception as e:
                box.append(e)

        first = threading.Thread(target=fetch)
        first.start()
        try:
            self.assertTrue(entered.wait(2), "first request never reached the node")
            req = urllib.request.Request(f"http://127.0.0.1:{port}/pools.json")
            try:
                with urllib.request.urlopen(req, timeout=2) as r:
                    status, body = r.status, r.read()
            except urllib.error.HTTPError as e:
                status, body = e.code, e.read()
            self.assertEqual(status, 503)
            self.assertEqual(json.loads(body), {"error": "pool board busy"})
            self.assertNotIn(b"hunter2", body)
            self.assertNotIn(b"18411", body)
        finally:
            release.set()
            first.join(5)
            srv.shutdown()
            srv.server_close()
        self.assertTrue(box, "the in-flight request produced no result")
        self.assertEqual(box[0][0], 200)

    def test_partial_request_cannot_hold_the_only_worker(self):
        mod = load_server(SEQ_POOLS_WORKERS=1)
        mod.Handler.timeout = 0.4
        srv = self._serve(mod)
        port = srv.server_address[1]
        try:
            sock = socket.create_connection(("127.0.0.1", port), timeout=2)
            sock.sendall(b"GET /healthz HTTP/1.1\r\nHost: localhost\r\n")
            sock.settimeout(2)
            started = time.time()
            got = sock.recv(64)
            elapsed = time.time() - started
            self.assertEqual(got, b"")
            self.assertGreaterEqual(elapsed, 0.25)
            self.assertLess(elapsed, 1.5)
            sock.close()
            req = urllib.request.Request(f"http://127.0.0.1:{port}/healthz")
            with urllib.request.urlopen(req, timeout=2) as r:
                self.assertEqual(r.status, 200)
                self.assertEqual(r.read(), b"ok")
        finally:
            srv.shutdown()
            srv.server_close()

    def test_shutdown_drains_the_worker(self):
        mod = load_server(SEQ_POOLS_WORKERS=2)
        self.assertFalse(mod.Server.daemon_threads)
        started = threading.Event()
        release = threading.Event()

        class Hold(mod.Handler):
            def do_GET(self):
                path = self.path.split("?", 1)[0]
                if path == "/hold":
                    started.set()
                    release.wait(5)
                    self._send(200, b"done", "text/plain", cache=False)
                    return
                super().do_GET()

        srv = mod.Server(("127.0.0.1", 0), Hold)
        port = srv.server_address[1]
        threading.Thread(target=srv.serve_forever, daemon=True).start()
        closed = threading.Event()
        client_box = []

        def fetch():
            try:
                with urllib.request.urlopen(f"http://127.0.0.1:{port}/hold", timeout=5) as r:
                    client_box.append(r.read())
            except Exception as exc:
                client_box.append(exc)

        client = threading.Thread(target=fetch)
        client.start()
        try:
            self.assertTrue(started.wait(2), "the request never reached the handler")
            with srv._workers_lock:
                workers = list(srv._workers)
            self.assertEqual(len(workers), 1)
            self.assertTrue(workers[0].is_alive())
            self.assertFalse(workers[0].daemon)
            stopper = threading.Thread(target=srv.shutdown)
            stopper.start()
            stopper.join(2)
            self.assertFalse(stopper.is_alive(), "the accept loop did not stop")

            def close():
                srv.server_close()
                closed.set()

            closer = threading.Thread(target=close)
            closer.start()
            time.sleep(0.2)
            self.assertFalse(closed.is_set(), "shutdown finished while a worker was still running")
            release.set()
            self.assertTrue(closed.wait(2), "shutdown did not finish after the worker")
            closer.join(2)
            client.join(2)
            self.assertEqual(client_box, [b"done"])
        finally:
            release.set()
            if not closed.is_set():
                try:
                    srv.shutdown()
                except Exception:
                    pass
                srv.server_close()

    def test_main_closes_the_server_when_serve_stops(self):
        mod = load_server(SEQ_POOLS_PORT=0)
        events = []
        real_close = mod.Server.server_close

        def serve(self, poll_interval=0.5):
            events.append("serve")
            raise KeyboardInterrupt

        def close(self):
            events.append("close")
            real_close(self)

        mod.Server.serve_forever = serve
        mod.Server.server_close = close
        with redirect_stdout(io.StringIO()):
            with self.assertRaises(KeyboardInterrupt):
                mod.main()
        self.assertEqual(events, ["serve", "close"])


if __name__ == "__main__":
    unittest.main(verbosity=2)
