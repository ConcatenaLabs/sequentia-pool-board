// Copyright (c) 2026 The Sequentia developers
// Distributed under the MIT software license, see the accompanying
// file COPYING or http://www.opensource.org/licenses/mit-license.php.
//
// Render the board page's own JavaScript against a feed and verify every UI
// state, calculation, real wallet contract path, mainnet switch, and safety invariant.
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
      blocks_produced: 316, blocks_expected: 312.5, reliability: 1.0112,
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
      pot_outputs: 6402,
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
      // Small pool owed 1.25 blocks that produced 1 block (0.8 reliability < 0.9, but blocks_expected < 3 => 'ok')
      signer: '02' + '44'.repeat(32),
      declared: true,
      weight: 20000000000, own_weight: 20000000000, delegated_weight: 0,
      delegators: 0, network_share: 0.0025, eligible: true, committee_ready: true,
      blocks_produced: 1, blocks_expected: 1.25, reliability: 0.8,
      last_block_height: 267150, last_block_time: Math.floor(Date.now() / 1000) - 3000,
      payout: 'direct script payout',
      policy_in_force: { activation: 150000, mode: 'direct', payout_script: '0014' + 'aa'.repeat(20) },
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
  started_at: Math.floor(Date.now() / 1000) - 10800, // 3h uptime (< 24h & < 7d)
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
    src: '',
    alt: '',
    target: '',
    rel: '',
    title: '',
    type: '',
    value: '',
    selected: false,
    focused: false,
    style,
    attrs,
    children: [],
    _text: '',
    onclick: null,
    onchange: null,
    oninput: null,
    onblur: null,
    focus() { this.focused = true; },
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
    if (id === 'testnet-bar') node.hidden = true;
    n[id] = node;
    return node;
  };
  [
    'testnet-bar', 'site-favicon', 'brand-logo', 'nav-faucet', 'foot-faucet',
    'btn-wallet', 'intro', 'sync', 'pending', 'stats',
    'step1-title', 'step1-sub', 'position-bar',
    'cnt-public', 'pool-filter-wrap', 'pool-filter', 'sort-select', 'pool-list', 'pools-more',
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
    keys: () => Array.from(lsData.keys()),
  };
  const loc = { origin: 'https://sequentiatestnet.com', pathname: '/pools/', search: '', hash };
  const win = mockWin || {
    addEventListener: () => {},
    open: () => null,
  };
  const bodyNode = makeTracked('body');
  const doc = {
    title: 'Sequentia: Staking pools',
    body: bodyNode,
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
  const intervals = [];
  const fn = new Function('document', 'window', 'location', 'localStorage', 'fetch', 'setInterval', 'console',
    script + '\nreturn {' +
    'load, loadEconomics, renderPoolsAndHero, renderRewardsStudio, renderOnChainDrawer, renderDrawer,' +
    'openDrawer, openDelegateDrawer, openClaimDrawer, closeDrawer, connectVia, disconnectWallet, refreshWalletDetails, setOnChainOpen,' +
    'isValidTxid, isValidPubkey, shortTxid, normalizeNetwork, fmtApy, fmtUsd, fmtSats, pendingRealUsd, dripSourceInfo, isEconStale,' +
    'keyLabel, tickerOf, isMainnet, syncWarnings, whenBinds, seq, pct, feeValue, policyLine, ago, blocksSpan, production, fmtExpected,' +
    'parseAtomsBigInt, formatSeqAtoms, normalizeDelegationState,' +
    'buildSigilSvg, buildAssetLookup, decodePot, computeCalcEstimate, medianPublicPoolFeeBp, buildCalcFeePresets, hasFull7dHistory, poolNetApy,' +
    'setOpenPool: (k) => { OPEN_POOL = k; renderPoolsAndHero(); },' +
    'setOnChainTab: (t) => { ONCHAIN_TAB = t; renderOnChainDrawer(); },' +
    'setBusy: (b) => { DRAWER_BUSY = !!b; },' +
    'getState: () => ({ OPEN_POOL, ONCHAIN_OPEN, ONCHAIN_TAB, CALC_FEE_BP, CALC_FEE_USER_EDITED, DRAWER_MODE, DRAWER_DONE, DRAWER_BUSY, PENDING_POOL, WALLET_STATE })' +
    '};');
  const api = fn(
    env.doc, env.win, env.loc, env.ls,
    customFetch || routedFetch(poolPayload, econPayload, { econStatus, econThrow }),
    (cb, ms) => { intervals.push({ cb, ms }); return intervals.length; }, console
  );
  return { ...env, api, intervals };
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

// Global copy, terminology & static guarantees
check(!page.toLowerCase().includes('sbtc'), 'ZERO SBTC mentions anywhere in index.html');
check(!page.includes('innerHTML') && !page.includes('insertAdjacentHTML'), 'ZERO innerHTML / insertAdjacentHTML in index.html');
check(!page.includes('\u2014'), 'ZERO em dashes in index.html');
check(nodes.intro.textContent.includes('Sequence (tSEQ on testnet)') || nodes.intro.textContent.includes('Sequence (SEQ)'),
  'official Sequence token name renders in hero subtitle');
check(nodes.intro.textContent.includes('stays offline'), 'hero highlights earning while wallet stays offline');

// Canonical unified top navigation bar (pinned at y=0 above testnet notice bar)
{
  const topbarIdx = page.indexOf('<header class="seq-topbar">');
  const testnetBarIdx = page.indexOf('<div class="testnet-bar"');
  check(topbarIdx > 0 && testnetBarIdx > topbarIdx,
    'canonical <header class="seq-topbar"> sits above #testnet-bar so global nav is pinned at y=0');
  const headerHtml = (page.match(/<header class="seq-topbar">[\s\S]*?<\/header>/) || [''])[0];
  check(headerHtml.includes('<a class="seq-topbar-brand" href="/">') && headerHtml.includes('<span>Sequentia</span>'),
    'header brand lockup shows Sequentia logo + wordmark linking to / home');
  check(page.includes('<h1 class="hero-title">Staking <span class="t">pools</span></h1>'),
    'page hero displays Staking pools H1');
  const navOrder = [
    '<a class="seq-topbar-link" href="/wallet/">Wallet</a>',
    '<a class="seq-topbar-link" href="/pools/" aria-current="page">Pools</a>',
    '<a class="seq-topbar-link" href="/explorer/">Explorer</a>',
    '<a class="seq-topbar-link" href="/faucet" id="nav-faucet">Faucet</a>',
  ];
  const topbarLinks = [...headerHtml.matchAll(/<a class="seq-topbar-link"[^>]*>[^<]+<\/a>/g)].map((m) => m[0]);
  check(topbarLinks.length === 4, 'canonical top nav bar renders exactly 4 ecosystem links');
  let prevIdx = -1;
  let navInOrder = true;
  for (const snippet of navOrder) {
    const idx = headerHtml.indexOf(snippet);
    if (idx <= prevIdx) navInOrder = false;
    prevIdx = idx;
  }
  check(navInOrder, 'canonical top nav bar renders Wallet, Pools (aria-current=page), Explorer, Faucet in order');
  const footerHtml = (page.match(/<footer>[\s\S]*?<\/footer>/) || [''])[0];
  check(!headerHtml.includes('/dex/') && !footerHtml.includes('/dex/') && !page.includes("makeLink('/dex/'"),
    'top nav, footer, and page CTAs have zero /dex/ links');
}

// 4-card hero KPIs (including Pool / Solo Floor instead of false delegator minimum!)
const statCards = findNodes(nodes.stats, (x) => x.className.startsWith('stat ') || x.className === 'stat');
const statsText = nodes.stats.textContent;
check(statCards.length === 4, '4 hero KPI cards render above the fold');
check(statsText.includes('Live Staker APY') && statsText.includes('Network Staked')
  && statsText.includes('Delegator Protection') && statsText.includes('Pool / Solo Floor'),
  'all 4 hero KPI card titles render with accurate Pool / Solo Floor');
check(statsText.includes('delegate any staked amount'), 'Pool / Solo Floor clarifies delegators can delegate any staked amount');
check(statsText.includes('Leave Anytime'), 'Delegator Protection card highlights Leave Anytime');
check(statsText.includes(api.fmtApy(economicsFeed.real_apy_pct.accrued_24h_run_rate)),
  'hero Live Staker APY shows real accrued run-rate APY');
check(!statsText.includes(api.fmtApy(economicsFeed.simulated_total_apy_pct.accrued_24h_run_rate))
  || economicsFeed.simulated_total_apy_pct.levo_simulated_component_24h === 0,
  'hero APY NEVER shows simulated Levo APY');
check(!statsText.includes('7d'), 'hero NEVER displays 7d APY');
check(!statsText.includes('undefined') && !statsText.includes('NaN'), 'hero renders no undefined or NaN');

// Public Pool Cards (no Solo / Private Producers tab in main pool browser)
check(!page.includes('tab-private') && !page.includes('Solo / Private Producers') && !page.includes('private-notice'),
  'Solo / Private Producers tab and switcher are removed from main pool browser');
check(page.includes('<h2>Public Pools</h2>'), 'main pool browser uses clean Public Pools section heading');
const declaredPools = feed.pools.filter((p) => p.declared !== false);
const privatePools = feed.pools.filter((p) => p.declared === false);
check(nodes['cnt-public'].textContent === String(declaredPools.length),
  `Public Pools count pill shows ${declaredPools.length}`);
const poolCards = findNodes(nodes['pool-list'], (x) => x.tagName === 'ARTICLE' && x.className.includes('pool-card'));
const poolListText = nodes['pool-list'].textContent;
check(poolCards.length === declaredPools.length,
  `one native pool card per DECLARED pool (${declaredPools.length} of ${feed.pools.length} signers)`);
check(findNodes(nodes['pool-list'], (x) => x.tagName === 'TABLE').length === 0,
  'pool list uses native responsive cards instead of HTML table');
for (const p of privatePools) {
  check(!poolListText.includes(p.signer), 'undeclared private signer is excluded from main Public Pools browser');
}
check(!nodes.status.textContent.includes('solo / private'), 'main pool browser status line stays focused on public pools');
if ((feed.stakers || 0) > 0) {
  check(nodes['onchain-summary'].textContent.includes('block producer'), '#on-chain summary line labels signer count as block producers');
}
check(nodes['pool-filter-wrap'].hidden === (declaredPools.length < 7),
  'pool filter input stays hidden on small feeds (<=6 pools) and activates above 6');
check(!poolListText.includes('undefined') && !poolListText.includes('NaN'), 'pool cards render no undefined or NaN');

// Production badges: NEVER "Reliable 101%" or >100%; small pools show 1 decimal expected & stay 'ok'
check(!/Reliable\s+1\d\d%/.test(poolListText) && !/\b10[1-9]%|\b1[1-9]\d%/.test(poolListText),
  'pool production badges NEVER display >100% like Reliable 101%');
check(poolListText.includes('On target'), 'healthy producing pools show On target');
check(api.fmtExpected(1.25) === '1.3' || api.fmtExpected(1.24) === '1.2', 'fmtExpected shows 1 decimal when < 10');
check(api.production({ blocks_produced: 1, blocks_expected: 1.25, reliability: 0.8 }) === 'ok',
  'small pool with blocks_expected < 3 and blocks_produced > 0 is ok (not Missing blocks)');

// feeValue sort fix: direct pools sort AFTER 0% and 5% pools under Lowest Fee
check(api.feeValue({ mode: 'split', commission_bp: 0 }) === 0, '0% split pool feeValue is 0');
check(api.feeValue({ mode: 'lottery', commission_bp: 500 }) === 5, '5% lottery pool feeValue is 5');
check(api.feeValue({ mode: 'direct' }) === 99, 'direct fixed-address pool feeValue is 99 (never sorts above 0% pools)');

// Share bars present inside pool cards
const shareBars = findNodes(nodes['pool-list'], (x) => x.className === 'share-bar');
check(shareBars.length === declaredPools.length, 'every pool card renders a visible network share bar');
check(!page.includes('.share-bar{display:none'), 'share bar is never hidden on mobile');

// Plain-English payout style badges & clean pot strip (no raw UTXO count on collapsed card!)
if (declaredPools.some((p) => p.policy_in_force && p.policy_in_force.mode === 'lottery')) {
  check(poolListText.includes('Rotating payouts'), 'lottery pool renders plain-English Rotating payouts badge');
}
const splitPool = declaredPools.find((p) => p.policy_in_force && p.policy_in_force.mode === 'split' && p.pot && Object.keys(p.pot).length);
if (splitPool) {
  const splitCard = poolCards.find((c) => c.getAttribute('data-signer') === splitPool.signer);
  const splitText = splitCard ? splitCard.textContent : '';
  check(splitText.includes('Steady payouts') && splitText.includes('claimable anytime from your wallet'),
    'split pool renders Steady payouts and claimable anytime copy');
  check(splitText.includes('Claim rewards before leaving this pool: unclaimed pot rewards are forfeited'),
    'Steady payouts pool displays inline amber claim-before-leaving reminder');
  check(splitText.includes('EURX') && splitText.includes('tSEQ'), 'split pool pot decodes asset IDs to human tickers');
  check(!/\b\d[\d,]*\s+outputs\b/.test(splitText), 'collapsed split pool card omits raw UTXO output count');
  for (const rawHex of Object.keys(splitPool.pot)) {
    check(!splitText.includes(rawHex), 'collapsed pool card NEVER dumps raw 64-hex pot asset ID');
  }
}

// Deterministic SVG Sigils hashed from FULL 66-hex pubkey
{
  const k1 = '030161c55b3c' + 'aa'.repeat(27);
  const k2 = '030161c55b3c' + 'bb'.repeat(27);
  const s1 = serializeSvg(api.buildSigilSvg(k1));
  const s2 = serializeSvg(api.buildSigilSvg(k2));
  check(s1 === serializeSvg(api.buildSigilSvg(k1)), 'SVG sigil is deterministic for same full key');
  check(s1 !== s2, 'SVG sigil differs for two keys sharing the first 12 hex characters');
}

// Stopped pool ordering and pubkey validation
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
  }
  api.setOpenPool(null);
}

// Pubkey, txid, network normalization & BigInt atom validation helpers
check(api.isValidPubkey('02' + 'ab'.repeat(32)) && api.isValidPubkey('03' + 'CD'.repeat(32)), 'isValidPubkey accepts 66-hex compressed pubkey');
check(!api.isValidPubkey('04' + 'ab'.repeat(32)) && !api.isValidPubkey('02' + 'ab'.repeat(31)) && !api.isValidPubkey('"; rm -rf /'),
  'isValidPubkey rejects invalid/non-compressed/malicious strings');
check(api.shortTxid('a1b2c3d4e5f6' + '00'.repeat(20) + '112233445566') === 'a1b2c3…445566',
  'shortTxid uses compact 6...6 format to prevent mobile double ellipsis');
check(api.normalizeNetwork('sequentia-testnet') === 'testnet' && api.normalizeNetwork('sequentia-regtest') === 'testnet'
  && api.normalizeNetwork('sequentia-signet') === 'testnet' && api.normalizeNetwork('test') === 'testnet'
  && api.normalizeNetwork('regtest') === 'testnet' && api.normalizeNetwork('signet') === 'testnet',
  'normalizeNetwork maps exact Sequentia testnet/regtest/signet names to testnet');
check(api.normalizeNetwork('liquidtestnet') !== 'testnet' && api.normalizeNetwork('testnet4') !== 'testnet',
  'normalizeNetwork rejects foreign testnet names like liquidtestnet and testnet4');
check(api.normalizeNetwork('sequentia') === 'mainnet' && api.normalizeNetwork('sequentia-mainnet') === 'mainnet'
  && api.normalizeNetwork('main') === 'mainnet' && api.normalizeNetwork('mainnet') === 'mainnet',
  'normalizeNetwork maps sequentia and sequentia-mainnet to mainnet');
check(api.parseAtomsBigInt('5000000000000') === 5000000000000n, 'parseAtomsBigInt parses decimal string atoms');
check(api.formatSeqAtoms('500000000000') === '5,000', 'formatSeqAtoms formats decimal string atoms accurately');

// Rewards Studio: Scale-proof Pool Fee selector (NO <select id="calc-pool">), median pill, 0-100% custom + blur clamp, & Revenue card
{
  const calcText = nodes['calc-card'].textContent;
  const revText = nodes['revenue-card'].textContent;
  check(!page.includes('id="calc-pool"') && !page.includes('calc-pool-select')
    && findNodes(nodes['calc-card'], (x) => x.tagName === 'SELECT').length === 0,
    'calculator replaces pool <select> dropdown with scale-proof Pool fee selector');
  const expectedDefaultBp = api.medianPublicPoolFeeBp(feed.pools);
  const expectedMedLabel = (expectedDefaultBp / 100).toFixed(2).replace(/\.?0+$/, '') + '% (Median)';
  check(calcText.includes('Pool fee') && calcText.includes('0% (Solo)') && calcText.includes('3%')
    && calcText.includes('10%') && calcText.includes(expectedMedLabel),
    `calculator renders Pool fee presets including live median pill (${expectedMedLabel})`);
  const activeFeeBtns = findNodes(nodes['calc-card'], (x) => x.tagName === 'BUTTON' && x.className.includes('fee-btn') && x.className.includes('active'));
  const customFeeInput = findNodes(nodes['calc-card'], (x) => x.id === 'calc-fee-custom')[0];
  check(activeFeeBtns.length === 1 && activeFeeBtns[0].textContent === expectedMedLabel && customFeeInput.value === '',
    'first load highlights computed Median fee preset pill instead of unexplained Custom');
  check(customFeeInput && customFeeInput.type === 'number' && customFeeInput.min === '0'
    && customFeeInput.max === '100' && customFeeInput.step === '0.5',
    'calculator renders compact custom % numeric input (0-100, step 0.5)');
  check(api.getState().CALC_FEE_BP === expectedDefaultBp,
    `calculator defaults to median public pool fee (${expectedDefaultBp / 100}%)`);
  check(api.medianPublicPoolFeeBp([]) === 500, 'medianPublicPoolFeeBp falls back to 5% (500 bp) when no pools exist');
  const emptyPresets = api.buildCalcFeePresets([]);
  check(emptyPresets.some((p) => p.bp === 500 && p.label === '5% (Typical)') && emptyPresets.filter((p) => p.bp === 500).length === 1,
    '0-pool preset list falls back to deduplicated 5% (Typical) pill');
  check(calcText.includes('equiv. / year'), 'calculator displays tSEQ equiv. / year');
  check(calcText.includes('1K') && calcText.includes('10K') && !calcText.includes('minimum 40,000'),
    'calculator uses 1K+ presets with no false 40,000 tSEQ delegator minimum warning');
  check(revText.includes('100% real fees · 0% inflation') && revText.includes('APY'),
    'revenue card shows 100% real fees and explicit APY units in legend');
  check(!revText.includes('Simulated (excluded)') && !calcText.includes('Simulated'),
    'main Rewards Studio NEVER displays simulated Levo figures');

  // Interactive fee presets + 0-100% custom % + blur clamp tests (isolated fixture env)
  const calcEnv = bootPage(FIXTURE, ECONOMICS_FIXTURE);
  await Promise.all([calcEnv.api.load(), calcEnv.api.loadEconomics()]);
  const fixActive = findNodes(calcEnv.n['calc-card'], (x) => x.tagName === 'BUTTON' && x.className.includes('fee-btn') && x.className.includes('active'));
  check(fixActive.length === 1 && fixActive[0].textContent === '3.5% (Median)',
    'fixture with 2% and 5% pools highlights 3.5% (Median) pill on first load');
  const btnSolo = findNodes(calcEnv.n['calc-card'], (x) => x.tagName === 'BUTTON' && x.textContent === '0% (Solo)')[0];
  btnSolo.onclick();
  check(calcEnv.api.getState().CALC_FEE_BP === 0 && calcEnv.n['calc-card'].textContent.includes('net of 0% pool fee'),
    'clicking 0% (Solo) fee pill sets 0% pool fee and recalculates output');
  const btnTen = findNodes(calcEnv.n['calc-card'], (x) => x.tagName === 'BUTTON' && x.textContent === '10%')[0];
  btnTen.onclick();
  check(calcEnv.api.getState().CALC_FEE_BP === 1000 && calcEnv.n['calc-card'].textContent.includes('net of 10% pool fee'),
    'clicking 10% fee pill sets 10% pool fee and recalculates output');
  const custIn = findNodes(calcEnv.n['calc-card'], (x) => x.id === 'calc-fee-custom')[0];
  custIn.value = '7.5';
  custIn.oninput();
  check(calcEnv.api.getState().CALC_FEE_BP === 750 && calcEnv.n['calc-card'].textContent.includes('net of 7.5% pool fee'),
    'typing 7.5 into custom % input sets 7.5% pool fee and updates output');
  custIn.value = '';
  custIn.onblur();
  check(custIn.value === '7.5' && calcEnv.api.getState().CALC_FEE_BP === 750,
    'clearing custom % input on blur restores active custom fee cleanly');
  custIn.value = '75';
  custIn.oninput();
  check(calcEnv.api.getState().CALC_FEE_BP === 7500 && calcEnv.n['calc-card'].textContent.includes('net of 75% pool fee'),
    'custom % input supports full 0-100% range (75% accepted without 50% cap)');
  custIn.value = '150';
  custIn.oninput();
  custIn.onblur();
  check(calcEnv.api.getState().CALC_FEE_BP === 10000 && custIn.value === '100' && calcEnv.n['calc-card'].textContent.includes('net of 100% pool fee'),
    'custom % input clamps values above 100% cleanly to 100% and writes back on blur');

  const ann = api.computeCalcEstimate(100000, 500, 2.0, 0.2, 'annual');
  check(Math.abs(ann.netApyPct - 1.9) < 1e-9 && Math.abs(ann.estTseq - 1900) < 1e-9 && Math.abs(ann.estUsd - 380) < 1e-9,
    'calculator annual math deducts 5% pool fee accurately');
}

// Mainnet scale test: 320 public pools (pagination, search filter, and DOM memoization on refresh)
{
  const bigPools = [];
  const nowSec = Math.floor(Date.now() / 1000);
  for (let i = 0; i < 320; i++) {
    const hex = i.toString(16).padStart(4, '0');
    bigPools.push({
      signer: '02' + hex + 'a'.repeat(60),
      declared: true,
      weight: (400 - i) * 10000000000,
      own_weight: 50000000000,
      delegated_weight: (395 - i) * 10000000000,
      delegators: 10 + (i % 50),
      network_share: 1 / 320,
      eligible: true,
      committee_ready: true,
      blocks_produced: 20,
      blocks_expected: 20,
      reliability: 1.0,
      last_block_height: 267190,
      last_block_time: nowSec - 120,
      payout: 'split pool',
      policy_in_force: { activation: 100000, mode: i % 2 === 0 ? 'split' : 'lottery', commission_bp: 600 },
      policy_pending: [],
      pot: {},
      pot_outputs: 0,
    });
  }
  const bigFeed = { ...FIXTURE, declared_pools: 320, stakers: 350, pools: bigPools };
  const bigEnv = bootPage(bigFeed, ECONOMICS_FIXTURE);
  await Promise.all([bigEnv.api.load(), bigEnv.api.loadEconomics()]);

  check(bigEnv.n['pool-filter-wrap'].hidden === false, '320-pool mainnet feed activates pool search/filter input');
  const page1Cards = findNodes(bigEnv.n['pool-list'], (x) => x.tagName === 'ARTICLE' && x.className.includes('pool-card'));
  check(page1Cards.length === 12, '320-pool mainnet feed renders first 12 pool cards instead of all 320');
  check(bigEnv.n['pools-more'].hidden === false && bigEnv.n['pools-more'].textContent.includes('308 remaining'),
    'Show more pools button reports 308 remaining pools');

  // Memoization check: unchanged refresh keeps exact same card DOM nodes (zero teardown / focus preserved)
  const firstCardRef = page1Cards[0];
  bigEnv.api.renderPoolsAndHero();
  const afterRefreshCards = findNodes(bigEnv.n['pool-list'], (x) => x.tagName === 'ARTICLE' && x.className.includes('pool-card'));
  check(afterRefreshCards[0] === firstCardRef, 'unchanged 30s refresh skips rebuilding pool cards (memoized DOM)');

  // Clicking Show more expands to 24 cards
  const showMoreBtn = findNodes(bigEnv.n['pools-more'], (x) => x.tagName === 'BUTTON')[0];
  showMoreBtn.onclick();
  const page2Cards = findNodes(bigEnv.n['pool-list'], (x) => x.tagName === 'ARTICLE' && x.className.includes('pool-card'));
  check(page2Cards.length === 24 && bigEnv.n['pools-more'].textContent.includes('296 remaining'),
    'clicking Show more pools expands list to 24 cards (296 remaining)');

  // Search filter narrows to matching pool key and updates count pill
  bigEnv.n['pool-filter'].value = '02013f';
  bigEnv.n['pool-filter'].oninput();
  const filteredCards = findNodes(bigEnv.n['pool-list'], (x) => x.tagName === 'ARTICLE' && x.className.includes('pool-card'));
  check(filteredCards.length === 1 && filteredCards[0].getAttribute('data-signer').startsWith('02013f')
    && bigEnv.n['cnt-public'].textContent === '1 / 320' && bigEnv.n['pools-more'].hidden === true,
    'filter input narrows 320 pools to exact key match and updates count pill');

  // 6% median on 320-pool feed renders deduplicated 6% (Median) pill active on first load
  const bigMedBtns = findNodes(bigEnv.n['calc-card'], (x) => x.tagName === 'BUTTON' && x.className.includes('fee-btn') && x.className.includes('active'));
  check(bigMedBtns.length === 1 && bigMedBtns[0].textContent === '6% (Median)',
    '320-pool 6% median feed highlights 6% (Median) pill on first load');
}

// Collapsible #on-chain drawer: collapsed by default, deep-linkable, reconciliation text, 7d gating
{
  check(nodes['onchain-body'].hidden === true, '#on-chain drawer is collapsed by default');
  const deep = bootPage(FIXTURE, ECONOMICS_FIXTURE, { hash: '#on-chain' });
  await Promise.all([deep.api.load(), deep.api.loadEconomics()]);
  check(deep.n['onchain-body'].hidden === false, 'deep link #on-chain opens drawer automatically');

  api.setOnChainOpen(true);
  api.setOnChainTab('txs');
  const txLinks = findNodes(nodes['onchain-panel'], (x) => x.tagName === 'A' && x.href.startsWith('https://sequentiatestnet.com/explorer/tx/'));
  const confDrips = (economicsFeed.recent_drips || []).filter((d) => d.confirmed === true || d.status === 'confirmed');
  if (confDrips.length) {
    check(txLinks.length > 0 && txLinks.every((a) => /^https:\/\/sequentiatestnet\.com\/explorer\/tx\/[0-9a-f]{64}$/i.test(a.href) && a.rel === 'noopener noreferrer'),
      'Recent Reward Txs links use validated 64-hex txids and safe rel');
  }

  api.setOnChainTab('assets');
  const assetText = nodes['onchain-panel'].textContent;
  check(assetText.includes('Accrued fees are recorded as protocol activity happens'),
    '#on-chain Tab 2 includes clear accrued vs paid-out vs pending reconciliation');
  if (!api.hasFull7dHistory(economicsFeed)) {
    check(!assetText.includes('7d distributed APY'), '7d APY hidden when tracking uptime < 7 days');
  }

  const weekOld = { ...ECONOMICS_FIXTURE, started_at: ECONOMICS_FIXTURE.generated_at - (8 * 86400) };
  const r7d = bootPage(FIXTURE, weekOld, { hash: '#on-chain' });
  await Promise.all([r7d.api.load(), r7d.api.loadEconomics()]);
  r7d.api.setOnChainTab('assets');
  check(r7d.n['onchain-panel'].textContent.includes('7d distributed APY'),
    '7d distributed APY appears inside #on-chain Tab 2 once >= 7 full days exist');
}

// =========================================================================
// REAL WALLET CONTRACT TESTS (exact getDelegationState() schema + lifecycle)
// =========================================================================
{
  const splitSigner = '03' + '12'.repeat(32);
  const lotterySigner = '02' + 'ab'.repeat(32);
  const directSigner = '02' + '44'.repeat(32);
  const userStakerPubkey = '02' + '99'.repeat(32);
  const calledMethods = [];

  // Case A: Disconnected wallet picker uses plain-English copy (no developer jargon), highlights Web Wallet
  const disc = bootPage(FIXTURE, ECONOMICS_FIXTURE);
  await Promise.all([disc.api.load(), disc.api.loadEconomics()]);
  disc.api.openDelegateDrawer(lotterySigner, 'delegate');
  const pickerText = disc.n['drawer-body'].textContent;
  check(pickerText.includes('Open Web Wallet & Connect') && pickerText.includes('Recommended'),
    'wallet picker highlights Open Web Wallet & Connect when no extension/local daemon is detected');
  check(!pickerText.includes('window.sequentia') && !pickerText.includes('BroadcastChannel') && !pickerText.includes('nostrconnect://'),
    'wallet picker uses plain-English descriptions with zero protocol jargon');
  check(disc.doc.body.style.overflow === 'hidden' && disc.n['drawer-close'].focused === true,
    'opening drawer locks body scroll and moves focus into drawer');
  disc.api.closeDrawer();
  check(disc.doc.body.style.overflow === '', 'closing drawer restores body scroll');

  // Case B: Real getDelegationState() schema — user has 5,000 tSEQ bonded (< 40,000!) + 120 tSEQ liquid,
  // currently in-pool on splitSigner with recordAtoms = "50000" -> switches to lotterySigner!
  const listeners = new Map();
  let currentDelState = {
    stakerPubkey: userStakerPubkey,
    state: 'in-pool',
    poolSigner: splitSigner,
    recordAtoms: '50000',
    recordTxid: 'f1'.repeat(32),
    stakedAtoms: '500000000000',      // 5,000 tSEQ bonded (< 40,000!)
    liquidTseqAtoms: '12000000000',   // 120 tSEQ liquid
    canJoin: false,
    canMove: true,
    canLeave: true,
    pendingNotice: null,
  };
  const realWalletWin = {
    addEventListener: () => {},
    open: () => null,
    sequentia: {
      isSequentia: true,
      on: (ev, fn) => {
        if (!listeners.has(ev)) listeners.set(ev, []);
        listeners.get(ev).push(fn);
      },
      async request({ method, params }) {
        calledMethods.push({ method, params });
        if (method === 'getCapabilities') {
          return {
            provider: 'sequentia-wallet-extension',
            methods: ['connect', 'getAccounts', 'getNetwork', 'getBalances', 'getDelegationState', 'delegateToPool', 'undelegatePool', 'claimPoolRewards'],
          };
        }
        if (method === 'connect') return { address: 'tb1qstaker1234567890abcdef', network: 'sequentia-testnet' };
        if (method === 'getAccounts') return { accounts: [{ address: 'tb1qstaker1234567890abcdef', network: 'sequentia-testnet' }] };
        if (method === 'getNetwork') return { network: 'sequentia-testnet' };
        if (method === 'getDelegationState') return currentDelState;
        if (method === 'claimPoolRewards') return { txid: 'cc'.repeat(32) };
        if (method === 'delegateToPool') {
          currentDelState = { ...currentDelState, state: 'waiting', poolSigner: params.signer, pendingNotice: 'Waiting for 1 confirmation' };
          return { txid: 'dd'.repeat(32) };
        }
        if (method === 'undelegatePool') {
          currentDelState = { ...currentDelState, state: 'leaving', pendingNotice: 'Leaving pool on next block' };
          return { txid: 'ee'.repeat(32) };
        }
        throw new Error('unexpected ' + method);
      },
    },
  };
  const capEnv = bootPage(FIXTURE, ECONOMICS_FIXTURE, { mockWin: realWalletWin });
  await Promise.all([capEnv.api.load(), capEnv.api.loadEconomics()]);
  await capEnv.api.connectVia('extension');

  // Verify storage uses seqpools_* namespace (never seqdex.*)
  check(capEnv.ls.keys().every((k) => k.startsWith('seqpools_')),
    'all localStorage keys are strictly namespaced with seqpools_');

  // Verify real schema parsed: header pill says bonded, Bonded stake 5,000 tSEQ, Liquid 120 tSEQ, Refundable record deposit
  check(capEnv.n['btn-wallet'].textContent.includes('5,000 tSEQ bonded') && !capEnv.n['btn-wallet'].textContent.includes('Wrong network'),
    'sequentia-testnet wallet passes testnet network check and labels bonded stake in header pill');
  const posText = capEnv.n['position-bar'].textContent;
  check(posText.includes('Bonded stake: 5,000 tSEQ') && posText.includes('Liquid balance: 120 tSEQ') && posText.includes('Refundable record deposit'),
    'position bar renders Bonded stake, Liquid balance, and Refundable record deposit from real wallet schema');

  // Connected wallet delegated to splitSigner (2% fee) auto-syncs calculator fee, re-syncs if pool changes its fee, & preserves manual edits
  const yoursPill = findNodes(capEnv.n['calc-card'], (x) => x.id === 'calc-fee-yours')[0];
  check(yoursPill && yoursPill.textContent === 'Your pool (2%)' && yoursPill.className.includes('active')
    && capEnv.api.getState().CALC_FEE_BP === 200,
    'connected wallet delegated to 2% pool shows active Your pool (2%) pill and auto-sets calculator fee to 2%');

  // Re-sync test: connected pool changes its on-chain fee from 4% -> 6.5% while user has not manually overridden
  let feeChangeFeed = {
    ...FIXTURE,
    pools: FIXTURE.pools.map((p) => (p.signer === splitSigner
      ? { ...p, policy_in_force: { ...p.policy_in_force, commission_bp: 400 } }
      : p)),
  };
  const feeSyncWin = {
    addEventListener: () => {},
    open: () => null,
    sequentia: {
      isSequentia: true,
      on: () => {},
      async request({ method }) {
        if (method === 'getCapabilities') return { provider: 'sequentia-wallet-extension', methods: ['connect', 'getAccounts', 'getNetwork', 'getDelegationState'] };
        if (method === 'connect') return { address: 'tb1qfeesync1234', network: 'sequentia-testnet' };
        if (method === 'getAccounts') return { accounts: [{ address: 'tb1qfeesync1234', network: 'sequentia-testnet' }] };
        if (method === 'getNetwork') return { network: 'sequentia-testnet' };
        if (method === 'getDelegationState') return currentDelState;
        return {};
      },
    },
  };
  const feeSyncEnv = bootPage(FIXTURE, ECONOMICS_FIXTURE, {
    mockWin: feeSyncWin,
    customFetch: async (url) => {
      if (String(url).includes('economics.json')) return { ok: true, status: 200, json: async () => ECONOMICS_FIXTURE };
      return { ok: true, status: 200, json: async () => feeChangeFeed };
    },
  });
  await Promise.all([feeSyncEnv.api.load(), feeSyncEnv.api.loadEconomics()]);
  await feeSyncEnv.api.connectVia('extension');
  check(feeSyncEnv.api.getState().CALC_FEE_BP === 400, 'connected wallet syncs initial 4% pool fee');
  feeChangeFeed = {
    ...FIXTURE,
    pools: FIXTURE.pools.map((p) => (p.signer === splitSigner
      ? { ...p, policy_in_force: { ...p.policy_in_force, commission_bp: 650 } }
      : p)),
  };
  await feeSyncEnv.api.load();
  const updatedYoursPill = findNodes(feeSyncEnv.n['calc-card'], (x) => x.id === 'calc-fee-yours')[0];
  check(feeSyncEnv.api.getState().CALC_FEE_BP === 650
    && updatedYoursPill && updatedYoursPill.textContent === 'Your pool (6.5%)' && updatedYoursPill.className.includes('active'),
    'calculator automatically re-syncs when connected pool updates its fee on-chain (4% -> 6.5%)');

  const tenPillCap = findNodes(capEnv.n['calc-card'], (x) => x.tagName === 'BUTTON' && x.textContent === '10%')[0];
  tenPillCap.onclick();
  await capEnv.api.refreshWalletDetails();
  check(capEnv.api.getState().CALC_FEE_BP === 1000 && capEnv.api.getState().CALC_FEE_USER_EDITED === true,
    'manual calculator fee edit is preserved across wallet refreshes');

  // Dedicated Claim Pool Rewards drawer (NEVER opens Leave Staking Pool!)
  const claimPosBtn = findNodes(capEnv.n['position-bar'], (x) => x.tagName === 'BUTTON' && x.textContent === 'Claim Pool Rewards');
  check(claimPosBtn.length === 1, 'position bar shows dedicated Claim Pool Rewards button for Steady pool');
  claimPosBtn[0].onclick();
  check(capEnv.n['drawer-title'].textContent === 'Claim Pool Rewards',
    'Claim button opens dedicated Claim Pool Rewards drawer (not Leave Staking Pool)');
  check(capEnv.n['drawer-body'].textContent.includes('Approve Claim in Wallet') && !capEnv.n['drawer-body'].textContent.includes('Approve Leave in Wallet'),
    'Claim drawer shows Approve Claim in Wallet and never Approve Leave in Wallet');
  capEnv.api.closeDrawer();

  // Switch away from Steady pool -> Claim-Before-Leave hierarchy + claimedForSigner flip + Done state!
  capEnv.api.openDelegateDrawer(lotterySigner, 'delegate');
  const swBody = capEnv.n['drawer-body'];
  check(swBody.textContent.includes('Bonded stake') && swBody.textContent.includes('5,000 tSEQ')
    && swBody.textContent.includes('tSEQ equiv.') && swBody.textContent.includes('refundable on-chain record deposit')
    && swBody.textContent.includes('1,440 blocks (~24h) in advance'),
    'Delegate drawer shows Bonded stake, equiv. yield, refundable record deposit, and plural blocks guarantee');
  const claimFirstBtn = findNodes(swBody, (x) => x.tagName === 'BUTTON' && x.textContent === 'Claim Pool Rewards First')[0];
  const switchBtnBefore = findNodes(swBody, (x) => x.tagName === 'BUTTON' && x.textContent === 'Approve Switch in Wallet')[0];
  check(claimFirstBtn && claimFirstBtn.className.includes('btn-primary'),
    'Claim Pool Rewards First is primary amber CTA before claiming');
  check(switchBtnBefore && !switchBtnBefore.className.includes('btn-primary') && switchBtnBefore.disabled === false,
    'Approve Switch in Wallet is demoted before claiming and NOT blocked by false 40,000 tSEQ delegator minimum');

  // Click Claim Pool Rewards First -> honest post-claim heading & maturity warning + promotes Approve Switch!
  await claimFirstBtn.onclick();
  check(capEnv.n['drawer-body'].textContent.includes('✓ Claim submitted')
    && !capEnv.n['drawer-body'].textContent.includes('safe to switch')
    && capEnv.n['drawer-body'].textContent.includes('1,000-block (~17h) coinbase maturity window'),
    'after claiming, card shows honest Claim submitted heading and 1,000-block maturity note');
  const switchBtnAfter = findNodes(capEnv.n['drawer-body'], (x) => x.tagName === 'BUTTON' && x.textContent === 'Approve Switch in Wallet')[0];
  check(switchBtnAfter && switchBtnAfter.className.includes('btn-primary'),
    'after claiming, Approve Switch in Wallet is promoted to primary CTA');

  // Click Approve Switch -> ends cleanly on Done state (NEVER flips to Approve Leave in Wallet!)
  await switchBtnAfter.onclick();
  check(calledMethods.some((m) => m.method === 'delegateToPool' && m.params.signer === lotterySigner),
    'clicking Approve Switch calls delegateToPool with validated pool signer');
  const doneText = capEnv.n['drawer-body'].textContent;
  check(doneText.includes('Pool Switched') && doneText.includes('Done') && !doneText.includes('Approve Leave in Wallet'),
    'successful delegation ends on clean Done state instead of flipping to Approve Leave in Wallet');
  capEnv.api.closeDrawer();

  // Leave Done copy clarifies coins stay staked and record deposit returns
  capEnv.api.openDelegateDrawer(lotterySigner, 'leave');
  const leaveApproveBtn = findNodes(capEnv.n['drawer-body'], (x) => x.tagName === 'BUTTON' && x.textContent === 'Approve Leave in Wallet')[0];
  await leaveApproveBtn.onclick();
  check(capEnv.n['drawer-body'].textContent.includes('Your tSEQ stays staked. Your delegation record deposit returns to your wallet once confirmed.'),
    'Leave Done copy clarifies tSEQ stays staked and record deposit returns');
  capEnv.api.closeDrawer();

  // Verify waiting/leaving state surfaces pendingNotice in position bar
  check(capEnv.n['position-bar'].textContent.includes('Leaving pool') && capEnv.n['position-bar'].textContent.includes('Leaving pool on next block'),
    'leaving delegation state surfaces pendingNotice clearly');

  // Verify direct pool risk warning in drawer
  capEnv.api.openDelegateDrawer(directSigner, 'delegate');
  check(capEnv.n['drawer-body'].textContent.includes('Fixed address pool notice'),
    'Fixed address (direct) pool displays risk warning in drawer');
  capEnv.api.closeDrawer();

  // Case C: Self-delegation prevention (pool.signer === stakerPubkey) & stakedAtoms === "0" guidance
  const selfWin = {
    addEventListener: () => {},
    open: () => null,
    sequentia: {
      isSequentia: true,
      on: () => {},
      async request({ method }) {
        if (method === 'getCapabilities') return { provider: 'sequentia-wallet-extension', methods: ['connect', 'getAccounts', 'getNetwork', 'getDelegationState', 'delegateToPool'] };
        if (method === 'connect') return { address: 'tb1qselfsigner1234', network: 'sequentia-testnet' };
        if (method === 'getAccounts') return { accounts: [{ address: 'tb1qselfsigner1234', network: 'sequentia-testnet' }] };
        if (method === 'getNetwork') return { network: 'sequentia-testnet' };
        if (method === 'getDelegationState') {
          return {
            stakerPubkey: lotterySigner, // matches pool 1!
            state: 'none',
            poolSigner: null,
            recordAtoms: '0',
            recordTxid: null,
            stakedAtoms: '0',            // 0 bonded stake!
            liquidTseqAtoms: '5000000000000',
            canJoin: false,
            canMove: false,
            canLeave: false,
            pendingNotice: null,
          };
        }
        return {};
      },
    },
  };
  const selfEnv = bootPage(FIXTURE, ECONOMICS_FIXTURE, { mockWin: selfWin });
  await Promise.all([selfEnv.api.load(), selfEnv.api.loadEconomics()]);
  await selfEnv.api.connectVia('extension');
  check(selfEnv.n['position-bar'].textContent.includes('Bond stake in your wallet first'),
    'stakedAtoms === 0 shows Bond stake in your wallet first callout');
  const selfPoolCard = findNodes(selfEnv.n['pool-list'], (x) => x.tagName === 'ARTICLE' && x.getAttribute('data-signer') === lotterySigner)[0];
  check(selfPoolCard && selfPoolCard.textContent.includes('Your own signer')
    && findNodes(selfPoolCard, (x) => x.tagName === 'BUTTON' && x.textContent === 'Delegate').length === 0,
    'pool matching user stakerPubkey displays Your own signer and omits Delegate CTA');
  selfEnv.api.openDelegateDrawer(splitSigner, 'delegate');
  const zeroBondApprove = findNodes(selfEnv.n['drawer-body'], (x) => x.tagName === 'BUTTON' && x.textContent === 'Approve in Wallet')[0];
  check(selfEnv.n['drawer-body'].textContent.includes('Bond stake in your wallet first') && zeroBondApprove && zeroBondApprove.disabled === true,
    'drawer with stakedAtoms === 0 guides user to bond stake first and disables blind Approve click');

  // Case D: Wallet Network Mismatch Guard (both directions: mainnet wallet on testnet board AND testnet wallet on mainnet board!)
  let mismatchInvoked = false;
  const misWin = {
    addEventListener: () => {},
    open: () => null,
    sequentia: {
      isSequentia: true,
      on: () => {},
      async request({ method }) {
        if (method === 'getCapabilities') return { provider: 'sequentia-wallet-extension', methods: ['connect', 'getAccounts', 'getNetwork', 'getDelegationState', 'delegateToPool'] };
        if (method === 'connect') return { address: 'sq1qmainnetaddr123', network: 'sequentia-mainnet' };
        if (method === 'getAccounts') return { accounts: [{ address: 'sq1qmainnetaddr123', network: 'sequentia-mainnet' }] };
        if (method === 'getNetwork') return { network: 'sequentia-mainnet' };
        if (method === 'getDelegationState') {
          return {
            stakerPubkey: userStakerPubkey, state: 'none', poolSigner: null, recordAtoms: '0',
            stakedAtoms: '5000000000000', liquidTseqAtoms: '100000000000',
            canJoin: true, canMove: false, canLeave: false, pendingNotice: null,
          };
        }
        if (method === 'delegateToPool') { mismatchInvoked = true; return { txid: 'aa'.repeat(32) }; }
        return {};
      },
    },
  };
  const misEnv = bootPage(FIXTURE, ECONOMICS_FIXTURE, { mockWin: misWin });
  await Promise.all([misEnv.api.load(), misEnv.api.loadEconomics()]);
  await misEnv.api.connectVia('extension');
  check(misEnv.n['position-bar'].textContent.includes('Wallet network mismatch'),
    'sequentia-mainnet wallet on testnet board displays Wallet network mismatch banner');
  misEnv.api.openDelegateDrawer(lotterySigner, 'delegate');
  const misBtn = findNodes(misEnv.n['drawer-body'], (x) => x.tagName === 'BUTTON' && x.textContent === 'Approve in Wallet')[0];
  check(misBtn && misBtn.disabled === true, 'network mismatch disables Approve in Wallet button');
  if (misBtn) await misBtn.onclick();
  check(!mismatchInvoked, 'network mismatch handler refuses to invoke delegateToPool');

  // sequentia-mainnet wallet on mainnet board passes cleanly; sequentia-testnet on mainnet mismatches!
  const mainMatchEnv = bootPage({ ...FIXTURE, chain: 'sequentia' }, ECONOMICS_FIXTURE, { mockWin: misWin });
  await Promise.all([mainMatchEnv.api.load(), mainMatchEnv.api.loadEconomics()]);
  await mainMatchEnv.api.connectVia('extension');
  check(!mainMatchEnv.n['position-bar'].textContent.includes('Wallet network mismatch'),
    'sequentia-mainnet wallet passes cleanly on mainnet board');

  const testOnMainEnv = bootPage({ ...FIXTURE, chain: 'sequentia' }, ECONOMICS_FIXTURE, { mockWin: selfWin });
  await Promise.all([testOnMainEnv.api.load(), testOnMainEnv.api.loadEconomics()]);
  await testOnMainEnv.api.connectVia('extension');
  check(testOnMainEnv.n['position-bar'].textContent.includes('Wallet network mismatch'),
    'sequentia-testnet wallet triggers network mismatch on mainnet board');

  // Case F: Extension WITHOUT claimPoolRewards (graceful fallback), unknown state, waiting w/ poolSigner: null, none w/ pendingNotice, & DRAWER_REQ_ID guard
  let resolveSlowDelegate;
  let extState = {
    stakerPubkey: userStakerPubkey,
    state: 'in-pool',
    poolSigner: splitSigner,
    recordAtoms: '50000',
    stakedAtoms: '5000000000000',
    liquidTseqAtoms: '100000000000',
    canJoin: false,
    canMove: true,
    canLeave: true,
    pendingNotice: null,
  };
  const noClaimWin = {
    addEventListener: () => {},
    open: () => null,
    sequentia: {
      isSequentia: true,
      on: () => {},
      async request({ method }) {
        if (method === 'getCapabilities') {
          return { provider: 'sequentia-wallet-extension', methods: ['connect', 'getAccounts', 'getNetwork', 'getDelegationState', 'delegateToPool', 'undelegatePool'] };
        }
        if (method === 'connect') return { address: 'tb1qnoclaim1234', network: 'sequentia-testnet' };
        if (method === 'getAccounts') return { accounts: [{ address: 'tb1qnoclaim1234', network: 'sequentia-testnet' }] };
        if (method === 'getNetwork') return { network: 'sequentia-testnet' };
        if (method === 'getDelegationState') return extState;
        if (method === 'delegateToPool') {
          return await new Promise((res) => { resolveSlowDelegate = () => res({ txid: 'bb'.repeat(32) }); });
        }
        return {};
      },
    },
  };
  const ncEnv = bootPage(FIXTURE, ECONOMICS_FIXTURE, { mockWin: noClaimWin });
  await Promise.all([ncEnv.api.load(), ncEnv.api.loadEconomics()]);
  await ncEnv.api.connectVia('extension');
  check(findNodes(ncEnv.n['position-bar'], (x) => x.tagName === 'BUTTON' && x.textContent === 'Claim Pool Rewards').length === 0,
    'extension without claimPoolRewards omits Claim button in position bar');
  ncEnv.api.openDelegateDrawer(lotterySigner, 'delegate');
  check(ncEnv.n['drawer-body'].textContent.includes('Trigger claimpoolrewards from your wallet')
    && !ncEnv.n['drawer-body'].textContent.includes('Claim Pool Rewards First'),
    'extension without claimPoolRewards shows graceful claimpoolrewards guidance in guard');

  // DRAWER_REQ_ID guard: start slow delegate on lotterySigner, switch drawer to directSigner mid-flight, resolve slow call -> must NOT overwrite directSigner drawer with Done!
  const slowBtn = findNodes(ncEnv.n['drawer-body'], (x) => x.tagName === 'BUTTON' && x.textContent === 'Approve Switch in Wallet')[0];
  const slowPromise = slowBtn.onclick();
  await new Promise((r) => setTimeout(r, 0));
  ncEnv.api.openDelegateDrawer(directSigner, 'delegate');
  resolveSlowDelegate();
  await slowPromise;
  check(ncEnv.api.getState().DRAWER_DONE === null && ncEnv.n['drawer-body'].textContent.includes('Fixed address pool notice'),
    'DRAWER_REQ_ID prevents late resolution from overwriting newly opened drawer for another pool');
  ncEnv.api.closeDrawer();

  // state === 'unknown' preserves prior stakedAtoms on refresh (never overwrites with 0), shows Unavailable in Delegate & Account drawers, and disables Approve!
  extState = { stakerPubkey: null, state: 'unknown', poolSigner: null, recordAtoms: '0', stakedAtoms: '0', liquidTseqAtoms: null, pendingNotice: 'Wallet indexer syncing' };
  await ncEnv.api.refreshWalletDetails();
  check(ncEnv.api.getState().WALLET_STATE.stakedAtoms === 5000000000000n,
    'state=unknown preserves prior stakedAtoms instead of overwriting with 0');
  check(ncEnv.n['position-bar'].textContent.includes('Could not read delegation status from wallet')
    && !ncEnv.n['position-bar'].textContent.includes('Bond stake in your wallet first'),
    'state=unknown shows Could not read delegation status (never 0 bonded stake)');
  ncEnv.api.openDelegateDrawer(lotterySigner, 'delegate');
  const unkApprove = findNodes(ncEnv.n['drawer-body'], (x) => x.tagName === 'BUTTON' && x.textContent === 'Approve in Wallet')[0];
  check(ncEnv.n['drawer-body'].textContent.includes('Unavailable') && unkApprove && unkApprove.disabled === true,
    'Delegate drawer displays Unavailable and disables Approve while state=unknown');
  ncEnv.api.openDrawer('account');
  check(ncEnv.n['drawer-body'].textContent.includes('Could not read delegation status from wallet')
    && ncEnv.n['drawer-body'].textContent.includes('Wallet indexer syncing')
    && ncEnv.n['drawer-body'].textContent.includes('Unavailable'),
    'Account drawer displays unknown status warning, pendingNotice, and Unavailable rows');
  ncEnv.api.closeDrawer();

  // state === 'waiting' with poolSigner === null shows Pending delegation (never Not delegated)
  extState = { stakerPubkey: userStakerPubkey, state: 'waiting', poolSigner: null, recordAtoms: '50000', stakedAtoms: '5000000000000', liquidTseqAtoms: '100000000000', pendingNotice: 'Awaiting first join confirmation' };
  await ncEnv.api.refreshWalletDetails();
  check(ncEnv.n['position-bar'].textContent.includes('Pending delegation') && ncEnv.n['position-bar'].textContent.includes('Awaiting first join confirmation')
    && !ncEnv.n['position-bar'].textContent.includes('Ready to delegate'),
    'state=waiting with poolSigner=null shows Pending delegation and pendingNotice');

  // state === 'none' with pendingNotice still surfaces notice!
  extState = { stakerPubkey: userStakerPubkey, state: 'none', poolSigner: null, recordAtoms: '0', stakedAtoms: '5000000000000', liquidTseqAtoms: '100000000000', pendingNotice: 'Previous leave confirmed; you can rejoin anytime.' };
  await ncEnv.api.refreshWalletDetails();
  check(ncEnv.n['position-bar'].textContent.includes('Previous leave confirmed; you can rejoin anytime.'),
    'state=none surfaces pendingNotice in position bar');

  // Auto-refresh timer test: 30s when waiting/leaving, 60s when settled, skipped when DRAWER_BUSY
  {
    let delCalls = 0;
    let timerState = { stakerPubkey: userStakerPubkey, state: 'waiting', poolSigner: lotterySigner, recordAtoms: '50000', stakedAtoms: '5000000000000', liquidTseqAtoms: '100000000000' };
    const timerWin = {
      addEventListener: () => {},
      open: () => null,
      sequentia: {
        isSequentia: true,
        on: () => {},
        async request({ method }) {
          if (method === 'getCapabilities') return { provider: 'sequentia-wallet-extension', methods: ['connect', 'getAccounts', 'getNetwork', 'getDelegationState'] };
          if (method === 'connect') return { address: 'tb1qtimer123', network: 'sequentia-testnet' };
          if (method === 'getAccounts') return { accounts: [{ address: 'tb1qtimer123', network: 'sequentia-testnet' }] };
          if (method === 'getNetwork') return { network: 'sequentia-testnet' };
          if (method === 'getDelegationState') { delCalls += 1; return timerState; }
          return {};
        },
      },
    };
    const tEnv = bootPage(FIXTURE, ECONOMICS_FIXTURE, { mockWin: timerWin });
    await Promise.all([tEnv.api.load(), tEnv.api.loadEconomics()]);
    await tEnv.api.connectVia('extension');
    const tick = tEnv.intervals[0].cb;
    delCalls = 0;
    // Tick 1 (waiting): refreshes on 30s tick
    tick();
    await new Promise((r) => setTimeout(r, 10));
    check(delCalls === 1, 'auto-refresh refreshes getDelegationState on every 30s tick when waiting');
    // Tick 2 (busy): skipped while DRAWER_BUSY is true
    tEnv.api.setBusy(true);
    tick();
    await new Promise((r) => setTimeout(r, 10));
    check(delCalls === 1, 'auto-refresh skips wallet refresh while DRAWER_BUSY is true');
    tEnv.api.setBusy(false);
    // Settled (in-pool): odd tick #3 skipped, even tick #4 refreshes (60s cadence)
    timerState = { ...timerState, state: 'in-pool' };
    await tEnv.api.refreshWalletDetails();
    delCalls = 0;
    tick(); // tick 3 (odd)
    await new Promise((r) => setTimeout(r, 10));
    check(delCalls === 0, 'settled wallet skips odd 30s tick');
    tick(); // tick 4 (even -> 60s)
    await new Promise((r) => setTimeout(r, 10));
    check(delCalls === 1, 'settled wallet refreshes on 60s even tick');
  }

  // Case E: Disconnect event refreshes open drawer & listener deduplication
  const discHandlers = listeners.get('disconnect') || [];
  check(discHandlers.length === 1, 'wallet disconnect listener is attached once (deduplicated)');
  capEnv.api.openDrawer('account');
  discHandlers[0]();
  check(capEnv.api.getState().DRAWER_MODE === 'connect' && capEnv.n['drawer-body'].textContent.includes('disconnected'),
    'disconnect event refreshes open drawer instead of leaving stale account view');
}

// =========================================================================
// COMPLETE MAINNET SWITCH CHECKS (zero leaked testnet details!)
// =========================================================================
{
  const preEnv = bootPage(FIXTURE, ECONOMICS_FIXTURE);
  check(preEnv.n['testnet-bar'].hidden === true, 'testnet banner stays hidden before feed confirms testnet');

  const mEnv = bootPage({ ...FIXTURE, chain: 'sequentia' }, ECONOMICS_FIXTURE, { hash: '#on-chain' });
  await Promise.all([mEnv.api.load(), mEnv.api.loadEconomics()]);
  check(mEnv.n['testnet-bar'].hidden === true && mEnv.n['network-note'].hidden === true,
    'mainnet hides testnet notice banner and footer testnet note');
  check(mEnv.n['nav-faucet'].hidden === true && mEnv.n['foot-faucet'].hidden === true,
    'mainnet hides Faucet links in top nav and footer');
  check(mEnv.n['brand-logo'].src.includes('Sequentia-menu-logo.svg') && !mEnv.n['brand-logo'].src.includes('Testnet'),
    'mainnet swaps brand logo to mainnet icon');
  check(mEnv.n.intro.textContent.includes('Sequence (SEQ)') && !mEnv.n.stats.textContent.includes('tSEQ')
    && !mEnv.n.stats.textContent.includes('testnet'),
    'mainnet hero uses SEQ with zero testnet labels');
  check(mEnv.n['calc-card'].textContent.includes('SEQ equiv.') && !mEnv.n['calc-card'].textContent.includes('tSEQ')
    && !mEnv.n['calc-card'].textContent.includes('testnet ref'),
    'mainnet calculator uses SEQ equiv. and USD with zero testnet labels');
  check(mEnv.n['revenue-card'].textContent.includes('OILX, SEQ') && !mEnv.n['revenue-card'].textContent.includes('tSEQ'),
    'mainnet revenue card lists SEQ instead of tSEQ');

  // Mainnet explorer & Bitcoin mainnet mempool URLs + copy
  mEnv.api.setOnChainTab('txs');
  const mainSeqLinks = findNodes(mEnv.n['onchain-panel'], (x) => x.tagName === 'A');
  check(mainSeqLinks.length > 0 && mainSeqLinks.every((a) => a.href.startsWith('https://sequentia.io/explorer/tx/')),
    'mainnet drip tx links point to https://sequentia.io/explorer/tx/');
  mEnv.api.setOnChainTab('assets');
  const mainAssetsText = mEnv.n['onchain-panel'].textContent;
  check(mainAssetsText.includes('Bitcoin mainnet') && mainAssetsText.includes('bc1q...')
    && !mainAssetsText.includes('testnet4') && !mainAssetsText.includes('tb1q'),
    'mainnet BTC L1 section uses Bitcoin mainnet and bc1q... (zero testnet4/tb1q)');
  const mainBtcLinks = findNodes(mEnv.n['onchain-panel'], (x) => x.tagName === 'A');
  check(mainBtcLinks.length > 0 && mainBtcLinks.every((a) => a.href.startsWith('https://mempool.space/tx/')),
    'mainnet BTC L1 batch links point to https://mempool.space/tx/');
}

// =========================================================================
// Sync warnings, degraded price feed & strict XSS tests
// =========================================================================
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

  const degEnv = bootPage(FIXTURE, {
    ...ECONOMICS_FIXTURE,
    price_status: 'error: http://secret-oracle:9999 <script>alert(1)</script>',
  }, { hash: '#on-chain' });
  await Promise.all([degEnv.api.load(), degEnv.api.loadEconomics()]);
  const degAll = degEnv.n.stats.textContent + degEnv.n['revenue-card'].textContent + degEnv.n['onchain-panel'].textContent;
  check(degAll.includes('Price feed degraded') && !degAll.includes('secret-oracle'),
    'degraded price_status shows clean notice and never leaks raw error detail');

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
  check(api.dripSourceInfo({ toString: 1, constructor: 1 }).label === 'toString, constructor',
    'dripSourceInfo uses Object.hasOwn safely');
}

console.log(failures ? `\n${failures} FAILED` : '\nPAGE RENDER OK');
process.exit(failures ? 1 : 0);
