// 硬门槛机械过滤：年龄 ≤30 + 学历大专及以上 + 排除已打
// 用法: node scripts/hard-filter.js [候选人json路径] [--all]
// 不带路径时取 output 目录下最新的 候选人_销售主管_*.json

const fs = require('fs');
const path = require('path');
const OUT = './output';

const args = process.argv.slice(2);
const showAll = args.includes('--all');
let file = args.find(a => a.endsWith('.json'));
if (!file) {
  const files = fs.readdirSync(OUT)
    .filter(f => f.startsWith('候选人_销售主管_') && f.endsWith('.json'))
    .map(f => ({ f, t: fs.statSync(path.join(OUT, f)).mtimeMs }))
    .sort((a, b) => b.t - a.t);
  if (!files.length) { console.error('没找到候选人文件'); process.exit(1); }
  file = path.join(OUT, files[0].f);
}

const data = JSON.parse(fs.readFileSync(file, 'utf8'));
const list = data.candidates || data;

const ledger = JSON.parse(fs.readFileSync(path.join(OUT, '已打记录.json'), 'utf8'));
const greetedGid = new Set(ledger.greeted.map(g => g.gid).filter(Boolean));
const greetedName = new Set(ledger.greeted.map(g => g.name));

const DEGREE_RANK = { '博士': 6, '硕士': 5, '本科': 4, '大专': 3, '中专': 2, '高中': 1, '初中': 0 };
function degreeRank(d) {
  const s = String(d || '');
  for (const k of Object.keys(DEGREE_RANK)) if (s.includes(k)) return DEGREE_RANK[k];
  return null;
}

const pass = [], outAge = [], outDegree = [], outGreeted = [];

list.forEach(p => {
  const age = parseInt(String(p.age || '').replace(/[^0-9]/g, ''), 10);
  const dr = degreeRank(p.degree);
  if (greetedGid.has(p.encryptGeekId) || greetedName.has(p.name)) { outGreeted.push(p); return; }
  if (!age || age > 30) { outAge.push({ p, age }); return; }
  if (dr === null || dr < 3) { outDegree.push({ p, dr }); return; }
  pass.push({ p, age });
});

console.log('文件:', file);
console.log('总数:', list.length);
console.log('通过硬门槛:', pass.length);
console.log('超龄(>30):', outAge.length);
console.log('学历不足:', outDegree.length);
console.log('已打过:', outGreeted.length);

console.log('\n=== 通过的人 ===');
pass.forEach(({ p, age }) => {
  const works = (p.works || []).map(w => `${w.company}|${w.position}|${w.startDate}-${w.endDate}`).join(' ;; ');
  console.log(`[${p.name}] ${age}岁 ${p.degree} ${p.workYear} | ${p.expectCity} ${p.expectPosition} ${p.expectSalary}`);
  console.log('  ' + works);
  console.log('  ' + (p.desc || '').slice(0, 150).replace(/\n/g, ' '));
});

if (showAll) {
  console.log('\n=== 超龄名单 ===');
  outAge.forEach(({ p, age }) => console.log(`${p.name} ${age}岁 ${p.expectCity} ${(p.works || [])[0] ? p.works[0].company : ''}`));
}
