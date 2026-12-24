// Copyright (c) 2026 The Sequentia developers
// Distributed under the MIT software license, see the accompanying
// file COPYING or http://www.opensource.org/licenses/mit-license.php.
//
// Render the board page's own JavaScript against a feed and verify every UI
// state, calculation, connector capability path, and safety invariant.
//   node test_page_render.mjs        (fixture, no network)
//   node test_page_render.mjs --live (against the deployed feed)

import fs from 'fs';
import { execFileSync } from 'child_process';

const HERE = new URL('.', import.meta.url).pathname;
const LIVE = process.argv.includes('--live');
const FEED_URL = 'https://sequentiatestnet.com/pools/pools.json';
const ECON_URL = 'https://sequentiatestnet.com/pools/economics.json';

const ASSET_IDS = {
  USDX: '2a515539da5e6a60caa7766ecd65bac0c10d15717ddd2088844ba58f4d04b9de',
  EURX: 'e39685e718516156679088d9400d11a1eb82bf7cc27c5b9f5a614b8c91246d13',
  GOLD: '3a0f9192219db59f8d7f87d93ac6311095dfe1255d149727b87baaa7d2cc71a1',
  SILVR: '57dfa6b0eff594cc3ef1de5555e0526d1eb5590289e014e7663b292edcd63f48',
  OILX: '4dfe69c334a9cdf4005ddf3889bba1bc397703fa8da669254877f3209caf7c8f',
  tSEQ: 'c8eccacf0953e1931cd31e434d8319101cc36e6c38b0e2104d8687552fae3e40',
};

const FIXTURE = {
  height: 267200,
  network_weight: 8000000000000,
  min_stake: 4000000000000,
  notice_blocks: 1440,
  block_seconds: 60,
  window: 500,
  declared_pools: 5,
  stakers: 6,
  generated_at: Math.floor(Date.now() / 1000),
  chain: 'test',
  blocks: 267200,
  headers: 267200,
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
      last_block_height: 267198, last_block_time: Math.floor(Date.now() / 1000) - 720,
      payout: 'pays one delegator per block, drawn by stake weight ... commission 5.00%',
      policy_in_force: { activation: 103300, mode: 'lottery', commission_bp: 500 },
      policy_pending: [{ activation: 270000, mode: 'split', commission_bp: 1000, blocks_away: 2800 }],
      pot: {},
      pot_outputs: 0,
    },
    {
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
      last_block_height: 267190, last_block_time: Math.floor(Date.now() / 1000) - 3 * 3600,
      payout: 'pays every delegator its exact proportional share (split): rewards pool up on-chain',
      policy_in_force: { activation: 134900, mode: 'split', commission_bp: 200 },
      policy_pending: [],
      pot: {
        [ASSET_IDS.EURX]: 0.85,
        [ASSET_IDS.tSEQ]: 12.5,
        ['5a'.repeat(32)]: 0.00012345,
      },
      pot_outputs: 3,
    },
    {
      signer: '03' + '77'.repeat(32),
      declared: true,
      weight: 800000000000, own_weight: 800000000000, delegated_weight: 0,
      delegators: 0, network_share: 0.1, eligible: true, committee_ready: true,
      blocks_produced: 0, blocks_expected: 50.0, reliability: 0,
      payout: 'no policy committed: this pool keeps everything the blocks it produces earn',
      policy_pending: [],
    },
    {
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
  started_at: Math.floor(Date.now() / 1000) - 10800, // 3h uptime (< 7d)
  mode: 'multi-asset-block-fee-drip',
  price_status: 'ok',
  staking: {
    height: 267188,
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
        USDX: { asset_id: ASSET_IDS.USDX, amount: 11.00033083, usd: 11.000331 },
        EURX: { asset_id: ASSET_IDS.EURX, amount: 0.18873405, usd: 0.201776 },
        GOLD: { asset_id: ASSET_IDS.GOLD, amount: 5.659e-5, usd: 0.206101 },
        SILVR: { asset_id: ASSET_IDS.SILVR, amount: 0.01103287, usd: 0.467463 },
        OILX: { asset_id: ASSET_IDS.OILX, amount: 0.1245165, usd: 10.105759 },
        tSEQ: { asset_id: ASSET_IDS.tSEQ, amount: 32.75752544, usd: 5.748017 },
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
      USDX: { asset_id: ASSET_IDS.USDX, amount: 11.00033083, usd: 11.000331 },
      EURX: { asset_id: ASSET_IDS.EURX, amount: 15.91380391, usd: 17.013448 },
      GOLD: { asset_id: ASSET_IDS.GOLD, amount: 0.00169398, usd: 6.169475 },
      SILVR: { asset_id: ASSET_IDS.SILVR, amount: 0.18101098, usd: 7.669435 },
      OILX: { asset_id: ASSET_IDS.OILX, amount: 0.29915355, usd: 24.279302 },
      tSEQ: { asset_id: ASSET_IDS.tSEQ, amount: 140.24231938, usd: 24.60855 },
    },
  },
  pending: {
    total_usd: 0.028746,
    by_asset: {
      USDX: { asset_id: ASSET_IDS.USDX, amount: 0.0, usd: 0.0, drip_status: 'active' },
      EURX: { asset_id: ASSET_IDS.EURX, amount: 0.0, usd: 0.0, drip_status: 'active' },
      GOLD: { asset_id: ASSET_IDS.GOLD, amount: 0.0, usd: 0.0, drip_status: 'active' },
      SILVR: { asset_id: ASSET_IDS.SILVR, amount: 0.00067844, usd: 0.028746, drip_status: 'active' },
      OILX: { asset_id: ASSET_IDS.OILX, amount: 0.0, usd: 0.0, drip_status: 'active' },
      tSEQ: { asset_id: ASSET_IDS.tSEQ, amount: 0.0, usd: 0.0, drip_status: 'active' },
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

// Strict global write-trap DOM: EVERY node throws on innerHTML or insertAdjacentHTML.
function makeNode(tag) {
  const attrs = {};
  const style = {};
  const node = {
    tagName: tag.toUpperCase(),
    id: '',
    className: '',
    hidden: false,
    disabled: false,
    href: '',
    target: '',
    rel: '',
    title: '',
    type: '',
    value: '',
    selected: false,
    style,
    attrs,
    children: [],
    _text: '',
    onclick: null,
    onchange: null,
    oninput: null,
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
    insertAdjacentHTML() {
      throw new Error('insertAdjacentHTML is strictly forbidden');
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
    get() { throw new Error('innerHTML read is forbidden'); },
    set() { throw new Error('innerHTML write is strictly forbidden on <' + tag + '> #' + this.id); },
  });
  return node;
}

function findNodes(root, pred, acc = []) {
  if (!root || typeof root !== 'object') return acc;
  if (pred(root)) acc.push(root);
  for (const c of root.children || []) findNodes(c, pred, acc);
  return acc;
}

function serializeSvg(node) {
  if (!node) return '';
  const attrStr = Object.entries(node.attrs || {}).sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => `${k}=${v}`).join(',');
  return `<${node.tagName}:${attrStr}>` + (node.children || []).map(serializeSvg).join('') + `</${node.tagName}>`;
}

function createEnv({ hash = '', mockWin = null } = {}) {
  const n = {};
  const dynamicById = new Map();
  const makeTracked = (tag) => {
    const node = makeNode(tag);
    Object.defineProperty(node, 'id', {
      get() { return node._id || ''; },
      set(v) { node._id = String(v || ''); if (node._id) dynamicById.set(node._id, node); },
    });
    return node;
  };
  const get = (id) => {
    if (n[id]) return n[id];
    if (dynamicById.has(id)) return dynamicById.get(id);
    const node = makeTracked('div');
    node.id = id;
    n[id] = node;
    return node;
  };
  [
    'testnet-bar', 'btn-wallet', 'intro', 'sync', 'pending', 'stats',
    'step1-title', 'step1-sub', 'position-bar', 'tab-public', 'tab-private',
    'cnt-public', 'cnt-private', 'sort-select', 'private-notice', 'pool-list',
    'status', 'rewards-studio', 'calc-card', 'revenue-card', 'on-chain',
    'onchain-toggle', 'onchain-summary', 'onchain-caret', 'onchain-body',
    'oc-tab-txs', 'oc-tab-assets', 'oc-tab-cli', 'onchain-panel',
    'network-note', 'drawer-backdrop', 'drawer', 'drawer-title', 'drawer-close', 'drawer-body',
  ].forEach(get);

  const lsData = new Map();
  const ls = {
    getItem: (k) => (lsData.has(k) ? lsData.get(k) : null),
    setItem: (k, v) => { lsData.set(k, String(v)); },
    removeItem: (k) => { lsData.delete(k); },
  };
  const loc = { origin: 'https://sequentiatestnet.com', pathname: '/pools/', search: '', hash };
  const win = mockWin || {
    addEventListener: () => {},
    open: () => null,
  };
  const doc = {
    activeElement: null,
    getElementById: get,
    querySelectorAll: () => [],
    addEventListener: () => {},
    createElement: (tag) => makeTracked(tag),
    createElementNS: (_ns, tag) => makeTracked(tag),
    createTextNode: (text) => {
      const t = makeNode('#text');
      t.textContent = text;
      return t;
    },
  };
  return { n, doc, ls, loc, win };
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

function bootPage(poolPayload, econPayload, opts = {}) {
  const { hash = '', mockWin = null, econStatus = 200, econThrow = false, customFetch = null } = opts;
  const env = createEnv({ hash, mockWin });
  const fn = new Function('document', 'window', 'location', 'localStorage', 'fetch', 'setInterval', 'console',
    script + '\nreturn {' +
    'load, loadEconomics, renderPoolsAndHero, renderRewardsStudio, renderOnChainDrawer, renderDrawer,' +
    'openDrawer, openDelegateDrawer, closeDrawer, connectVia, disconnectWallet, setOnChainOpen,' +
    'isValidTxid, fmtApy, fmtUsd, fmtSats, pendingRealUsd, dripSourceInfo, isEconStale,' +
    'keyLabel, tickerOf, isMainnet, syncWarnings, whenBinds, seq, pct, policyLine, ago, blocksSpan, production,' +
    'buildSigilSvg, buildAssetLookup, decodePot, computeCalcEstimate, hasFull7dHistory, poolNetApy,' +
    'setOpenPool: (k) => { OPEN_POOL = k; renderPoolsAndHero(); },' +
    'setPoolTab: (t) => { POOL_TAB = t; renderPoolsAndHero(); },' +
    'setOnChainTab: (t) => { ONCHAIN_TAB = t; renderOnChainDrawer(); },' +
    'getState: () => ({ OPEN_POOL, POOL_TAB, ONCHAIN_OPEN, ONCHAIN_TAB, DRAWER_MODE, PENDING_POOL, WALLET_STATE })' +
    '};');
  const api = fn(
    env.doc, env.win, env.loc, env.ls,
    customFetch || routedFetch(poolPayload, econPayload, { econStatus, econThrow }),
    () => 0, console
  );
  return { ...env, api };
}

let failures = 0;
const check = (cond, what) => {
  if (cond) console.log('ok   -', what);
  else { console.log('FAIL -', what); failures++; }
};

// 1. Primary render (fixture or --live) with global innerHTML write-trap active!
const main = bootPage(feed, economicsFeed);
await Promise.all([main.api.load(), main.api.loadEconomics()]);
const { n: nodes, api } = main;

// Global copy & terminology checks
check(!page.toLowerCase().includes('sbtc'), 'ZERO SBTC mentions anywhere in index.html');
check(!page.includes('innerHTML') && !page.includes('insertAdjacentHTML'), 'ZERO innerHTML / insertAdjacentHTML in index.html');
check(!page.includes('\u2014'), 'ZERO em dashes in index.html');
check(nodes.intro.textContent.includes('Sequence (tSEQ on testnet)') || nodes.intro.textContent.includes('Sequence (SEQ)'),
  'official Sequence token name renders in hero subtitle');

// 4-card hero KPIs
const statCards = findNodes(nodes.stats, (x) => x.className.startsWith('stat ' ) || x.className === 'stat');
const statsText = nodes.stats.textContent;
check(statCards.length === 4, '4 hero KPI cards render above the fold');
check(statsText.includes('Live Staker APY') && statsText.includes('Network Staked')
  && statsText.includes('Delegator Protection') && statsText.includes('Minimum Stake'),
  'all 4 hero KPI card titles render');
check(statsText.includes('Leave Anytime'), 'Delegator Protection card highlights Leave Anytime');
check(statsText.includes(api.fmtApy(economicsFeed.real_apy_pct.accrued_24h_run_rate)),
  'hero Live Staker APY shows real accrued 24h run-rate APY');
check(!statsText.includes(api.fmtApy(economicsFeed.simulated_total_apy_pct.accrued_24h_run_rate))
  || economicsFeed.simulated_total_apy_pct.levo_simulated_component_24h === 0,
  'hero APY NEVER shows simulated Levo APY');
check(!statsText.includes('7d'), 'hero NEVER displays 7d APY');
check(!statsText.includes('undefined') && !statsText.includes('NaN'), 'hero renders no undefined or NaN');

// Public Pool Cards vs Private Producers segmented toggle
const declaredPools = feed.pools.filter((p) => p.declared !== false);
const privatePools = feed.pools.filter((p) => p.declared === false);
const poolCards = findNodes(nodes['pool-list'], (x) => x.tagName === 'ARTICLE' && x.className.includes('pool-card'));
const poolListText = nodes['pool-list'].textContent;
check(poolCards.length === declaredPools.length,
  `one native pool card per DECLARED pool (${declaredPools.length} of ${feed.pools.length} signers)`);
check(findNodes(nodes['pool-list'], (x) => x.tagName === 'TABLE').length === 0,
  'pool list uses native responsive cards instead of HTML table');
for (const p of privatePools) {
  check(!poolListText.includes(p.signer), 'undeclared private signer is excluded from default Public Pools tab');
}
check(!poolListText.includes('undefined') && !poolListText.includes('NaN'), 'pool cards render no undefined or NaN');

// Share bars present inside pool cards
const shareBars = findNodes(nodes['pool-list'], (x) => x.className === 'share-bar');
check(shareBars.length === declaredPools.length, 'every pool card renders a visible network share bar');
check(!page.includes('.share-bar{display:none'), 'share bar is never hidden on mobile');

// Plain-English payout style badges & steady payout inline amber warning
if (declaredPools.some((p) => p.policy_in_force && p.policy_in_force.mode === 'lottery')) {
  check(poolListText.includes('Rotating payouts'), 'lottery pool renders plain-English Rotating payouts badge');
}
if (declaredPools.some((p) => p.policy_in_force && p.policy_in_force.mode === 'split')) {
  check(poolListText.includes('Steady payouts'), 'split pool renders plain-English Steady payouts badge');
  check(poolListText.includes('Claim rewards before leaving this pool: unclaimed pot rewards are forfeited'),
    'Steady payouts pool displays inline amber claim-before-leaving reminder');
}

// Decoded Pool Pot: human tickers + USD, NEVER raw 64-hex asset IDs on pool card
const splitPool = declaredPools.find((p) => p.policy_in_force && p.policy_in_force.mode === 'split' && p.pot && Object.keys(p.pot).length);
if (splitPool) {
  const splitCard = poolCards.find((c) => c.getAttribute('data-signer') === splitPool.signer);
  const splitText = splitCard ? splitCard.textContent : '';
  check(splitText.includes('EURX') && splitText.includes('tSEQ'), 'split pool pot decodes asset IDs to human tickers (EURX, tSEQ)');
  for (const rawHex of Object.keys(splitPool.pot)) {
    check(!splitText.includes(rawHex), 'collapsed pool card NEVER dumps raw 64-hex pot asset ID');
  }
}

// Deterministic SVG Sigils hashed from FULL 66-hex pubkey (prefix collision resistance!)
{
  const k1 = '030161c55b3c' + 'aa'.repeat(27);
  const k2 = '030161c55b3c' + 'bb'.repeat(27);
  const s1 = serializeSvg(api.buildSigilSvg(k1));
  const s2 = serializeSvg(api.buildSigilSvg(k2));
  const s1Again = serializeSvg(api.buildSigilSvg(k1));
  check(s1 === s1Again, 'SVG sigil is deterministic for the same full key');
  check(s1 !== s2, 'SVG sigil differs for two keys sharing the first 12 hex characters');
}

// Switch to Solo / Private Producers tab: protective callout + private badge + NO Delegate button
api.setPoolTab('private');
check(nodes['private-notice'].hidden === false, 'Solo / Private Producers tab shows protective callout banner');
const privCards = findNodes(nodes['pool-list'], (x) => x.tagName === 'ARTICLE' && x.className.includes('pool-card'));
check(privCards.length === privatePools.length, `Solo / Private Producers tab lists all ${privatePools.length} undeclared signers`);
if (privatePools.length) {
  check(nodes['pool-list'].textContent.includes('Private signer · keeps 100% of rewards'),
    'private signers are explicitly labeled Private signer · keeps 100% of rewards');
  const delButtons = findNodes(nodes['pool-list'], (x) => x.tagName === 'BUTTON' && x.textContent.trim() === 'Delegate');
  check(delButtons.length === 0, 'private signers NEVER show a Delegate button');
}
api.setPoolTab('public');

// Stopped pool ordering and non-offer checks
const stoppedPools = declaredPools.filter((p) => !p.blocks_produced && p.blocks_expected >= 3);
if (stoppedPools.length) {
  const cardOrder = findNodes(nodes['pool-list'], (x) => x.tagName === 'ARTICLE').map((c) => c.getAttribute('data-signer'));
  const firstStoppedIdx = Math.min(...stoppedPools.map((p) => cardOrder.indexOf(p.signer)));
  const lastProdIdx = Math.max(-1, ...declaredPools.filter((p) => p.blocks_produced > 0).map((p) => cardOrder.indexOf(p.signer)));
  check(firstStoppedIdx > lastProdIdx, 'non-producing pool sinks below every producing pool');
  api.setOpenPool(stoppedPools[0].signer);
  const stoppedDetail = nodes['pool-list'].textContent;
  check(stoppedDetail.includes('Not offered') && !stoppedDetail.includes(`delegatestake "${stoppedPools[0].signer}"`),
    'non-producing pool is not offered as a place to delegate');
  const livePool = declaredPools.find((p) => p.blocks_produced > 0);
  if (livePool) {
    api.setOpenPool(livePool.signer);
    const liveDetail = nodes['pool-list'].textContent;
    check(liveDetail.includes(`delegatestake "${livePool.signer}"`), 'producing pool includes CLI delegatestake command');
    check(liveDetail.includes('The opening characters alone do not identify a pool'),
      'expanded pool detail warns opening characters alone do not identify a pool');
    check(liveDetail.includes(livePool.signer.slice(0, 12)) && liveDetail.includes(livePool.signer.slice(-12)),
      'expanded detail names both ends of the pool key');
  }
  api.setOpenPool(null);
}

// Announced changes & keyLabel checks
if (declaredPools.some((p) => (p.policy_pending || []).length)) {
  const pendText = nodes.pending.textContent;
  check(pendText.includes('Announced changes'), 'pending policy change renders above pools');
  check(/blocks \(about /.test(pendText), 'pending change carries block & date deadline');
  for (const p of declaredPools.filter((x) => (x.policy_pending || []).length)) {
    check(pendText.includes(p.signer), 'pending notice includes full 66-hex signer key');
  }
}
check(api.keyLabel('039b14904955aa' + '0'.repeat(52)) === '039b14904955…000000000000',
  'keyLabel shows first and last 12 characters');
check(api.tickerOf('sequentia') === 'SEQ' && api.isMainnet('sequentia'), 'sequentia chain uses SEQ');
check(api.tickerOf('test') === 'tSEQ' && !api.isMainnet('test'), 'test chain uses tSEQ');

// Rewards Studio: Interactive Calculator math + Revenue Source Bar
{
  const calcText = nodes['calc-card'].textContent;
  const revText = nodes['revenue-card'].textContent;
  check(calcText.includes('Staking yield calculator'), 'interactive staking yield calculator renders');
  check(calcText.includes('Native Bitcoin (BTC) paid directly'), 'calculator includes Native Bitcoin L1 note');
  check(revText.includes('100% real fees · 0% inflation'), 'revenue card highlights 100% real fees and 0% inflation');
  check(revText.includes('SeqDEX trading (0.05%)') && revText.includes('Network tx fees') && revText.includes('Levo launchpad (4.0%)'),
    'revenue bar lists all 3 real protocol fee sources');
  check(!revText.includes('Simulated (excluded)') && !calcText.includes('Simulated'),
    'main Rewards Studio NEVER displays simulated Levo figures');

  // Exact calculator math checks
  const ann = api.computeCalcEstimate(100000, 500, 2.0, 0.2, 'annual');
  check(Math.abs(ann.netApyPct - 1.9) < 1e-9 && Math.abs(ann.estTseq - 1900) < 1e-9 && Math.abs(ann.estUsd - 380) < 1e-9,
    'calculator annual math deducts 5% pool fee accurately (100k * 2% * 0.95 = 1,900 tSEQ = $380)');
  const mon = api.computeCalcEstimate(100000, 500, 2.0, 0.2, 'monthly');
  check(Math.abs(mon.estTseq - 1900 / 12) < 1e-9 && Math.abs(mon.estUsd - 380 / 12) < 1e-9,
    'calculator monthly math equals annual / 12');
}

// Collapsible #on-chain drawer: collapsed by default, deep-linkable, 3 tabs
{
  check(nodes['onchain-body'].hidden === true, '#on-chain developer details drawer is collapsed by default');

  // Deep-link #on-chain opens automatically
  const deep = bootPage(FIXTURE, ECONOMICS_FIXTURE, { hash: '#on-chain' });
  await Promise.all([deep.api.load(), deep.api.loadEconomics()]);
  check(deep.n['onchain-body'].hidden === false, 'deep link #on-chain opens the drawer automatically');

  // Tab 1: Recent Reward Txs
  api.setOnChainOpen(true);
  api.setOnChainTab('txs');
  const txLinks = findNodes(nodes['onchain-panel'], (x) => x.tagName === 'A' && x.href.startsWith('https://sequentiatestnet.com/explorer/tx/'));
  const confDrips = (economicsFeed.recent_drips || []).filter((d) => d.confirmed === true || d.status === 'confirmed');
  if (confDrips.length) {
    check(txLinks.length > 0, 'Recent Reward Txs tab links confirmed drips to explorer');
    check(txLinks.every((a) => /^https:\/\/sequentiatestnet\.com\/explorer\/tx\/[0-9a-f]{64}$/i.test(a.href) && a.rel === 'noopener noreferrer'),
      'all explorer tx links validate 64-hex txids and set rel=noopener noreferrer');
  }

  // Tab 2: Per-Asset Breakdown & BTC L1 Batches + honest 7d APY window check
  api.setOnChainTab('assets');
  const assetText = nodes['onchain-panel'].textContent;
  for (const sym of ['USDX', 'EURX', 'GOLD', 'SILVR', 'OILX', 'tSEQ']) {
    check(assetText.includes(sym), `on-chain Per-Asset tab renders ${sym}`);
  }
  check(assetText.includes('Native Bitcoin L1 staker payouts') && assetText.includes('tb1q...'),
    'on-chain Per-Asset tab includes Native Bitcoin L1 payout telemetry');
  const full7d = api.hasFull7dHistory(economicsFeed);
  if (!full7d) {
    check(!assetText.includes('7d distributed APY'), '7d APY is hidden when tracking uptime is under 7 full days');
  }

  // Verify 7d APY DOES appear in Tab 2 once >= 7 full days exist
  const weekOld = {
    ...ECONOMICS_FIXTURE,
    started_at: ECONOMICS_FIXTURE.generated_at - (8 * 86400),
  };
  const r7d = bootPage(FIXTURE, weekOld, { hash: '#on-chain' });
  await Promise.all([r7d.api.load(), r7d.api.loadEconomics()]);
  r7d.api.setOnChainTab('assets');
  check(r7d.n['onchain-panel'].textContent.includes('7d distributed APY'),
    '7d distributed APY appears inside #on-chain Tab 2 once >= 7 full days of history exist');
  check(!r7d.n.stats.textContent.includes('7d'), 'hero KPI still stays crisp without 7d clutter');

  // Tab 3: CLI & Run a Pool
  api.setOnChainTab('cli');
  const cliText = nodes['onchain-panel'].textContent;
  check(cliText.includes('delegatestake') && cliText.includes('announcepayout') && cliText.includes('/pools/pools.json'),
    'CLI & Run a Pool tab renders CLI commands and raw JSON feed links');
}

// 4-Connector Wallet & Delegate Drawer Capability Gating + Claim-Before-Leave Guard + Smart Zero-State
{
  const splitSigner = '03' + '12'.repeat(32);
  const lotterySigner = '02' + 'ab'.repeat(32);
  let calledMethods = [];

  // Case A: Disconnected user clicks Delegate -> opens Connect Wallet with all 4 connectors & remembers PENDING_POOL
  const disc = bootPage(FIXTURE, ECONOMICS_FIXTURE);
  await Promise.all([disc.api.load(), disc.api.loadEconomics()]);
  disc.api.openDelegateDrawer(lotterySigner, 'delegate');
  check(disc.n['drawer-backdrop'].hidden === false, 'clicking Delegate opens slide-over drawer');
  check(disc.api.getState().DRAWER_MODE === 'connect' && disc.api.getState().PENDING_POOL === lotterySigner,
    'disconnected Delegate opens wallet picker and remembers selected pool');
  const pickerText = disc.n['drawer-body'].textContent;
  check(pickerText.includes('Ambra Browser Extension') && pickerText.includes('Open Web Wallet & Connect')
    && pickerText.includes('Sequentia Core Local') && pickerText.includes('Ambra Mobile QR'),
    'wallet picker offers all 4 connectors including Open Web Wallet & Connect');

  // Case B: Connected wallet WITH full staking capabilities, currently delegated to Steady (split) pool, switching to Lottery pool
  const fullWin = {
    addEventListener: () => {},
    open: () => null,
    sequentia: {
      isSequentia: true,
      on: () => {},
      async request({ method, params }) {
        calledMethods.push({ method, params });
        if (method === 'getCapabilities') {
          return {
            provider: 'sequentia-wallet-extension',
            methods: ['connect', 'getAccounts', 'getBalances', 'getDelegationState', 'delegateToPool', 'undelegatePool', 'claimPoolRewards'],
          };
        }
        if (method === 'connect') return { address: 'tb1qstaker1234567890abcdef' };
        if (method === 'getAccounts') return { accounts: [{ address: 'tb1qstaker1234567890abcdef' }] };
        if (method === 'getBalances') return { total: { [ASSET_IDS.tSEQ]: '12000000000000' } }; // 120,000 tSEQ
        if (method === 'getDelegationState') return { signer: splitSigner, amount_atoms: 8000000000000 };
        if (method === 'claimPoolRewards') return { txid: 'cc'.repeat(32) };
        if (method === 'delegateToPool') return { txid: 'dd'.repeat(32) };
        if (method === 'undelegatePool') return { txid: 'ee'.repeat(32) };
        throw new Error('unexpected ' + method);
      },
    },
  };
  const capEnv = bootPage(FIXTURE, ECONOMICS_FIXTURE, { mockWin: fullWin });
  await Promise.all([capEnv.api.load(), capEnv.api.loadEconomics()]);
  await capEnv.api.connectVia('extension');
  check(capEnv.n['btn-wallet'].textContent.includes('120,000 tSEQ') && capEnv.n['btn-wallet'].textContent.includes('Delegated: Pool 03121212'),
    'connected header pill shows liquid balance and active delegation badge');
  check(capEnv.n['position-bar'].hidden === false && capEnv.n['position-bar'].textContent.includes('Active Delegation'),
    'contextual connected position bar renders above pools');
  // Open switch drawer to lotterySigner -> must trigger Claim-Before-Leave guard because leaving a split pool!
  capEnv.api.openDelegateDrawer(lotterySigner, 'delegate');
  const swText = capEnv.n['drawer-body'].textContent;
  check(swText.includes('Claim your pool pot rewards first') && swText.includes('Claim Pool Rewards First'),
    'switching away from Steady (split) pool displays Claim-Before-Leave guard with 1-click claim button');
  check(swText.includes('Approve Switch in Wallet'),
    'capability-enabled wallet shows 1-click Approve Switch in Wallet button');
  const approveBtn = findNodes(capEnv.n['drawer-body'], (x) => x.tagName === 'BUTTON' && x.textContent.includes('Approve Switch'));
  check(approveBtn.length === 1 && approveBtn[0].disabled === false,
    'Approve button is enabled immediately after connect transition');
  await approveBtn[0].onclick();
  check(calledMethods.some((m) => m.method === 'delegateToPool' && m.params.signer === lotterySigner),
    'clicking Approve invokes delegateToPool with full pool signer');

  // Case C: Connected wallet WITHOUT delegateToPool (graceful fallback, zero dead ends!) + Smart Zero-State (< 40,000 tSEQ)
  const legacyWin = {
    addEventListener: () => {},
    open: () => null,
    sequentia: {
      isSequentia: true,
      on: () => {},
      async request({ method }) {
        if (method === 'getCapabilities') {
          return { provider: 'sequentia-wallet-extension', methods: ['connect', 'getAccounts', 'getBalances'] };
        }
        if (method === 'connect') return { address: 'tb1qnewuser9876543210' };
        if (method === 'getAccounts') return { accounts: [{ address: 'tb1qnewuser9876543210' }] };
        if (method === 'getBalances') return { total: { [ASSET_IDS.tSEQ]: '1000000000000' } }; // 10,000 tSEQ (< 40,000)
        throw new Error('unsupported');
      },
    },
  };
  const legEnv = bootPage(FIXTURE, ECONOMICS_FIXTURE, { mockWin: legacyWin });
  await Promise.all([legEnv.api.load(), legEnv.api.loadEconomics()]);
  await legEnv.api.connectVia('extension');
  check(legEnv.n['position-bar'].textContent.includes('Get Free tSEQ from Faucet')
    && legEnv.n['position-bar'].textContent.includes('Buy tSEQ on SeqDEX'),
    'smart zero-state shows Faucet and SeqDEX links when balance < 40,000 tSEQ');
  legEnv.api.openDelegateDrawer(lotterySigner, 'delegate');
  const legText = legEnv.n['drawer-body'].textContent;
  check(legText.includes('Copy Pool Key') && legText.includes('Open Web Wallet'),
    'wallet without delegateToPool gracefully falls back to Copy Pool Key + Open Web Wallet');
  check(!legText.includes('Approve in Wallet'),
    'wallet without delegateToPool does not show unsupported Approve button');
}

// Sync warnings, mainnet mode, lookalike clash, degraded price feed & strict XSS tests
{
  const t = Date.now() / 1000;
  const base = {
    chain: 'test', blocks: 10, headers: 10, height: 10,
    initialblockdownload: false, tip_time: t, generated_at: t,
    block_seconds: 60, synced: true, stale: false,
  };
  check(api.syncWarnings(base).length === 0, 'synced node produces no sync warning');
  check(api.syncWarnings({ ...base, initialblockdownload: true }).some((m) => /downloading blocks/.test(m)), 'IBD warning fires');
  check(api.syncWarnings({ ...base, headers: 13 }).some((m) => /behind the headers/.test(m)), 'header lag warning fires');
  check(api.syncWarnings({ ...base, height: 96000, blocks: 96100, headers: 96100 }).some((m) => /pool list does not match/.test(m)), 'snapshot mismatch warning fires');
  check(api.syncWarnings({ ...base, tip_time: t - 11 * 60 }).some((m) => /tip this node reports is stale/.test(m)), 'stale tip warning fires');
  check(api.syncWarnings({ ...base, generated_at: t - 120 }).some((m) => /reading is old/.test(m)), 'old reading warning fires');

  // Mainnet check
  const mEnv = bootPage({ ...FIXTURE, chain: 'sequentia' }, ECONOMICS_FIXTURE);
  await Promise.all([mEnv.api.load(), mEnv.api.loadEconomics()]);
  check(mEnv.n['testnet-bar'].hidden === true && mEnv.n['network-note'].hidden === true, 'mainnet hides testnet notice bars');
  check(mEnv.n.intro.textContent.includes('Sequence (SEQ)') && !mEnv.n.stats.textContent.includes('tSEQ'), 'mainnet renders SEQ');

  // Degraded price feed never leaks raw error string and withholds APY/USD while keeping txids live
  const degEnv = bootPage(FIXTURE, {
    ...ECONOMICS_FIXTURE,
    price_status: 'error: http://secret-oracle:9999 <script>alert(1)</script>',
  }, { hash: '#on-chain' });
  await Promise.all([degEnv.api.load(), degEnv.api.loadEconomics()]);
  const degAll = degEnv.n.stats.textContent + degEnv.n['revenue-card'].textContent + degEnv.n['onchain-panel'].textContent;
  check(degAll.includes('Price feed degraded') && !degAll.includes('secret-oracle'),
    'degraded price_status shows clean notice and never leaks raw error detail');
  check(!degEnv.n.stats.textContent.includes('2.14%'), 'APY is withheld when price_status is degraded');
  const degLinks = findNodes(degEnv.n['onchain-panel'], (x) => x.tagName === 'A');
  check(degLinks.some((a) => a.href.startsWith('https://sequentiatestnet.com/explorer/tx/')),
    'confirmed drip links remain live when price_status is degraded');

  // Strict real vs simulated pending queue & zero TVL
  const rReal = bootPage(FIXTURE, {
    ...ECONOMICS_FIXTURE,
    pending: {
      total_usd: 15.05,
      by_asset: {
        USDX: { asset_id: ASSET_IDS.USDX, amount: 10.0, usd: 10.0, by_source_atoms: { seqdex_5bps: 0, levo_simulated_400bps: 1000000000 }, drip_status: 'active' },
        EURX: { asset_id: ASSET_IDS.EURX, amount: 5.0, usd: 5.0, real_atoms: 100000000, atoms: 500000000, drip_status: 'active' },
        SILVR: { asset_id: ASSET_IDS.SILVR, amount: 0.001, usd: 0.05, real_usd: 0.05, drip_status: 'active' },
      },
    },
  }, { hash: '#on-chain' });
  await Promise.all([rReal.api.load(), rReal.api.loadEconomics()]);
  rReal.api.setOnChainTab('assets');
  check(rReal.n['onchain-panel'].textContent.includes('$1.05') && !rReal.n['onchain-panel'].textContent.includes('$15.05'),
    'pending drip queue strictly excludes simulated Levo atoms');

  // Malicious XSS payloads across BOTH pools.json and economics.json
  const evil = '<img src=x onerror=alert(1)>';
  const xssEnv = bootPage({
    ...FIXTURE,
    pools: [{
      ...FIXTURE.pools[0],
      payout: evil,
      pot: { [evil]: evil },
      policy_in_force: { activation: evil, mode: 'split', commission_bp: evil },
    }],
  }, {
    ...ECONOMICS_FIXTURE,
    recent_drips: [
      { txid: 'javascript:alert(1)', status: 'confirmed', confirmed: true, asset: evil, amount: 1, usd_value: 1, sources: { [evil]: 1 }, blockheight: 100 },
      { txid: 'AB'.repeat(32), status: 'confirmed', confirmed: true, asset: 'USDX', amount: 1, usd_value: 1, sources: { seqdex_5bps: 1 }, blockheight: 103 },
    ],
    btc_l1_payout: {
      ...ECONOMICS_FIXTURE.btc_l1_payout,
      recent_batches: [
        { txid: 'javascript:alert(2)', status: 'confirmed', total_sats: 10000, recipient_count: 1 },
        { txid: '0123456789abcdef'.repeat(4), status: 'confirmed', total_sats: 20000, recipient_count: 2 },
      ],
    },
  }, { hash: '#on-chain' });
  await Promise.all([xssEnv.api.load(), xssEnv.api.loadEconomics()]);
  xssEnv.api.setOpenPool(FIXTURE.pools[0].signer);
  check(findNodes(xssEnv.n['pool-list'], (x) => x.tagName === 'IMG' || x.tagName === 'SCRIPT').length === 0,
    'malicious pool strings never inject DOM elements');
  const xssTxLinks = findNodes(xssEnv.n['onchain-panel'], (x) => x.tagName === 'A');
  check(xssTxLinks.length === 1 && /^https:\/\/sequentiatestnet\.com\/explorer\/tx\/[0-9a-f]{64}$/i.test(xssTxLinks[0].href),
    'invalid/javascript: drip txids never become anchor links');
  xssEnv.api.setOnChainTab('assets');
  const xssBtcLinks = findNodes(xssEnv.n['onchain-panel'], (x) => x.tagName === 'A');
  check(xssBtcLinks.length === 1 && /^https:\/\/mempool\.space\/testnet4\/tx\/[0-9a-f]{64}$/i.test(xssBtcLinks[0].href),
    'invalid/javascript: BTC batch txids never become anchor links');
  check(api.isValidTxid('a'.repeat(64)) && !api.isValidTxid('javascript:alert(1)') && !api.isValidTxid('z'.repeat(64)),
    'isValidTxid enforces strict 64-hex');

  // Prototype pollution safety in dripSourceInfo
  const protoSrc = api.dripSourceInfo({ toString: 1, constructor: 1 });
  check(protoSrc.label === 'toString, constructor', 'dripSourceInfo uses Object.hasOwn safely');
}

console.log(failures ? `\n${failures} FAILED` : '\nPAGE RENDER OK');
process.exit(failures ? 1 : 0);
