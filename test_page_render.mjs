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

const page = fs.readFileSync(HERE + 'index.html', 'utf8');
const script = page.match(/<script>([\s\S]*?)<\/script>/)[1];

// A DOM just real enough for the page's own render path.
const nodes = {};
const mk = (id) => (nodes[id] = { id, innerHTML: '', textContent: '', className: '', querySelectorAll: () => [] });
['stats', 'pending', 'rows', 'status', 'tbl'].forEach(mk);
const doc = { getElementById: (id) => nodes[id] || mk(id), querySelectorAll: () => [] };

const api = new Function('document', 'fetch', 'setInterval', 'console',
  script + '\nreturn {render, load, keyLabel, tickerOf, isMainnet, syncWarnings, whenBinds, seq, pct, policyLine, ago, blocksSpan, production,' +
  ' open: (k) => { OPEN = k; render(); }};')(
  doc, async () => ({ ok: true, json: async () => feed }), () => 0, console);

function renderFeed(feed) {
  const n = {};
  const make = (id) => (n[id] = { id, innerHTML: '', textContent: '', className: '', hidden: false, querySelectorAll: () => [] });
  ['stats', 'pending', 'rows', 'status', 'sync', 'intro', 'network-note', 'tbl'].forEach(make);
  const view = new Function('document', 'fetch', 'setInterval', 'console',
    script + '\nreturn {load, open: (k) => { OPEN = k; render(); }};')(
    { getElementById: (id) => n[id] || make(id), querySelectorAll: () => [] },
    async () => ({ ok: true, json: async () => feed }), () => 0, console);
  return view.load().then(() => ({ n, view }));
}

await api.load();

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
    const n = {};
    const make = (id) => (n[id] = {
      id, innerHTML: '', textContent: '', className: '', hidden: false, querySelectorAll: () => [],
    });
    ['stats', 'pending', 'rows', 'status', 'sync', 'intro', 'network-note', 'tbl', 'notice-inline', 'window-inline'].forEach(make);
    const view = new Function('document', 'fetch', 'setInterval', 'console',
      script + '\nreturn {load};')(
      { getElementById: (id) => n[id] || make(id), querySelectorAll: () => [] },
      async () => {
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

console.log(failures ? `\n${failures} FAILED` : '\nPAGE RENDER OK');
process.exit(failures ? 1 : 0);
