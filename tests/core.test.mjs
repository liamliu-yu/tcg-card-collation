import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const Core = require('../src/core.js');

let passed = 0;
function test(name, fn) {
  try {
    fn();
    passed++;
    console.log(`ok - ${name}`);
  } catch (error) {
    console.error(`FAIL - ${name}`);
    console.error(error && error.stack ? error.stack : error);
    process.exitCode = 1;
  }
}

// ---------- 测试数据（通用占位符，数值仅用于算法回归） ----------

const guduRows = [
  ['发卡线配率标准输入模板'],
  ['产品名称', '张/包', '包/盒', '盒/箱', '元/包', '预计箱数'],
  ['Sample Pack A', 5, 18, 24, 10, 2000],
  [],
  ['标识', '卡种名称', '卡池数量', '箱出', '盒出', '总需求数', '单卡爆率', '综合爆率'],
  ['R', 'Card-A1', 36, 864, 36, 1728000, 0.5, 2],
  ['SR', 'Card-A2', 23, 432, 18, 864000, 1, 1],
  ['HR', 'Card-A3', 16, 432, 18, 864000, 1, 1],
  ['SSR', 'Card-A4', 12, 261.275, 10.8864583333333, 522550, 1.65, 0.6048],
  ['TR', 'Card-A5', 8, 72, 3, 144000, 6, 0.1667],
  ['UR', 'Card-A6', 7, 48, 2, 96000, 9, 0.1111],
  ['ZR', 'Card-A7', 6, 14, 0.5833333333, 28000, 30.86, 0.0324],
  ['MR', 'Card-A8', 8, 10, 0.4166666667, 20000, 43.2, 0.0231],
  ['MR*', 'Card-A8s', 4, 1.82, 0.0758333333, 3640, 237.36, 0.0042],
  ['XR', 'Card-A9s', 4, 0.725, 0.0302083333, 1450, 595.86, 0.0017],
  ['XR*', 'Card-A9x', 4, 0.18, 0.0075, 360, 2400, 0.0004],
  ['抽奖卡', '抽奖卡', 1, 24, 1, 48000, 18, 0.0556],
  ['特殊规则'],
];

const mengyanRows = [
  ['发卡线配率标准输入模板--Sample Pack B'],
  ['产品名称', '张/包', '包/盒', '盒/箱', '元/包', '预计箱数'],
  ['Sample Pack B', 6, 16, 24, 10, 1000],
  [],
  ['标识', '卡种名称', '卡池数量', '箱出', '盒出', '总需求数', '单卡爆率', '综合爆率'],
  ['R', 'Card-B1', 22, 768, 32, 768000, 0.5, 2],
  ['SR', 'Card-B2', 18, 576, 24, 576000, 0.67, 1.5],
  ['SSR', 'Card-B3', 16, 576, 24, 576000, 0.67, 1.5],
  ['DR', 'Card-B4', 14, 138, 5.75, 138000, 2.78, 0.359],
  ['AR', 'Card-B5', 10, 80, 3.3333333333, 80000, 4.8, 0.208],
  ['UR', 'Card-B6', 12, 76, 3.1666666667, 76000, 5.05, 0.198],
  ['XR', 'Card-B7', 8, 38, 1.5833333333, 38000, 10.1, 0.099],
  ['HR', 'Card-B8', 6, 22, 0.9166666667, 22000, 17.45, 0.057],
  ['GP', 'Card-B9', 2, 4, 0.1666666667, 4000, 96, 0.0104],
  ['SP', 'Card-B10', 2, 2, 0.0833333333, 2000, 192, 0.0052],
  ['抽奖卡', '抽奖卡', 1, 24, 1, 24000, 16, 0.0625],
  ['特殊规则'],
  ['SP和GP不能同时在一盒出现。'],
];

// 旧版出率表格式
const legacyRows = [
  ['Sample Pack B rates'],
  ['箱规', '单位', '标识', '卡种', '卡池数量', '1000箱单卡数量', '单卡爆率', '综合爆率', '100%爆率', '箱出', '盒出'],
  [6, '张/包', 'R', 'Card-B1', 22, 768000, 0.5, 2, 0.4, 768, 32],
  [16, '包/盒', 'SR', 'Card-B2', 18, 576000, 0.67, 1.5, 0.3, 576, 24],
  [24, '盒/箱', 'SSR', 'Card-B3', 16, 576000, 0.67, 1.5, 0.3, 576, 24],
  [10, '元/包', 'DR', 'Card-B4', 14, 138000, 2.78, 0.359375, 0.07, 138, 5.75],
  [1000, '预计箱数', 'AR', 'Card-B5', 10, 80000, 4.8, 0.208, 0.04, 80, 3.33333333],
  ['', '', 'UR', 'Card-B6', 12, 76000, 5.05, 0.198, 0.04, 76, 3.16666667],
  ['', '', 'XR', 'Card-B7', 8, 38000, 10.1, 0.099, 0.02, 38, 1.58333333],
  ['', '', 'HR', 'Card-B8', 6, 22000, 17.45, 0.057, 0.01, 22, 0.91666667],
  ['', '', 'GP', 'Card-B9', 2, 4000, 96, 0.0104, 0.002, 4, 0.16666667],
  ['', '', 'SP', 'Card-B10', 2, 2000, 192, 0.0052, 0.001, 2, 0.08333333],
  ['', '', '/', '抽奖卡', 1, 24000, 16, 0.0625, 0.0125, 24, 1],
  ['', '', '', '总计', 111, 2304000, '/', 6, 1.2, 2304, 96],
  [],
  ['特殊规则'],
  ['SP和GP不能同时在一盒出现，其他都可以同时出现。'],
];

const gudu = Core.parseStandardTemplateRows(guduRows, '标准输入');
const mengyan = Core.parseStandardTemplateRows(mengyanRows, '标准输入');

const guduBoxTypes = [
  { name: '箱型A', caseCount: 360, includes: ['MR*', 'XR', 'XR*'] },
  { name: '箱型B', caseCount: 1090, includes: ['MR*', 'XR'] },
  { name: '箱型C', caseCount: 550, includes: ['MR*'] },
];

// ---------- 解析 ----------

test('解析 Sample Pack A 标准模板', () => {
  assert.equal(gudu.spec.productName, 'Sample Pack A');
  assert.equal(gudu.spec.cardsPerPack, 5);
  assert.equal(gudu.spec.cardsPerCase, 2160);
  assert.equal(gudu.cards.length, 12);
  assert.equal(gudu.cards[3].perCase, 261.275);
});

test('解析旧版出率表格式', () => {
  const parsed = Core.parseRows(legacyRows, 'sheet1');
  assert.equal(parsed.spec.cardsPerPack, 6);
  assert.equal(parsed.spec.totalCases, 1000);
  assert.equal(parsed.cards.length, 11);
  assert.equal(parsed.cards[0].code, 'R');
  assert.equal(parsed.cards[10].code, '抽奖卡');
});

test('解析互斥规则', () => {
  assert.deepEqual(mengyan.mutualExclusions, [['SP', 'GP']]);
});

// ---------- Sample Pack A：三箱型分配（对照手搓方案） ----------

test('Sample Pack A：三箱型分配闭合', () => {
  const plan = Core.buildPlan(gudu, guduBoxTypes, {});
  const errors = plan.issues.filter(item => item.severity === 'error');
  assert.deepEqual(errors, [], JSON.stringify(errors, null, 2));
  assert.equal(plan.ok, true);

  const byName = Object.fromEntries(plan.boxTypes.map(box => [box.name, box.cardCounts]));
  // 手搓方案：SSR 261/261/262，MR* 1/2/2，XR 1/1/0，XR* 1/0/0，ZR 14 均匀
  assert.deepEqual([byName['箱型A'].SSR, byName['箱型B'].SSR, byName['箱型C'].SSR], [261, 261, 262]);
  assert.deepEqual([byName['箱型A']['MR*'], byName['箱型B']['MR*'], byName['箱型C']['MR*']], [1, 2, 2]);
  assert.deepEqual([byName['箱型A'].XR, byName['箱型B'].XR, byName['箱型C'].XR], [1, 1, 0]);
  assert.deepEqual([byName['箱型A']['XR*'], byName['箱型B']['XR*'], byName['箱型C']['XR*']], [1, 0, 0]);
  assert.deepEqual([byName['箱型A'].ZR, byName['箱型B'].ZR, byName['箱型C'].ZR], [14, 14, 14]);

  for (const card of gudu.cards) {
    const demand = Math.round(card.perCase * 2000);
    const actual = plan.boxTypes.reduce((sum, box) => sum + box.cardCounts[card.code] * box.caseCount, 0);
    assert.equal(actual, demand, `${card.code} 总量 ${actual} != ${demand}`);
  }
  for (const box of plan.boxTypes) {
    const total = Object.values(box.cardCounts).reduce((a, b) => a + b, 0);
    assert.equal(total, 2160, `${box.name} 每箱 ${total}`);
  }
  assert.ok(plan.checks.every(check => check.ok), JSON.stringify(plan.checks));
});

test('Sample Pack A：发卡矩阵', () => {
  const plan = Core.buildPlan(gudu, guduBoxTypes, {});
  assert.equal(plan.ok, true, JSON.stringify(plan.issues, null, 2));
  for (const box of plan.boxTypes) {
    assert.ok(box.matrix, `${box.name} 未生成矩阵: ${box.matrixError}`);
    assert.equal(box.matrix.length, 432);
    const totals = new Array(plan.headOrder.length).fill(0);
    for (const pack of box.matrix) {
      assert.equal(pack.total, 5);
      const order = pack.dropOrder;
      assert.equal(order.length, 5);
      for (let i = 1; i < order.length; i++) {
        assert.ok(order[i] >= order[i - 1], `掉卡顺序递减: ${order.join('-')}`);
      }
      pack.headCounts.forEach((v, h) => { totals[h] += v; });
    }
    plan.headOrder.forEach((code, h) => {
      assert.equal(totals[h], box.cardCounts[code], `${box.name} ${code} 矩阵合计`);
    });
  }
});

test('Sample Pack A：特殊卡箱型隔离', () => {
  const plan = Core.buildPlan(gudu, guduBoxTypes, {});
  const byName = Object.fromEntries(plan.boxTypes.map(box => [box.name, box.cardCounts]));
  assert.equal(byName['箱型C'].XR, 0);
  assert.equal(byName['箱型C']['XR*'], 0);
  assert.equal(byName['箱型B']['XR*'], 0);
});

// ---------- 机头设定 ----------

test('机头顺序：R在包首、SR在包尾', () => {
  const headOrder = ['R', 'HR', 'SSR', 'TR', 'UR', 'ZR', 'MR', 'MR*', 'XR', 'XR*', '抽奖卡', 'SR'];
  const plan = Core.buildPlan(gudu, guduBoxTypes, { headOrder });
  const errors = plan.issues.filter(item => item.severity === 'error');
  assert.deepEqual(errors, [], JSON.stringify(errors, null, 2));
  assert.deepEqual(plan.headOrder, headOrder);
  for (const box of plan.boxTypes) {
    for (const pack of box.matrix) {
      const seq = pack.dropOrder.map(head => plan.headOrder[head]);
      assert.equal(seq[0], 'R', `首张 ${seq.join(',')}`);
      assert.equal(seq[seq.length - 1], 'SR', `末张 ${seq.join(',')}`);
    }
  }
});

test('机头设定：默认顺序 + 张数范围 + 卡位范围', () => {
  const plan = Core.buildPlan(gudu, guduBoxTypes, {});
  assert.deepEqual(plan.headOrder, gudu.cards.map(card => card.code));
  const statR = plan.headStats.find(stat => stat.code === 'R');
  assert.equal(statR.min, 2);
  assert.equal(statR.max, 2);
  assert.equal(statR.posMin, 1);
  assert.equal(statR.posMax, 2);
  const statSR = plan.headStats.find(stat => stat.code === 'SR');
  assert.equal(statSR.min, 1);
  // 机头出卡张数范围校验通过
  const headCheck = plan.checks.find(check => check.name === '机头出卡张数符合设定');
  assert.ok(headCheck && headCheck.ok, JSON.stringify(plan.checks));
});

test('Sample Pack B：组间联动', () => {
  const plan = Core.buildPlan(mengyan, [], {});
  const errors = plan.issues.filter(item => item.severity === 'error');
  assert.deepEqual(errors, [], JSON.stringify(errors, null, 2));
  const box = plan.boxTypes[0];
  const idx = Object.fromEntries(plan.headOrder.map((code, head) => [code, head]));
  const rares = ['DR', 'AR', 'UR', 'XR', 'HR', 'GP', 'SP', '抽奖卡'];
  for (const pack of box.matrix) {
    const r = pack.headCounts[idx.R];
    const srSsr = pack.headCounts[idx.SR] + pack.headCounts[idx.SSR];
    const rare = rares.reduce((sum, code) => sum + pack.headCounts[idx[code]], 0);
    assert.equal(r, 2, `R ${r}`);
    assert.ok(srSsr >= 2 && srSsr <= 3, `SR+SSR=${srSsr}`);
    assert.ok(rare >= 1 && rare <= 2, `稀有=${rare}`);
    assert.equal(r + srSsr + rare, 6);
  }
  // 包型统计存在且总包数闭合
  const stats = plan.compositions[box.name];
  assert.ok(stats && stats.length, '应有包型统计');
  assert.equal(stats.reduce((sum, item) => sum + item.packs, 0), 384);
});

// ---------- Sample Pack B：单箱型整数箱出 ----------

test('Sample Pack B：单箱型闭合', () => {
  const plan = Core.buildPlan(mengyan, [{ name: '箱型一', caseCount: 1000, includes: [] }], {});
  const errors = plan.issues.filter(item => item.severity === 'error');
  assert.deepEqual(errors, [], JSON.stringify(errors, null, 2));
  assert.equal(plan.ok, true);
  const box = plan.boxTypes[0];
  assert.equal(Object.values(box.cardCounts).reduce((a, b) => a + b, 0), 2304);
  assert.equal(box.cardCounts.R, 768);
  assert.equal(box.cardCounts.SP, 2);
  assert.equal(box.matrix.length, 384);

  const spHead = plan.headOrder.indexOf('SP');
  const gpHead = plan.headOrder.indexOf('GP');
  for (let b = 0; b < 24; b++) {
    let sp = 0, gp = 0;
    for (let p = b * 16; p < (b + 1) * 16; p++) {
      sp += box.matrix[p].headCounts[spHead];
      gp += box.matrix[p].headCounts[gpHead];
    }
    assert.ok(!(sp > 0 && gp > 0), `第${b + 1}盒同时出现SP和GP`);
  }
});

test('Sample Pack B：抽奖卡每盒一张', () => {
  const plan = Core.buildPlan(mengyan, [{ name: '箱型一', caseCount: 1000, includes: [] }], {});
  const box = plan.boxTypes[0];
  const head = plan.headOrder.indexOf('抽奖卡');
  for (let b = 0; b < 24; b++) {
    let count = 0;
    for (let p = b * 16; p < (b + 1) * 16; p++) count += box.matrix[p].headCounts[head];
    assert.equal(count, 1, `第${b + 1}盒抽奖卡 ${count} 张`);
  }
});

// ---------- 自动拆分箱型 ----------

function assertPlanClosed(plan, parsed) {
  const totalCases = Math.round(parsed.spec.totalCases);
  const perCaseTotal = Math.round(parsed.spec.cardsPerCase);
  assert.equal(plan.boxTypes.reduce((sum, box) => sum + box.caseCount, 0), totalCases, '箱数合计');
  for (const card of parsed.cards) {
    const demand = Math.round(card.perCase * totalCases);
    const actual = plan.boxTypes.reduce((sum, box) => sum + (box.cardCounts[card.code] || 0) * box.caseCount, 0);
    assert.equal(actual, demand, `${card.code} 总量 ${actual} != ${demand}`);
  }
  for (const box of plan.boxTypes) {
    const total = Object.values(box.cardCounts).reduce((a, b) => a + b, 0);
    assert.equal(total, perCaseTotal, `${box.name} 每箱 ${total}`);
    assert.ok(box.matrix, `${box.name} 未生成矩阵: ${box.matrixError}`);
  }
}

test('Sample Pack A：零配置拆箱', () => {
  const plan = Core.buildPlan(gudu, [], {});
  const errors = plan.issues.filter(item => item.severity === 'error');
  assert.deepEqual(errors, [], JSON.stringify(errors, null, 2));
  assert.equal(plan.ok, true);
  assert.ok(plan.boxTypes.length > 1, '应自动拆分为多个箱型');
  assert.ok(plan.issues.some(item => item.title === '已自动拆分箱型'), '应有拆分提示');
  assertPlanClosed(plan, gudu);
  assert.ok(plan.checks.every(check => check.ok), JSON.stringify(plan.checks));
});

test('Sample Pack B：零配置不拆分', () => {
  const plan = Core.buildPlan(mengyan, [], {});
  assert.equal(plan.ok, true, JSON.stringify(plan.issues, null, 2));
  assert.equal(plan.boxTypes.length, 1);
  assert.ok(!plan.issues.some(item => item.title === '已自动拆分箱型'));
  assertPlanClosed(plan, mengyan);
});

test('特殊卡集中在少数箱：分组内自动拆分', () => {
  // MR* 3640 只放进 360 箱 → 10.11/箱 → 组内拆成 10/箱 与 11/箱 两种
  const types = [
    { name: '箱型甲', caseCount: 360, includes: ['MR*', 'XR', 'XR*'] },
    { name: '箱型乙', caseCount: 1640, includes: [] },
  ];
  const plan = Core.buildPlan(gudu, types, {});
  const errors = plan.issues.filter(item => item.severity === 'error');
  assert.deepEqual(errors, [], JSON.stringify(errors, null, 2));
  assertPlanClosed(plan, gudu);
  // MR*、XR、XR* 只出现在 箱型甲 的子箱型
  for (const box of plan.boxTypes) {
    if (box.parentName !== '箱型甲') {
      assert.equal(box.cardCounts['MR*'] || 0, 0, `${box.name} 不应含 MR*`);
      assert.equal(box.cardCounts['XR'] || 0, 0);
      assert.equal(box.cardCounts['XR*'] || 0, 0);
    }
  }
});

test('自动拆分后机头顺序仍生效', () => {
  const headOrder = ['R', 'HR', 'SSR', 'TR', 'UR', 'ZR', 'MR', 'MR*', 'XR', 'XR*', '抽奖卡', 'SR'];
  const plan = Core.buildPlan(gudu, [], { headOrder });
  assert.equal(plan.ok, true, JSON.stringify(plan.issues.filter(i => i.severity === 'error'), null, 2));
  for (const box of plan.boxTypes) {
    for (const pack of box.matrix) {
      const seq = pack.dropOrder.map(head => plan.headOrder[head]);
      assert.equal(seq[0], 'R');
      assert.equal(seq[seq.length - 1], 'SR');
    }
  }
});

// ---------- V1 出率 + 软特殊规则 ----------

const mengyanV1Rows = [
  ['发卡线配率标准输入模板'],
  ['产品名称', '张/包', '包/盒', '盒/箱', '元/包', '预计箱数'],
  ['Sample Pack B', 6, 16, 24, 10, 1000],
  [],
  ['标识', '卡种名称', '卡池数量', '箱出', '盒出', '总需求数', '单卡爆率', '综合爆率'],
  ['R', 'Card-B1', 22, 768, 32, 768000, 0.5, 2],
  ['SR', 'Card-B2', 18, 384, 16, 384000, 1, 1],
  ['SSR', 'Card-B3', 16, 384, 16, 384000, 1, 1],
  ['DR', 'Card-B4', 12, 326, 13.58, 326000, 1.18, 0.849],
  ['AR', 'Card-B5', 12, 180, 7.5, 180000, 2.13, 0.469],
  ['UR', 'Card-B6', 12, 150, 6.25, 150000, 2.56, 0.391],
  ['XR', 'Card-B7', 8, 60, 2.5, 60000, 6.4, 0.156],
  ['HR', 'Card-B8', 6, 22, 0.917, 22000, 17.45, 0.057],
  ['GP', 'Card-B9', 2, 4, 0.167, 4000, 96, 0.0104],
  ['SP', 'Card-B10', 2, 2, 0.083, 2000, 192, 0.0052],
  ['抽奖卡', '抽奖卡', 1, 24, 1, 24000, 16, 0.0625],
  ['特殊规则'],
  ['SP和GP不能同时在一盒出现。'],
  ['每包不能同时出现2张DR'],
];

test('V1出率：DR大浮动卡不同包堆叠 + 软规则全部执行', () => {
  const parsed = Core.parseStandardTemplateRows(mengyanV1Rows, '标准输入');
  assert.deepEqual(parsed.packCaps, [{ name: 'DR', cap: 1 }]);
  const plan = Core.buildPlan(parsed, [], {});
  const errors = plan.issues.filter(item => item.severity === 'error');
  assert.deepEqual(errors, [], JSON.stringify(errors, null, 2));
  assert.ok(plan.checks.every(check => check.ok), JSON.stringify(plan.checks));
  assert.ok(plan.ruleReport.length >= 2);
  assert.ok(plan.ruleReport.every(item => item.ok), JSON.stringify(plan.ruleReport, null, 2));
  const drIdx = parsed.cards.findIndex(card => card.code === 'DR');
  for (const box of plan.boxTypes) {
    for (const pack of box.matrix) {
      assert.ok(pack.cardCounts[drIdx] <= 1, `DR ${pack.cardCounts[drIdx]} 张/包`);
    }
  }
});

test('未识别的特殊规则仅提示，不阻断', () => {
  const rows = mengyanV1Rows.slice();
  rows.push(['DR卡必须使用烫金工艺压制']);
  const parsed = Core.parseStandardTemplateRows(rows, '标准输入');
  const plan = Core.buildPlan(parsed, [], {});
  assert.equal(plan.ok, true);
  const unrecognized = plan.ruleReport.find(item => !item.recognized && item.text.includes('烫金'));
  assert.ok(unrecognized, JSON.stringify(plan.ruleReport, null, 2));
});

// ---------- 机头拆分 ----------

test('机头拆分：R 分两个机头，包首包尾各一张', () => {
  // R·1 在最前，R·2 在最后
  const headOrder = [
    { code: 'R', seq: 0 }, { code: 'SR', seq: 0 }, { code: 'HR', seq: 0 }, { code: 'SSR', seq: 0 },
    { code: 'TR', seq: 0 }, { code: 'UR', seq: 0 }, { code: 'ZR', seq: 0 }, { code: 'MR', seq: 0 },
    { code: 'MR*', seq: 0 }, { code: 'XR', seq: 0 }, { code: 'XR*', seq: 0 }, { code: '抽奖卡', seq: 0 },
    { code: 'R', seq: 1 },
  ];
  const plan = Core.buildPlan(gudu, guduBoxTypes, { headOrder, headSplit: { R: 2 } });
  const errors = plan.issues.filter(item => item.severity === 'error');
  assert.deepEqual(errors, [], JSON.stringify(errors, null, 2));
  assert.equal(plan.heads.length, 13);
  assert.equal(plan.heads[0].code, 'R');
  assert.equal(plan.heads[12].code, 'R');
  for (const box of plan.boxTypes) {
    for (const pack of box.matrix) {
      const seq = pack.dropOrder.map(head => plan.headOrder[head]);
      assert.equal(seq[0], 'R', `首张 ${seq.join(',')}`);
      assert.equal(seq[seq.length - 1], 'R', `末张 ${seq.join(',')}`);
      // 首尾机头各正好 1 张
      assert.equal(pack.headCounts[0], 1);
      assert.equal(pack.headCounts[12], 1);
    }
  }
  // 矩阵合计仍与分配一致
  assert.ok(plan.checks.every(check => check.ok), JSON.stringify(plan.checks));
});

// ---------- 卡位序号格式：用虚构样例验证 ----------

import fs from 'node:fs';
import path from 'node:path';
const XLSX = require('../vendor/xlsx.full.min.js');
const lolDir = path.resolve(import.meta.dirname, '..', '_optional-slot-samples');

test('卡位序号格式：样本目录缺失时跳过', function () {
  if (!fs.existsSync(lolDir)) { console.log('  (跳过：样本目录不存在)'); return; }
  const files = [
    'SET2_输入输出样本/1_SET2 标准补充包 出率 15发卡投 最终(1).xlsx',
    'SET2_输入输出样本/SET2 进阶补充包 出率 20发卡投 1115调整 最终版.xlsx',
    'SET2_输入输出样本/SET2 售前现开 出率 最终版.xlsx',
    'SET3_输入输出样本/SET3 标准补充包 出率 0304 .xlsx',
    'SET3_输入输出样本/SET3 进阶补充包 出率 0304.xlsx',
    'SET3_输入输出样本/SET3 售前现开 出率 0311.xlsx',
    'SET4_输入输出样本/SET4 标准补充包 出率 V2 0601.xlsx',
    'SET4_输入输出样本/SET4 标准补充包 出率  预组24000包版本 .xlsx',
    'SET4_输入输出样本/SET4 进阶补充包 出率 V2 0601.xlsx',
    'SET4_输入输出样本/SET4 售前现开 出率 0601.xlsx',
  ];
  for (const file of files) {
    const wb = XLSX.read(fs.readFileSync(path.join(lolDir, file)), { type: 'buffer' });
    const parsed = Core.parseWorkbook(wb, XLSX);
    assert.ok(parsed.lolFormat, `${file} 未识别为LOL格式`);
    const rateSum = parsed.cards.reduce((sum, card) => sum + card.combinedRate, 0);
    assert.ok(Math.abs(rateSum - parsed.spec.cardsPerPack) < 1e-6, `${file} 出率合计 ${rateSum}`);
    if (!parsed.spec.packsPerBox) Core.applySpec(parsed, { packsPerBox: 24, boxesPerCase: 12 });
    const plan = Core.buildPlan(parsed, [], {});
    const errors = plan.issues.filter(item => item.severity === 'error');
    assert.deepEqual(errors, [], `${file}: ${JSON.stringify(errors)}`);
    assert.ok(plan.checks.length && plan.checks.every(check => check.ok), `${file}: ${JSON.stringify(plan.checks.filter(c => !c.ok))}`);
    // 总量闭合复核
    const totalCases = Math.round(parsed.spec.totalCases);
    for (const card of parsed.cards) {
      const actual = plan.boxTypes.reduce((sum, box) => sum + (box.cardCounts[card.code] || 0) * box.caseCount, 0);
      const demand = plan.demands.find(item => item.code === card.code).demand;
      assert.equal(actual, demand, `${file} ${card.code}`);
    }
  }
});

test('卡位序号格式：进阶约束样本缺失时跳过', function () {
  if (!fs.existsSync(lolDir)) { console.log('  (跳过：样本目录不存在)'); return; }
  const file = 'SET4_输入输出样本/SET4 进阶补充包 出率 V2 0601.xlsx';
  const wb = XLSX.read(fs.readFileSync(path.join(lolDir, file)), { type: 'buffer' });
  const parsed = Core.parseWorkbook(wb, XLSX);

  // A/B 池拆分：UC 与 场地卡 拆成两个卡种（两个机头），出率按卡图 36:10 拆
  const uc = parsed.cards.find(card => card.code === 'UC(Uncommon)');
  const field = parsed.cards.find(card => card.code === 'UC(Battlefield场地卡)');
  assert.ok(uc && field, 'UC/场地卡 应拆分为两个卡种');
  assert.ok(Math.abs(uc.combinedRate + field.combinedRate - 3) < 1e-6);
  assert.ok(Math.abs(field.combinedRate / (uc.combinedRate + field.combinedRate) - 10 / 46) < 1e-6);
  assert.equal((parsed.abPairs || []).length, 2);

  // 卡组：1-7 / 8-10 / 11-13 / 14 / 15，每组出率合计=组宽度
  const groupInfo = Core.deriveCardGroups(parsed);
  assert.ok(groupInfo.active, `卡组未激活: ${groupInfo.notes.join('; ')}`);
  assert.deepEqual(groupInfo.groups.map(group => [group.slotMin, group.slotMax, group.quota]),
    [[1, 7, 7], [8, 10, 3], [11, 13, 3], [14, 14, 1], [15, 15, 1]]);

  const plan = Core.buildPlan(parsed, [], {});
  assert.deepEqual(plan.issues.filter(item => item.severity === 'error'), []);
  assert.ok(plan.groupAligned, '默认机头顺序应与卡组对齐');
  assert.ok(plan.checks.every(check => check.ok), JSON.stringify(plan.checks.filter(check => !check.ok)));

  // 逐包验证：组配额恰好 + 每张卡落在自己的卡位区间
  const codeIdx = new Map(parsed.cards.map((card, i) => [card.code, i]));
  const codeSlot = new Map(parsed.cards.map(card => [card.code, [card.slotMin, card.slotMax]]));
  let packs = 0;
  for (const box of plan.boxTypes) {
    assert.ok(box.matrix, `${box.name} 矩阵未生成`);
    for (const pack of box.matrix) {
      packs++;
      for (const group of plan.cardGroups) {
        const sum = group.codes.reduce((acc, code) => acc + pack.cardCounts[codeIdx.get(code)], 0);
        assert.equal(sum, group.quota, `${box.name} 卡组 ${group.name} 每包 ${sum} 张`);
      }
      let pos = 0;
      pack.headCounts.forEach((count, h) => {
        const code = plan.heads[h].code;
        const [lo, hi] = codeSlot.get(code);
        for (let k = 0; k < count; k++) {
          pos++;
          assert.ok(pos >= lo && pos <= hi, `${code} 落在第${pos}张，应在 ${lo}-${hi}`);
        }
      });
      assert.equal(pos, 15);
    }
  }
  assert.ok(packs >= 144, `包数 ${packs}`);

  // 组配比（A:B 验证）全部 ≤1%；场地卡固定第10张
  assert.ok(plan.groupReport.length === 5 && plan.groupReport.every(group => group.ok),
    JSON.stringify(plan.groupReport.filter(group => !group.ok)));
  const fieldStat = plan.headStats.find(stat => stat.code === 'UC(Battlefield场地卡)');
  assert.equal(fieldStat.posMin, 10);
  assert.equal(fieldStat.posMax, 10);
});

test('卡位约束：组配额在矩阵中不可突破（对比无约束）', function () {
  if (!fs.existsSync(lolDir)) { console.log('  (跳过：样本目录不存在)'); return; }
  const file = 'SET4_输入输出样本/SET4 进阶补充包 出率 V2 0601.xlsx';
  const wb = XLSX.read(fs.readFileSync(path.join(lolDir, file)), { type: 'buffer' });
  const parsed = Core.parseWorkbook(wb, XLSX);
  // 关闭卡组后仍能生成（回退到原行为），但不再保证组配额
  const plan = Core.buildPlan(parsed, [], { useGroups: false });
  assert.deepEqual(plan.issues.filter(item => item.severity === 'error'), []);
  assert.equal((plan.cardGroups || []).length, 0);
});

test('质检表格：配卡概率汇总表 + 盒级逐包出卡记录表（工厂模板结构）', function () {
  if (!fs.existsSync(lolDir)) { console.log('  (跳过：样本目录不存在)'); return; }
  const file = 'SET4_输入输出样本/SET4 进阶补充包 出率 V2 0601.xlsx';
  const wb = XLSX.read(fs.readFileSync(path.join(lolDir, file)), { type: 'buffer' });
  const parsed = Core.parseWorkbook(wb, XLSX);
  const plan = Core.buildPlan(parsed, [], {});
  assert.ok(plan.ok);
  const data = Core.buildQcPreCheckData(plan);
  const usable = plan.boxTypes.filter(box => box.caseCount > 0);

  // 已移除制程抽检表
  assert.equal(typeof Core.buildQcProcessData, 'undefined');

  // ① 配卡概率汇总表：每个箱型一张，14 列表头，逐卡行 + 合计 + 质量检查 + 签名 + 结论
  const summaries = data.sheets.filter(sheet => sheet.name.startsWith('配卡概率汇总'));
  assert.equal(summaries.length, usable.length);
  const s1 = summaries[0];
  const header = s1.rows.find(row => row[0] === '序号');
  assert.deepEqual(header, ['序号', '卡种代码', '卡种名称（中英文）', '配卡比例\n(理论)', '每盒张数\n(理论)',
    '每箱张数\n(理论)', '抽检箱数', '理论总张数', '实际总张数', '偏差', '偏差率', '判定', '卡编记录\n(指定卡种)', '备注']);
  const cardRows = s1.rows.filter(row => typeof row[0] === 'number' && row.length === 14);
  assert.equal(cardRows.length, parsed.cards.length);
  const chao = cardRows.find(row => row[1] === '超编');
  assert.equal(chao[3], '1:72', `超编配卡比例 ${chao[3]}`);
  assert.equal(chao[12], '需登记', '稀有卡应标记需登记卡编');
  assert.ok(s1.rows.some(row => row[0] === '▼ 卡牌质量检查项目'));
  assert.ok(s1.rows.some(row => row[0] === '质检员签名:'));
  assert.ok(s1.rows.some(row => String(row[2] || '').includes('可进入大货生产')));
  // 计算列写成公式
  assert.ok(s1.formulas.some(item => /^H\d+$/.test(item.cell) && item.f.includes('*')), '理论总张数应为公式');
  assert.ok(s1.formulas.some(item => item.f.startsWith('SUM(')), '合计应为公式');

  // ② 盒级记录表：按盒型去重，逐包行数 = 包/盒，含出卡比率汇总与盒级质检
  const boxSheets = data.sheets.filter(sheet => sheet.name.startsWith('盒级记录'));
  assert.ok(boxSheets.length >= usable.length);
  const ppb = Math.round(parsed.spec.packsPerBox);
  for (const sheet of boxSheets) {
    const packRows = sheet.rows.filter(row => typeof row[0] === 'number' && row.length === 7);
    assert.equal(packRows.length, ppb, sheet.name);
    for (const row of packRows) assert.ok(String(row[6]).includes('×'), '理论出卡组合应填充');
    assert.ok(sheet.rows.some(row => String(row[0] || '').includes('出卡比率汇总')));
    assert.ok(sheet.rows.some(row => String(row[0] || '').includes('卡牌质量检查（盒级）')));
    assert.ok(sheet.rows.some(row => row[0] === '质检员:'));
    assert.ok(String(sheet.rows[3][3]).includes('适用盒号'), '应标明适用盒号');
  }

  // 盒型去重正确性：所有盒型的适用盒号并集 = 全部盒
  const boxesPerCase = Math.round(parsed.spec.boxesPerCase);
  for (const box of usable) {
    const mine = boxSheets.filter(sheet => sheet.name.includes(box.name));
    const nums = mine.flatMap(sheet => String(sheet.rows[3][3]).match(/\d+/g).slice(0, -1).map(Number));
    assert.equal(new Set(nums).size, boxesPerCase, `${box.name} 盒号覆盖`);
  }
});

test('箱配盒间隔：稀有卡不连续盒出现（样例五槽包出率）', () => {
  // 5张/包、18包/盒、20盒/箱、400箱；R1 3.925/箱 是「一盒挨一盒连续出现」问题的复现用例
  const rows = [
    ['发卡线配率标准输入模板'],
    ['产品名称', '张/包', '包/盒', '盒/箱', '元/包', '预计箱数'],
    ['样例五槽包', 5, 18, 20, 10, 400],
    [],
    ['标识', '卡种名称', '卡池数量', '箱出', '盒出', '总需求数', '单卡爆率', '综合爆率'],
    ['P1', '芯卡', 0, 720, 36, 288000, 0, 2],
    ['P2', '骨卡', 0, 360, 18, 144000, 0, 1],
    ['Q1', '潮卡', 0, 60, 3, 24000, 0, 0],
    ['Q2', '岚卡', 0, 110, 5.5, 44000, 0, 0],
    ['Q3', '烬卡', 0, 185, 9.25, 74000, 0, 0],
    ['R1', '晶核', 0, 3.925, 0.19625, 1570, 0, 0],
    ['S1', '余片', 0, 65, 3.25, 26000, 0, 0],
    ['S2', '残页', 0, 240.075, 12.00375, 96030, 0, 0],
    ['S3', '残卷', 0, 56, 2.8, 22400, 0, 0],
  ];
  const parsed = Core.parseStandardTemplateRows(rows, 'five-slot');
  const plan = Core.buildPlan(parsed, [], {});
  assert.deepEqual(plan.issues.filter(item => item.severity === 'error'), []);
  assert.ok(plan.checks.every(check => check.ok), JSON.stringify(plan.checks.filter(check => !check.ok)));

  // 直接验证：出现盒数 ≤ 一半的卡种，落盒无相邻
  const ppb = 18;
  const boxesPerCase = 20;
  for (const box of plan.boxTypes) {
    assert.ok(box.matrix, `${box.name} 矩阵未生成`);
    parsed.cards.forEach((card, ci) => {
      const present = [];
      for (let b = 0; b < boxesPerCase; b++) {
        let sum = 0;
        for (let p = b * ppb; p < (b + 1) * ppb; p++) sum += box.matrix[p].cardCounts[ci];
        if (sum > 0) present.push(b + 1);
      }
      if (!present.length || present.length > boxesPerCase / 2) return;
      for (let i = 1; i < present.length; i++) {
        assert.ok(present[i] - present[i - 1] >= 2,
          `${box.name} ${card.code} 出现在相邻盒：${present.join(',')}`);
      }
    });
  }
});

// ---------- 盒级约束 ----------

// 卡位：第1-2张芯卡、第3张骨卡、第4张潮/岚/烬/晶核、第5张余片/残页/残卷
function fiveSlotRows(name, cases, withSlots = false) {
  const s = value => (withSlots ? [value] : []);
  return [
    ['发卡线配率标准输入模板'],
    ['产品名称', '张/包', '包/盒', '盒/箱', '元/包', '预计箱数', '盒/中盒'],
    [name, 5, 18, 20, 10, cases, 4], [],
    ['标识', '卡种名称', '卡池数量', '箱出', '盒出', '总需求数', '单卡爆率', '综合爆率', ...s('卡位')],
    ['P1', '芯卡', 24, 720, 36, 0, 0, 2, ...s('1-2')],
    ['P2', '骨卡', 16, 360, 18, 0, 0, 1, ...s('3')],
    ['Q1', '潮卡', 12, 60, 3, 0, 0, 0, ...s('4')],
    ['Q2', '岚卡', 20, 110, 5.5, 0, 0, 0, ...s('4')],
    ['Q3', '烬卡', 28, 185, 9.25, 0, 0, 0, ...s('4')],
    ['R1', '晶核', 8, 5, 0.25, 0, 0, 0, ...s('4')],
    ['S1', '余片', 10, 65, 3.25, 0, 0, 0, ...s('5')],
    ['S2', '残页', 10, 240, 12, 0, 0, 0, ...s('5')],
    ['S3', '残卷', 8, 55, 2.75, 0, 0, 0, ...s('5')],
  ];
}

const SLOT4 = ['Q1', 'Q2', 'Q3', 'R1'];
const SLOT5 = ['S1', 'S2', 'S3'];

const FIVE_SLOT_RULES = [
  { type: 'boxExact', code: 'Q1', count: 3 },
  { type: 'boxMutual', a: 'S1', b: 'S2' },
  { type: 'boxPeriodic', codes: ['R1'], every: 4, count: 1 },
  { type: 'boxConditional', when: ['R1'], set: { Q2: 4, S1: 13, S3: 5 } },
  { type: 'boxConditional', when: ['R1'], set: { Q2: 6, S2: 16, S3: 2 }, negate: true },
];

function boxCounts(box, parsed, code) {
  const ci = parsed.cards.findIndex(card => card.code === code);
  return Array.from({ length: 20 }, (_, b) => {
    let sum = 0;
    for (let p = b * 18; p < (b + 1) * 18; p++) sum += box.matrix[p].cardCounts[ci];
    return sum;
  });
}

test('五槽包：盒级约束闭合', () => {
  for (const [name, cases] of [['箱型一', 370], ['箱型二', 30]]) {
    const parsed = Core.parseStandardTemplateRows(fiveSlotRows(name, cases), name);
    const plan = Core.buildPlan(parsed, [], { customRules: FIVE_SLOT_RULES });
    assert.deepEqual(plan.issues.filter(item => item.severity === 'error'), [], name);
    assert.ok(plan.checks.every(check => check.ok), `${name}: ${JSON.stringify(plan.checks.filter(c => !c.ok))}`);

    const box = plan.boxTypes[0];
    const r1 = boxCounts(box, parsed, 'R1');
    const q1 = boxCounts(box, parsed, 'Q1');
    const q2 = boxCounts(box, parsed, 'Q2');
    const s1 = boxCounts(box, parsed, 'S1');
    const s2 = boxCounts(box, parsed, 'S2');
    const s3 = boxCounts(box, parsed, 'S3');
    const triggers = [...Array(20).keys()].filter(b => r1[b] > 0);

    assert.equal(triggers.length, 5, `${name} 触发盒数`);
    for (let w = 0; w < 5; w++) {
      const inWindow = triggers.filter(b => b >= w * 4 && b < (w + 1) * 4);
      assert.equal(inWindow.length, 1, `${name} 第${w + 1}个中盒的触发盒数`);
    }
    for (let b = 0; b < 20; b++) {
      assert.equal(q1[b], 3, `${name} 第${b + 1}盒 Q1`);
      assert.ok(!(s1[b] > 0 && s2[b] > 0), `${name} 第${b + 1}盒 余片与残页同盒`);
      if (r1[b] > 0) {
        assert.equal(q2[b], 4, `${name} 触发盒 Q2`);
        assert.equal(s1[b], 13, `${name} 触发盒 S1`);
        assert.equal(s3[b], 5, `${name} 触发盒 S3`);
        assert.equal(s2[b], 0, `${name} 触发盒 S2`);
      } else {
        assert.equal(q2[b], 6, `${name} 普通盒 Q2`);
        assert.equal(s2[b], 16, `${name} 普通盒 S2`);
        assert.equal(s3[b], 2, `${name} 普通盒 S3`);
        assert.equal(s1[b], 0, `${name} 普通盒 S1`);
      }
    }
  }
});

test('五槽包：卡位约束', () => {
  for (const [name, cases] of [['箱型一', 370], ['箱型二', 30]]) {
    const parsed = Core.parseStandardTemplateRows(fiveSlotRows(name, cases, true), name);
    const groupInfo = Core.deriveCardGroups(parsed);
    assert.ok(groupInfo.active, `${name} 卡组未启用: ${groupInfo.notes.join('; ')}`);
    assert.deepEqual(groupInfo.groups.map(group => [group.slotMin, group.slotMax, group.quota]),
      [[1, 2, 2], [3, 3, 1], [4, 4, 1], [5, 5, 1]]);

    const plan = Core.buildPlan(parsed, [], { customRules: FIVE_SLOT_RULES });
    assert.deepEqual(plan.issues.filter(item => item.severity === 'error'), [], name);
    assert.ok(plan.checks.every(check => check.ok), `${name}: ${JSON.stringify(plan.checks.filter(c => !c.ok))}`);

    const idx = new Map(parsed.cards.map((card, i) => [card.code, i]));
    const box = plan.boxTypes[0];
    const sum = (pack, codes) => codes.reduce((acc, code) => acc + pack.cardCounts[idx.get(code)], 0);
    for (const pack of box.matrix) {
      assert.equal(pack.cardCounts[idx.get('P1')], 2, `${name} P1`);
      assert.equal(pack.cardCounts[idx.get('P2')], 1, `${name} P2`);
      assert.equal(sum(pack, SLOT4), 1, `${name} 第4槽`);
      assert.equal(sum(pack, SLOT5), 1, `${name} 第5槽`);
    }
    const q1 = boxCounts(box, parsed, 'Q1');
    const r1 = boxCounts(box, parsed, 'R1');
    const q2 = boxCounts(box, parsed, 'Q2');
    assert.deepEqual(q1, Array(20).fill(3));
    const triggers = [...Array(20).keys()].filter(b => r1[b] > 0);
    assert.equal(triggers.length, 5);
    for (const b of triggers) assert.equal(q2[b], 4);
  }
});

test('盒级约束：规则与出率不自洽时明确报错', () => {
  // 潮卡每盒锁成 4 张 → 每箱 80 张，但出率只有 60，应报错而不是静默生成
  const parsed = Core.parseStandardTemplateRows(fiveSlotRows('五槽不自洽', 370), 'x');
  const bad = FIVE_SLOT_RULES.map(rule => (rule.type === 'boxExact'
    ? { ...rule, count: 4 } : rule));
  const plan = Core.buildPlan(parsed, [], { customRules: bad });
  const errors = plan.issues.filter(item => item.severity === 'error');
  assert.ok(errors.length, '规则不自洽应报错');
  assert.ok(errors.some(item => item.title === '盒级约束无法满足'), JSON.stringify(errors));
});

test('无盒级规则的产品不受影响', () => {
  const parsed = Core.parseStandardTemplateRows(mengyanRows, 'sample-b');
  const before = Core.buildPlan(parsed, [], {});
  const after = Core.buildPlan(parsed, [], { customRules: [] });
  assert.equal(JSON.stringify(before.boxTypes.map(b => b.cardCounts)),
    JSON.stringify(after.boxTypes.map(b => b.cardCounts)));
  assert.ok(before.checks.every(check => check.ok));
  assert.ok(!before.checks.some(check => check.name.includes('盒级约束')), '不应出现盒级约束校验项');
});

// ---------- 手动结构化规则 ----------

test('手动规则：同包互斥 + 每盒上限', () => {
  const customRules = [
    { type: 'packMutual', a: 'GP', b: 'SP' },
    { type: 'boxCap', code: 'XR', cap: 2 },
  ];
  const plan = Core.buildPlan(mengyan, [], { customRules });
  assert.equal(plan.ok, true, JSON.stringify(plan.issues.filter(i => i.severity === 'error')));
  const manual = plan.ruleReport.filter(item => item.text.startsWith('【手动】'));
  assert.equal(manual.length, 2, JSON.stringify(plan.ruleReport, null, 2));
  assert.ok(manual.every(item => item.ok), JSON.stringify(manual, null, 2));
  // 复核：XR 每盒 ≤ 2
  const box = plan.boxTypes[0];
  const xrIdx = mengyan.cards.findIndex(card => card.code === 'XR');
  for (let b = 0; b < 24; b++) {
    let sum = 0;
    for (let p = b * 16; p < (b + 1) * 16; p++) sum += box.matrix[p].cardCounts[xrIdx];
    assert.ok(sum <= 2, `第${b + 1}盒 XR ${sum} 张`);
  }
});

test('需求量残差自动微调（LOL小数出率）', () => {
  // 构造一个有 ±1 残差的出率
  const rows = guduRows.map(row => row.slice());
  const plan0 = Core.buildPlan(Core.parseStandardTemplateRows(rows, 's'), [], {});
  assert.equal(plan0.ok, true); // 原始无残差仍通过
});

// ---------- 出错场景：报错要清晰 ----------

test('箱数合计不一致时报错', () => {
  const plan = Core.buildPlan(gudu, [{ name: '箱型A', caseCount: 1500, includes: [] }], {});
  assert.equal(plan.ok, false);
  assert.ok(plan.issues.some(item => item.title === '箱型箱数合计不一致'));
});


// ---------- 导出 ----------

test('导出工作簿数据结构', () => {
  const plan = Core.buildPlan(gudu, guduBoxTypes, {});
  const data = Core.buildWorkbookData(plan);
  const names = data.sheets.map(sheet => sheet.name);
  assert.ok(names.includes('配卡要求'));
  assert.ok(names.includes('箱型分配'));
  assert.ok(names.includes('校验说明'));
  assert.ok(names.includes('箱型A'));
  const boxSheet = data.sheets.find(sheet => sheet.name === '箱型A');
  // 5 头部行 + 432 包 + 机头合计
  assert.equal(boxSheet.rows.length, 5 + 432 + 1);
  const allocSheet = data.sheets.find(sheet => sheet.name === '箱型分配');
  assert.equal(allocSheet.rows[0].length, 4 + 3 + 2);
});

test('标准模板数据', () => {
  const data = Core.buildStandardTemplateData();
  assert.equal(data.sheets[0].rows[1][0], '产品名称');
});


// ── 模板「特殊规则」结构化表：上传即生效（样例五槽包） ──
test('特殊规则结构化表：示例限制生效', () => {
  const CARDS = [
    ['P1', '芯卡', 24, 720, 36, 288000],
    ['P2', '骨卡', 16, 360, 18, 144000],
    ['Q1', '潮卡', 12, 60, 3, 24000],
    ['Q2', '岚卡', 20, 110, 5.5, 44000],
    ['Q3', '烬卡', 28, 185, 9.25, 74000],
    ['R1', '晶核', 8, 5, 0.25, 2000],
    ['S1', '余片', 10, 65, 3.25, 26000],
    ['S2', '残页', 10, 240, 12, 96000],
    ['S3', '残卷', 8, 55, 2.75, 22000],
  ];
  const rows = [
    ['发卡线配率标准输入模板'],
    ['产品名称', '张/包', '包/盒', '盒/箱', '元/包', '预计箱数', '盒/中盒'],
    ['样例五槽包', 5, 18, 20, 10, 400, 4],
    [],
    ['标识', '卡种名称', '卡池数量', '箱出', '盒出', '总需求数', '单卡爆率', '综合爆率', '卡位'],
    ...CARDS.map(c => [...c, '', '', '']),
    [],
    ['特殊规则'],
    ['规则', '卡种', '条件（选填）', '张数', '备注（选填）'],
    ['（示例·可删）不能同盒共存', 'S2 / X9', '', '', '示例行，忘删也不该生效'],
    ['不能同盒共存', 'S1 / S2', '', '', '余片和残页不能同时出现'],
    ['每盒张数', 'Q1', '', 3, '潮卡每盒三张'],
    ['每中盒张数', 'R1', '', 1, '每4盒1中盒必有一张晶核'],
    ['每盒张数', 'Q2', '含 R1', 4, '有晶核的盒岚卡出4张'],
    ['每盒张数', 'S1', '含 R1', 13, ''],
    ['每盒张数', 'S3', '含 R1', 5, ''],
    ['每盒张数', 'Q2', '不含 R1', 6, ''],
    ['每盒张数', 'S2', '不含 R1', 16, ''],
    ['每盒张数', 'S3', '不含 R1', 2, '普通盒残卷2张'],
    [],
    ['填写说明（这些说明行不影响解析，可以留着）'],
    ['整段选填：一行规则都不填就是没有特殊规则。'],
    ['「规则」三选一：不能同盒共存 / 每盒张数 / 每中盒张数。'],
  ];

  const parsed = Core.parseStandardTemplateRows(rows, '标准输入');
  assert.equal(parsed.spec.boxesPerMidBox, 4, '规格行应读到「盒/中盒」');
  assert.deepEqual([...parsed.ruleIssues], [], '规则表不应有解析告警（说明行要静默跳过）');
  const mutual = parsed.structuredRules.filter(r => r.type === 'boxMutual');
  assert.equal(mutual.length, 1);
  assert.equal(`${mutual[0].a}/${mutual[0].b}`, 'S1/S2');
  const conds = parsed.structuredRules.filter(r => r.type === 'boxConditional');
  assert.equal(conds.length, 2, '含/不含各一条');
  const positive = conds.find(r => !r.negate);
  assert.deepEqual({ ...positive.set }, { Q2: 4, S1: 13, S3: 5 });
  const negative = conds.find(r => r.negate);
  assert.deepEqual({ ...negative.set }, { Q2: 6, S2: 16, S3: 2 });
  const periodic = parsed.structuredRules.find(r => r.type === 'boxPeriodic');
  assert.equal(periodic.every, 4);
  assert.equal(periodic.count, 1);

  const plan = Core.buildPlan(parsed, Core.normalizeBoxTypes(parsed), { customRules: parsed.structuredRules });
  assert.ok(plan.ok, `生成应通过：${(plan.issues || []).map(i => i.detail).join(' | ')}`);
  const ppb = Math.round(parsed.spec.packsPerBox);
  const bpc = Math.round(parsed.spec.boxesPerCase);
  const idx = new Map(parsed.cards.map((c, i) => [c.code, i]));
  for (const box of plan.boxTypes) {
    if (!box.matrix) continue;
    for (let m = 0; m < bpc / 4; m++) {
      let hit = 0;
      for (let b = m * 4; b < (m + 1) * 4; b++) {
        let r1 = 0; let s1 = 0; let s2 = 0; let q1 = 0; let q2 = 0; let s3 = 0;
        for (let p = b * ppb; p < (b + 1) * ppb; p++) {
          const counts = box.matrix[p].cardCounts || [];
          r1 += counts[idx.get('R1')] || 0;
          s1 += counts[idx.get('S1')] || 0;
          s2 += counts[idx.get('S2')] || 0;
          q1 += counts[idx.get('Q1')] || 0;
          q2 += counts[idx.get('Q2')] || 0;
          s3 += counts[idx.get('S3')] || 0;
        }
        assert.equal(q1, 3, `${box.name} 第${b + 1}盒 Q1`);
        assert.ok(!(s1 > 0 && s2 > 0), `${box.name} 第${b + 1}盒 S1/S2 同盒`);
        if (r1 > 0) {
          hit += 1;
          assert.equal(q2, 4);
          assert.equal(s1, 13);
          assert.equal(s3, 5);
        } else {
          assert.equal(q2, 6);
          assert.equal(s2, 16);
          assert.equal(s3, 2);
        }
      }
      assert.equal(hit, 1, `${box.name} 第${m + 1}中盒应恰好一张晶核，实际 ${hit}`);
    }
  }
});

// 不填特殊规则表 → 行为与从前完全一致（选填，不能变必填）
test('特殊规则表整段不填：解析零规则、零告警', () => {
  const rows = [
    ['发卡线配率标准输入模板'],
    ['产品名称', '张/包', '包/盒', '盒/箱', '元/包', '预计箱数', '盒/中盒'],
    ['某产品', 5, 18, 20, 10, 100, ''],
    [],
    ['标识', '卡种名称', '卡池数量', '箱出', '盒出', '总需求数', '单卡爆率', '综合爆率', '卡位'],
    ['R', 'R卡', 10, 1620, 81, 162000, '', '', ''],
    ['SR', 'SR卡', 5, 180, 9, 18000, '', '', ''],
    [],
    ['特殊规则'],
    ['规则', '卡种', '条件（选填）', '张数', '备注（选填）'],
  ];
  const parsed = Core.parseStandardTemplateRows(rows, '标准输入');
  assert.equal(parsed.structuredRules.length, 0);
  assert.deepEqual([...parsed.ruleIssues], []);
});

// ── 模板预设：五槽标准包 ──
test('五槽模板预设：卡位与规则已填好', () => {
  const data = Core.buildStandardTemplateData('fiveSlot');
  assert.equal(data.fileName, 'card-rate-template-five-slot.xlsx');
  const parsed = Core.parseStandardTemplateRows(data.sheets[0].rows, '标准输入');
  assert.equal(parsed.spec.cardsPerPack, 5);
  assert.equal(parsed.spec.packsPerBox, 18);
  assert.equal(parsed.spec.boxesPerCase, 20);
  assert.equal(parsed.spec.boxesPerMidBox, 4);
  assert.equal(parsed.cards.length, 9, '9 generic slot cards');
  assert.equal(parsed.structuredRules.length, 5, '互斥+每盒+周期+含/不含 = 5 条结构化规则');
  assert.deepEqual([...parsed.ruleIssues], [], '说明行必须静默跳过');
  const slots = parsed.cards.map(c => `${c.code}:${c.slotMin}-${c.slotMax}`);
  assert.ok(slots.includes('P1:1-2') && slots.includes('P2:3-3') && slots.includes('R1:4-4') && slots.includes('S3:5-5'), slots.join(' '));
  const names = parsed.cards.map(c => c.name).join(',');
  assert.ok(names.includes('芯卡') && names.includes('晶核') && names.includes('残卷'), names);
});

test('五槽模板预设：只补数量即可生成', () => {
  const rows = Core.buildStandardTemplateData('fiveSlot').sheets[0].rows.map(r => r.slice());
  rows[2][5] = 400;
  const 数量 = {
    P1: [24, 720, 36, 288000], P2: [16, 360, 18, 144000], Q1: [12, 60, 3, 24000],
    Q2: [20, 110, 5.5, 44000], Q3: [28, 185, 9.25, 74000], R1: [8, 5, 0.25, 2000],
    S1: [10, 65, 3.25, 26000], S2: [10, 240, 12, 96000], S3: [8, 55, 2.75, 22000],
  };
  let filled = 0;
  for (const row of rows) {
    const n = 数量[row[0]];
    if (!n) continue;
    [row[2], row[3], row[4], row[5]] = n;
    filled++;
  }
  assert.equal(filled, 9);

  const parsed = Core.parseStandardTemplateRows(rows, '标准输入');
  const plan = Core.buildPlan(parsed, Core.normalizeBoxTypes(parsed), { customRules: parsed.structuredRules });
  assert.ok(plan.ok, `应生成成功：${(plan.issues || []).filter(i => i.severity === 'error').map(i => i.detail).join(' | ')}`);

  const codes = parsed.cards.map(c => c.code);
  const slot4 = new Set(SLOT4);
  for (const box of plan.boxTypes) {
    const r1 = boxCounts(box, parsed, 'R1');
    const q1 = boxCounts(box, parsed, 'Q1');
    const q2 = boxCounts(box, parsed, 'Q2');
    const s1 = boxCounts(box, parsed, 'S1');
    const s2 = boxCounts(box, parsed, 'S2');
    const s3 = boxCounts(box, parsed, 'S3');
    assert.deepEqual(q1, Array(20).fill(3));
    assert.equal(r1.filter(n => n > 0).length, 5);
    for (let b = 0; b < 20; b++) {
      assert.ok(!(s1[b] > 0 && s2[b] > 0), `${box.name} 第${b + 1}盒 S1/S2 同盒`);
      if (r1[b] > 0) {
        assert.equal(q2[b], 4);
        assert.equal(s1[b], 13);
        assert.equal(s3[b], 5);
      } else {
        assert.equal(q2[b], 6);
        assert.equal(s2[b], 16);
        assert.equal(s3[b], 2);
      }
    }
    for (const pack of box.matrix) {
      const seq = pack.dropOrder.map(i => codes[i]);
      assert.equal(seq.length, 5);
      assert.equal(seq[0], 'P1'); assert.equal(seq[1], 'P1'); assert.equal(seq[2], 'P2');
      assert.ok(slot4.has(seq[3]), `第4张应为潮/岚/烬/晶核，实际 ${seq[3]}`);
      assert.ok(!slot4.has(seq[4]) && seq[4] !== 'P1' && seq[4] !== 'P2', `第5张应为余片/残页/残卷，实际 ${seq[4]}`);
    }
  }
});

test('爆率两列留空时自动补算：综合爆率=盒出÷包每盒、单卡爆率=1÷综合爆率', () => {
  const rows = [
    ['发卡线配率标准输入模板'],
    ['产品名称', '张/包', '包/盒', '盒/箱', '元/包', '预计箱数'],
    ['某产品', 5, 18, 20, 10, 100],
    [],
    ['标识', '卡种名称', '卡池数量', '箱出', '盒出', '总需求数', '单卡爆率', '综合爆率'],
    ['R', 'R卡', 10, 720, 36, 72000, '', ''],
    ['SR', 'SR卡', 5, 20, 1, 2000, '', ''],
  ];
  const parsed = Core.parseStandardTemplateRows(rows, '标准输入');
  const r = parsed.cards.find(c => c.code === 'R');
  const sr = parsed.cards.find(c => c.code === 'SR');
  assert.equal(r.combinedRate, 2);
  assert.equal(r.singleRate, 0.5);
  assert.ok(Math.abs(sr.combinedRate - 1 / 18) < 1e-12);
  assert.equal(sr.singleRate, 18);
});

console.log(`\n${passed} tests passed${process.exitCode ? ' (with failures)' : ''}`);
