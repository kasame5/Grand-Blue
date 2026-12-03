/**
 * 端到端冒烟测试（无浏览器）：
 * 用 jsdom 打开构建产物 docs/index.html，把答辩链路按新交互点一遍。
 */
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { JSDOM, VirtualConsole } = require('jsdom');

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const html = readFileSync(resolve(root, 'docs/index.html'), 'utf8');

const errors = [];
const vc = new VirtualConsole();
vc.on('jsdomError', (e) => errors.push(e));
vc.on('error', (e) => errors.push(e));

const dom = new JSDOM(html, {
  runScripts: 'dangerously',
  pretendToBeVisual: true,
  virtualConsole: vc,
});

const { window } = dom;
const doc = window.document;
const tick = (ms = 30) => new Promise((r) => setTimeout(r, ms));

let failed = 0;
function check(name, cond) {
  console.log((cond ? '✓ ' : '✗ ') + name);
  if (!cond) failed += 1;
}

function text() {
  return doc.getElementById('root')?.textContent ?? '';
}

function allButtons(scope) {
  return [...(scope ?? doc).querySelectorAll('button')];
}

function clickExact(label) {
  const el = allButtons().find((b) => (b.textContent ?? '').trim() === label);
  if (!el) throw new Error('找不到按钮：' + label);
  el.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  return el;
}

function clickContains(label) {
  const el = allButtons().find((b) => (b.textContent ?? '').includes(label));
  if (!el) throw new Error('找不到按钮：' + label);
  el.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  return el;
}

function fillDialog(value) {
  const dialog = doc.querySelector('.dialog');
  if (!dialog) throw new Error('对话框未打开');
  const ta = dialog.querySelector('textarea');
  const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set;
  setter.call(ta, value);
  ta.dispatchEvent(new window.Event('input', { bubbles: true }));
  return dialog;
}

function clickInDialog(label) {
  const dialog = doc.querySelector('.dialog');
  if (!dialog) throw new Error('对话框未打开');
  const el = allButtons(dialog).find((b) => (b.textContent ?? '').trim() === label);
  if (!el) throw new Error('对话框里找不到按钮：' + label);
  el.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
}

function groupByCode(code) {
  return [...doc.querySelectorAll('.group')].find((g) => (g.textContent ?? '').includes(code));
}

async function main() {
  await tick(150);

  check('页面挂载成功', (doc.getElementById('root')?.innerHTML ?? '').length > 500);
  check('顶栏显示船次与状态', text().includes('TR-20261108-01') && text().includes('已确认'));
  check('P1 工作台渲染', text().includes('在船人数') && text().includes('海燕号'));
  check('P1 载员 11/11 与 R-01 同口径', text().includes('11 / 11'));
  check('初始校验数字自洽（3 警告 / 1 提示）', text().includes('警告 3') && text().includes('提示 1'));
  check('事件流与顶栏同源', text().includes('完成 8 条规则校验：阻断 0，警告 3，提示 1'));

  // ---- ② 编制：新增李明
  clickContains('船单编制');
  await tick();
  check('P2 显示已确认预订池', text().includes('已确认预订池'));
  check('P2 不再有「提交确认」', !allButtons().some((b) => (b.textContent ?? '').includes('提交确认')));

  clickContains('编入海燕号 B 组');
  await tick(60);
  check('新增后出现 3 条阻断', text().includes('阻断 3'));

  // ---- ③ 冲突：首屏三条阻断 + 处置入口
  clickContains('冲突与变更影响');
  await tick();
  const conflictText = text();
  check('R-01 命中且写明 12 人', conflictText.includes('R-01') && conflictText.includes('在船 12 人'));
  check('R-03 气瓶不足命中', conflictText.includes('R-03') && conflictText.includes('可用气瓶'));
  check('R-06 配比不足命中', conflictText.includes('R-06'));
  check('P3 首屏给出阻断速览与去调配', conflictText.includes('先处理') && conflictText.includes('去调配处理'));
  check('P3 不再有死按钮「提交确认」', !allButtons().some((b) => (b.textContent ?? '').trim() === '提交确认'));

  // ---- ④ 调配：把李明移到 C 组
  clickContains('分组与资源调配');
  await tick();
  check('P4 看板渲染', text().includes('海燕号') && text().includes('海鸥号'));
  check('P4 载员显示 12/11 · 超载 1 人', text().includes('12/11') && text().includes('超载 1 人'));
  check('P4 展开教练/船员明细', text().includes('潜水员 9 + 教练 2 + 船员 1 = 12 人'));

  const person = [...doc.querySelectorAll('.person')].find((p) => (p.textContent ?? '').includes('李明'));
  check('看板上找到李明', !!person);
  person.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  await tick();

  const groupC = groupByCode('C 组');
  const preview = groupC?.querySelector('.move-preview')?.textContent ?? '';
  check('目标组给出移入后的船位/配比/气瓶', preview.includes('移入后 4 人') && preview.includes('9/12') && preview.includes('气瓶'));

  const moveBtn = allButtons(groupC).find((b) => (b.textContent ?? '').includes('移入'));
  check('找到 C 组的移入按钮', !!moveBtn);
  moveBtn.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  await tick(80);

  const feedback = doc.querySelector('.result-bar')?.textContent ?? '';
  check('调组后一行反馈：船位与阻断变化', feedback.includes('已生成 v3') && feedback.includes('11/11') && feedback.includes('9/12') && feedback.includes('阻断 3 → 0'));

  // P4 也提供入口；答辩时既可从 P4 换，也可在 P5 就地处置 R-04
  const swapBtn = allButtons(groupByCode('B 组')).find((b) => (b.textContent ?? '').trim() === '更换');
  check('P4 提供更换教练入口', !!swapBtn);

  clickContains('冲突与变更影响');
  await tick();
  check('调组后阻断清零', !text().includes('R-01'));

  // ---- ⑤ 版本与离港：在 P5 核实 R-04 并实际更换带队教练
  clickContains('版本与离港');
  await tick(80);
  const p5v3 = text();
  check('P5 当前下一步为确认 v3', p5v3.includes('当前下一步') && p5v3.includes('确认 v3'));
  check('R-04 尚未处置（3 条警告）', p5v3.includes('有 3 条警告'));
  check('P5 时间线区分当前草稿与历史版本', p5v3.includes('当前 · 草稿') && p5v3.includes('历史版本'));
  check('清单页头与项同源（0/5）', p5v3.includes('0/5 完成') && p5v3.includes('还差 5 项'));

  const r04Btn = allButtons().find((b) => (b.textContent ?? '').includes('更换教练'));
  check('R-04 行挂出「更换教练」入口', !!r04Btn);
  r04Btn.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  await tick(60);

  const picker = doc.querySelector('.dialog');
  const pickerText = picker?.textContent ?? '';
  check('弹出教练选择框并显示当前带队', pickerText.includes('更换带队教练') && pickerText.includes('当前带队：王强'));
  check('列出资质匹配的替补李海', pickerText.includes('李海') && pickerText.includes('资质匹配、未被占用'));
  const zhang = [...(picker?.querySelectorAll('.candidate') ?? [])].find((c) => (c.textContent ?? '').includes('张伟'));
  check('已被占用的教练标为不可选', !!zhang && zhang.classList.contains('disabled'));

  const li = [...(picker?.querySelectorAll('.candidate') ?? [])].find((c) => (c.textContent ?? '').includes('李海'));
  check('找到李海候选行', !!li);
  li.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  await tick(40);
  fillDialog('王强上午已带 3 潜、累计水下 135 分钟，核实后确认疲劳，由李海接手 B 组。');
  await tick(40);
  clickInDialog('确认更换');
  await tick(100);

  check('版本 diff 显示 B 组教练已换为李海', text().includes('海燕号 B 组 · 教练') && text().includes('李海'));
  check('换教练生成 v4 且警告降到 2 条', text().includes('当前 v4') && text().includes('有 2 条警告'));
  check('换教练后 R-04 解除', !text().includes('R-04'));

  clickExact('确认');
  await tick(60);
  const confirmDialog = doc.querySelector('.dialog')?.textContent ?? '';
  check('确认前说明 2 条警告', confirmDialog.includes('确认前说明 2 条警告'));
  check('确认框要求核实依据与处置说明', confirmDialog.includes('核实依据与处置说明'));
  fillDialog('已电话确认两名迟到潜水员 12:55 前到场；B 组已由李海接手并完成交接。');
  await tick(60);
  clickInDialog('确认并记录说明');
  await tick(80);
  check('确认说明覆盖 2 条警告', text().includes('确认说明（v4）') && text().includes('2 条警告已说明'));

  clickExact('锁定');
  await tick(80);
  check('锁定后状态为已锁定', text().includes('已锁定'));

  clickContains('标记清单完成');
  await tick(80);
  check('标记 3 项手续后页头 3/5', text().includes('3/5 完成'));
  check('缺口仍列出海况与人员', text().includes('还差 2 项') && text().includes('海况已确认') && text().includes('人员全部到场'));

  clickExact('离港确认');
  await tick(80);
  check('有缺口时离港被拒', !doc.querySelector('.pill.status-departed'));
  check('拒绝理由说明未放行原因', text().includes('无法离港'));

  const absentBtn = allButtons().find((b) => (b.textContent ?? '').trim() === '弃权');
  check('存在弃权按钮', !!absentBtn);
  absentBtn.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  await tick(60);
  const abstainDialog = doc.querySelector('.dialog')?.textContent ?? '';
  check('锁定时弃权要求先解锁并写原因', abstainDialog.includes('已锁定') && abstainDialog.includes('授权解锁'));
  fillDialog('罗琳航班延误，店长确认其不参加本次潜水。');
  await tick(60);
  clickInDialog('解锁并登记弃权');
  await tick(120);
  check('解锁与弃权各升一版并回到草稿', text().includes('当前 v6') && text().includes('授权解锁'));
  check('弃权后人员从清单移除', !(doc.querySelector('.pending-people')?.textContent ?? '').includes('罗琳'));

  const checkInBtn = allButtons().find((b) => (b.textContent ?? '').trim() === '签到');
  if (checkInBtn) {
    checkInBtn.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    await tick(80);
  }

  clickExact('确认');
  await tick(80);
  check('警告清零后确认直接生效', !!doc.querySelector('.pill.status-confirmed'));

  clickExact('锁定');
  await tick(80);
  check('重新锁定 v6', !!doc.querySelector('.pill.status-locked'));

  clickContains('录入海况');
  await tick(60);
  check('补齐海况后清单 5/5', text().includes('5/5 完成') && text().includes('可以离港'));

  clickExact('离港确认');
  await tick(100);
  check('清单与阻断都满足后离港成功', !!doc.querySelector('.pill.status-departed'));
  check('离港绑定版本号', text().includes('绑定 v6'));

  check('运行期间无脚本错误', errors.length === 0);
  if (errors.length > 0) {
    for (const e of errors.slice(0, 3)) console.error('  jsdomError:', e.detail ?? e);
  }
}

main()
  .catch((e) => {
    console.error('\n冒烟测试异常：', e);
    failed += 1;
  })
  .finally(() => {
    console.log(failed === 0 ? '\n五屏与答辩链路全部通过。' : '\n' + failed + ' 项失败');
    window.close();
    process.exitCode = failed === 0 ? 0 : 1;
  });
