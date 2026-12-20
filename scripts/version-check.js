#!/usr/bin/env node
/*
 * 版本自动检测（按网站下载来源）
 * ------------------------------------------------------------
 * 直接读取 data.js 里每张「带版本号」卡片的 version 与下载来源（secret），
 * 逐个去来源处查上游最新版本，和卡片标注版本比对，输出「有更新 / 已最新 / 需人工」清单。
 * 不再依赖手工维护的 watchlist：卡片上写了什么下载来源，就查什么来源。
 *
 * 来源分类：
 *   - GitHub（secret 是 github.com/<owner>/<repo> 链接，含 /releases 也能识别）
 *       · 先查 /releases/latest（正式版）；404 时回退 /tags，取最大的稳定标签（跳过 alpha/beta/rc 等预发布）
 *       · secret 是数组时（如番茄小说下载器新旧两仓），按 SOURCE_PICK 指定用哪个仓库
 *       · 少数仓库 tag 和卡片版本号写法不同，用 REPO_VERSION_RULES 换算
 *   - 官网 / 网页（其他 http(s) 链接）
 *       · 复用 scripts/watchlist.json 里同名的 site 规则（锚点正则、抓取页）
 *       · watchlist 标为 manual 的直接归「需人工」，不再抓取
 *       · 其余按通用规则从页面提取（三段号唯一/最大 → 两段号兜底）
 *   - 无来源（secret 为空、secretText 是「QQ 群文件」等）→ 需人工
 *
 * 用法：
 *   node scripts/version-check.js                 # 人类可读报告
 *   node scripts/version-check.js --json          # JSON（供自动化消费）
 *   node scripts/version-check.js --section novel # 只查某个专区（id 或中文名）
 *   node scripts/version-check.js --only 番茄      # 只查名称含关键字的卡片
 *   node scripts/version-check.js --cache 30      # 上游结果缓存 30 分钟（Temp/version-check-cache.json）
 *   node scripts/version-check.js --help
 *
 * 环境变量：
 *   GITHUB_TOKEN  可选；不设时匿名调用 GitHub API（60 次/小时，本脚本一次全量约 26 次，通常够用）
 *
 * 退出码：0 正常（无论有没有更新）；1 数据读取等致命错误。
 */

'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..');
const DATA_FILE = path.join(ROOT, 'data.js');
const WATCH_FILE = path.join(__dirname, 'watchlist.json');
const CACHE_FILE = path.join(ROOT, 'Temp', 'version-check-cache.json');

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ' +
  '(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const argv = process.argv.slice(2);
function argValue(name) {
  const i = argv.indexOf(name);
  return i >= 0 ? argv[i + 1] : null;
}
const AS_JSON = argv.includes('--json');
const SHOW_HELP = argv.includes('--help') || argv.includes('-h');
const FILTER_SECTION = argValue('--section');
const FILTER_ONLY = argValue('--only');
const CACHE_MIN = Math.max(0, parseInt(argValue('--cache') || '0', 10) || 0);
const GH_CONCURRENCY = 3;
const SITE_CONCURRENCY = 3;
const GH_TIMEOUT = 25000;
const SITE_TIMEOUT = 20000;
const SITE_RETRIES = 2;

/* ------------------------- 规则表 ------------------------- */

/* 同一工具在卡片里有多个来源时，指定优先查哪个仓库（按顺序） */
const SOURCE_PICK = {
  '番茄小说下载器': ['POf-L/Fanqie-novel-Downloader'],
};

/* 仓库专属：release/tag → 卡片使用的版本号（默认直接用 tag_name） */
const REPO_VERSION_RULES = {
  // tag 形如 unsigned-v2026.12.20-907-r944 → 版本 2026.12.20-907
  'POf-L/Fanqie-novel-Downloader': r => {
    const m = /^unsigned-v(.+)-r\d+$/.exec(r.tag || '') ||
      /(\d{4}\.\d{1,2}\.\d{1,2}-\d+)/.exec(r.name || '');
    return m ? (m[1] || m[0]) : r.tag;
  },
  // tag 形如 app-v2.0.6-118 → 版本 2.0.6+118
  'Xanerix/guoapp': r => {
    const m = /^app-v(.+)-(\d+)$/.exec(r.tag || '');
    return m ? m[1] + '+' + m[2] : r.tag;
  },
  // tag 是 v0.102.3290（少一段 .0），release 名写着 Release v0.102.3290.0
  'microsoft/PowerToys': r => {
    const m = /(\d+\.\d+\.\d+\.\d+)/.exec(r.name || '');
    return m ? m[1] : r.tag;
  },
};

/* 下载来源不是版本页的卡片（查到也没意义，直接归需人工） */
const SKIP_SOURCES = {
  '洛雪音乐（含音源）': '下载来源是音源检测站（给播放器导入的音源列表），不是软件版本页',
};

/* 这些站点整站不做自动检测：论坛帖 / 飞书文档 … */
const MANUAL_HOSTS = {
  '52pojie.cn': '论坛帖子页，版本号写在正文/附件里，无固定结构',
  'feishu.cn': '飞书文档需要登录，无法自动读取',
};

/* ------------------------- 版本号工具 ------------------------- */

const PRERELEASE = /^(alpha|beta|rc|pre|preview|dev|nightly|canary|snapshot|insider)\d*$/i;

function parseVer(v) {
  const s = String(v == null ? '' : v).trim().replace(/^v/i, '');
  const low = s.toLowerCase();
  const parts = low.split(/[.\-_+\s]+/).filter(Boolean);
  const nums = [];
  const tails = [];
  for (const p of parts) {
    const m = /^(\d+)(.*)$/.exec(p);
    if (m) {
      nums.push(parseInt(m[1], 10));
      if (m[2]) tails.push(m[2].replace(/^[._-]+/, ''));
    } else {
      tails.push(p);
    }
  }
  return { low, nums, tails: tails.filter(Boolean) };
}

/**
 * 比较两个版本号：返回 1 (a>b) / -1 (a<b) / 0 (相同) / null (无法可靠判断)
 * 数字段逐段比；数字相同时，alpha/beta/rc 之类预发布尾巴判更旧，
 * 其它字母尾巴（如 -fix）不改变大小，但两边尾巴不同且都不是预发布时判 null 交给人工。
 */
function cmpVer(a, b) {
  const A = parseVer(a);
  const B = parseVer(b);
  if (A.low === B.low) return 0;
  if (!A.nums.length || !B.nums.length) return null;
  const n = Math.max(A.nums.length, B.nums.length);
  for (let i = 0; i < n; i++) {
    const x = A.nums[i] || 0;
    const y = B.nums[i] || 0;
    if (x !== y) return x > y ? 1 : -1;
  }
  const preA = A.tails.some(t => PRERELEASE.test(t));
  const preB = B.tails.some(t => PRERELEASE.test(t));
  if (preA !== preB) return preA ? -1 : 1;
  if (preA && preB) {
    const ta = A.tails.join('-'), tb = B.tails.join('-');
    return ta === tb ? 0 : null;
  }
  if (A.tails.join('-') === B.tails.join('-')) return 0;
  return null;
}

/* ------------------------- 缓存 ------------------------- */

let cache = {};
let cacheDirty = false;
if (CACHE_MIN > 0) {
  try { cache = JSON.parse(fs.readFileSync(CACHE_FILE, 'utf8')); } catch (e) { cache = {}; }
}

function cacheGet(key) {
  if (CACHE_MIN <= 0) return null;
  const hit = cache[key];
  if (!hit) return null;
  if (Date.now() - hit.t > CACHE_MIN * 60000) return null;
  return hit.r;
}

function cacheSet(key, r) {
  if (CACHE_MIN <= 0) return;
  cache[key] = { t: Date.now(), r };
  cacheDirty = true;
}

function cacheFlush() {
  if (!cacheDirty) return;
  try {
    fs.mkdirSync(path.dirname(CACHE_FILE), { recursive: true });
    fs.writeFileSync(CACHE_FILE, JSON.stringify(cache));
  } catch (e) { /* 缓存写失败不影响检测 */ }
}

/* ------------------------- GitHub 来源 ------------------------- */

const GH_TOKEN = process.env.GITHUB_TOKEN || '';

function ghHeaders() {
  const h = {
    'User-Agent': 'ldgj-version-check',
    'Accept': 'application/vnd.github+json',
  };
  if (GH_TOKEN) h.Authorization = 'Bearer ' + GH_TOKEN;
  return h;
}

class RateLimitError extends Error {}
let ghLimitedMsg = null;   // 一旦撞上限流，本轮其余 GitHub 检测直接标记，不再继续打接口

async function ghGet(url) {
  if (ghLimitedMsg) throw new RateLimitError(ghLimitedMsg);
  let lastErr;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetch(url, {
        headers: ghHeaders(),
        signal: AbortSignal.timeout(GH_TIMEOUT),
      });
      if (res.status === 403 || res.status === 429) {
        const remain = res.headers.get('x-ratelimit-remaining');
        let body = '';
        try { body = (await res.text()).slice(0, 200); } catch (e) { /* ignore */ }
        if (remain === '0' || /rate limit/i.test(body)) {
          let when = '';
          const reset = Number(res.headers.get('x-ratelimit-reset') || 0);
          if (reset > 0) {
            const d = new Date(reset * 1000);
            const p2 = n => String(n).padStart(2, '0');
            when = `，${p2(d.getHours())}:${p2(d.getMinutes())} 重置`;
          }
          ghLimitedMsg = `GitHub 匿名 API 额度用尽${when}（每小时 60 次；可设 GITHUB_TOKEN 或稍后再跑）`;
          throw new RateLimitError(ghLimitedMsg);
        }
        throw new Error('HTTP ' + res.status);
      }
      return res;
    } catch (e) {
      if (e instanceof RateLimitError) throw e;
      lastErr = e;
      if (attempt === 0) await new Promise(r => setTimeout(r, 1500));
    }
  }
  throw lastErr;
}

function pickStableTag(tags) {
  const names = (tags || []).map(t => t.name).filter(Boolean);
  if (!names.length) return null;
  const stable = names.filter(n => !parseVer(n).tails.some(t => PRERELEASE.test(t)));
  const pool = stable.length ? stable : names;
  return pool.slice().sort((a, b) => {
    const c = cmpVer(a, b);
    return c === null ? 0 : -c;   // 大的在前
  })[0];
}

async function checkGithub(repo) {
  const key = 'gh:' + repo.toLowerCase();
  const cached = cacheGet(key);
  if (cached) return cached;

  let res = await ghGet('https://api.github.com/repos/' + repo + '/releases/latest');
  if (res.status === 200) {
    const j = await res.json();
    const rel = {
      tag: j.tag_name || '',
      name: j.name || '',
      published: (j.published_at || '').slice(0, 10),
      url: j.html_url || 'https://github.com/' + repo + '/releases',
    };
    const rule = REPO_VERSION_RULES[repo];
    const latest = rule ? rule(rel) : rel.tag;
    const out = {
      ok: true, kind: 'release', repo, tag: rel.tag, latest: String(latest || rel.tag),
      published: rel.published, url: rel.url, note: '',
    };
    cacheSet(key, out);
    return out;
  }

  if (res.status === 404) {
    // 没有正式 release（或整个仓库没有 release）→ 回退 tags
    const res2 = await ghGet('https://api.github.com/repos/' + repo + '/tags?per_page=30');
    if (res2.status === 200) {
      const tags = await res2.json();
      const best = pickStableTag(tags);
      if (best) {
        const out = {
          ok: true, kind: 'tags', repo, tag: best, latest: best,
          published: '', url: 'https://github.com/' + repo + '/tags', note: '仓库无 release，取 tags 里最大的稳定标签',
        };
        cacheSet(key, out);
        return out;
      }
      return { ok: false, error: '仓库既无 release 也无 tag' };
    }
    if (res2.status === 404) return { ok: false, error: '仓库不存在或无权访问（404）' };
    return { ok: false, error: 'tags 接口 HTTP ' + res2.status };
  }

  return { ok: false, error: 'releases 接口 HTTP ' + res.status };
}

/* ------------------------- 网页来源 ------------------------- */

const PATTERNS = {
  strict: '[0-9]+\\.[0-9]+\\.[0-9]+(?:\\.[0-9]+)*',
  loose: '[0-9]+\\.[0-9]+(?:\\.[0-9]+)*',
};

function stripNoise(html) {
  return String(html)
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<[^>]*>/g, ' ');
}

function matchAll(text, pattern) {
  const re = new RegExp(pattern, 'g');
  const out = [];
  let m;
  while ((m = re.exec(text)) !== null) {
    out.push(m[0]);
    if (out.length > 400) break;
  }
  return out;
}

function extractVersion(html, rule) {
  if (rule && rule.anchor) {
    try {
      const am = String(html).match(new RegExp(rule.anchor, 'i'));
      if (am) {
        const v = (am[1] || am[0] || '').trim();
        if (/[0-9]/.test(v)) return { ok: true, version: v, how: 'anchor' };
      }
    } catch (e) {
      return { ok: false, error: '锚点正则不合法：' + e.message };
    }
  }
  const clean = stripNoise(html);
  const strictHits = matchAll(clean, PATTERNS.strict);
  if (strictHits.length) {
    const uniq = [...new Set(strictHits)];
    if (uniq.length === 1) return { ok: true, version: uniq[0], how: 'strict-unique' };
    const best = uniq.slice().sort((a, b) => {
      const c = cmpVer(b, a);
      return c === null ? 0 : c;
    })[0];
    return { ok: true, version: best, how: 'strict-max' };
  }
  const looseHits = matchAll(clean, PATTERNS.loose);
  if (looseHits.length) {
    const freq = new Map();
    for (const h of looseHits) freq.set(h, (freq.get(h) || 0) + 1);
    const ranked = [...freq.entries()].sort((a, b) => {
      if (b[1] !== a[1]) return b[1] - a[1];
      const c = cmpVer(b[0], a[0]);
      return c === null ? 0 : c;
    });
    return { ok: true, version: ranked[0][0], how: 'loose' };
  }
  return { ok: false, error: '页面里没匹配到版本号' };
}

async function fetchSiteOnce(url, rule) {
  try {
    const res = await fetch(url, {
      headers: {
        'User-Agent': UA,
        'Accept': 'text/html,application/xhtml+xml,*/*;q=0.8',
        'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8',
      },
      redirect: 'follow',
      signal: AbortSignal.timeout(SITE_TIMEOUT),
    });
    if (!res.ok) return { ok: false, error: 'HTTP ' + res.status };
    const html = await res.text();
    const r = extractVersion(html, rule);
    if (r.ok) r.bytes = html.length;
    return r;
  } catch (e) {
    const msg = e.name === 'TimeoutError' || e.name === 'AbortError'
      ? `超时（>${SITE_TIMEOUT / 1000}s）` : e.message;
    return { ok: false, error: '请求失败：' + msg };
  }
}

async function checkSite(url, rule) {
  const key = 'site:' + url;
  const cached = cacheGet(key);
  if (cached) return cached;
  let last = null;
  for (let i = 1; i <= SITE_RETRIES; i++) {
    last = await fetchSiteOnce(url, rule);
    if (last.ok) break;
    if (i < SITE_RETRIES) await new Promise(r => setTimeout(r, 2000));
  }
  if (last && last.ok) {
    const out = { ok: true, kind: 'site', url, latest: last.version, how: last.how, bytes: last.bytes || 0 };
    cacheSet(key, out);
    return out;
  }
  return last || { ok: false, error: '未知错误' };
}

/* ------------------------- 读数据与规则 ------------------------- */

function loadData() {
  const code = fs.readFileSync(DATA_FILE, 'utf8') + '\n;globalThis.__VC_OUT = { SECTIONS };';
  const ctx = {};
  vm.createContext(ctx);
  vm.runInContext(code, ctx, { filename: 'data.js', timeout: 5000 });
  return ctx.__VC_OUT;
}

function loadWatchRules() {
  try {
    const w = JSON.parse(fs.readFileSync(WATCH_FILE, 'utf8'));
    return Array.isArray(w.tools) ? w.tools : [];
  } catch (e) {
    return [];
  }
}

function hostOf(u) {
  try { return new URL(u).hostname.replace(/^www\./i, '').toLowerCase(); } catch (e) { return ''; }
}

/* 给卡片找匹配的 watchlist 规则（用于官网抓取锚点 / manual 标记） */
function findRule(rules, name, url) {
  const exact = rules.find(r => r.name === name);
  if (exact) return exact;
  const h = hostOf(url);
  if (h) {
    const byHost = rules.find(r => (r.url && hostOf(r.url) === h) || (r.type === 'manual' && r.url && hostOf(r.url) === h));
    if (byHost && byHost.type !== 'github') return byHost;
  }
  const loose = rules.find(r => r.type !== 'github' && r.name &&
    (r.name.includes(name) || name.includes(r.name)));
  return loose || null;
}

const GITHUB_RE = /^https?:\/\/(?:www\.)?github\.com\/([^/\s]+)\/([^/\s#?]+)/i;

function parseGithubRepo(u) {
  const m = GITHUB_RE.exec(String(u || ''));
  if (!m) return null;
  return m[1] + '/' + m[2].replace(/\.git$/i, '');
}

/* ------------------------- 构建检测对象 ------------------------- */

function buildTargets(SECTIONS, watchRules, opts) {
  const targets = new Map();
  let cardCount = 0;

  for (const s of SECTIONS) {
    if (opts.section && opts.section !== s.id && opts.section !== s.name) continue;
    for (const t of s.tools) {
      if (!t.version) continue;
      if (opts.only && !t.name.includes(opts.only)) continue;
      cardCount++;

      const srcList = t.secret
        ? (Array.isArray(t.secret) ? t.secret.slice() : [t.secret])
        : [];
      const srcText = t.secretText || '';

      // 多来源时按 SOURCE_PICK 指定优先仓库
      let source = srcList[0] || '';
      const prefer = SOURCE_PICK[t.name];
      if (prefer && srcList.length > 1) {
        const picked = srcList.find(u => prefer.some(p => String(u).includes(p)));
        if (picked) source = picked;
      }

      const key = [t.name, t.version, source || srcText].join('||');
      if (!targets.has(key)) {
        targets.set(key, {
          name: t.name, version: String(t.version), source, secretText: srcText,
          sections: [], kind: '', repo: '', url: '', rule: null, manualReason: '',
        });
      }
      const tg = targets.get(key);
      if (!tg.sections.includes(s.name)) tg.sections.push(s.name);
    }
  }

  for (const tg of targets.values()) {
    const skipReason = SKIP_SOURCES[tg.name];
    if (skipReason) { tg.kind = 'manual'; tg.manualReason = skipReason; continue; }
    if (!tg.source) {
      tg.kind = 'manual';
      tg.manualReason = tg.secretText ? `无链接来源（${tg.secretText}）` : '卡片未标注下载来源';
      continue;
    }
    if (!/^https?:\/\//i.test(tg.source)) {
      tg.kind = 'manual';
      tg.manualReason = '来源不是网址：' + tg.source;
      continue;
    }
    const repo = parseGithubRepo(tg.source);
    if (repo) {
      tg.kind = 'github'; tg.repo = repo; tg.url = 'https://github.com/' + repo;
      continue;
    }
    const host = hostOf(tg.source);
    const badHost = Object.keys(MANUAL_HOSTS).find(h => host === h || host.endsWith('.' + h));
    if (badHost) { tg.kind = 'manual'; tg.manualReason = MANUAL_HOSTS[badHost]; continue; }

    const rule = findRule(watchRules, tg.name, tg.source);
    if (rule && rule.type === 'manual') {
      tg.kind = 'manual';
      tg.manualReason = rule.note || rule.source || '仅提供站内/群文件下载，无公开版本页';
      continue;
    }
    tg.kind = 'site';
    tg.url = (rule && rule.type === 'site' && rule.url) ? rule.url : tg.source;
    tg.rule = rule && rule.type === 'site' ? rule : null;
  }

  return { list: [...targets.values()], cardCount };
}

/* ------------------------- 执行检测 ------------------------- */

async function runPool(items, worker, concurrency) {
  const out = new Array(items.length);
  let idx = 0;
  async function next() {
    while (idx < items.length) {
      const my = idx++;
      out[my] = await worker(items[my]);
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, next));
  return out;
}

function decorate(tg, res) {
  const base = {
    name: tg.name, sections: tg.sections, cardVersion: tg.version,
    source: tg.kind === 'github' ? { type: 'github', repo: tg.repo, url: tg.url } : { type: 'site', url: tg.url },
  };
  if (!res.ok) {
    return { ...base, status: 'error', error: res.error || '未知错误' };
  }
  const latest = String(res.latest || '');
  const c = cmpVer(tg.version, latest);
  let status;
  if (c === 0) status = 'same';
  else if (c === -1) status = 'update';
  else if (c === 1) status = 'card_ahead';
  else status = 'unknown';
  return {
    ...base, status, latestVersion: latest, rawTag: res.tag || '',
    kind: res.kind || '', published: res.published || '', url: res.url || tg.url,
    note: res.note || '',
  };
}

function fmt(v) {
  return v === undefined || v === null ? '' : String(v);
}

function tsvEscape(s) { return fmt(s).replace(/\t/g, ' ').replace(/\r?\n/g, ' '); }

(async () => {
  if (SHOW_HELP) {
    console.log(fs.readFileSync(__filename, 'utf8').split('*/')[0].replace(/^#!.*\n\/\*/, '').replace(/^\s*\*\s?/gm, ''));
    return;
  }

  let data;
  try {
    data = loadData();
  } catch (e) {
    console.error('读取 data.js 失败：' + e.message);
    process.exit(1);
  }
  const watchRules = loadWatchRules();
  const { list, cardCount } = buildTargets(data.SECTIONS, watchRules, {
    section: FILTER_SECTION, only: FILTER_ONLY,
  });

  const ghTargets = list.filter(t => t.kind === 'github');
  const siteTargets = list.filter(t => t.kind === 'site');

  const ghResults = await runPool(ghTargets, async t => {
    try { return await checkGithub(t.repo); }
    catch (e) { return { ok: false, error: e.message }; }
  }, GH_CONCURRENCY);

  const siteResults = await runPool(siteTargets, async t => checkSite(t.url, t.rule), SITE_CONCURRENCY);

  cacheFlush();

  const items = [];
  ghTargets.forEach((t, i) => items.push(decorate(t, ghResults[i])));
  siteTargets.forEach((t, i) => items.push(decorate(t, siteResults[i])));
  for (const t of list) {
    if (t.kind !== 'manual') continue;
    items.push({
      name: t.name, sections: t.sections, cardVersion: t.version,
      status: 'manual', source: null, reason: t.manualReason,
    });
  }

  const order = { update: 0, card_ahead: 1, unknown: 2, error: 3, manual: 4, same: 5 };
  // 状态 → 名称（稳定排序）
  items.sort((a, b) => (order[a.status] - order[b.status]) || a.name.localeCompare(b.name, 'zh'));

  const updates = items.filter(x => x.status === 'update');
  const same = items.filter(x => x.status === 'same');
  const issues = items.filter(x => ['card_ahead', 'unknown', 'error', 'manual'].includes(x.status));

  const report = {
    generatedAt: new Date().toISOString(),
    source: 'data.js',
    cards: cardCount,
    targets: list.length,
    counts: {
      update: updates.length, same: same.length,
      cardAhead: items.filter(x => x.status === 'card_ahead').length,
      unknown: items.filter(x => x.status === 'unknown').length,
      error: items.filter(x => x.status === 'error').length,
      manual: items.filter(x => x.status === 'manual').length,
    },
    updates,
    same: same.map(x => ({ name: x.name, version: x.cardVersion, sections: x.sections })),
    issues,
  };

  if (AS_JSON) {
    console.log(JSON.stringify(report, null, 2));
    return;
  }

  const pad = n => String(n).padStart(2, '0');
  const now = new Date();
  console.log(`版本检测报告  ${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ` +
    `${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`);
  const manualN = list.length - ghTargets.length - siteTargets.length;
  console.log(`数据来源 data.js：${cardCount} 张带版本卡片 → ${list.length} 个检测对象` +
    `（GitHub ${ghTargets.length} · 官网 ${siteTargets.length} · 人工/跳过 ${manualN}）` +
    (CACHE_MIN ? `  [缓存 ${CACHE_MIN} 分钟]` : ''));
  console.log('');

  console.log(`🔔 发现更新（${updates.length}）`);
  if (!updates.length) console.log('  （无）');
  for (const u of updates) {
    const latest = /^v/i.test(u.cardVersion) && !/^v/i.test(u.latestVersion)
      ? 'v' + u.latestVersion : u.latestVersion;
    console.log(`  ● ${u.name}  [${u.sections.join(' / ')}]`);
    console.log(`    ${u.cardVersion}  →  ${latest}` +
      (u.published ? `   (${u.published})` : '') +
      (u.kind === 'tags' || u.note ? `   ${u.note || ''}` : ''));
    console.log(`    ${u.source.type === 'github' ? u.source.url : u.source.url}`);
    if (u.rawTag && u.rawTag.replace(/^v/i, '') !== String(u.latestVersion).replace(/^v/i, '')) {
      console.log(`    上游 tag：${u.rawTag}`);
    }
  }
  console.log('');

  console.log(`✅ 已是最新（${same.length}）：` +
    (same.length ? same.map(x => `${x.name} ${x.cardVersion}`).join('、') : '（无）'));
  console.log('');

  console.log(`📌 需人工处理 / 无法自动检测（${issues.length}）`);
  if (!issues.length) console.log('  （无）');
  const LABEL = {
    manual: '人工', card_ahead: '卡片版本比上游新', unknown: '版本写法无法比较', error: '检测失败',
  };
  for (const it of issues) {
    let detail;
    if (it.status === 'manual') detail = it.reason;
    else if (it.status === 'error') detail = it.error;
    else if (it.status === 'card_ahead') detail = `卡片 ${it.cardVersion} > 上游 ${it.latestVersion}` + (it.rawTag ? `（tag ${it.rawTag}）` : '');
    else detail = `卡片 ${it.cardVersion} 与上游 ${it.latestVersion} 写法不同，无法比较` + (it.rawTag ? `（tag ${it.rawTag}）` : '');
    const src = it.source ? `  ${it.source.url}` : '';
    console.log(`  · [${LABEL[it.status]}] ${it.name}  [${it.sections.join(' / ')}]  卡片 ${it.cardVersion} —— ${detail}${it.status === 'manual' || it.status === 'error' ? src : ''}`);
  }
  console.log('');
  console.log(`汇总：更新 ${updates.length} · 已最新 ${same.length} · 需人工核对 ${issues.length}` +
    `（人工跳过 ${report.counts.manual} · 待核对 ${report.counts.cardAhead + report.counts.unknown} · 失败 ${report.counts.error}）`);
})().catch(e => {
  console.error('检测程序异常：' + (e && e.stack || e));
  process.exit(1);
});
