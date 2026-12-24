// Copyright (c) 2026 The Sequentia developers
// Distributed under the MIT software license, see the accompanying
// file COPYING or http://www.opensource.org/licenses/mit-license.php.
//
// Render the board page's own JavaScript against a feed and check what came
// out.  node test_page_render.mjs        (fixture, no network)
//      node test_page_render.mjs --live  (against the deployed feed)
//
// test_pool_board_server.py greps the page for field names, which catches a
// rename but not a page that throws halfway through building the table: the
// browser shows a half-drawn board and reports nothing. This actually runs the
// render.

import fs from 'fs';
import { execFileSync } from 'child_process';

const HERE = new URL('.', import.meta.url).pathname;
const LIVE = process.argv.includes('--live');
const FEED_URL = 'https://sequentiatestnet.com/pools/pools.json';
const ECON_URL = 'https://sequentiatestnet.com/pools/economics.json';

/// A feed shaped exactly like the node's listpools answer, exercising the cases
/// that have caught bugs: a pool with an announced change, one that has
/// committed to nothing, one producing nothing at all, and one owed nothing.
const FIXTURE = {
  height: 96000,
  network_weight: 8000000000000,
  min_stake: 4000000000000,
  notice_blocks: 1440,
  block_seconds: 60,
  window: 500,
  declared_pools: 3,
  stakers: 5,
  generated_at: Math.floor(Date.now() / 1000),
  chain: 'test',
  blocks: 96000,
  headers: 96000,
  initialblockdownload: false,
  tip_time: Math.floor(Date.now() / 1000),
  synced: true,
  stale: false,
  pools: [
    {
      signer: '02' + 'ab'.repeat(32),
      declared: true,
      weight: 5000000000000, own_weight: 1000000000000, delegated_weight: 4000000000000,
      delegators: 3, network_share: 0.625, eligible: true, committee_ready: true,
      blocks_produced: 310, blocks_expected: 312.5, reliability: 0.992,
      last_block_height: 95998, last_block_time: Math.floor(Date.now() / 1000) - 720,
      payout: 'pays one delegator per block, drawn by stake weight ... commission 5.00%',
      policy_in_force: { activation: 90000, mode: 'lottery', commission_bp: 500 },
      policy_pending: [{ activation: 99000, mode: 'split', commission_bp: 1000, blocks_away: 3000 }],
      pot: {},
      pot_outputs: 0,
    },
    {
      // A staker producing for itself: carried by the feed so a wallet can look
      // it up, and deliberately NOT shown on the board as a pool.
      signer: '03' + 'cd'.repeat(32),
      declared: false,
      weight: 2000000000000, own_weight: 2000000000000, delegated_weight: 0,
      delegators: 0, network_share: 0.25, eligible: true, committee_ready: false,
      blocks_produced: 0, blocks_expected: 125.0, reliability: 0,
      payout: 'no policy committed: this pool keeps everything the blocks it produces earn',
      policy_pending: [],
    },
    {
      signer: '03' + '12'.repeat(32),
      declared: true,
      weight: 1000000000000, own_weight: 500000000000, delegated_weight: 500000000000,
      delegators: 2, network_share: 0.125, eligible: true, committee_ready: true,
      blocks_produced: 60, blocks_expected: 62.5, reliability: 0.96,
      last_block_height: 95990, last_block_time: Math.floor(Date.now() / 1000) - 3 * 3600,
      payout: 'pays every delegator its exact proportional share (split): rewards pool up on-chain and anyone may trigger the payout, operator commission 2.00%. The proportional payout most delegators expect',
      policy_in_force: { activation: 91000, mode: 'split', commission_bp: 200 },
      policy_pending: [],
      pot: { ['5a'.repeat(32)]: 0.00012345 },
      pot_outputs: 3,
    },
    {
      // Declared, producing nothing where it was owed 50: must say it is not
      // producing, sink below every producing pool, and not be offered.
      signer: '03' + '77'.repeat(32),
      declared: true,
      weight: 800000000000, own_weight: 800000000000, delegated_weight: 0,
      delegators: 0, network_share: 0.1, eligible: true, committee_ready: true,
      blocks_produced: 0, blocks_expected: 50.0, reliability: 0,
      payout: 'no policy committed: this pool keeps everything the blocks it produces earn',
      policy_pending: [],
    },
    {
      // Declared, small, no block yet where it was owed about one: not yet a
      // sign of trouble, so it must not be called "not producing".
      signer: '02' + '44'.repeat(32),
      declared: true,
      weight: 20000000000, own_weight: 20000000000, delegated_weight: 0,
      delegators: 0, network_share: 0.0025, eligible: true, committee_ready: true,
      blocks_produced: 0, blocks_expected: 1.25, reliability: 0,
      payout: 'no policy committed: this pool keeps everything the blocks it produces earn',
      policy_pending: [],
    },
    {
      signer: '02' + 'ef'.repeat(32),
      declared: true,
      weight: 0, own_weight: 0, delegated_weight: 0,
      delegators: 0, network_share: 0, eligible: false, committee_ready: false,
      blocks_produced: 0, blocks_expected: 0,
      payout: 'no policy committed: this pool keeps everything the blocks it produces earn',
      policy_pending: [],
    },
  ],
};

const feed = LIVE
  ? JSON.parse(execFileSync('curl', ['-sf', FEED_URL], { encoding: 'utf8', maxBuffer: 32 << 20 }))
  : FIXTURE;

const ECONOMICS_FIXTURE = {
  generated_at: Math.floor(Date.now() / 1000) - 30,
  started_at: Math.floor(Date.now() / 1000) - 7200,
  mode: 'multi-asset-block-fee-drip',
  price_status: 'ok',
  staking: {
    height: 267126,
    total_staked_tseq: 7855237.30779724,
    declared_pools: 2,
    stakers: 31,
    tseq_price_usd: 0.175472,
    staked_tvl_usd: 1378371.36,
  },
  real_apy_pct: {
    distributed_24h: 0.47,
    distributed_7d: 0.0671,
    accrued_24h_run_rate: 2.1361,
    breakdown_24h: {
      seqdex_5bps: 2.1092,
      levo_real_400bps: 0.0,
      base_tx_fees: 0.0269,
    },
  },
  simulated_total_apy_pct: {
    distributed_24h: 0.7348,
    distributed_7d: 0.105,
    accrued_24h_run_rate: 2.4009,
    levo_simulated_component_24h: 0.2648,
  },
  distributed: {
    '24h': {
      real_total_usd: 17.749669,
      simulated_only_usd: 10.0,
      simulated_total_usd: 27.749669,
      by_source_usd: { seqdex_5bps: 16.734564, levo_real_400bps: 0.0, levo_simulated_400bps: 10.0, base_tx_fees: 1.015105 },
      by_asset: {
        USDX: { amount: 11.00033083, usd: 11.000331 },
        EURX: { amount: 0.18873405, usd: 0.201776 },
        GOLD: { amount: 5.659e-5, usd: 0.206101 },
        SILVR: { amount: 0.01103287, usd: 0.467463 },
        OILX: { amount: 0.1245165, usd: 10.105759 },
        tSEQ: { amount: 32.75752544, usd: 5.748017 },
      },
    },
    '7d': { real_total_usd: 17.749669, simulated_only_usd: 10.0, simulated_total_usd: 27.749669 },
  },
  accrued_24h: {
    real_total_usd: 80.66784,
    simulated_only_usd: 10.0,
    simulated_total_usd: 90.66784,
    by_source_usd: { seqdex_5bps: 79.652736, levo_real_400bps: 0.0, levo_simulated_400bps: 10.0, base_tx_fees: 1.015105 },
    by_asset: {
      USDX: { amount: 11.00033083, usd: 11.000331 },
      EURX: { amount: 15.91380391, usd: 17.013448 },
      GOLD: { amount: 0.00169398, usd: 6.169475 },
      SILVR: { amount: 0.18101098, usd: 7.669435 },
      OILX: { amount: 0.29915355, usd: 24.279302 },
      tSEQ: { amount: 140.24231938, usd: 24.60855 },
    },
  },
  pending: {
    total_usd: 0.028746,
    by_asset: {
      USDX: { amount: 0.0, usd: 0.0, drip_status: 'active' },
      EURX: { amount: 0.0, usd: 0.0, drip_status: 'active' },
      GOLD: { amount: 0.0, usd: 0.0, drip_status: 'active' },
      SILVR: { amount: 0.00067844, usd: 0.028746, drip_status: 'active' },
      OILX: { amount: 0.0, usd: 0.0, drip_status: 'active' },
      tSEQ: { amount: 0.0, usd: 0.0, drip_status: 'active' },
    },
  },
  btc_l1_payout: {
    enabled: true,
    wallet: 'staker-fee-btc',
    pending_sats: 12500,
    unpayable_sats: 0,
    rollover_recipients: 3,
    rollover_sats: 9400,
    all_time_paid_sats: 250000,
    all_time_fee_sats: 1850,
    caps: {
      max_batch_sats: 2000000,
      max_day_sats: 5000000,
      max_batch_fee_sats: 250000,
      min_recipient_sats: 5000,
      used_24h_sats: 125000,
    },
    recent_batches: [
      {
        txid: 'a1'.repeat(32),
        status: 'confirmed',
        total_sats: 125000,
        fee_sats: 920,
        recipient_count: 5,
        ts: Math.floor(Date.now() / 1000) - 1800,
        blockheight: 82100,
      },
    ],
  },
  recent_drips: [
    {
      txid: 'b76433d2321a9e301522365caa1ca1039e57e60096b730ed4d0eadbbcdf5e69e',
      status: 'confirmed',
      asset: 'tSEQ',
      amount: 30.64377239,
      usd_value: 5.375177,
      sources: { seqdex_5bps: 5.375177 },
      ts: Math.floor(Date.now() / 1000) - 300,
      blockheight: 267123,
      confirmed: true,
    },
    {
      txid: '38a33d0d6e245b0624ded16f157f649fed3c4d4c5f1c86edafb7ff9d86cfe6ae',
      status: 'confirmed',
      asset: 'USDX',
      amount: 10.0,
      usd_value: 10.0,
      sources: { levo_simulated_400bps: 10.0 },
      ts: Math.floor(Date.now() / 1000) - 3600,
      blockheight: 267012,
      confirmed: true,
    },
  ],
};

const economicsFeed = LIVE
  ? JSON.parse(execFileSync('curl', ['-sf', ECON_URL], { encoding: 'utf8', maxBuffer: 32 << 20 }))
  : ECONOMICS_FIXTURE;

const page = fs.readFileSync(HERE + 'index.html', 'utf8');
const script = page.match(/<script>([\s\S]*?)<\/script>/)[1];

// Minimal DOM tree supporting both the pool table (innerHTML) and the
// economics panel (strict DOM nodes via createElement/textContent, never innerHTML).
function makeNode(tag, { forbidInnerHTML = false } = {}) {
  const attrs = {};
  const node = {
    tagName: tag.toUpperCase(),
    id: '',
    className: '',
    hidden: false,
    href: '',
    target: '',
    rel: '',
    title: '',
    attrs,
    children: [],
    _text: '',
    _innerHTML: '',
    querySelectorAll: () => [],
    setAttribute(k, v) { attrs[k] = String(v); },
    getAttribute(k) { return Object.hasOwn(attrs, k) ? attrs[k] : null; },
    appendChild(child) {
      this.children.push(child);
      return child;
    },
    replaceChildren(...items) {
      this.children = [];
      this._text = '';
      for (const item of items) this.children.push(item);
    },
  };
  Object.defineProperty(node, 'textContent', {
    get() {
      if (this.children.length) return this.children.map((c) => c.textContent).join('');
      return this._text;
    },
    set(v) {
      this.children = [];
      this._text = String(v ?? '');
    },
  });
  Object.defineProperty(node, 'innerHTML', {
    get() { return this._innerHTML; },
    set(v) {
      if (forbidInnerHTML) throw new Error('innerHTML is forbidden on #' + this.id);
      this._innerHTML = String(v ?? '');
    },
  });
  return node;
}

function findNodes(root, pred, acc = []) {
  if (!root || typeof root !== 'object') return acc;
  if (pred(root)) acc.push(root);
  for (const c of root.children || []) findNodes(c, pred, acc);
  return acc;
}

function createDoc() {
  const n = {};
  const get = (id) => {
    if (!n[id]) {
      const node = makeNode(id === 'economics' ? 'section' : 'div', { forbidInnerHTML: id === 'economics' });
      node.id = id;
      if (id === 'economics') node.hidden = true;
      n[id] = node;
    }
    return n[id];
  };
  ['stats', 'pending', 'rows', 'status', 'sync', 'intro', 'network-note', 'tbl', 'notice-inline', 'window-inline', 'economics'].forEach(get);
  const doc = {
    getElementById: get,
    querySelectorAll: () => [],
    createElement: (tag) => makeNode(tag),
    createTextNode: (text) => {
      const t = makeNode('#text');
      t.textContent = text;
      return t;
    },
  };
  return { n, doc };
}

function routedFetch(poolPayload, econPayload, { econStatus = 200, econThrow = false } = {}) {
  return async (url) => {
    if (String(url).includes('economics.json')) {
      if (econThrow) throw new Error('economics offline');
      if (econStatus !== 200 || econPayload === null) return { ok: false, status: econStatus };
      return { ok: true, status: 200, json: async () => econPayload };
    }
    return { ok: true, status: 200, json: async () => poolPayload };
  };
}

const { n: nodes, doc } = createDoc();
const api = new Function('document', 'fetch', 'setInterval', 'console',
  script + '\nreturn {render, load, loadEconomics, renderEconomics, isValidTxid, fmtApy, fmtUsd, fmtSats, pendingRealUsd, dripSourceInfo, isEconStale, keyLabel, tickerOf, isMainnet, syncWarnings, whenBinds, seq, pct, policyLine, ago, blocksSpan, production,' +
  ' open: (k) => { OPEN = k; render(); }};')(
  doc, routedFetch(feed, economicsFeed), () => 0, console);

function renderFeed(feedPayload, econPayload = null, econOpts = { econStatus: 404 }) {
  const { n, doc: d } = createDoc();
  const view = new Function('document', 'fetch', 'setInterval', 'console',
    script + '\nreturn {load, loadEconomics, open: (k) => { OPEN = k; render(); }};')(
    d, routedFetch(feedPayload, econPayload, econOpts), () => 0, console);
  return Promise.all([view.load(), view.loadEconomics()]).then(() => ({ n, view }));
}

await Promise.all([api.load(), api.loadEconomics()]);

const rows = nodes.rows.innerHTML;
const stats = nodes.stats.innerHTML;
const pending = nodes.pending.innerHTML;
const status = nodes.status.textContent;

let failures = 0;
const check = (cond, what) => {
  if (cond) console.log('ok   -', what);
  else { console.log('FAIL -', what); failures++; }
};

check(stats.includes('Network stake'), 'stat tiles render');
check(stats.includes('Notice period'), 'the notice period is shown');
const declaredPools = feed.pools.filter((p) => p.declared !== false);
check((rows.match(/<tr class="row"/g) || []).length === declaredPools.length,
  `one row per DECLARED pool (${declaredPools.length} of ${feed.pools.length} signers)`);
for (const p of feed.pools.filter((x) => x.declared === false && x.signer)) {
  check(!rows.includes(p.signer),
    'a staker that never declared is not listed as a pool');
}
check(/other staker/.test(status), 'the undeclared stakers are still counted');
check(!rows.includes('undefined') && !stats.includes('undefined'), 'nothing renders as "undefined"');
check(!rows.includes('NaN') && !stats.includes('NaN') && !pending.includes('NaN'), 'nothing renders as NaN');
check(/\d pools?,/.test(status), 'the status line renders');

// The payout column carries the standard names, never the node's prose; the
// prose is kept in the detail row, escaped.
for (const p of declaredPools) {
  const want = p.policy_in_force ? ({split:'Proportional', lottery:'Lottery', direct:'Fixed address'})[p.policy_in_force.mode] : 'None';
  check(rows.includes(`<span class="mode">${want}</span>`), `payout column says "${want}" for ${p.signer.slice(0, 8)}`);
}
check(!rows.includes('drawn by stake weight'), 'the payout column is not a paragraph');
if (declaredPools.some(p => p.policy_in_force && p.policy_in_force.commission_bp === 500)) {
  check(/>5%</.test(rows), 'a 5% fee renders as 5%');
}
if (declaredPools.some(p => !p.policy_in_force)) {
  check(/>all</.test(rows), 'a pool with no policy shows the operator keeps all');
}
// Production: a verdict in words, when the pool last produced, and its counts;
// a pool owed nothing is "not yet due", never "not producing".
const stoppedPools = declaredPools.filter(p => !p.blocks_produced && p.blocks_expected >= 3);
if (stoppedPools.length) {
  check(rows.includes('Not producing'), 'a pool producing nothing where it was owed blocks says so');
  check(/No block in the last [\d,]+ blocks \(about \d+ (minutes|hours|days)\)/.test(rows),
    'in words, with the window as a span of time');
  check(rows.includes('Delegating here earns nothing'), 'and says what that means for a delegator');
  // Below every producing pool, whatever the sort.
  const firstStopped = Math.min(...stoppedPools.map(p => rows.indexOf(p.signer)));
  const lastProducing = Math.max(-1, ...declaredPools.filter(p => p.blocks_produced > 0).map(p => rows.indexOf(p.signer)));
  check(firstStopped > lastProducing, 'a pool that is not producing sinks below every producing pool');
  // Its detail does not offer a delegate command; a producing pool's does.
  api.open(stoppedPools[0].signer);
  const detail = nodes.rows.innerHTML;
  check(detail.includes('Not offered') && !detail.includes(`delegatestake "${stoppedPools[0].signer}"`),
    'a pool that is not producing is not offered as a place to delegate');
  const live = declaredPools.find(p => p.blocks_produced > 0);
  if (live) {
    api.open(live.signer);
    const offered = nodes.rows.innerHTML;
    check(offered.includes(`delegatestake "${live.signer}"`), 'a producing pool is');
    check(offered.includes('The opening characters alone do not identify a pool'),
      'delegation is not directed at a 12 character prefix');
    check(offered.includes(live.signer.slice(0, 12)) && offered.includes(live.signer.slice(-12)),
      'the wallet instruction names both ends of the key');
    check(!offered.includes(`Pool ${live.signer.slice(0, 12)}`),
      'the wallet instruction does not name a pool by its opening twelve characters');
  }
  api.open(null);
  const split = declaredPools.find((p) => p.policy_in_force && p.policy_in_force.mode === 'split');
  if (split && split.pot && Object.keys(split.pot).length) {
    api.open(split.signer);
    const asset = Object.keys(split.pot)[0];
    check(nodes.rows.innerHTML.includes(asset.slice(0, 12) + '…' + asset.slice(-12)),
      'an asset id is shown by both ends');
    api.open(null);
  }
}
if (declaredPools.some(p => !p.blocks_produced && p.blocks_expected > 0 && p.blocks_expected < 3)) {
  check(rows.includes('No block yet'), 'a small pool owed under three blocks is not called not producing');
  check(rows.includes('not yet a sign of trouble'), 'and says why');
}
if (declaredPools.some(p => p.last_block_time)) {
  check(/Last block (just now|\d+ (minutes|hours|days) ago)/.test(rows), 'a producing pool says when it last produced');
  check(/\d+ of the last [\d,]+ blocks, about \d+ expected/.test(rows), 'with its counts in words');
}
check(api.ago(Date.now() / 1000 - 720) === '12 minutes ago', 'ago() says minutes');
check(api.ago(Date.now() / 1000 - 3 * 3600) === '3 hours ago', 'ago() says hours');
check(api.ago(Date.now() / 1000 + 30) === 'just now', 'a block stamped slightly ahead reads as just now');
check(api.blocksSpan(500, 60) === 'about 8 hours', 'blocksSpan() turns 500 blocks of 60 s into about 8 hours');
check(api.production({reliability: undefined, blocks_expected: 0}) === 'due', 'owed nothing: not yet due');
if (declaredPools.some(p => p.reliability >= 0.9)) {
  check(rows.includes('On target'), 'a pool producing its share is on target');
}
if (declaredPools.some(p => p.reliability === undefined && p.blocks_expected === 0)) {
  check(rows.includes('Not yet due'), 'a pool owed no blocks is not called offline');
}
if (declaredPools.some(p => !p.committee_ready)) {
  check(rows.includes('Cannot certify blocks'), 'a pool without a committee key is flagged');
}
// An announced change belongs above the table with a deadline.
if (declaredPools.some(p => (p.policy_pending || []).length)) {
  check(pending.includes('Announced changes'), 'a pending change is pulled to the top');
  check(/blocks \(about /.test(pending), 'the pending change carries a deadline');
  check(rows.includes('Change announced'), 'and the row is flagged');
}
if (declaredPools.some(p => (p.policy_pending||[]).some(q => q.mode === 'split'))) {
  check(pending.includes('Proportional'), 'a pending split policy is named, not called direct');
}
check(api.policyLine({mode:'split', commission_bp: 200}) === 'Proportional, 2% fee', 'policyLine names the split mode and its fee');
check(api.policyLine({mode:'lottery', commission_bp: 1050}) === 'Lottery, 10.5% fee', 'policyLine keeps a fractional fee');
check(api.policyLine({mode:'direct'}) === 'Fixed address', 'policyLine names the direct mode');

// The ticker follows the node chain. A pool key is twelve characters from each
// end, never the opening twelve alone.
{
  const page = fs.readFileSync(HERE + 'index.html', 'utf8');
  const ticker = api.tickerOf(feed.chain);
  if (ticker === 'SEQ') {
    check(stats.includes(' SEQ') && !stats.includes('tSEQ'), 'stakes use SEQ on this chain');
    check(nodes.intro.textContent.includes('Sequence token (SEQ)'), 'the intro names SEQ on this chain');
    check(nodes['network-note'].textContent === '', 'the testnet note is cleared on this chain');
    check(nodes['network-note'].hidden === true, 'the testnet note is hidden on this chain');
  } else {
    check(stats.includes(' tSEQ') && !/\d SEQ\b/.test(stats), 'stakes are in tSEQ on this chain');
    check(nodes.intro.textContent.includes('Sequence token (tSEQ'), 'the intro names tSEQ on this chain');
    check(nodes['network-note'].textContent.includes('Testnet only'), 'the testnet note stays on this chain');
  }
  const readingWarnings = api.syncWarnings(feed);
  if (!readingWarnings.length) {
    check(nodes.sync.innerHTML === '', 'a current reading shows no staleness banner');
  } else {
    check(nodes.sync.innerHTML.includes('class="syncwarn"'), 'this reading shows the staleness banner');
    for (const warning of readingWarnings) {
      check(nodes.sync.innerHTML.includes(warning), 'the banner includes a warning from this reading');
    }
  }
  for (const p of declaredPools) {
    if (String(p.signer).length <= 24) continue;
    check(rows.includes(api.keyLabel(p.signer)),
      `a pool row shows both ends of ${p.signer.slice(0, 8)}`);
    check(!rows.includes(`>${p.signer.slice(0, 12)}…<`),
      `a pool row is not labelled only by the opening of ${p.signer.slice(0, 8)}`);
  }
  for (const p of declaredPools.filter((p) => (p.policy_pending || []).length)) {
    check(pending.includes(p.signer), `the notice includes the full key of ${p.signer.slice(0, 8)}`);
    check(pending.includes(api.keyLabel(p.signer)),
      `the notice names both ends of ${p.signer.slice(0, 8)}`);
  }
  check(page.includes('<h3>From the web wallet</h3>') && page.includes('More &rarr; Stake'),
    'the Delegate section starts with the web wallet');
  check(page.includes('Sequence token (tSEQ'), 'the page introduces the token by its name');
  check(page.includes('opening characters alone do not identify a pool'),
    'the page tells a delegator not to match a pool by its opening');
  check(!page.includes('const TICKER'), 'the ticker is not a hardcoded constant');
  check(!page.includes('const shortKey'), 'there is no twelve-character key label');
  check(page.includes("chain === 'sequentia'"), 'mainnet is the sequentia chain name');
  check(api.keyLabel('039b14904955aa' + '0'.repeat(52)) === '039b14904955…000000000000',
    'a pool key is shown by its first and last twelve characters');
  check(api.keyLabel('abcdef') === 'abcdef', 'a short id is left whole');
  check(api.tickerOf('sequentia') === 'SEQ' && api.isMainnet('sequentia'), 'the sequentia chain is SEQ');
  check(api.tickerOf('main') === 'SEQ' && api.isMainnet('main'), 'a chain named main is SEQ');
  check(api.tickerOf('test') === 'tSEQ' && !api.isMainnet('test'), 'the test chain is tSEQ');
  check(api.tickerOf('regtest') === 'tSEQ', 'regtest is tSEQ');
  check(api.tickerOf('') === 'tSEQ' && api.tickerOf(undefined) === 'tSEQ', 'a missing chain stays tSEQ');
}
check(/blocks \(about /.test(api.whenBinds(1440, feed.block_seconds)), 'whenBinds renders a deadline');
check(api.seq(100000000) === '1', 'seq() renders 1e8 atoms as 1');
check(api.seq(277499999990000) === '2.77M', 'seq() abbreviates millions');

// The empty board is the state the live chain is in until someone declares, so
// it has to explain itself rather than look broken or look like an empty network.
{
  const emptyFeed = { ...FIXTURE, declared_pools: 0, stakers: 3,
                      pools: FIXTURE.pools.map((p) => ({ ...p, declared: false })) };
  const n2 = {};
  const mk2 = (id) => (n2[id] = { id, innerHTML: '', textContent: '', className: '', querySelectorAll: () => [] });
  ['stats', 'pending', 'rows', 'status', 'tbl'].forEach(mk2);
  const api2 = new Function('document', 'fetch', 'setInterval', 'console',
    script + '\nreturn {render, load};')(
    { getElementById: (id) => n2[id] || mk2(id), querySelectorAll: () => [] },
    async () => ({ ok: true, json: async () => emptyFeed }), () => 0, console);
  await api2.load();
  const empty = n2.rows.innerHTML;
  check(empty.includes('No pools yet'), 'an empty board says why it is empty');
  // How to appear is the desktop wallet's Staking tab, not a command: the UI
  // exists, so the page should not teach the CLI first.
  check(/Staking/.test(empty) && /Run a staking pool/.test(empty),
    'and says how an operator appears on it, via the wallet');
  check(empty.includes('3 stakers produce blocks'), 'and does not imply the network is empty');
  check(!empty.includes('undefined') && !empty.includes('NaN'), 'the empty state renders cleanly');
}

// Sync warnings. Exact edges (ten intervals, two headers, ninety seconds) are
// asserted against the feed in the Python tests; here the page has to render
// each reason, and stay quiet when the node is caught up.
{
  const t = Date.now() / 1000;
  const base = {
    chain: 'test', blocks: 10, headers: 10, height: 10,
    initialblockdownload: false, tip_time: t, generated_at: t,
    block_seconds: 60, synced: true, stale: false,
  };
  check(api.syncWarnings(base).length === 0, 'a current node produces no sync warning');
  check(api.syncWarnings({ ...base, initialblockdownload: true }).some((m) => /downloading blocks/.test(m)),
    'initial block download is a warning');
  check(api.syncWarnings({ ...base, headers: 12 }).length === 0, 'two headers ahead is still caught up');
  check(api.syncWarnings({ ...base, headers: 13 }).some((m) => /behind the headers/.test(m)),
    'three headers ahead is behind');
  check(api.syncWarnings({ ...base, height: 8, blocks: 10, headers: 10 }).length === 0,
    'a pool list two blocks behind the tip is still current');
  check(api.syncWarnings({ ...base, height: 96000, blocks: 96100, headers: 96100 })
    .some((m) => /pool list does not match/.test(m)),
    'a pool list behind the tip is a warning when blocks and headers agree');
  check(api.syncWarnings({ ...base, height: 12, blocks: 10, headers: 10 }).length === 0,
    'a pool list two blocks ahead of the tip is still current');
  check(api.syncWarnings({ ...base, height: 13, blocks: 10, headers: 10 })
    .some((m) => /pool list does not match/.test(m)),
    'a pool list further ahead than the tip is a warning');
  check(api.syncWarnings({ ...base, tip_time: t + 30 }).length === 0,
    'a tip a few seconds ahead is current');
  check(api.syncWarnings({ ...base, tip_time: t + 7200 }).length === 0,
    'a tip two hours ahead is the limit');
  check(api.syncWarnings({ ...base, tip_time: t + 7201 }).some((m) => /tip this node reports is stale/.test(m)),
    'a tip further ahead than two hours is stale');
  check(api.syncWarnings({ ...base, generated_at: t + 7200 }).length === 0,
    'a reading two hours ahead is the limit');
  check(api.syncWarnings({ ...base, generated_at: t + 7201 }).some((m) => /clock is ahead/.test(m)),
    'a reading further ahead than two hours is stale');
  check(api.syncWarnings({ ...base, tip_time: t - 9 * 60 }).length === 0, 'a recent tip is current');
  check(api.syncWarnings({ ...base, tip_time: t - 11 * 60 }).some((m) => /tip this node reports is stale/.test(m)),
    'a tip older than ten intervals is stale');
  check(api.syncWarnings({ ...base, generated_at: t - 30 }).length === 0, 'a reading thirty seconds old is current');
  check(api.syncWarnings({ ...base, generated_at: t - 120 }).some((m) => /reading is old/.test(m)),
    'a reading two minutes old is flagged');
  check(api.syncWarnings({ ...base, synced: true, stale: false, generated_at: t - 120 })
    .some((m) => /reading is old/.test(m)),
    'an old reading is flagged even when the cached flag says synced');
  check(api.syncWarnings({
    ...base, blocks: null, headers: null, tip_time: null, initialblockdownload: null, synced: false,
  }).some((m) => /not fully synced/.test(m)), 'an explicit unsynced flag is a warning');
  check(api.syncWarnings({
    chain: 'test', height: 10, block_seconds: 60, generated_at: t,
  }).length === 0, 'a feed without sync fields is not called unsynced by itself');

  const ibd = await renderFeed({ ...FIXTURE, initialblockdownload: true, synced: false, stale: true });
  check(ibd.n.sync.innerHTML.includes('still downloading blocks'), 'IBD renders a banner');
  check(ibd.n.sync.innerHTML.includes('all-clear'), 'the banner says a missing notice is not an all-clear');

  const lag = await renderFeed({
    ...FIXTURE, blocks: 96000, headers: 96003, height: 96000, synced: true, stale: false,
    tip_time: Math.floor(Date.now() / 1000),
  });
  check(lag.n.sync.innerHTML.includes('behind the headers'),
    'header lag renders a banner even when the flag says synced');

  const snap = await renderFeed({
    ...FIXTURE, height: 96000, blocks: 96100, headers: 96100, synced: true, stale: false,
    tip_time: Math.floor(Date.now() / 1000),
    generated_at: Math.floor(Date.now() / 1000),
  });
  check(snap.n.sync.innerHTML.includes('pool list does not match'),
    'a lagging pool snapshot renders the banner even when blocks match headers');
  check(snap.n.sync.innerHTML.includes('class="syncwarn"'),
    'the lagging snapshot uses the staleness banner');

  const oldTip = await renderFeed({
    ...FIXTURE, tip_time: Math.floor(Date.now() / 1000) - 11 * 60, synced: true, stale: false,
  });
  check(oldTip.n.sync.innerHTML.includes('chain tip this node reports is stale'), 'a stale tip renders a banner');

  const oldRead = await renderFeed({
    ...FIXTURE, generated_at: Math.floor(Date.now() / 1000) - 120, synced: true, stale: false,
    tip_time: Math.floor(Date.now() / 1000),
  });
  check(oldRead.n.sync.innerHTML.includes('reading is old'), 'an old reading renders a banner');

  const main = await renderFeed({ ...FIXTURE, chain: 'sequentia' });
  check(main.n.stats.innerHTML.includes(' SEQ') && !main.n.stats.innerHTML.includes('tSEQ'),
    'mainnet stakes are in SEQ');
  check(main.n.intro.textContent.includes('Sequence token (SEQ)'), 'the intro names SEQ on mainnet');
  check(main.n['network-note'].textContent === '', 'the testnet note is removed on mainnet');
  check(main.n['network-note'].hidden === true, 'the testnet note is hidden on mainnet');

  const namedMain = await renderFeed({ ...FIXTURE, chain: 'main' });
  check(namedMain.n.intro.textContent.includes('(SEQ)'), 'a chain named main uses SEQ');

  const victim = '02' + 'ab'.repeat(32);
  const lookalike = '02ababababab' + 'cd'.repeat(21) + 'ef'.repeat(6);
  check(lookalike.length === 66 && lookalike.slice(0, 12) === victim.slice(0, 12)
    && lookalike.slice(-12) !== victim.slice(-12), 'a lookalike shares only the opening');
  check(api.keyLabel(victim) !== api.keyLabel(lookalike), 'a shared opening does not produce the same label');
  const clash = await renderFeed({
    ...FIXTURE,
    pools: FIXTURE.pools.concat([{
      signer: lookalike,
      declared: false,
      weight: 1, own_weight: 1, delegated_weight: 0,
      delegators: 0, network_share: 0, eligible: false, committee_ready: false,
      blocks_produced: 0, blocks_expected: 0,
      payout: 'no policy committed: this pool keeps everything the blocks it produces earn',
      policy_pending: [],
    }]),
  });
  check(clash.n.rows.innerHTML.includes('Same opening as another signer'),
    'a shared opening is badged on the row');
  check(clash.n.pending.innerHTML.includes(victim), 'the notice shows the full key of the pool that announced');
  check(clash.n.pending.innerHTML.includes('Another signer opens with the same characters'),
    'the notice says the opening is not unique');
  check(!clash.n.rows.innerHTML.includes(lookalike), 'an undeclared lookalike is not listed as a pool');
  const fixtureDeclared = FIXTURE.pools.filter((p) => p.declared !== false).length;
  check((clash.n.rows.innerHTML.match(/<tr class="row"/g) || []).length === fixtureDeclared,
    'the lookalike does not add a row');
}

{
  const realNow = Date.now;
  let nowMs = realNow();
  Date.now = () => nowMs;
  try {
    const freshAt = Math.floor(nowMs / 1000);
    let calls = 0;
    const { n, doc: d } = createDoc();
    const view = new Function('document', 'fetch', 'setInterval', 'console',
      script + '\nreturn {load};')(
      d,
      async (url) => {
        if (String(url).includes('economics.json')) return { ok: false, status: 404 };
        calls += 1;
        if (calls > 1) throw new Error('network down');
        return {
          ok: true,
          json: async () => ({ ...FIXTURE, generated_at: freshAt, tip_time: freshAt, synced: true, stale: false }),
        };
      },
      () => 0, console);
    for (let i = 0; i < 20 && !String(n.status.textContent).includes('pool'); i++) {
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    check(n.sync.innerHTML === '', 'a fresh reading shows no staleness banner');
    check(calls === 1, 'the first load fetched the feed');
    nowMs += 120 * 1000;
    await view.load();
    check(n.sync.innerHTML.includes('reading is old'),
      'a failed refresh checks the cached reading against the clock');
    check(n.status.textContent.includes('Could not refresh'),
      'a failed refresh still says the last reading is showing');
    check(n.status.className.includes('err'), 'a failed refresh marks the status as an error');
    check(calls === 2, 'the failed refresh kept the cached payload');
  } finally {
    Date.now = realNow;
  }
}

{
  const evil = '<img src=x onerror=alert(1)>';
  const signer = '02' + 'ab'.repeat(32);
  const xss = await renderFeed({
    ...FIXTURE,
    network_weight: evil,
    min_stake: evil,
    notice_blocks: evil,
    window: evil,
    height: 96000,
    declared_pools: 1,
    stakers: 1,
    pools: [{
      signer,
      declared: true,
      weight: evil,
      own_weight: evil,
      delegated_weight: evil,
      delegators: evil,
      network_share: evil,
      eligible: true,
      committee_ready: true,
      blocks_produced: evil,
      blocks_expected: 10,
      reliability: 0.5,
      last_block_height: evil,
      last_block_time: Math.floor(Date.now() / 1000) - 120,
      payout: evil,
      policy_in_force: { activation: evil, mode: 'split', commission_bp: evil },
      policy_pending: [{ activation: evil, mode: 'lottery', commission_bp: evil, blocks_away: evil }],
      pot: { ['ab'.repeat(32)]: evil },
      pot_outputs: evil,
    }],
  });
  xss.view.open(signer);
  const html = xss.n.rows.innerHTML + xss.n.pending.innerHTML + xss.n.stats.innerHTML;
  check(!html.includes(evil), 'a feed string is not written into the page raw');
  check(html.includes('&lt;img'), 'a feed string is escaped where it is shown');
  check(/style="width:\d+(\.\d+)?%"/.test(xss.n.rows.innerHTML), 'the meter width is a number');
}

// Ecosystem economics & staker APY panel checks (against fixture or --live).
{
  const econNode = nodes.economics;
  const econText = econNode.textContent;
  check(econNode.hidden === false, 'economics panel becomes visible when economics.json is ok');
  check(econText.includes('Ecosystem economics & staker APY'), 'economics heading renders');
  check(!econText.includes('undefined') && !econText.includes('NaN'), 'economics panel renders no undefined or NaN');

  // Headline real APY & breakdown chips
  const bigNodes = findNodes(econNode, (x) => x.className === 'econ-apy-big');
  const secNodes = findNodes(econNode, (x) => x.className === 'econ-apy-sec');
  check(bigNodes.length === 1 && bigNodes[0].textContent === api.fmtApy(economicsFeed.real_apy_pct.accrued_24h_run_rate),
    'headline 24h accrued run-rate APY shows real_apy_pct.accrued_24h_run_rate');
  check(secNodes.length === 1 && secNodes[0].textContent === api.fmtApy(economicsFeed.real_apy_pct.distributed_24h),
    'headline 24h distributed APY shows real_apy_pct.distributed_24h');
  check(econText.includes('SeqDEX 0.05%') && econText.includes('Levo 4.0%') && econText.includes('Base Tx Fees'),
    'APY breakdown chips render SeqDEX 0.05%, Levo 4.0%, and Base Tx Fees');

  // Simulated Levo separation: never mixed into headline APY
  const simNotes = findNodes(econNode, (x) => x.className === 'econ-sim-note');
  const simComp = economicsFeed.simulated_total_apy_pct && economicsFeed.simulated_total_apy_pct.levo_simulated_component_24h;
  if (simComp > 0) {
    check(simNotes.length === 1 && simNotes[0].textContent.includes('Simulated (excluded)'),
      'simulated Levo APY is shown only in an explicitly labeled secondary note');
    check(bigNodes[0].textContent !== api.fmtApy(economicsFeed.simulated_total_apy_pct.accrued_24h_run_rate),
      'headline real APY is never conflated with simulated_total_apy_pct');
  }

  // All 6 active block-fee assets & staked TVL
  for (const sym of ['USDX', 'EURX', 'GOLD', 'SILVR', 'OILX', 'tSEQ']) {
    check(econText.includes(sym), `block-fee asset ${sym} renders`);
  }
  check(econText.includes('Staked TVL') && econText.includes(api.fmtUsd(economicsFeed.staking.staked_tvl_usd)),
    'staked TVL renders');

  // Explorer links for confirmed drips
  const links = findNodes(econNode, (x) => x.tagName === 'A');
  const seqLinks = links.filter((a) => a.href.startsWith('https://sequentiatestnet.com/explorer/tx/'));
  const confirmedDrips = (economicsFeed.recent_drips || []).filter((d) => d.confirmed === true || d.status === 'confirmed');
  if (confirmedDrips.length) {
    check(seqLinks.length > 0, 'confirmed fee drips link to the Sequentia testnet explorer');
    check(seqLinks.every((a) => /^https:\/\/sequentiatestnet\.com\/explorer\/tx\/[0-9a-f]{64}$/i.test(a.href) && a.rel === 'noopener noreferrer'),
      'all Sequentia drip links carry validated 64-hex txids and safe rel');
  }

  // Native Bitcoin L1 staker payouts
  check(econText.includes('Native Bitcoin L1 staker payouts'), 'BTC L1 payout section renders');
  check(econText.includes('tb1q...') && econText.includes('P2WPKH'), 'BTC L1 section notes direct tb1q... P2WPKH payouts');
  check(econText.includes(api.fmtSats(economicsFeed.btc_l1_payout.caps.max_batch_sats))
    && econText.includes(api.fmtSats(economicsFeed.btc_l1_payout.caps.max_day_sats)),
    'BTC L1 batch and daily caps render');
  const btcLinks = links.filter((a) => a.href.startsWith('https://mempool.space/testnet4/tx/'));
  if ((economicsFeed.btc_l1_payout.recent_batches || []).length) {
    check(btcLinks.length > 0, 'BTC L1 payout batches link to mempool.space/testnet4');
    check(btcLinks.every((a) => /^https:\/\/mempool\.space\/testnet4\/tx\/[0-9a-f]{64}$/i.test(a.href) && a.rel === 'noopener noreferrer'),
      'all BTC L1 batch links carry validated 64-hex txids and safe rel');
  } else {
    check(econText.includes('No testnet4 BTC payout batches sent yet'), 'empty BTC batch list degrades cleanly');
  }
}

// Simulated note hidden when levo_simulated_component_24h is 0
{
  const noSim = {
    ...ECONOMICS_FIXTURE,
    simulated_total_apy_pct: {
      distributed_24h: ECONOMICS_FIXTURE.real_apy_pct.distributed_24h,
      distributed_7d: ECONOMICS_FIXTURE.real_apy_pct.distributed_7d,
      accrued_24h_run_rate: ECONOMICS_FIXTURE.real_apy_pct.accrued_24h_run_rate,
      levo_simulated_component_24h: 0,
    },
    btc_l1_payout: { ...ECONOMICS_FIXTURE.btc_l1_payout, enabled: false, recent_batches: [] },
  };
  const res = await renderFeed(FIXTURE, noSim, { econStatus: 200 });
  const simNotes = findNodes(res.n.economics, (x) => x.className === 'econ-sim-note');
  check(simNotes.length === 0, 'simulated note is omitted when levo_simulated_component_24h is 0');
  check(res.n.economics.textContent.includes('Disabled'), 'disabled BTC L1 payout shows Disabled badge');
  check(res.n.economics.textContent.includes('No testnet4 BTC payout batches sent yet'), 'empty BTC batches show empty notice');
}

// Graceful degradation on 404, network error, and price_status !== "ok"
{
  const e404 = await renderFeed(FIXTURE, null, { econStatus: 404 });
  check(e404.n.economics.hidden === true, 'economics section stays hidden on 404');
  check(e404.n.rows.innerHTML.includes('<tr class="row"'), 'pool board still renders on economics 404');

  const eNet = await renderFeed(FIXTURE, null, { econThrow: true });
  check(eNet.n.economics.hidden === true, 'economics section stays hidden on network error');
  check(eNet.n.rows.innerHTML.includes('<tr class="row"'), 'pool board still renders on economics network error');

  const badPrice = await renderFeed(FIXTURE, {
    ...ECONOMICS_FIXTURE,
    price_status: 'error: http://secret-oracle:9999 <script>alert(1)</script>',
  }, { econStatus: 200 });
  check(badPrice.n.economics.hidden === false, 'degraded price_status renders a clean degraded notice');
  check(badPrice.n.economics.textContent.includes('Price feed degraded'), 'degraded price_status explains metrics are paused');
  check(!badPrice.n.economics.textContent.includes('secret-oracle'), 'raw price_status error detail is never leaked');
  check(!badPrice.n.economics.textContent.includes('2.14%'), 'APY percentages are withheld when price_status is not ok');
  check(!badPrice.n.economics.textContent.includes('$5.38'), 'drip USD values are withheld when price_status is not ok');
  check(badPrice.n.economics.textContent.includes('Native Bitcoin L1 staker payouts'),
    'price-independent BTC L1 payout card still renders when price_status is degraded');
  check(badPrice.n.economics.textContent.includes('Recent confirmed coinbase fee drips'),
    'confirmed coinbase drips still render when price_status is degraded');
  const degLinks = findNodes(badPrice.n.economics, (x) => x.tagName === 'A');
  check(degLinks.some((a) => a.href.startsWith('https://sequentiatestnet.com/explorer/tx/')),
    'confirmed drip explorer links remain available when price_status is degraded');
  check(degLinks.some((a) => a.href.startsWith('https://mempool.space/testnet4/tx/')),
    'BTC L1 batch mempool links remain available when price_status is degraded');
  check(badPrice.n.rows.innerHTML.includes('<tr class="row"'), 'pool board still renders when price_status is degraded');
}

// Strict real vs simulated per-asset separation & pending queue exclusion
{
  const realByAsset = {
    USDX: { amount: 1.00033083, usd: 1.000331 },
    EURX: { amount: 0.18873405, usd: 0.201776 },
    GOLD: { amount: 5.659e-5, usd: 0.206101 },
    SILVR: { amount: 0.01103287, usd: 0.467463 },
    OILX: { amount: 0.1245165, usd: 10.105759 },
    tSEQ: { amount: 32.75752544, usd: 5.768239 },
  };
  const realSum = Object.values(realByAsset).reduce((s, x) => s + x.usd, 0);
  const withRealByAsset = {
    ...ECONOMICS_FIXTURE,
    distributed: {
      ...ECONOMICS_FIXTURE.distributed,
      '24h': {
        ...ECONOMICS_FIXTURE.distributed['24h'],
        real_total_usd: Number(realSum.toFixed(6)),
        real_by_asset: realByAsset,
      },
    },
    accrued_24h: {
      ...ECONOMICS_FIXTURE.accrued_24h,
      real_by_asset: realByAsset,
    },
    pending: {
      total_usd: 15.05,
      by_asset: {
        USDX: { amount: 10.0, usd: 10.0, by_source_atoms: { seqdex_5bps: 0, levo_simulated_400bps: 1000000000 }, drip_status: 'active' },
        EURX: { amount: 5.0, usd: 5.0, real_atoms: 100000000, atoms: 500000000, drip_status: 'active' },
        GOLD: { amount: 0, usd: 0, drip_status: 'active' },
        SILVR: { amount: 0.001, usd: 0.05, real_usd: 0.05, drip_status: 'active' },
        OILX: { amount: 0, usd: 0, drip_status: 'active' },
        tSEQ: { amount: 0, usd: 0, drip_status: 'active' },
      },
    },
  };
  const rReal = await renderFeed(FIXTURE, withRealByAsset, { econStatus: 200 });
  check(!rReal.n.economics.textContent.includes('incl. simulated'),
    'no incl. simulated label when real_by_asset is provided');
  const assetTiles = findNodes(rReal.n.economics, (x) => x.className === 'econ-asset');
  check(assetTiles.length === 6, '6 per-asset tiles render');
  const tileDistSum = assetTiles.reduce((sum, tile) => {
    const vals = findNodes(tile, (x) => x.className === 'econ-asset-val');
    const num = parseFloat(vals[0].textContent.replace(/[$,]/g, ''));
    return sum + num;
  }, 0);
  check(Math.abs(tileDistSum - realSum) < 0.03,
    `with real_by_asset populated, 6 per-asset tile USD values sum to real_total_usd (${tileDistSum.toFixed(2)} vs ${realSum.toFixed(2)})`);
  check(rReal.n.economics.textContent.includes('$1.05'),
    'pending drip queue excludes simulated Levo atoms (only $1.00 EURX real_atoms + $0.05 SILVR real_usd = $1.05)');
  check(!rReal.n.economics.textContent.includes('$15.05'),
    'simulated Levo pending USD never inflates pending drip queue');

  // Legacy feed without real_by_asset + simulated_only_usd > 0 must show explicit incl. simulated label
  const rLegacy = await renderFeed(FIXTURE, ECONOMICS_FIXTURE, { econStatus: 200 });
  check(rLegacy.n.economics.textContent.includes('incl. simulated'),
    'legacy feed without real_by_asset and simulated_only_usd > 0 renders explicit incl. simulated label');
}

// Staleness detection (generated_at > 600s and repeated refresh failures), out-of-order fetch guard,
// zero TVL/height, zero active assets, BTC non-paid batch statuses, mobile data-l, and prototype safety
{
  const staleEcon = {
    ...ECONOMICS_FIXTURE,
    generated_at: Math.floor(Date.now() / 1000) - 900,
  };
  const rStale = await renderFeed(FIXTURE, staleEcon, { econStatus: 200 });
  check(rStale.n.economics.textContent.includes('Stale feed'),
    'economics feed older than 600s renders Stale feed warning badge');

  // Repeated refresh failures after initial load trigger Stale feed
  {
    const { n, doc: d } = createDoc();
    let econCalls = 0;
    const view = new Function('document', 'fetch', 'setInterval', 'console',
      script + '\nreturn {load, loadEconomics};')(
      d,
      async (url) => {
        if (String(url).includes('economics.json')) {
          econCalls += 1;
          if (econCalls === 1) return { ok: true, status: 200, json: async () => ECONOMICS_FIXTURE };
          throw new Error('timeout');
        }
        return { ok: true, status: 200, json: async () => FIXTURE };
      },
      () => 0, console);
    await new Promise((r) => setTimeout(r, 10));
    check(!n.economics.textContent.includes('Stale feed'), 'fresh loaded feed has no Stale feed badge');
    await view.loadEconomics(); // fail #1
    await view.loadEconomics(); // fail #2
    check(n.economics.textContent.includes('Stale feed'),
      'repeated refresh failures after initial load surface Stale feed warning badge');
  }

  // Monotonic reqId prevents slow older fetch from overwriting newer ECON state
  {
    const { n, doc: d } = createDoc();
    let resolveSlow;
    let callNum = 0;
    const slowPayload = { ...ECONOMICS_FIXTURE, real_apy_pct: { ...ECONOMICS_FIXTURE.real_apy_pct, accrued_24h_run_rate: 9.99 } };
    const fastPayload = { ...ECONOMICS_FIXTURE, real_apy_pct: { ...ECONOMICS_FIXTURE.real_apy_pct, accrued_24h_run_rate: 3.21 } };
    const view = new Function('document', 'fetch', 'setInterval', 'console',
      script + '\nreturn {loadEconomics};')(
      d,
      (url) => {
        if (String(url).includes('economics.json')) {
          callNum += 1;
          if (callNum === 1) return new Promise((res) => { resolveSlow = () => res({ ok: true, status: 200, json: async () => slowPayload }); });
          return Promise.resolve({ ok: true, status: 200, json: async () => fastPayload });
        }
        return Promise.resolve({ ok: true, status: 200, json: async () => FIXTURE });
      },
      () => 0, console);
    await view.loadEconomics(); // call #2 (fast) wins
    resolveSlow(); // call #1 (slow) resolves late
    await new Promise((r) => setTimeout(r, 10));
    check(n.economics.textContent.includes('3.21%') && !n.economics.textContent.includes('9.99%'),
      'monotonic econReqId prevents slow out-of-order fetch from overwriting newer state');
  }

  // Zero TVL / height, zero active assets, levo_real_400bps in accrued sub-line, and BTC batch status fidelity
  const edgeEcon = {
    ...ECONOMICS_FIXTURE,
    staking: { ...ECONOMICS_FIXTURE.staking, height: 0, staked_tvl_usd: 0 },
    accrued_24h: {
      ...ECONOMICS_FIXTURE.accrued_24h,
      by_source_usd: { seqdex_5bps: 50, levo_real_400bps: 12.5, base_tx_fees: 1.0 },
    },
    pending: {
      total_usd: 0,
      by_asset: {
        USDX: { amount: 0, usd: 0, drip_status: 'awaiting_funding' },
        EURX: { amount: 0, usd: 0, drip_status: 'awaiting_funding' },
        GOLD: { amount: 0, usd: 0, drip_status: 'awaiting_funding' },
        SILVR: { amount: 0, usd: 0, drip_status: 'awaiting_funding' },
        OILX: { amount: 0, usd: 0, drip_status: 'awaiting_funding' },
        tSEQ: { amount: 0, usd: 0, drip_status: 'awaiting_funding' },
      },
    },
    btc_l1_payout: {
      ...ECONOMICS_FIXTURE.btc_l1_payout,
      recent_batches: [
        { txid: 'aa'.repeat(32), status: 'confirmed', total_sats: 50000, recipient_count: 3, ts: Math.floor(Date.now() / 1000) - 600 },
        { txid: 'bb'.repeat(32), status: 'sent', total_sats: 40000, recipient_count: 2, ts: Math.floor(Date.now() / 1000) - 300 },
        { txid: 'cc'.repeat(32), status: 'sending', total_sats: 30000, recipient_count: 2, ts: Math.floor(Date.now() / 1000) - 60 },
        { txid: 'dd'.repeat(32), status: 'failed', total_sats: 20000, recipient_count: 1, ts: Math.floor(Date.now() / 1000) - 30 },
        { txid: 'ee'.repeat(32), status: 'dropped', total_sats: 10000, recipient_count: 1, ts: Math.floor(Date.now() / 1000) - 10 },
      ],
    },
  };
  const rEdge = await renderFeed(FIXTURE, edgeEcon, { econStatus: 200 });
  const bigApy = findNodes(rEdge.n.economics, (x) => x.className === 'econ-apy-big');
  check(bigApy[0].textContent === 'n/a', 'staked_tvl_usd <= 0 displays n/a instead of 0.00%');
  check(rEdge.n.economics.textContent.includes('Height n/a') && !rEdge.n.economics.textContent.includes('Height 0'),
    'height <= 0 displays Height n/a instead of Height 0');
  check(rEdge.n.economics.textContent.includes('Levo $12.50'),
    'levo_real_400bps is shown in the 24h real accrued sub-line');
  check(rEdge.n.economics.textContent.includes('Across 6 tracked block-fee assets'),
    'pending drip queue sub-line says Across 6 tracked block-fee assets');
  const zeroActiveBadge = findNodes(rEdge.n.economics, (x) => x.textContent === '0 of 6 active');
  check(zeroActiveBadge.length === 1 && zeroActiveBadge[0].className.includes('b-warn') && !zeroActiveBadge[0].className.includes('b-ok'),
    '0 of 6 active badge uses b-warn rather than b-ok');
  const edgeBtcLinks = findNodes(rEdge.n.economics, (x) => x.tagName === 'A' && x.href.startsWith('https://mempool.space/testnet4/tx/'));
  check(edgeBtcLinks.length === 2, 'only confirmed and sent BTC batches link to mempool.space (2 of 5)');
  check(edgeBtcLinks.some((a) => a.href.endsWith('aa'.repeat(32))) && edgeBtcLinks.some((a) => a.href.endsWith('bb'.repeat(32))),
    'failed/dropped/sending BTC batches do not get mempool links');
  check(rEdge.n.economics.textContent.includes('Paid (confirmed)') && rEdge.n.economics.textContent.includes('Paid (sent)')
    && rEdge.n.economics.textContent.includes('failed') && rEdge.n.economics.textContent.includes('dropped'),
    'BTC batch statuses distinguish Paid (confirmed/sent) from failed/dropped');

  // Mobile data-l labels present on drip and BTC batch cells
  const labeledCells = findNodes(rEdge.n.economics, (x) => x.getAttribute && x.getAttribute('data-l'));
  const labels = new Set(labeledCells.map((x) => x.getAttribute('data-l')));
  for (const want of ['Asset', 'Source', 'Amount', 'USD', 'Block', 'Txid', 'Status', 'Recipients', 'Time', 'Testnet4 txid']) {
    check(labels.has(want), `mobile data-l attribute "${want}" is present on transaction cells`);
  }

  // Object.hasOwn prototype-key safety in dripSourceInfo
  const protoSrc = api.dripSourceInfo({ toString: 1, constructor: 1 });
  check(protoSrc.label === 'toString, constructor', 'dripSourceInfo uses Object.hasOwn and never resolves Object.prototype keys');
}

// Strict XSS and txid validation checks on economics.json
{
  const xssStr = '<img src=x onerror=alert(1)>';
  const maliciousEcon = {
    ...ECONOMICS_FIXTURE,
    mode: xssStr,
    pending: {
      total_usd: 1.5,
      by_asset: {
        [xssStr]: { amount: 1, usd: 1.5, drip_status: xssStr },
      },
    },
    recent_drips: [
      { txid: 'javascript:alert(1)', status: 'confirmed', confirmed: true, asset: xssStr, amount: 1, usd_value: 1, sources: { [xssStr]: 1 }, blockheight: 100 },
      { txid: 'zz'.repeat(32), status: 'confirmed', confirmed: true, asset: 'USDX', amount: 1, usd_value: 1, sources: { seqdex_5bps: 1 }, blockheight: 101 },
      { txid: 'ab'.repeat(31), status: 'confirmed', confirmed: true, asset: 'USDX', amount: 1, usd_value: 1, sources: { seqdex_5bps: 1 }, blockheight: 102 },
      { txid: 'AB'.repeat(32), status: 'confirmed', confirmed: true, asset: 'USDX', amount: 1, usd_value: 1, sources: { seqdex_5bps: 1 }, blockheight: 103 },
    ],
    btc_l1_payout: {
      ...ECONOMICS_FIXTURE.btc_l1_payout,
      recent_batches: [
        { txid: 'javascript:alert(2)', status: xssStr, total_sats: 10000, recipient_count: 1 },
        { txid: '../etc/passwd', status: 'confirmed', total_sats: 10000, recipient_count: 1 },
        { txid: '0123456789abcdef'.repeat(4), status: 'confirmed', total_sats: 20000, recipient_count: 2 },
      ],
    },
  };
  const xssEcon = await renderFeed(FIXTURE, maliciousEcon, { econStatus: 200 });
  const allLinks = findNodes(xssEcon.n.economics, (x) => x.tagName === 'A');
  check(allLinks.length === 2, 'only strictly valid 64-hex txids become links (2 of 7)');
  check(allLinks.every((a) => /^https:\/\/(sequentiatestnet\.com\/explorer|mempool\.space\/testnet4)\/tx\/[0-9a-f]{64}$/i.test(a.href)),
    'no javascript: or malformed URL ever enters an anchor href');
  check(findNodes(xssEcon.n.economics, (x) => x.tagName === 'IMG' || x.tagName === 'SCRIPT').length === 0,
    'XSS strings never create DOM elements in the economics panel');
  check(xssEcon.n.economics.textContent.includes('invalid txid'), 'invalid txids render safely as plain placeholder text');
  check(api.isValidTxid('a'.repeat(64)) && api.isValidTxid('F'.repeat(64)), 'isValidTxid accepts 64-char hex');
  check(!api.isValidTxid('a'.repeat(63)) && !api.isValidTxid('a'.repeat(65)) && !api.isValidTxid('g'.repeat(64)) && !api.isValidTxid('javascript:alert(1)'),
    'isValidTxid rejects non-64-hex strings');
}

console.log(failures ? `\n${failures} FAILED` : '\nPAGE RENDER OK');
process.exit(failures ? 1 : 0);
