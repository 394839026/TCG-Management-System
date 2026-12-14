#!/usr/bin/env node
/**
 * perf-audit.js — 零依赖静态性能审计
 *
 * 用法：
 *   node scripts/perf-audit.js            # 人类可读报告
 *   node scripts/perf-audit.js --json     # JSON 报告（便于 CI 消费）
 *
 * 特性：
 *   - 纯静态文本扫描，不连接数据库、不启动服务、不修改任何文件。
 *   - 文件/目录不存在时自动跳过；所有结论均为启发式推断，统一标记 suspicious=true。
 *   - 退出码：存在 severity=high 的条目时 1，否则 0。
 */
'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const ROUTES_DIR = path.join(ROOT, 'routes');
const MODELS_DIR = path.join(ROOT, 'models');
const SERVER_JS = path.join(ROOT, 'server.js');
const FRONTEND_SRC = path.join(ROOT, 'frontend', 'src');
const LARGE_FILE_BYTES = 40 * 1024; // 40KB
const MAX_CHAIN_SCAN = 1600;        // 语句链向后扫描的最大字符数

const JSON_MODE = process.argv.includes('--json');
const findings = [];
const indexCounts = {};

/* ------------------------------------------------------------------ */
/* 基础工具                                                             */
/* ------------------------------------------------------------------ */

function rel(file) {
  return path.relative(ROOT, file).replace(/\\/g, '/');
}

function readSafe(file) {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch (_) {
    return null;
  }
}

function listJs(dir) {
  try {
    return fs.readdirSync(dir)
      .filter((f) => f.endsWith('.js'))
      .sort()
      .map((f) => path.join(dir, f));
  } catch (_) {
    return [];
  }
}

function walk(dir, exts) {
  const out = [];
  try {
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        out.push(...walk(full, exts));
      } else if (!exts || exts.some((e) => entry.name.endsWith(e))) {
        out.push(full);
      }
    }
  } catch (_) {
    /* 目录不存在或不可读：跳过 */
  }
  return out;
}

function lineIndexOf(src) {
  const starts = [0];
  for (let i = 0; i < src.length; i++) {
    if (src.charCodeAt(i) === 10) starts.push(i + 1);
  }
  return starts;
}

function lineOf(starts, index) {
  let lo = 0;
  let hi = starts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (starts[mid] <= index) lo = mid;
    else hi = mid - 1;
  }
  return lo + 1;
}

function snippetAt(src, index) {
  return src.slice(index, index + 120).split('\n')[0].trim();
}

function add(category, severity, file, line, message, fix, extra) {
  findings.push(Object.assign({
    id: findings.length + 1,
    category,
    severity,
    suspicious: true, // 静态文本推断，统一标记为可疑，需人工复核
    file: rel(file),
    line: line || 1,
    message,
    fix,
    snippet: ''
  }, extra || {}));
}

/**
 * 从 `.find(` 位置向后截取同一语句链。
 * 以括号/花括号/方括号深度为 0 后的 `;`、空行作为语句边界；带长度上限防止跑飞。
 */
function chainSlice(src, findIndex) {
  const limit = Math.min(src.length, findIndex + MAX_CHAIN_SCAN);
  let paren = 0;
  let brace = 0;
  let bracket = 0;
  for (let i = findIndex; i < limit; i++) {
    const c = src[i];
    if (c === '(') paren++;
    else if (c === ')') paren--;
    else if (c === '{') brace++;
    else if (c === '}') brace--;
    else if (c === '[') bracket++;
    else if (c === ']') bracket--;
    const depth = paren + brace + bracket;
    if (c === ';' && depth <= 0) return src.slice(findIndex, i);
    if (c === '\n' && depth <= 0 && /^\s*\n/.test(src.slice(i + 1, i + 200))) {
      return src.slice(findIndex, i);
    }
  }
  return src.slice(findIndex, limit);
}

/** 取 `.index(` 后第一个 { ... } 参数文本，用于规范化索引 key。 */
function firstObjectArg(src, openParenIndex) {
  let depth = 0;
  const limit = Math.min(src.length, openParenIndex + 600);
  for (let i = openParenIndex; i < limit; i++) {
    const c = src[i];
    if (c === '{') depth++;
    else if (c === '}') {
      depth--;
      if (depth === 0) return src.slice(openParenIndex + 1, i + 1);
    } else if (c === ')' && depth === 0) {
      return src.slice(openParenIndex + 1, i);
    }
  }
  return '';
}

/* ------------------------------------------------------------------ */
/* 1. routes/*.js                                                       */
/* ------------------------------------------------------------------ */

const CATEGORY_LABELS = {
  unboundedFind: '.find() 无 .limit()（可能全表扫描）',
  rawParseInt: '分页参数直接 parseInt（未走 utils/pagination.js）',
  unescapedRegex: '$regex 使用未转义输入（正则注入/ReDoS）',
  requestLog: 'server.js 逐请求日志 / res.send 劫持',
  lazyImage: '<img> 缺少 loading="lazy"',
  largeFile: 'frontend/src 超大文件（>40KB）',
  duplicateIndex: 'models 中疑似重复的同 key 索引'
};

const FIXES = {
  unboundedFind: '在链上追加 .limit(maxLimit) 并配 .skip()/游标；或改用分页工具 parsePagination 限制上限。',
  rawParseInt: '改用 utils/pagination.js 的 parsePagination(req.query)，统一做正数与 maxLimit 截断。',
  unescapedRegex: '先经 utils/regex.js 的 escapeRegex(input) 转义，再用 { $regex: safe }；长文本改全文索引或前置长度校验。',
  requestLog: '移除逐请求 console.log / res.send 包装，改用结构化日志中间件（pino/morgan）并仅在 debug 级别开启。',
  lazyImage: '为非首屏图片添加 loading="lazy"、明确 width/height；首屏关键图保持 eager + fetchpriority="high"。',
  largeFile: '按路由/功能拆分为动态 import 的子模块，配合 manualChunks 降低单 chunk 体积。',
  duplicateIndex: '确认两个索引方向/选项是否一致；无用者删除，并用 scripts/migrate-indexes.js 同步线上索引。'
};

function scanRoutes() {
  const files = listJs(ROUTES_DIR);
  for (const file of files) {
    const src = readSafe(file);
    if (src == null) continue;
    const starts = lineIndexOf(src);
    const usesPagination = /utils\/pagination/.test(src) || /\bparsePagination\s*\(/.test(src);

    // 1a. 大写接收者的 .find( ... ) 语句链未出现 .limit(
    //     正则本身已排除 countDocuments / aggregate / findOne / 数组 .find(。
    const findRe = /\b([A-Z][A-Za-z0-9_]*)\s*\.\s*find\s*\(/g;
    let m;
    while ((m = findRe.exec(src)) !== null) {
      const chain = chainSlice(src, m.index);
      if (/\.limit\s*\(/.test(chain)) continue;
      add('unboundedFind', 'medium', file, lineOf(starts, m.index),
        `${m[1]}.find(...) 的同一语句链未发现 .limit(...)，数据量增长后可能导致全集合扫描。`,
        FIXES.unboundedFind,
        { receiver: m[1], snippet: snippetAt(src, m.index), usesPagination });
    }

    // 1b. 直接 parseInt(page/limit)
    const piRe = /parseInt\s*\(\s*(?:req\.query\.)?(page|limit)\b/gi;
    while ((m = piRe.exec(src)) !== null) {
      add('rawParseInt', 'medium', file, lineOf(starts, m.index),
        `检测到 parseInt(${m[1]})，${usesPagination ? '本文件虽引用了分页工具，但此处仍是裸解析' : '本文件未使用 utils/pagination.js'}。`,
        FIXES.rawParseInt,
        { param: m[1], snippet: snippetAt(src, m.index), usesPagination });
    }

    // 1c. $regex 使用未转义的裸标识符
    const escapedNames = new Set();
    const assignRe = /(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*escapeRegex\s*\(/g;
    let a;
    while ((a = assignRe.exec(src)) !== null) escapedNames.add(a[1]);

    const reserved = new Set(['new', 'RegExp', 'true', 'false', 'null', 'undefined']);
    const rxRe = /\$regex\s*:\s*([A-Za-z_$][\w$]*)(\s*\()?/g;
    while ((m = rxRe.exec(src)) !== null) {
      const name = m[1];
      // 内联调用 escapeRegex(x) 属于安全写法，跳过（避免误报）
      if (name === 'escapeRegex' && m[2]) continue;
      if (escapedNames.has(name) || reserved.has(name)) continue;
      add('unescapedRegex', 'high', file, lineOf(starts, m.index),
        `$regex: ${name} 未确认经过 escapeRegex 转义，存在正则注入/ReDoS 风险。`,
        FIXES.unescapedRegex,
        { variable: name, snippet: snippetAt(src, m.index) });
    }
  }
}

/* ------------------------------------------------------------------ */
/* 2. server.js                                                         */
/* ------------------------------------------------------------------ */

/**
 * 收集被 DEBUG 开关保护的代码块行号。
 * 这类日志只在显式 DEBUG=true 时注册，生产环境无逐请求开销，不应计为问题。
 */
function collectDebugGatedLines(lines) {
  const gated = new Set();
  const braces = (text) => (text.match(/{/g) || []).length - (text.match(/}/g) || []).length;
  let depth = 0;
  let active = false;
  lines.forEach((line, i) => {
    if (!active && /\bif\s*\(/.test(line) && /\bDEBUG\b/.test(line) && /['"]true['"]/.test(line)) {
      active = true;
      depth = braces(line);
      if (depth <= 0) active = false;
      return;
    }
    if (active) {
      gated.add(i + 1);
      depth += braces(line);
      if (depth <= 0) active = false;
    }
  });
  return gated;
}

function scanServer() {
  const src = readSafe(SERVER_JS);
  if (src == null) return;
  const lines = src.split('\n');
  const debugGated = collectDebugGatedLines(lines);
  lines.forEach((line, i) => {
    // DEBUG 门控的日志中间件只在调试时启用，生产环境不产生开销
    if (debugGated.has(i + 1)) return;
    if (/console\.(log|info)\s*\(/.test(line) && (/req\./.test(line) || /\[REQUEST\]|\[RESPONSE\]/.test(line))) {
      add('requestLog', 'medium', SERVER_JS, i + 1,
        '请求中间件中存在逐请求 console.log，高并发下同步 I/O 与日志量会拖慢事件循环。',
        FIXES.requestLog, { snippet: line.trim() });
    }
    if (/\bres\.(send|json|end|write)\s*=/.test(line)) {
      add('requestLog', 'medium', SERVER_JS, i + 1,
        '对 res.send/json 等响应方法做了逐请求劫持包装，增加每个请求的额外调用开销。',
        FIXES.requestLog, { snippet: line.trim() });
    }
  });
}

/* ------------------------------------------------------------------ */
/* 3. frontend/src                                                      */
/* ------------------------------------------------------------------ */

function scanFrontend() {
  const files = walk(FRONTEND_SRC, ['.js', '.jsx', '.ts', '.tsx', '.html', '.vue']);
  for (const file of files) {
    const src = readSafe(file);
    if (src != null) {
      const starts = lineIndexOf(src);
      const tagRe = /<img\b[^>]*>/gis;
      let m;
      while ((m = tagRe.exec(src)) !== null) {
        const tag = m[0];
        if (!/\bsrc\s*=/.test(tag)) continue; // 跳过注释里的 <img> 示例
        if (/\bloading\s*=/.test(tag)) continue;
        add('lazyImage', 'low', file, lineOf(starts, m.index),
          '<img> 未设置 loading="lazy"，非首屏图片会在初始加载阶段争抢带宽。',
          FIXES.lazyImage, { snippet: tag.split('\n')[0].trim().slice(0, 100) });
      }
    }
    try {
      const bytes = fs.statSync(file).size;
      if (bytes > LARGE_FILE_BYTES) {
        add('largeFile', 'low', file, 1,
          `文件体积 ${(bytes / 1024).toFixed(1)}KB 超过 40KB 阈值，可能影响解析/按需加载。`,
          FIXES.largeFile, { bytes, kb: Number((bytes / 1024).toFixed(1)) });
      }
    } catch (_) {
      /* 文件在扫描期间消失：跳过 */
    }
  }
}

/* ------------------------------------------------------------------ */
/* 4. models/*.js                                                       */
/* ------------------------------------------------------------------ */

function scanModels() {
  for (const file of listJs(MODELS_DIR)) {
    const src = readSafe(file);
    if (src == null) continue;
    const starts = lineIndexOf(src);
    const groups = new Map();
    const idxRe = /\.index\s*\(/g;
    let total = 0;
    let m;
    while ((m = idxRe.exec(src)) !== null) {
      total++;
      const arg = firstObjectArg(src, m.index + m[0].length - 1);
      const pairs = [];
      const pairRe = /['"]?([\w.$]+)['"]?\s*:\s*(-?\d+|'text'|"text")/g;
      let p;
      while ((p = pairRe.exec(arg)) !== null) pairs.push(`${p[1]}:${p[2]}`);
      if (!pairs.length) continue;
      const key = pairs.join(',');
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(lineOf(starts, m.index));
    }
    indexCounts[rel(file)] = total;
    for (const [key, lines] of groups) {
      if (lines.length < 2) continue;
      add('duplicateIndex', 'medium', file, lines[0],
        `疑似重复索引 key { ${key} } 出现在第 ${lines.join('、')} 行（同 key 重复会浪费写入与存储）。`,
        FIXES.duplicateIndex, { key, lines });
    }
  }
}

/* ------------------------------------------------------------------ */
/* 汇总与输出                                                            */
/* ------------------------------------------------------------------ */

scanRoutes();
scanServer();
scanFrontend();
scanModels();

const counts = { high: 0, medium: 0, low: 0 };
for (const f of findings) counts[f.severity]++;
const score = Math.max(0, 100 - counts.high * 10 - counts.medium * 3 - counts.low);
const hasHigh = counts.high > 0;
const exitCode = hasHigh ? 1 : 0;

if (JSON_MODE) {
  process.stdout.write(JSON.stringify({
    tool: 'perf-audit',
    generatedAt: new Date().toISOString(),
    note: '所有条目均为静态启发式推断，suspicious=true，需人工复核。',
    thresholds: { largeFileKB: LARGE_FILE_BYTES / 1024 },
    summary: {
      high: counts.high,
      medium: counts.medium,
      low: counts.low,
      total: findings.length,
      score,
      exitCode
    },
    indexCounts,
    findings
  }, null, 2) + '\n');
} else {
  const pad = (s, n) => String(s).padEnd(n);
  const lines = [];
  lines.push('='.repeat(72));
  lines.push(' TCG Management System — 静态性能审计 (perf-audit)');
  lines.push(' 扫描范围: routes/*.js · server.js · frontend/src/** · models/*.js');
  lines.push(' 说明: 以下条目均为源码文本启发式推断(suspicious)，请人工复核后再修改。');
  lines.push('='.repeat(72));
  lines.push('');

  const byCategory = new Map();
  for (const f of findings) {
    if (!byCategory.has(f.category)) byCategory.set(f.category, []);
    byCategory.get(f.category).push(f);
  }
  let idx = 1;
  for (const [cat, items] of byCategory) {
    lines.push(`[${idx++}] ${CATEGORY_LABELS[cat] || cat}  (${items.length} 项)`);
    lines.push(`    修复建议: ${FIXES[cat] || '人工复核。'}`);
    for (const f of items) {
      lines.push(`    - ${pad(f.file + ':' + f.line, 42)} [${pad(f.severity, 6)}] suspicious`);
      lines.push(`        ${f.message}`);
      if (f.snippet) lines.push(`        代码: ${f.snippet}`);
    }
    lines.push('');
  }

  lines.push('-'.repeat(72));
  lines.push('索引数量统计 (models/*.js 中 .index() 调用数):');
  for (const [file, n] of Object.entries(indexCounts)) {
    lines.push(`    ${pad(file, 34)} ${n}`);
  }
  lines.push('');
  lines.push('-'.repeat(72));
  lines.push(`汇总: high=${counts.high}  medium=${counts.medium}  low=${counts.low}  总计=${findings.length}`);
  lines.push(`总分: ${score}/100    退出码: ${exitCode}${hasHigh ? '（存在 high 项）' : ''}`);
  process.stdout.write(lines.join('\n') + '\n');
}

// 管道场景（如 `| head`）下 stdout 提前关闭不应导致崩溃
process.stdout.on('error', (err) => {
  if (!err || err.code !== 'EPIPE') throw err;
});

process.exitCode = exitCode;
