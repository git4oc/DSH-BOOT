#!/usr/bin/env node
/**
 * 防腐 CI 检查（04-需求防腐规范.md §5.3）
 * 扫描源码目录，业务语义词命中即 exit 1；fixtures/examples/测试文件在白名单。
 * 零第三方依赖（仅 Node 内置模块）。
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';

const SCAN_DIRS = ['src', 'app', 'apps', 'packages', 'public'];
const WHITELIST = ['fixtures/', 'examples/', '.test.', '.spec.', '__fixtures__', 'anti-corruption-check.mjs'];
// 业务语义词表（发现新业务词请追加到此处）
const WORDS = [
  { word: '智能问数', hint: '业务系统名（防腐红线 1：平台区零业务语义）' },
  { word: '问数', hint: '业务系统名' },
  { word: '本体管理', hint: '问数业务功能' },
  { word: '评测集', hint: '问数业务功能' },
  { word: 'Golden NL-SQL', hint: '问数业务功能' },
  { word: '客户管理', hint: 'CRM 业务功能' },
  { word: 'zhuge', hint: '业务仓库标识——示例请放 fixtures/ 或 examples/ 白名单', ci: true },
  { word: 'keban', hint: '业务仓库标识', ci: true },
  { word: 'crm', hint: '业务系统标识', ci: true }
];

function walk(dir, out = []) {
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const entry of entries) {
    const p = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'node_modules' || entry.name === '.git') continue;
      walk(p, out);
    } else {
      out.push(p);
    }
  }
  return out;
}

const files = SCAN_DIRS.flatMap((d) => walk(d)).filter(
  (p) => !WHITELIST.some((w) => p.includes(w))
);

const hits = [];
for (const file of files) {
  let text;
  try {
    text = readFileSync(file, 'utf8');
  } catch {
    continue;
  }
  text.split('\n').forEach((line, i) => {
    for (const { word, hint, ci } of WORDS) {
      const found = ci ? line.toLowerCase().includes(word.toLowerCase()) : line.includes(word);
      if (found) {
        hits.push(`${relative(process.cwd(), file)}:${i + 1}  「${word}」—— ${hint}`);
      }
    }
  });
}

if (hits.length > 0) {
  console.error(`防腐检查失败：源码命中业务语义词 ${hits.length} 处（04-需求防腐规范.md 红线）：`);
  for (const h of hits) console.error(`  ${h}`);
  console.error('平台区零业务语义；示例请移入 fixtures/ 或 examples/ 白名单目录。');
  process.exit(1);
}
console.log(`防腐检查通过：扫描 ${files.length} 个源码文件，零业务语义命中。`);
