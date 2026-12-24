# Sequentia staking pool board

The public board of Sequentia staking pools: every signer producing blocks on the network,
the stake weight it commands, how much of that was lent to it and by how many delegators,
how reliably it actually produces, and what it has committed on-chain to paying out.

Live at [sequentiatestnet.com/pools/](https://sequentiatestnet.com/pools/).

Two files, no build step, and no dependencies outside the Python standard library:

- [`index.html`](index.html) — the whole page. Inline CSS and JS, no external assets,
  styled to match the rest of the site.
- [`pool-board-server.py`](pool-board-server.py) — the one thing a static page cannot do,
  which is read a node. Serves `listpools` and the node's sync status as `GET /pools.json`
  (also accepted as `/pools/pools.json`), cached, plus the page itself at `/` and a
  `/healthz` liveness check that never touches the node.

## What it is for

Delegating on Sequentia is non-custodial by construction. The pool's key never appears in
the staking output's spending condition, so a pool can never move a delegator's coins, and
reclaiming the delegation needs nobody's cooperation. What a delegator *is* trusting a pool
for is the reward, and that trust rests on three things being visible:

1. **What the pool has committed to.** A pool that has committed to nothing keeps every fee
   its blocks earn. That is the default rather than an abuse, and the board says so in
   plain words instead of leaving the column blank. Of the three committed payout modes:
   - `split` (Proportional) pays exact proportional shares from an on-chain pot. Anyone can
     trigger the distribution with `claimpoolrewards`, and leaving forfeits accrued unclaimed
     rewards.
   - `lottery` (Lottery) pays one delegator per block drawn by stake weight: exact over time,
     but lumpy.
   - `direct` (Fixed address) locks rewards to a committed script, stopping a silent redirect
     without enforcing a fair split.
2. **Announced changes, while there is still time to act.** A payout policy cannot bind
   until it has been announced on-chain for the chain's notice period. That protection is
   worth nothing to a delegator who does not see the notice, so every announcement still
   inside its window is pulled to the top of the page with a countdown in blocks and an
   approximate date.

3. **Whether the pool is producing.** Each pool says when it last produced a block and how
   many of the recent blocks it produced against the number its stake was owed: a pool
   holding a tenth of the network's stake should produce about a tenth of the blocks. A
   pool with no block at all where it was owed three or more is marked **Not producing**,
   listed below every pool that is, and not offered as a place to delegate, because weight
   lent to it earns nothing.

A pool is named by the first and last twelve characters of its key in the table, and by the
full key in an announced-change notice and when its row is open. The opening characters
alone do not identify a pool.

## The feed

`pool-board-server.py` is deliberately **not** an RPC proxy. It exposes two fixed
queries (`listpools` and `getblockchaininfo`, with parameters this repo chooses), no
caller-supplied method or parameter reaches the node, no node URL, credential, or stack
trace reaches a caller, and there is no wallet in the picture. `getblockchaininfo` tells
the page which chain the node is on, so the token is SEQ on Sequentia mainnet and tSEQ on
every other chain, and whether that node is actually at the live tip. A node that is still
downloading blocks, behind the headers it has seen, whose pool list does not match that
tip, or sitting on an old tip is called out on the page, because a fee-change notice is
only useful if the reading is current. A tip or a reading stamped more than two hours
ahead of the clock is called out the same way.

The answer is cached. A crowd of viewers costs the node one refresh, not one each. Readers
who have nothing cached wait for that refresh and share its result, including a failure,
and a viewer who already has a recent answer does not wait while it runs. The cache lock
is not held across the node call, and the age of the cached answer follows a monotonic
clock. Request workers are capped. Shutdown waits for workers already running, and each
connection is closed after one response, so idle clients cannot pile up threads.

```
SEQ_RPC_COOKIE=/root/sequentia/pool-board-node/testnet3/.cookie \
SEQ_POOLS_PORT=8091 python3 pool-board-server.py
```

| Variable | Default | Meaning |
|---|---|---|
| `SEQ_RPC_URL` | `http://127.0.0.1:18776` | node RPC endpoint. The default is the stock `chain=test` port; the testnet box runs its own follower node on 18411 and sets `SEQ_RPC_URL` in the unit. |
| `SEQ_RPC_COOKIE` | *(none)* | path to the node's `.cookie` (preferred). On `chain=test` the node writes it to `<datadir>/testnet3/.cookie`, not `<datadir>/test/`. |
| `SEQ_RPC_USER` / `SEQ_RPC_PASSWORD` | *(none)* | RPC credentials, when not using a cookie |
| `SEQ_POOLS_WINDOW` | `500` | blocks to measure production reliability over |
| `SEQ_POOLS_TTL` | `15` | seconds to cache the answer for |
| `SEQ_POOLS_PORT` | `8091` | local listen port |
| `SEQ_POOLS_BIND` | `127.0.0.1` | listen address; keep it loopback behind a front-end |
| `SEQ_POOLS_PAGE` | *(this directory)* | where `index.html` lives, so the server can serve it too |
| `SEQ_POOLS_WORKERS` | `32` | maximum concurrent request workers |

The node it reads must be **Sequentia Core 24.3.0 or later**, the release `listpools`
first shipped in.
The node needs no wallet and must not be a block producer: a read-only follower is exactly
right, and keeping it separate from any node people rely on means a board restart cannot
disturb them.

## Deploy

The page fetches `/pools/pools.json` and optionally `/pools/economics.json` (the sanitized
public economics feed for live staker APY, multi-asset block-fee drips, and Bitcoin L1 staker
payouts, served same-origin), so serve the page at `/pools/` and the feeds beneath it. If
`/pools/economics.json` is not present or reports a degraded price feed, the pool table still
renders normally. With Caddy, which is what the testnet box runs:

```caddyfile
redir /pools /pools/ permanent
handle /pools/economics.json {
	header Cache-Control "public, max-age=15"
	header Content-Type "application/json"
	rewrite * /economics.json
	root * /var/lib/seq-fee-distributor
	file_server
}
handle_path /pools/* {
	reverse_proxy 127.0.0.1:8091
}
```

`handle_path` strips the prefix, so the service sees `/` for the page and `/pools.json` for
the feed; it answers both, and also the unstripped `/pools/` and `/pools/pools.json`, so a
front-end that keeps the prefix works too. `GET /healthz` answers `ok` without calling the
node, for uptime checks. Deployments pull directly from GitHub rather than editing files on
the server or copying them from a workstation. Run it under systemd so it comes back after a
reboot (no unit is committed here). It holds no state and can be restarted freely.

## Tests

```
python3 test_pool_board_server.py   # the feed
node test_page_render.mjs           # the page, rendered against a fixture
node test_page_render.mjs --live    # ...and against the deployed feed
```

The offline tests require no network and no running node, and CI
([`.github/workflows/tests.yml`](.github/workflows/tests.yml)) runs both on every pull
request and on `main`. Run both locally before pushing changes.

`test_page_render.mjs` runs the page's own JavaScript over a feed in a minimal DOM and
checks what came out: one row per pool, nothing rendering as `undefined` or `NaN`, a pool
with no committed policy still saying it keeps everything, a pool producing nothing showing
its zero, a pool owed nothing NOT being called unreliable, and an announced change reaching
the top of the page with a deadline. Grepping the page for field names catches a rename;
this catches a page that throws halfway through building the table, which a browser shows
as a half-drawn board and reports nowhere. Add a case to its fixture whenever a new rendered
state is added to the page.

The Python tests cover the routes, the cache (including that a burst of concurrent viewers costs one
refresh, that readers of a cold cache share a failure instead of each calling the node, and that a
reader is not held behind a refresh already in flight), error handling, that no
caller input can reach the node and no internal detail can leak to callers, the chain sync fields,
the worker cap, shutdown draining the workers already running, and that the feed carries every field [`index.html`](index.html) renders.
If the node's `listpools` RPC gains or renames a field, update the sample payload in
[`test_pool_board_server.py`](test_pool_board_server.py) and [`index.html`](index.html)
together so a mismatch fails the test rather than silently emptying a column on a public page.
The node side of the same contract is asserted in `test/functional/feature_pos_pools.py` in the
[Sequentia](https://github.com/ConcatenaLabs/Sequentia) repository.

## Development notes

- **Keep it minimal.** This repository stays at two source files (`index.html`,
  `pool-board-server.py`) and two test files, with no build step, no third-party dependencies,
  and no state. Changes that need a framework, a database, or a package manifest belong in a
  separate repository. The board intentionally lives outside the node repository.
- **Stay factual about chain guarantees.** Keep public copy plain and honest about what the
  chain enforces and what it does not, without marketing language.
- **Copy style.** Avoid em dashes in public copy. Refer to the network as "Sequentia" and the
  token as "Sequence token (SEQ)" (never "the SEQ chain").

## Related

- Node, RPCs (`listpools`, `delegatestake`, `undelegatestake`, `listdelegations`,
  `announcepayout`) and the consensus design:
  [Sequentia](https://github.com/ConcatenaLabs/Sequentia), and
  `doc/sequentia/04-proof-of-stake.md` §2 there for the delegation and payout-record design.
- Starting a pool is a node operation and is only offered in the desktop node wallet's
  Staking tab. Other wallets delegate and leave; they do not run pools.
