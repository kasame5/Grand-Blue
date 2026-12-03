/**
 * 生成答辩文档用的五屏截图（图 13-2～13-6）。
 *
 * 用法：node scripts/screenshots.mjs
 * 需要本机 Chrome 可被启动（CI / 受限沙箱里会被拒绝）。
 * 产物：docs/screens/*.png；再复制到课程设计目录即可替换文档中的图 13-2～13-6。
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const html = readFileSync(resolve(root, 'docs/index.html'), 'utf8');
const outDir = resolve(root, 'docs/screens');
const workDir = resolve(tmpdir(), 'dive-manifest-screens');
mkdirSync(outDir, { recursive: true });
mkdirSync(workDir, { recursive: true });

const chrome = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';

const helper = [
  'function clickText(t, exact) {',
    'var list = Array.prototype.slice.call(document.querySelectorAll("button"));',
    'var b = list.filter(function (x) { return exact ? x.textContent.trim() === t : x.textContent.indexOf(t) >= 0; })[0];',
    'if (b) b.click();',
    'return !!b;',
  '}',
  'function fillDialog(v) {',
    'var ta = document.querySelector(".dialog textarea");',
    'if (!ta) return false;',
    'var set = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, "value").set;',
    'set.call(ta, v);',
    'ta.dispatchEvent(new Event("input", { bubbles: true }));',
    'return true;',
  '}',
].join('');

const steps = [
  {
    name: '13-2-p1',
    w: 1366,
    h: 900,
    actions: [],
  },
  {
    name: '13-3-p2',
    w: 1366,
    h: 900,
    actions: ["clickText('船单编制')"],
  },
  {
    name: '13-4-p3',
    w: 1366,
    h: 900,
    actions: [
      "clickText('船单编制')",
      "clickText('编入海燕号 B 组')",
      "clickText('冲突与变更影响')",
    ],
  },
  {
    name: '13-5-p4',
    w: 1366,
    h: 940,
    actions: [
      "clickText('船单编制')",
      "clickText('编入海燕号 B 组')",
      "clickText('分组与资源调配')",
      "(function () { var p = Array.prototype.slice.call(document.querySelectorAll('.person')).filter(function (x) { return x.textContent.indexOf('李明') >= 0; })[0]; if (p) p.click(); })()",
    ],
  },
  {
    name: '13-6-p5',
    w: 1366,
    h: 900,
    actions: [
      "clickText('船单编制')",
      "clickText('编入海燕号 B 组')",
      "clickText('分组与资源调配')",
      "(function () { var p = Array.prototype.slice.call(document.querySelectorAll('.person')).filter(function (x) { return x.textContent.indexOf('李明') >= 0; })[0]; if (p) p.click(); })()",
      "(function () { var g = Array.prototype.slice.call(document.querySelectorAll('.group')).filter(function (x) { return x.textContent.indexOf('C 组') >= 0; })[0]; if (!g) return; var b = Array.prototype.slice.call(g.querySelectorAll('button')).filter(function (x) { return x.textContent.indexOf('移入') >= 0; })[0]; if (b) b.click(); })()",
      "clickText('版本与离港')",
      "clickText('确认', true)",
      "fillDialog('已电话确认两名迟到潜水员 12:55 前到场；王强上午已带 3 潜，决定由其继续带队，下一潜缩短至 30 分钟。')",
      "clickText('确认并记录说明', true)",
      "clickText('锁定', true)",
      "clickText('标记清单完成')",
    ],
  },
];

for (const shot of steps) {
  const runner = shot.actions.length
    ? '<script>(function(){' + helper + 'var steps=[' + shot.actions.map((a) => 'function(){' + a + '}').join(',') + '];' +
      'var i=0; function next(){ if(i>=steps.length) return; try{steps[i++]();}catch(e){console.error(e);} setTimeout(next, 320); }' +
      'setTimeout(next, 600);})();</script>'
    : '';
  const file = resolve(workDir, shot.name + '.html');
  writeFileSync(file, html.replace('</body>', runner + '</body>'), 'utf8');

  const png = resolve(outDir, shot.name + '.png');
  const res = spawnSync(
    chrome,
    [
      '--headless=new',
      '--no-sandbox',
      '--disable-gpu',
      '--disable-breakpad',
      '--disable-crash-reporter',
      '--no-first-run',
      '--no-default-browser-check',
      '--hide-scrollbars',
      '--force-device-scale-factor=1',
      '--window-size=' + shot.w + ',' + shot.h,
      '--virtual-time-budget=12000',
      '--user-data-dir=' + resolve(workDir, 'profile-' + shot.name),
      '--screenshot=' + png,
      pathToFileURL(file).href,
    ],
    { stdio: 'ignore', timeout: 90000 },
  );
  console.log((res.status === 0 ? '✓ ' : '✗ ') + shot.name + ' (' + shot.w + '×' + shot.h + ')');
}
