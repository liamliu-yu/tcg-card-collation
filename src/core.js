(function (global) {
  'use strict';

  const EPSILON = 1e-7;
  const EMPTY_CODE = /^(|\/|／|-|--|—|0|无|空|null|n\/a|na)$/i;

  // ---------- 基础工具 ----------

  function toText(value) {
    if (value === null || value === undefined) return '';
    return String(value).replace(/\s+/g, ' ').trim();
  }

  function toNumber(value) {
    if (value === null || value === undefined || value === '') return 0;
    if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
    const text = String(value).replace(/,/g, '').trim();
    if (!text) return 0;
    const match = text.match(/-?\d+(?:\.\d+)?/);
    return match ? Number(match[0]) : 0;
  }

  function isNearlyInteger(value) {
    return Math.abs(value - Math.round(value)) < 1e-6;
  }

  function asInteger(value) {
    return isNearlyInteger(value) ? Math.round(value) : null;
  }

  function gcd(a, b) {
    a = Math.abs(Math.round(a));
    b = Math.abs(Math.round(b));
    while (b) {
      const t = b;
      b = a % b;
      a = t;
    }
    return a || 1;
  }

  function cleanCode(code, name) {
    const raw = toText(code);
    if (!EMPTY_CODE.test(raw)) return raw;
    const fallback = toText(name);
    return fallback || raw;
  }

  function uniqueSheetName(base, used) {
    const cleaned = toText(base).replace(/[\\/?*\[\]:]/g, '').slice(0, 28) || 'Sheet';
    let name = cleaned;
    let i = 2;
    while (used.has(name)) {
      const suffix = `_${i++}`;
      name = cleaned.slice(0, 31 - suffix.length) + suffix;
    }
    used.add(name);
    return name;
  }

  function issue(severity, title, detail) {
    return { severity, title, detail };
  }

  // 卡位序号解析：「1」「11-12」「12~13」→ {min, max}
  function parseSlotText(value) {
    const text = toText(value);
    const match = text.match(/^(\d{1,2})(?:\s*[-~～—]\s*(\d{1,2}))?$/);
    if (!match) return null;
    const min = Number(match[1]);
    const max = match[2] ? Number(match[2]) : min;
    if (min < 1 || max < min || max > 40) return null;
    return { min, max };
  }

  function unionSlots(a, b) {
    if (!a) return b;
    if (!b) return a;
    return { min: Math.min(a.min, b.min), max: Math.max(a.max, b.max) };
  }

  // ---------- 解析（保持对两种输入格式的兼容） ----------

  function findNumberByUnit(rows, unitText) {
    for (const row of rows) {
      for (let c = 0; c < row.length; c++) {
        if (toText(row[c]).includes(unitText)) {
          for (let left = c - 1; left >= 0; left--) {
            const n = toNumber(row[left]);
            if (n) return n;
          }
          for (let right = c + 1; right < row.length; right++) {
            const n = toNumber(row[right]);
            if (n) return n;
          }
        }
      }
    }
    return 0;
  }

  function rowContains(row, label) {
    return row.some(cell => toText(cell) === label || toText(cell).includes(label));
  }

  function findHeader(rows) {
    for (let r = 0; r < rows.length; r++) {
      const row = rows[r] || [];
      if (rowContains(row, '标识') && rowContains(row, '卡种') && rowContains(row, '箱出') && rowContains(row, '盒出')) {
        const headers = {};
        for (let c = 0; c < row.length; c++) {
          const text = toText(row[c]);
          if (text.includes('标识')) headers.code = c;
          if (text === '卡种' || text.includes('卡种')) headers.name = c;
          if (text.includes('卡池')) headers.pool = c;
          if (text.includes('箱出')) headers.perCase = c;
          if (text.includes('盒出')) headers.perInnerBox = c;
          if (text.includes('总需求') || text.includes('单卡数量')) headers.totalDemand = c;
          if (text.includes('单卡爆率')) headers.singleRate = c;
          if (text.includes('综合爆率')) headers.combinedRate = c;
        }
        return { rowIndex: r, headers };
      }
    }
    return null;
  }

  // 「特殊规则」结构化表：规则 | 卡种 | 条件（选填） | 张数 | 备注（选填）
  // 整段选填，不填就是没有特殊规则。规则名对到引擎已有的约束类型上，上传即生效，不用再去界面手动加。
  const SPECIAL_RULE_KINDS = [
    { name: '不能同盒共存', test: /不能同盒|不能同时在一盒|同盒互斥/ },
    { name: '不能同包共存', test: /不能同包|不能同时在一包|同包互斥/ },
    { name: '每中盒张数', test: /每中盒/ },
    { name: '每盒最多', test: /每盒最多/ },
    { name: '每包最多', test: /每包最多/ },
    { name: '每盒张数', test: /每盒张数|每盒恰好/ },
  ];

  function splitRuleCodes(value) {
    return toText(value).split(/[\/／、,，\s]+/).map(s => s.trim()).filter(Boolean);
  }

  // 「含 A / B」→ {mode:'include'}；「不含 A / B」→ {mode:'exclude'}；留空 → {mode:'all'}
  function parseRuleCondition(value) {
    const raw = toText(value).trim();
    if (!raw) return { mode: 'all', codes: [], raw: '' };
    const negative = /^(不含|不出|没有|无)/.test(raw);          // 「不含」里也有「含」，先判否定
    const positive = !negative && /^(含|出|有)/.test(raw);
    if (!negative && !positive) return { mode: 'all', codes: [], raw, invalid: true };
    const codes = splitRuleCodes(raw.replace(/^(不含|不出|没有|无|含|出|有)/, ''));
    if (!codes.length) return { mode: 'all', codes: [], raw, invalid: true };
    return { mode: negative ? 'exclude' : 'include', codes, raw };
  }

  // 结构化规则表 → 引擎的 customRules。返回 { rules, issues }
  function parseStructuredRuleRows(rows, headerRow, spec) {
    const idx = {};
    (rows[headerRow] || []).forEach((cell, i) => {
      const label = toText(cell);
      if (label.includes('规则')) idx.kind = i;
      else if (label.includes('卡种')) idx.codes = i;
      else if (label.includes('条件')) idx.condition = i;
      else if (label.includes('张数') || label.includes('数量')) idx.count = i;
      else if (label.includes('备注')) idx.note = i;
    });
    const out = [];
    const issues = [];
    const conditionalByKey = new Map();
    const push = (rule) => { rule.source = '模板'; out.push(rule); };
    for (let r = headerRow + 1; r < rows.length; r++) {
      const row = rows[r] || [];
      const kindText = toText(row[idx.kind]);
      if (!kindText) continue;
      if (kindText.includes('示例')) continue;                  // 模板自带示例行，忘删也不当真
      // 只有首格有字 → 是填写说明/自由文本，不是规则行，静默跳过（真规则一定填了卡种）
      const filledElsewhere = [idx.codes, idx.condition, idx.count]
        .some(i => i !== undefined && toText(row[i]) !== '');
      if (!filledElsewhere) continue;
      const label = `特殊规则第${r + 1}行`;
      const kind = SPECIAL_RULE_KINDS.find(k => k.test.test(kindText));
      if (!kind) { issues.push(`${label}：规则「${kindText}」不认识，已跳过`); continue; }
      const codes = splitRuleCodes(row[idx.codes]);
      if (!codes.length) { issues.push(`${label}：没填卡种，已跳过`); continue; }
      const condition = parseRuleCondition(row[idx.condition]);
      if (condition.invalid) { issues.push(`${label}：条件「${condition.raw}」看不懂，只支持「含 A / B」「不含 A / B」或留空，已跳过`); continue; }
      const count = Math.round(toNumber(row[idx.count]));
      const hasCount = toText(row[idx.count]) !== '';

      if (kind.name === '不能同盒共存' || kind.name === '不能同包共存') {
        const type = kind.name === '不能同盒共存' ? 'boxMutual' : 'packMutual';
        for (let i = 0; i < codes.length; i++) {
          for (let j = i + 1; j < codes.length; j++) push({ type, a: codes[i], b: codes[j] });
        }
        continue;
      }
      if (!hasCount) { issues.push(`${label}：规则「${kind.name}」必须填张数，已跳过`); continue; }
      if (kind.name === '每包最多') { for (const code of codes) push({ type: 'packCap', code, cap: count }); continue; }
      if (kind.name === '每盒最多') { for (const code of codes) push({ type: 'boxCap', code, cap: count }); continue; }
      if (kind.name === '每中盒张数') {
        const every = Math.round(toNumber(spec && spec.boxesPerMidBox));
        if (!every) { issues.push(`${label}：用了「每中盒张数」但规格行没填「盒/中盒」，已跳过`); continue; }
        push({ type: 'boxPeriodic', every, count, codes });
        continue;
      }
      // 每盒张数：无条件 → boxExact；带条件 → boxConditional（含/不含）
      if (condition.mode === 'all') {
        for (const code of codes) push({ type: 'boxExact', code, count });
        continue;
      }
      const key = `${condition.mode}|${condition.codes.join('/')}`;
      if (!conditionalByKey.has(key)) {
        const rule = { type: 'boxConditional', when: condition.codes, set: {}, negate: condition.mode === 'exclude' };
        conditionalByKey.set(key, rule);
        push(rule);
      }
      const rule = conditionalByKey.get(key);
      for (const code of codes) rule.set[code] = count;
    }
    return { rules: out, issues };
  }

  // 特殊规则：解析为软约束（配卡时尽力执行，执行情况单独报告，不阻断生成）
  function extractSpecialRules(rows, spec) {
    const rules = [];
    let structuredRules = [];
    let ruleIssues = [];
    let start = -1;
    for (let r = 0; r < rows.length; r++) {
      if ((rows[r] || []).some(cell => toText(cell).includes('特殊规则'))) {
        start = r + 1;
        break;
      }
    }
    if (start >= 0) {
      // 结构化写法：「特殊规则」下面紧跟一行表头（规则/卡种…）。认出表头就走结构化，认不出按老的自由文本处理。
      let headerRow = -1;
      for (let r = start; r < Math.min(start + 3, rows.length); r++) {
        const row = rows[r] || [];
        if (row.some(c => toText(c) === '规则') && row.some(c => toText(c).includes('卡种'))) { headerRow = r; break; }
      }
      if (headerRow >= 0) {
        const parsedStructured = parseStructuredRuleRows(rows, headerRow, spec);
        structuredRules = parsedStructured.rules;
        ruleIssues = parsedStructured.issues;
      } else {
        for (let r = start; r < rows.length; r++) {
          const text = (rows[r] || []).map(toText).filter(Boolean).join(' ');
          if (text) rules.push(text);
        }
      }
    }

    const mutualExclusions = [];
    const packCaps = [];
    const parsedRules = rules.map(rule => {
      const types = [];
      const mutualMatches = [...rule.matchAll(/([A-Za-z0-9_\-\*＊一-龥]+?)\s*(?:和|与|及|,|，)\s*([A-Za-z0-9_\-\*＊一-龥]+?)\s*不能同时.*?(?:一盒|同盒|盒)/g)];
      for (const match of mutualMatches) {
        mutualExclusions.push([match[1], match[2]]);
        types.push({ type: 'boxMutual', a: match[1], b: match[2] });
      }
      // “每包不能（同时）出现2张DR” → DR 每包最多 1 张
      const capMatches1 = [...rule.matchAll(/每包不能(?:同时)?出现\s*(\d+)\s*张\s*([A-Za-z0-9_\-\*＊一-龥]+)/g)];
      for (const match of capMatches1) {
        const cap = Math.max(Number(match[1]) - 1, 0);
        packCaps.push({ name: match[2], cap });
        types.push({ type: 'packCap', name: match[2], cap });
      }
      // “DR每包最多1张”
      const capMatches2 = [...rule.matchAll(/([A-Za-z0-9_\-\*＊一-龥]+?)\s*每包最多\s*(\d+)\s*张/g)];
      for (const match of capMatches2) {
        const cap = Math.max(Number(match[2]), 0);
        packCaps.push({ name: match[1], cap });
        types.push({ type: 'packCap', name: match[1], cap });
      }
      return { text: rule, types };
    });

    return { rules, mutualExclusions, packCaps, parsedRules, structuredRules, ruleIssues };
  }

  function finishSpec(spec) {
    spec.packsPerCase = spec.packsPerBox * spec.boxesPerCase;
    spec.cardsPerInnerBox = spec.cardsPerPack * spec.packsPerBox;
    spec.cardsPerCase = spec.cardsPerPack * spec.packsPerBox * spec.boxesPerCase;
    return spec;
  }

  // 修改产品规格（预计箱数 / 包/盒 / 盒/箱）；卡位序号格式按单包出率重算箱出
  function applySpec(parsed, updates = {}) {
    const spec = parsed.spec;
    if (updates.totalCases !== undefined) spec.totalCases = Math.max(Math.round(toNumber(updates.totalCases)), 0);
    if (updates.packsPerBox !== undefined) spec.packsPerBox = Math.max(Math.round(toNumber(updates.packsPerBox)), 0);
    if (updates.boxesPerCase !== undefined) spec.boxesPerCase = Math.max(Math.round(toNumber(updates.boxesPerCase)), 0);
    finishSpec(spec);
    if (parsed.lolFormat) {
      for (const card of parsed.cards) {
        card.perCase = card.combinedRate * spec.packsPerCase;
        card.perInnerBox = spec.boxesPerCase ? card.perCase / spec.boxesPerCase : 0;
      }
    }
    return parsed;
  }

  function readCardRows(normalizedRows, startRow, headers, spec) {
    const cards = [];
    const seenCodes = new Map();
    for (let r = startRow; r < normalizedRows.length; r++) {
      const row = normalizedRows[r] || [];
      if (row.some(cell => toText(cell).includes('特殊规则'))) break;
      const name = toText(row[headers.name]);
      const rawCode = toText(row[headers.code]);
      if (!name && !rawCode) continue;
      if (name.includes('总计') || rawCode.includes('总计')) break;
      const code = cleanCode(rawCode, name);
      if (!code) continue;
      const count = (seenCodes.get(code) || 0) + 1;
      seenCodes.set(code, count);
      const displayCode = count > 1 ? `${code}_${count}` : code;
      const perCase = toNumber(row[headers.perCase]);
      const perInnerBox = headers.perInnerBox !== undefined && toNumber(row[headers.perInnerBox])
        ? toNumber(row[headers.perInnerBox])
        : (spec.boxesPerCase ? perCase / spec.boxesPerCase : 0);
      const slot = headers.slot !== undefined ? parseSlotText(row[headers.slot]) : null;
      const combinedRate = (headers.combinedRate !== undefined && toNumber(row[headers.combinedRate]))
        ? toNumber(row[headers.combinedRate])
        : (spec.packsPerBox ? perInnerBox / spec.packsPerBox : 0);
      const singleRate = (headers.singleRate !== undefined && toNumber(row[headers.singleRate]))
        ? toNumber(row[headers.singleRate])
        : (combinedRate ? 1 / combinedRate : 0);
      cards.push({
        slotMin: slot ? slot.min : 0,
        slotMax: slot ? slot.max : 0,
        code: displayCode,
        sourceCode: rawCode,
        name,
        poolCount: toNumber(row[headers.pool]),
        perCase,
        perInnerBox,
        totalDemand: headers.totalDemand !== undefined ? toNumber(row[headers.totalDemand]) : 0,
        // 爆率两列留空就地推导（同 perInnerBox 的处理）：综合爆率 = 盒出 ÷ 包/盒；单卡爆率 = 1 ÷ 综合爆率。
        // 不补的话卡组配比的目标份额会算成 0%，跳一堆"偏差超过1%"的假提醒。
        singleRate: singleRate,
        combinedRate: combinedRate,
        sourceRow: r + 1,
      });
    }
    return cards;
  }

  function parseRows(rows, sheetName = '') {
    const normalizedRows = (rows || []).map(row => Array.isArray(row) ? row : []);
    const header = findHeader(normalizedRows);
    if (!header) {
      throw new Error('未找到包含「标识 / 卡种 / 箱出 / 盒出」的出率表头。请使用标准输入模板，或检查表头文字。');
    }

    const spec = finishSpec({
      productName: toText((normalizedRows[0] || [])[0]) || sheetName || '未命名产品',
      cardsPerPack: findNumberByUnit(normalizedRows, '张/包'),
      packsPerBox: findNumberByUnit(normalizedRows, '包/盒'),
      boxesPerCase: findNumberByUnit(normalizedRows, '盒/箱'),
      pricePerPack: findNumberByUnit(normalizedRows, '元/包'),
      totalCases: findNumberByUnit(normalizedRows, '预计箱数'),
    });

    const cards = readCardRows(normalizedRows, header.rowIndex + 1, header.headers, spec);
    const rules = extractSpecialRules(normalizedRows, spec);
    return { spec, cards, specialRules: rules.rules, mutualExclusions: rules.mutualExclusions, packCaps: rules.packCaps, parsedRules: rules.parsedRules, structuredRules: rules.structuredRules, ruleIssues: rules.ruleIssues, sheetName };
  }

  function parseStandardTemplateRows(rows, sheetName = '') {
    const normalizedRows = (rows || []).map(row => Array.isArray(row) ? row : []);
    const title = toText((normalizedRows[0] || [])[0]) || '标准出率输入模板';
    const specHeaderIndex = normalizedRows.findIndex(row => rowContains(row || [], '产品名称') && rowContains(row || [], '张/包'));
    const cardHeaderIndex = normalizedRows.findIndex(row => rowContains(row || [], '标识') && rowContains(row || [], '箱出'));
    if (specHeaderIndex < 0 || cardHeaderIndex < 0) return null;

    const specHeader = normalizedRows[specHeaderIndex] || [];
    const specValues = normalizedRows[specHeaderIndex + 1] || [];
    const specIndex = {};
    specHeader.forEach((cell, index) => {
      const label = toText(cell);
      if (label.includes('产品名称')) specIndex.productName = index;
      if (label.includes('张/包')) specIndex.cardsPerPack = index;
      if (label.includes('包/盒')) specIndex.packsPerBox = index;
      if (label.includes('盒/箱')) specIndex.boxesPerCase = index;
      if (label.includes('盒/中盒')) specIndex.boxesPerMidBox = index;
      if (label.includes('元/包')) specIndex.pricePerPack = index;
      if (label.includes('预计箱数')) specIndex.totalCases = index;
    });
    const spec = finishSpec({
      productName: toText(specValues[specIndex.productName]) || title || sheetName || '未命名产品',
      cardsPerPack: toNumber(specValues[specIndex.cardsPerPack]),
      packsPerBox: toNumber(specValues[specIndex.packsPerBox]),
      boxesPerCase: toNumber(specValues[specIndex.boxesPerCase]),
      boxesPerMidBox: toNumber(specValues[specIndex.boxesPerMidBox]),   // 选填，只有「每中盒张数」规则要用
      pricePerPack: toNumber(specValues[specIndex.pricePerPack]),
      totalCases: toNumber(specValues[specIndex.totalCases]),
    });

    const cardHeader = normalizedRows[cardHeaderIndex] || [];
    const headers = {};
    cardHeader.forEach((cell, index) => {
      const label = toText(cell);
      if (label.includes('标识')) headers.code = index;
      if (label.includes('卡种名称') || label === '卡种') headers.name = index;
      if (label.includes('卡池')) headers.pool = index;
      if (label.includes('箱出')) headers.perCase = index;
      if (label.includes('盒出')) headers.perInnerBox = index;
      if (label.includes('总需求')) headers.totalDemand = index;
      if (label.includes('单卡爆率')) headers.singleRate = index;
      if (label.includes('综合爆率')) headers.combinedRate = index;
      if (label.includes('卡位')) headers.slot = index;
    });

    const cards = readCardRows(normalizedRows, cardHeaderIndex + 1, headers, spec);
    const rules = extractSpecialRules(normalizedRows, spec);
    return { spec, cards, specialRules: rules.rules, mutualExclusions: rules.mutualExclusions, packCaps: rules.packCaps, parsedRules: rules.parsedRules, structuredRules: rules.structuredRules, ruleIssues: rules.ruleIssues, sheetName };
  }

  // ---------- 卡位序号出率表解析 ----------
  //
  // 结构：卡位序号 | 稀有度 | 卡图数量 | 出多少张 | 多少包 | 单包出率 …
  // 特点：一个稀有度可能分多行（续行无名称，出率累加）、A/B 池共享一行出率、
  // 同名稀有度出现在多个卡位（出率合并）。张/包 = 所有单包出率之和。

  function parseLolRows(rows, sheetName = '') {
    const normalizedRows = (rows || []).map(row => Array.isArray(row) ? row : []);
    const headerIndex = normalizedRows.findIndex(row =>
      rowContains(row, '卡位序号') && rowContains(row, '稀有度') && rowContains(row, '单包出率'));
    if (headerIndex < 0) return null;
    const header = normalizedRows[headerIndex];
    const cols = {};
    header.forEach((cell, index) => {
      const label = toText(cell);
      if (label.includes('稀有度') && cols.rarity === undefined) cols.rarity = index;
      if (label.includes('卡图数量') && cols.pool === undefined) cols.pool = index;
      if (label.includes('出多少张') && cols.count === undefined) cols.count = index;
      if (label === '多少包' || (label.includes('多少包') && cols.packs === undefined)) cols.packs = index;
      if (label.includes('单包出率') && cols.rate === undefined) cols.rate = index;
    });
    if (cols.rarity === undefined || cols.rate === undefined) return null;

    const entries = [];
    let lastEntry = null;
    let blankStreak = 0;
    let currentSlot = null; // 最近出现的卡位序号（合并单元格只在首行有值）
    for (let r = headerIndex + 1; r < normalizedRows.length; r++) {
      const row = normalizedRows[r] || [];
      const rowText = row.map(toText).join(' ');
      if (/包\/盒/.test(rowText) || /盒型\d/.test(rowText) || /箱型\d/.test(rowText)) break;
      // 卡位序号：稀有度列之前的列里找「1」「11-12」样式（可能因缩进出现在不同列）
      let rowSlot = null;
      for (let c = 0; c < cols.rarity; c++) {
        const slot = parseSlotText(row[c]);
        if (slot) { rowSlot = slot; break; }
      }
      if (rowSlot) currentSlot = rowSlot;
      // 名称：稀有度列优先，其后到卡图数量列之间的补充名称列次之。
      // 同格多行（如 UC 与 Battlefield场地卡 同一单元格）→ 首行为主卡，其余为 B 池变体
      const rawNameCell = row[cols.rarity];
      const nameLines = String(rawNameCell === null || rawNameCell === undefined ? '' : rawNameCell)
        .split('\n').map(part => toText(part)).filter(Boolean);
      let name = nameLines[0] || '';
      let subName = '';
      for (let c = cols.rarity + 1; c < (cols.pool !== undefined ? cols.pool : cols.rate); c++) {
        if (toText(row[c])) { subName = toText(row[c]); break; }
      }
      if (subName) name = subName; // 更具体的名称（如 广告卡 变体）
      const rawPoolCell = cols.pool !== undefined ? row[cols.pool] : '';
      const poolLines = String(rawPoolCell === null || rawPoolCell === undefined ? '' : rawPoolCell)
        .split('\n').map(part => toNumber(part)).filter(value => value > 0);
      const rateCell = row[cols.rate];
      const rate = toNumber(rateCell);
      const hasPacks = cols.packs !== undefined && toNumber(row[cols.packs]) > 0;
      const hasCount = cols.count !== undefined && toNumber(row[cols.count]) > 0;

      if (!name && !rate) {
        // 纯卡位行（合并单元格下的 2..7 行）：卡位归属上一条
        if (rowSlot && lastEntry) {
          lastEntry.slots = unionSlots(lastEntry.slots, rowSlot);
          blankStreak = 0;
          continue;
        }
        if (++blankStreak > 6) break;
        continue;
      }
      blankStreak = 0;

      if (name && rate > 0) {
        const entry = {
          name,
          rate,
          poolCount: poolLines[0] || 0,
          slots: rowSlot || currentSlot,
          variants: [],
        };
        for (let i = 1; i < nameLines.length && !subName; i++) {
          entry.variants.push({ name: nameLines[i], poolCount: poolLines[i] || 0 });
        }
        entries.push(entry);
        lastEntry = entry;
      } else if (name && !rate) {
        // A/B 池的变体行：无出率、共享上一稀有度的出率（如 场地卡 / 场地卡闪卡）
        if (lastEntry) {
          lastEntry.variants.push({ name, poolCount: poolLines[0] || 0 });
          if (rowSlot) lastEntry.slots = unionSlots(lastEntry.slots, rowSlot);
        }
      } else if (!name && rate > 0) {
        // 无名称：有“多少包/出多少张”视为上一稀有度的续行，否则是合计行 → 结束
        if ((hasPacks || hasCount) && lastEntry && rate < 8) {
          lastEntry.rate += rate;
          if (rowSlot) lastEntry.slots = unionSlots(lastEntry.slots, rowSlot);
        } else {
          break;
        }
      }
    }
    if (!entries.length) return null;

    // 同名合并（同一稀有度出现在多个卡位）
    const merged = new Map();
    for (const entry of entries) {
      if (merged.has(entry.name)) {
        const item = merged.get(entry.name);
        item.rate += entry.rate;
        item.poolCount = Math.max(item.poolCount, entry.poolCount);
        item.slots = unionSlots(item.slots, entry.slots);
        item.variants = item.variants.concat(entry.variants);
      } else {
        merged.set(entry.name, { ...entry, variants: entry.variants.slice() });
      }
    }
    const finalEntries = Array.from(merged.values());

    const rateSum = finalEntries.reduce((sum, item) => sum + item.rate, 0);
    const cardsPerPack = Math.round(rateSum);

    // 规格：包/盒、盒/箱、箱数
    const allText = normalizedRows.map(row => row.map(toText).join(' ')).join('\n');
    const ppbMatch = allText.match(/每?\s*(\d+)\s*包\/盒/);
    const bpcMatch = allText.match(/(\d+)\s*盒\/箱/);
    let totalCases = 0;
    const casePatterns = [
      /实际生产总数[\s\S]{0,30}?(\d{2,7})\s*箱/,
      /(\d{2,7})\s*箱[，,]\s*箱型/,
      /售前现开-?(\d{2,7})\s*箱/,
      /(\d{2,7})\s*箱数/,
    ];
    for (const pattern of casePatterns) {
      const match = allText.match(pattern);
      if (match) { totalCases = Number(match[1]); break; }
    }

    const title = toText((normalizedRows.find(row => row.some(cell => toText(cell).includes('出率表'))) || [])[
      (normalizedRows.find(row => row.some(cell => toText(cell).includes('出率表'))) || []).findIndex(cell => toText(cell).includes('出率表'))
    ]) || sheetName;

    const spec = finishSpec({
      productName: title || sheetName || '未命名产品',
      cardsPerPack,
      packsPerBox: ppbMatch ? Number(ppbMatch[1]) : 0,
      boxesPerCase: bpcMatch ? Number(bpcMatch[1]) : 0,
      pricePerPack: 0,
      totalCases,
    });

    const seenCodes = new Map();
    const cards = [];
    const abPairs = [];
    const makeCard = (name, rate, poolCount, slots, index) => {
      let code = name.replace(/^(瘦盒|肥盒)-/, '').replace(/\s+/g, '');
      const count = (seenCodes.get(code) || 0) + 1;
      seenCodes.set(code, count);
      if (count > 1) code = `${code}_${count}`;
      const perCase = rate * spec.packsPerCase;
      const card = {
        code,
        sourceCode: name,
        name,
        poolCount,
        perCase,
        perInnerBox: spec.boxesPerCase ? perCase / spec.boxesPerCase : 0,
        totalDemand: 0,
        singleRate: rate ? 1 / rate : 0,
        combinedRate: rate,
        sourceRow: index + 1,
        slotMin: slots ? slots.min : 0,
        slotMax: slots ? slots.max : 0,
      };
      cards.push(card);
      return card;
    };
    finalEntries.forEach((entry, index) => {
      const variants = entry.variants.filter(variant => variant.name && variant.poolCount > 0);
      const poolA = entry.poolCount || 0;
      const poolSum = poolA + variants.reduce((sum, variant) => sum + variant.poolCount, 0);
      if (!variants.length || !poolA) {
        // 无 B 池变体（或缺主卡池数）→ 单卡，池数合并
        makeCard(entry.name, entry.rate, poolSum || poolA, entry.slots, index);
        return;
      }
      // A/B 池拆分：两种卡图池、两个机头，出率按卡图数量占比拆，合计仍=表内出率
      const variantRates = variants.map(variant => entry.rate * variant.poolCount / poolSum);
      const cardA = makeCard(entry.name, entry.rate - variantRates.reduce((a, b) => a + b, 0), poolA, entry.slots, index);
      variants.forEach((variant, vi) => {
        const cardB = makeCard(variant.name, variantRates[vi], variant.poolCount, entry.slots, index);
        abPairs.push({ label: `${entry.name} : ${variant.name}`, a: cardA.code, b: cardB.code, poolA, poolB: variant.poolCount });
      });
    });

    return {
      spec,
      cards,
      specialRules: [],
      mutualExclusions: [],
      packCaps: [],
      parsedRules: [],
      sheetName,
      lolFormat: true,
      rateSum,
      abPairs,
    };
  }

  function parseWorkbook(workbook, XLSX) {
    if (!workbook || !workbook.SheetNames || !workbook.SheetNames.length) {
      throw new Error('Excel 文件没有可读取的工作表。');
    }
    // 优先找标准模板/旧版出率表；找不到再尝试卡位序号格式
    const candidates = workbook.SheetNames.slice();
    candidates.sort((a, b) => (b.includes('出率') ? 1 : 0) - (a.includes('出率') ? 1 : 0));
    let firstError = null;
    for (const sheetName of candidates) {
      const rows = XLSX.utils.sheet_to_json(workbook.Sheets[sheetName], { header: 1, defval: '', raw: true });
      const std = parseStandardTemplateRows(rows, sheetName);
      if (std) return std;
      const lol = parseLolRows(rows, sheetName);
      if (lol) return lol;
      try {
        return parseRows(rows, sheetName);
      } catch (error) {
        if (!firstError) firstError = error;
      }
    }
    throw firstError || new Error('未识别的出率表格式。');
  }

  // ---------- 卡组（卡位约束）----------
  //
  // 卡位区间重叠的卡种合并为一个卡组；卡组每包固定出「区间宽度」张。
  // 激活条件：所有卡种都有卡位、卡组区间连续铺满 1..张/包、每组出率合计=组宽度。
  // 激活后：箱型分配按组闭合、每包按组配额放置 → 每张卡的实际卡位被锁进区间。

  function deriveCardGroups(parsed) {
    const cap = Math.round(toNumber(parsed.spec.cardsPerPack));
    const cards = parsed.cards || [];
    const notes = [];
    const slotted = cards.filter(card => card.slotMin >= 1 && card.slotMax >= card.slotMin);
    if (!slotted.length || !cap) return { groups: [], active: false, notes };

    const packsPerCase = parsed.spec.packsPerCase || 1;
    const items = slotted
      .map(card => ({
        code: card.code,
        min: card.slotMin,
        max: card.slotMax,
        rate: card.combinedRate || (packsPerCase ? card.perCase / packsPerCase : 0),
      }))
      .sort((a, b) => a.min - b.min || a.max - b.max);
    const groups = [];
    for (const item of items) {
      const last = groups[groups.length - 1];
      if (last && item.min <= last.slotMax) {
        last.slotMax = Math.max(last.slotMax, item.max);
        last.codes.push(item.code);
        last.rateSum += item.rate;
      } else {
        groups.push({ slotMin: item.min, slotMax: item.max, codes: [item.code], rateSum: item.rate });
      }
    }
    for (const group of groups) {
      group.quota = group.slotMax - group.slotMin + 1;
      group.name = group.slotMin === group.slotMax ? `卡位${group.slotMin}` : `卡位${group.slotMin}-${group.slotMax}`;
    }

    let active = true;
    if (slotted.length !== cards.length) {
      active = false;
      notes.push(`有 ${cards.length - slotted.length} 个卡种没有卡位信息，卡位约束未启用。`);
    }
    if (active && groups.length < 2) {
      active = false;
      notes.push('所有卡种的卡位区间互相重叠（只构成一个卡组），卡位不构成额外约束。');
    }
    if (active) {
      const quotaSum = groups.reduce((sum, group) => sum + group.quota, 0);
      let contiguous = groups[0].slotMin === 1 && groups[groups.length - 1].slotMax === cap;
      for (let i = 1; i < groups.length && contiguous; i++) {
        if (groups[i].slotMin !== groups[i - 1].slotMax + 1) contiguous = false;
      }
      if (quotaSum !== cap || !contiguous) {
        active = false;
        notes.push(`卡位区间未能连续铺满 1-${cap}（各组配额合计 ${quotaSum} 张），卡位约束未启用。`);
      }
    }
    if (active) {
      for (const group of groups) {
        if (Math.abs(group.rateSum - group.quota) > 0.02) {
          active = false;
          notes.push(`卡组「${group.name}」单包出率合计 ${group.rateSum.toFixed(4)}，应恰好为 ${group.quota}（该组每包固定 ${group.quota} 张）。请检查出率表，卡位约束未启用。`);
        }
      }
    }
    return { groups, active, notes };
  }

  // 机头顺序与卡组对齐检查：同组机头必须连续、组间按卡位先后排列
  function headGroupAlignment(heads, cardGroups) {
    if (!cardGroups || !cardGroups.length) return { aligned: false, problems: [] };
    const groupOf = new Map();
    cardGroups.forEach((group, gi) => group.codes.forEach(code => groupOf.set(code, gi)));
    const problems = [];
    const visited = new Set();
    let prev = -1;
    for (const entry of heads) {
      if (!groupOf.has(entry.code)) {
        problems.push(`${entry.code} 不属于任何卡组`);
        continue;
      }
      const gi = groupOf.get(entry.code);
      if (gi === prev) continue;
      if (visited.has(gi)) problems.push(`卡组「${cardGroups[gi].name}」的机头不连续`);
      else if (gi < prev) problems.push(`卡组「${cardGroups[gi].name}」的机头排在了后面卡位的机头之后`);
      visited.add(gi);
      prev = gi;
    }
    return { aligned: problems.length === 0, problems: Array.from(new Set(problems)) };
  }

  // ---------- 互斥规则映射 ----------

  function mapMutualPairs(parsed) {
    const byCode = new Map();
    const byName = new Map();
    for (const card of parsed.cards) {
      byCode.set(card.code, card.code);
      if (card.sourceCode) byCode.set(card.sourceCode, card.code);
      byName.set(card.name, card.code);
    }
    const pairs = [];
    for (const [a, b] of parsed.mutualExclusions || []) {
      const ca = byCode.get(a) || byName.get(a);
      const cb = byCode.get(b) || byName.get(b);
      if (ca && cb && ca !== cb) pairs.push([ca, cb]);
    }
    return pairs;
  }

  // 每包上限规则映射：{code: 每包最多张数}
  function mapPackCaps(parsed) {
    const byCode = new Map();
    const byName = new Map();
    for (const card of parsed.cards) {
      byCode.set(card.code, card.code);
      if (card.sourceCode) byCode.set(card.sourceCode, card.code);
      byName.set(card.name, card.code);
    }
    const caps = {};
    for (const rule of parsed.packCaps || []) {
      const code = byCode.get(rule.name) || byName.get(rule.name);
      if (!code) continue;
      caps[code] = caps[code] === undefined ? rule.cap : Math.min(caps[code], rule.cap);
    }
    return caps;
  }

  // ---------- 箱型规范化 ----------

  function normalizeBoxTypes(parsed, rawBoxTypes) {
    const totalCases = Math.round(toNumber(parsed.spec.totalCases));
    const filtered = (rawBoxTypes || [])
      .map((box, index) => ({
        name: toText(box.name) || `箱型${index + 1}`,
        caseCount: Math.round(toNumber(box.caseCount)),
        includes: Array.isArray(box.includes) ? box.includes.map(toText).filter(Boolean) : [],
      }))
      .filter(box => box.caseCount > 0 || box.includes.length);
    if (!filtered.length) {
      // 未配置分组：单一隐式分组覆盖全部箱数，由自动拆分决定箱型
      return [{ name: '箱型', caseCount: totalCases, includes: [], autoDefault: true }];
    }
    return filtered;
  }

  // ---------- 机头设定 ----------
  //
  // 每个卡种默认一个机头，机头可一包掉多张；也可把一个卡种拆到多个机头
  // （如 R 每包2张拆两个机头：1号头发第一张、末号头发最后一张）。
  // 掉卡顺序 = 机头号递增，因此机头顺序直接决定卡在包内的位置。

  // rawOrder: 机头条目数组（{code, seq} 或 code 字符串），splitMap: {code: 机头数}
  function normalizeHeadOrder(parsed, rawOrder, splitMap = {}) {
    const codes = parsed.cards.map(card => card.code);
    const known = new Set(codes);
    const want = {};
    for (const code of codes) {
      const n = Math.round(toNumber(splitMap[code])) || 1;
      want[code] = Math.max(1, Math.min(n, 6));
    }
    const seen = {};
    const entries = [];
    for (const raw of (rawOrder || [])) {
      const code = toText(typeof raw === 'object' && raw ? raw.code : raw);
      if (!known.has(code)) continue;
      if ((seen[code] || 0) >= want[code]) continue;
      entries.push({ code, seq: seen[code] || 0 });
      seen[code] = (seen[code] || 0) + 1;
    }
    for (const code of codes) {
      while ((seen[code] || 0) < want[code]) {
        entries.push({ code, seq: seen[code] || 0 });
        seen[code] = (seen[code] || 0) + 1;
      }
    }
    // 记录各卡种机头总数
    const totals = {};
    for (const entry of entries) totals[entry.code] = (totals[entry.code] || 0) + 1;
    for (const entry of entries) entry.of = totals[entry.code];
    return entries;
  }

  // 一包中某卡种共 c 张时，第 seq 个机头掉几张（均分，靠前的机头多摊）
  function headShare(count, seq, of) {
    if (of <= 1) return count;
    const base = Math.floor(count / of);
    return base + (seq < count % of ? 1 : 0);
  }

  // 每个机头的每包张数范围与卡位范围
  // 有卡组且机头顺序与组对齐时：卡位用组边界精确计算 ——
  // 组内某机头的卡位 ∈ [组起点 + 前面机头的最少张数, 组终点 - 后面机头的最少张数]
  function computeHeadStats(parsed, boxTypes, heads, cardGroups = null) {
    const spec = parsed.spec;
    const packCount = Math.round(spec.packsPerBox) * Math.round(spec.boxesPerCase);
    if (!packCount) return [];
    const cardRange = {};
    for (const card of parsed.cards) {
      let min = Infinity;
      let max = 0;
      for (const box of boxTypes) {
        if (!box.caseCount) continue;
        const count = (box.cardCounts && box.cardCounts[card.code]) || 0;
        const b = Math.floor(count / packCount);
        const extra = count - b * packCount;
        min = Math.min(min, b);
        max = Math.max(max, b + (extra > 0 ? Math.ceil(extra / packCount) : 0));
      }
      if (!Number.isFinite(min)) min = 0;
      cardRange[card.code] = { min, max };
    }
    const stats = heads.map((entry, index) => {
      const range = cardRange[entry.code] || { min: 0, max: 0 };
      return {
        head: index + 1,
        code: entry.code,
        seq: entry.seq,
        of: entry.of,
        label: entry.of > 1 ? `${entry.code}·${entry.seq + 1}` : entry.code,
        min: headShare(range.min, entry.seq, entry.of),
        max: headShare(range.max, entry.seq, entry.of),
      };
    });
    const alignment = cardGroups && cardGroups.length ? headGroupAlignment(heads, cardGroups) : { aligned: false };
    if (alignment.aligned) {
      const groupOf = new Map();
      cardGroups.forEach((group, gi) => group.codes.forEach(code => groupOf.set(code, gi)));
      cardGroups.forEach((group, gi) => {
        const memberStats = stats.filter(stat => groupOf.get(stat.code) === gi);
        memberStats.forEach((stat, mi) => {
          const beforeMin = memberStats.slice(0, mi).reduce((sum, item) => sum + item.min, 0);
          const afterMin = memberStats.slice(mi + 1).reduce((sum, item) => sum + item.min, 0);
          stat.posMin = group.slotMin + beforeMin;
          stat.posMax = group.slotMax - afterMin;
          stat.grouped = true;
        });
      });
    } else {
      let cumMin = 0;
      let cumMax = 0;
      for (const stat of stats) {
        stat.posMin = cumMin + 1;
        cumMin += stat.min;
        cumMax += stat.max;
        stat.posMax = cumMax;
      }
    }
    return stats;
  }

  // 包型统计：每种「包内组合」出现的包数（用于核对概率执行）；按卡种聚合
  function computeCompositions(box, heads, spec) {
    if (!box.matrix) return [];
    const ppb = Math.round(spec.packsPerBox);
    const map = new Map();
    for (const pack of box.matrix) {
      const byCode = new Map();
      pack.headCounts.forEach((count, head) => {
        if (count > 0) byCode.set(heads[head].code, (byCode.get(heads[head].code) || 0) + count);
      });
      const key = Array.from(byCode.entries()).map(([code, count]) => `${code}×${count}`).join(' + ');
      map.set(key, (map.get(key) || 0) + 1);
    }
    return Array.from(map.entries())
      .map(([pattern, packs]) => ({ pattern, packs, perInnerBox: packs / (box.matrix.length / ppb) }))
      .sort((a, b) => b.packs - a.packs);
  }

  // ---------- 箱型级整数分配求解 ----------
  //
  // 对每个卡种 c 求每箱型 t 的整数张数 n[c][t]，满足：
  //   1. Σ_t n[c][t] × 箱数_t = 该卡总需求（按箱出 × 总箱数）
  //   2. 每个箱型每箱总张数 = 每箱应有张数（张/包 × 包/盒 × 盒/箱）
  //   3. 特殊卡只出现在包含它的箱型（n = 0 其余箱型）
  // 小数箱出靠不同箱型之间的整数差异闭合（与手搓方案同思路）。

  function enumerateCardOptions(demand, typeIndices, caseCounts, slack, maxOptions) {
    const k = typeIndices.map(t => caseCounts[t]);
    const totalK = k.reduce((a, b) => a + b, 0);
    if (!totalK) return [];
    const avg = demand / totalK;
    const lo = Math.max(0, Math.floor(avg) - slack);
    const hi = Math.ceil(avg) + slack;
    const options = [];

    const suffixMin = new Array(k.length + 1).fill(0);
    const suffixMax = new Array(k.length + 1).fill(0);
    for (let i = k.length - 1; i >= 0; i--) {
      suffixMin[i] = suffixMin[i + 1] + lo * k[i];
      suffixMax[i] = suffixMax[i + 1] + hi * k[i];
    }

    const current = new Array(k.length).fill(0);
    (function walk(index, remaining) {
      if (options.length >= maxOptions) return;
      if (index === k.length) {
        if (remaining === 0) options.push(current.slice());
        return;
      }
      if (remaining < suffixMin[index] || remaining > suffixMax[index]) return;
      for (let value = lo; value <= hi; value++) {
        const used = value * k[index];
        if (used > remaining - suffixMin[index + 1]) break;
        current[index] = value;
        walk(index + 1, remaining - used);
      }
    })(0, demand);

    // 越均匀越靠前（与平均出率的加权偏差最小）
    options.sort((a, b) => {
      const da = a.reduce((sum, v, i) => sum + Math.abs(v - avg) * k[i], 0);
      const db = b.reduce((sum, v, i) => sum + Math.abs(v - avg) * k[i], 0);
      return da - db;
    });
    return options;
  }

  // 输入校验与需求整数化（硬性错误在这里报）
  function validateAllocationInputs(parsed, boxTypes, issues, cardGroups = null) {
    const spec = parsed.spec;
    const totalCases = Math.round(toNumber(spec.totalCases));
    const perCaseTotal = Math.round(spec.cardsPerCase);
    const caseCounts = boxTypes.map(box => box.caseCount);
    const includedMap = new Map(); // code -> Set(typeIndex)
    const specialCodes = new Set();
    const knownCodes = new Set(parsed.cards.map(card => card.code));

    boxTypes.forEach((box, index) => {
      for (const code of box.includes) {
        if (!knownCodes.has(code)) {
          issues.push(issue('error', '特殊卡种不存在', `箱型「${box.name}」选择了不存在的卡种：${code}`));
          continue;
        }
        specialCodes.add(code);
        if (!includedMap.has(code)) includedMap.set(code, new Set());
        includedMap.get(code).add(index);
      }
    });

    const configuredCases = caseCounts.reduce((a, b) => a + b, 0);
    if (configuredCases !== totalCases) {
      issues.push(issue('error', '箱型箱数合计不一致', `各箱型箱数合计 ${configuredCases} 箱，出率表预计箱数 ${totalCases} 箱，请调整箱数。`));
    }

    const demands = parsed.cards.map(card => {
      const exact = card.perCase * totalCases;
      const demand = Math.round(exact);
      if (Math.abs(exact - demand) > 0.01) {
        issues.push(issue('warning', '需求量按四舍五入取整', `${card.code} 箱出 ${card.perCase} × ${totalCases} 箱 = ${exact.toFixed(3)}，按 ${demand} 张计算。`));
      }
      if (card.totalDemand && Math.abs(card.totalDemand - demand) > 0.5) {
        issues.push(issue('warning', '总需求数与箱出不一致', `${card.code} 表内总需求数 ${card.totalDemand}，按箱出计算为 ${demand}，以箱出为准。`));
      }
      return { code: card.code, name: card.name, demand, perCase: card.perCase };
    });

    for (const item of demands) {
      const includedSet = includedMap.get(item.code);
      if (includedSet && !boxTypes.some((_, i) => includedSet.has(i) && caseCounts[i] > 0)) {
        issues.push(issue('error', '特殊卡无箱型承接', `${item.code} 没有被任何有箱数的箱型包含。`));
      }
    }

    // 组级闭合：有卡组时逐组微调残差（保证每组总张数 = 组配额 × 总包数），
    // 无卡组时全部卡种视为一个默认组（= 原整体微调行为）。
    const packsPerCase = Math.round(spec.packsPerBox) * Math.round(spec.boxesPerCase);
    const groupList = (cardGroups && cardGroups.length ? cardGroups : [
      { name: '全部卡种', quota: Math.round(spec.cardsPerPack), codes: demands.map(item => item.code) },
    ]).map(group => ({ ...group, codes: group.codes.slice() }));
    // 防御：未入组的卡种归入补充默认组
    const groupedCodes = new Set(groupList.flatMap(group => group.codes));
    const orphanCodes = demands.map(item => item.code).filter(code => !groupedCodes.has(code));
    if (orphanCodes.length) {
      const quotaUsed = groupList.reduce((sum, group) => sum + group.quota, 0);
      groupList.push({ name: '未分组', quota: Math.round(spec.cardsPerPack) - quotaUsed, codes: orphanCodes, slotMin: 0, slotMax: 0 });
    }
    for (const group of groupList) {
      const groupDemands = demands.filter(item => group.codes.includes(item.code));
      if (!groupDemands.length) continue;
      const expected = group.quota * packsPerCase * totalCases;
      let sum = groupDemands.reduce((acc, item) => acc + item.demand, 0);
      const residual = expected - sum;
      if (residual !== 0 && Math.abs(residual) <= Math.max(groupDemands.length, 4)) {
        const biggest = groupDemands.reduce((best, item) => (item.demand > best.demand ? item : best), groupDemands[0]);
        biggest.demand += residual;
        issues.push(issue('warning', '需求量自动微调', `${groupList.length > 1 ? `卡组「${group.name}」` : ''}各卡种取整后总张数差 ${residual} 张，已调整到数量最大的 ${biggest.code}（${biggest.demand - residual} → ${biggest.demand}）。`));
      } else if (residual !== 0) {
        issues.push(issue('error', groupList.length > 1 ? '卡组总张数不闭合' : '出率表总张数不闭合', `${groupList.length > 1 ? `卡组「${group.name}」` : ''}总需求 ${sum} 张，应为 每包${group.quota}张 × ${packsPerCase * totalCases}包 = ${expected} 张，差 ${residual} 张。请检查出率表。`));
      }
    }
    const demandSum = demands.reduce((sum, item) => sum + item.demand, 0);
    const expectedSum = perCaseTotal * totalCases;
    if (demandSum !== expectedSum) {
      issues.push(issue('error', '出率表总张数不闭合', `所有卡种总需求 ${demandSum} 张，应为 每箱${perCaseTotal}张 × ${totalCases}箱 = ${expectedSum} 张，差 ${expectedSum - demandSum} 张。请检查出率表。`));
    }

    if (issues.some(item => item.severity === 'error')) return null;
    const groupOf = new Map();
    groupList.forEach((group, gi) => group.codes.forEach(code => groupOf.set(code, gi)));
    return { demands, includedMap, specialCodes, caseCounts, perCaseTotal, totalCases, packsPerCase, groupList, groupOf };
  }

  // 优先解：每个箱型内所有箱配置一致（不拆分）。失败返回 null（不报错，走自动拆分）。
  // 有卡组时额外要求：每箱型内每个卡组的张数 = 组配额 × 每箱包数（保证每包组配额可行）。
  function trySolveUniform(boxTypes, prep) {
    const { demands, includedMap, caseCounts, perCaseTotal, groupList, groupOf, packsPerCase } = prep;

    const cardStates = [];
    for (let cardIndex = 0; cardIndex < demands.length; cardIndex++) {
      const item = demands[cardIndex];
      const includedSet = includedMap.get(item.code);
      const typeIndices = boxTypes
        .map((_, i) => i)
        .filter(i => (!includedSet || includedSet.has(i)) && caseCounts[i] > 0);
      if (!typeIndices.length) return null;
      let options = [];
      for (let slack = 1; slack <= 4 && !options.length; slack++) {
        options = enumerateCardOptions(item.demand, typeIndices, caseCounts, slack, 400);
      }
      if (!options.length) return null;
      cardStates.push({ cardIndex, code: item.code, typeIndices, options });
    }

    // 全局搜索：列和（每箱张数）必须精确等于 perCaseTotal
    const order = cardStates.slice().sort((a, b) => a.options.length - b.options.length);
    const typeCount = boxTypes.length;

    // 每卡在每箱型的取值范围（用于剪枝）
    const minAt = order.map(state => boxTypes.map((_, t) => {
      const pos = state.typeIndices.indexOf(t);
      if (pos < 0) return 0;
      return Math.min(...state.options.map(option => option[pos]));
    }));
    const maxAt = order.map(state => boxTypes.map((_, t) => {
      const pos = state.typeIndices.indexOf(t);
      if (pos < 0) return 0;
      return Math.max(...state.options.map(option => option[pos]));
    }));
    const suffixMin = Array.from({ length: order.length + 1 }, () => new Array(typeCount).fill(0));
    const suffixMax = Array.from({ length: order.length + 1 }, () => new Array(typeCount).fill(0));
    for (let i = order.length - 1; i >= 0; i--) {
      for (let t = 0; t < typeCount; t++) {
        suffixMin[i][t] = suffixMin[i + 1][t] + minAt[i][t];
        suffixMax[i][t] = suffixMax[i + 1][t] + maxAt[i][t];
      }
    }

    const capRemaining = new Array(typeCount).fill(perCaseTotal);
    // 卡组容量：groupRemaining[t][g] = 组配额 × 每箱包数
    const groupCount = groupList.length;
    const groupRemaining = Array.from({ length: typeCount }, () =>
      groupList.map(group => group.quota * packsPerCase));
    const groupIndexOf = order.map(state => {
      const gi = groupOf.get(state.code);
      return gi === undefined ? -1 : gi;
    });
    const chosen = new Array(order.length).fill(null);
    let nodes = 0;
    const NODE_LIMIT = 300000;

    function search(index) {
      if (++nodes > NODE_LIMIT) return false;
      if (index === order.length) {
        if (!capRemaining.every(value => value === 0)) return false;
        for (let t = 0; t < typeCount; t++) {
          for (let g = 0; g < groupCount; g++) {
            if (groupRemaining[t][g] !== 0) return false;
          }
        }
        return true;
      }
      for (let t = 0; t < typeCount; t++) {
        if (capRemaining[t] < suffixMin[index][t] || capRemaining[t] > suffixMax[index][t]) return false;
      }
      const state = order[index];
      const gi = groupIndexOf[index];
      for (const option of state.options) {
        let feasible = true;
        for (let pos = 0; pos < state.typeIndices.length; pos++) {
          const t = state.typeIndices[pos];
          if (option[pos] > capRemaining[t]) { feasible = false; break; }
          if (gi >= 0 && option[pos] > groupRemaining[t][gi]) { feasible = false; break; }
        }
        if (!feasible) continue;
        for (let pos = 0; pos < state.typeIndices.length; pos++) {
          const t = state.typeIndices[pos];
          capRemaining[t] -= option[pos];
          if (gi >= 0) groupRemaining[t][gi] -= option[pos];
        }
        chosen[index] = option;
        if (search(index + 1)) return true;
        for (let pos = 0; pos < state.typeIndices.length; pos++) {
          const t = state.typeIndices[pos];
          capRemaining[t] += option[pos];
          if (gi >= 0) groupRemaining[t][gi] += option[pos];
        }
        chosen[index] = null;
      }
      return false;
    }

    if (!search(0)) return null;

    // 写回：allocation[code][typeIndex] = 张/箱
    const allocation = new Map();
    order.forEach((state, index) => {
      const perType = new Array(typeCount).fill(0);
      state.typeIndices.forEach((t, pos) => { perType[t] = chosen[index][pos]; });
      allocation.set(state.code, perType);
    });

    return allocation;
  }

  // 自动拆分：当箱型内无法用同一配置整数闭合时，把箱型拆成若干子箱型。
  // 第一步按箱数比例整数分摊各卡到箱型；第二步在箱型间调剂使每箱型总张数闭合；
  // 第三步在箱型内部按「基础张数 + 冗余卡组合」拆出子箱型，逐箱精确闭合。
  function autoSplitAllocation(boxTypes, prep, issues) {
    const { demands, includedMap, caseCounts, perCaseTotal, groupList, groupOf, packsPerCase } = prep;
    const groupCount = boxTypes.length;
    const cardGroupCount = groupList.length;
    const cardGroupOf = demands.map(item => {
      const gi = groupOf.get(item.code);
      return gi === undefined ? 0 : gi;
    });
    const included = demands.map(item => {
      const set = includedMap.get(item.code);
      return boxTypes.map((_, t) => (!set || set.has(t)) && caseCounts[t] > 0);
    });

    // 第一步：按箱数比例分摊（最大余数法）
    const D = demands.map((item, ci) => {
      const incIdx = boxTypes.map((_, t) => t).filter(t => included[ci][t]);
      const kSum = incIdx.reduce((sum, t) => sum + caseCounts[t], 0);
      const row = new Array(groupCount).fill(0);
      if (!kSum) return row;
      const fracs = [];
      let assigned = 0;
      for (const t of incIdx) {
        const exact = item.demand * caseCounts[t] / kSum;
        const base = Math.floor(exact + 1e-9);
        row[t] = base;
        assigned += base;
        fracs.push({ t, frac: exact - base });
      }
      fracs.sort((a, b) => b.frac - a.frac);
      let rem = item.demand - assigned;
      for (let i = 0; i < fracs.length && rem > 0; i++, rem--) row[fracs[i].t] += 1;
      return row;
    });

    // 第二步：箱型间调剂，使每箱型内每个卡组的张数 = 组配额 × 每箱包数 × 箱数
    //（无卡组时只有一个默认组，即原「每箱型总张数闭合」）
    for (let cg = 0; cg < cardGroupCount; cg++) {
      const quotaPerCase = groupList[cg].quota * packsPerCase;
      const memberIdx = demands.map((_, ci) => ci).filter(ci => cardGroupOf[ci] === cg);
      if (!memberIdx.length) continue;
      const diff = boxTypes.map((_, t) =>
        memberIdx.reduce((sum, ci) => sum + D[ci][t], 0) - quotaPerCase * caseCounts[t]);
      let guard = (groupCount * memberIdx.length + 8) * 4;
      while (guard-- > 0) {
        let src = -1;
        let dst = -1;
        diff.forEach((value, t) => {
          if (value > 0 && (src < 0 || value > diff[src])) src = t;
          if (value < 0 && (dst < 0 || value < diff[dst])) dst = t;
        });
        if (src < 0 && dst < 0) break;
        if (src < 0 || dst < 0) break;
        let pick = -1;
        for (const ci of memberIdx) {
          if (!included[ci][src] || !included[ci][dst]) continue;
          if (D[ci][src] <= 0) continue;
          if (pick < 0 || D[ci][src] > D[pick][src]) pick = ci;
        }
        if (pick < 0) {
          const scope = cardGroupCount > 1 ? `卡组「${groupList[cg].name}」内` : '';
          issues.push(issue('error', '箱型间无法调剂', `「${boxTypes[src].name}」与「${boxTypes[dst].name}」之间${scope}没有可共同承接的卡种（特殊卡限制过严），无法闭合每箱张数。请调整箱数或特殊卡归属。`));
          return null;
        }
        const move = Math.min(diff[src], -diff[dst], D[pick][src]);
        D[pick][src] -= move;
        D[pick][dst] += move;
        diff[src] -= move;
        diff[dst] += move;
      }
      if (diff.some(value => value !== 0)) {
        issues.push(issue('error', '箱型间调剂未收敛', `${cardGroupCount > 1 ? `卡组「${groupList[cg].name}」` : ''}箱型间张数调剂未收敛，请调整箱型配置后重试。`));
        return null;
      }
    }

    // 第三步：箱型内部拆子箱型
    const finals = [];
    const splitNotes = [];
    for (let t = 0; t < groupCount; t++) {
      const group = boxTypes[t];
      const K = caseCounts[t];
      if (!K) continue;
      const base = demands.map((_, ci) => Math.floor(D[ci][t] / K));
      const extra = demands.map((_, ci) => D[ci][t] - base[ci] * K);
      const extraSum = extra.reduce((a, b) => a + b, 0);
      const e = extraSum / K;
      if (!Number.isInteger(e)) {
        issues.push(issue('error', '箱型拆分失败', `「${group.name}」冗余张数 ${extraSum} 不能被箱数 ${K} 整除（内部错误，请反馈此配置）。`));
        return null;
      }
      // 每卡组的每箱冗余张数（卡组闭合后必为整数）；拆子箱型时按组各取各的冗余
      const groupE = [];
      for (let cg = 0; cg < cardGroupCount; cg++) {
        const memberIdx = demands.map((_, ci) => ci).filter(ci => cardGroupOf[ci] === cg);
        const groupExtraSum = memberIdx.reduce((sum, ci) => sum + extra[ci], 0);
        const eg = groupExtraSum / K;
        if (!Number.isInteger(eg)) {
          issues.push(issue('error', '箱型拆分失败', `「${group.name}」卡组「${groupList[cg].name}」冗余张数 ${groupExtraSum} 不能被箱数 ${K} 整除（内部错误，请反馈此配置）。`));
          return null;
        }
        groupE.push(eg);
      }
      const subs = [];
      const ext = extra.slice();
      let remainingCases = K;
      let guard2 = demands.length * 8 + 16;
      while (remainingCases > 0 && guard2-- > 0) {
        // 按卡组各取冗余最多的前 e_g 个卡种，保证每个子箱型内组配额仍闭合
        const chosenIdx = [];
        let maxOut = 0;
        let shortage = false;
        for (let cg = 0; cg < cardGroupCount; cg++) {
          const eg = groupE[cg];
          const activeG = demands
            .map((_, ci) => ci)
            .filter(ci => cardGroupOf[ci] === cg && ext[ci] > 0)
            .sort((a, b) => ext[b] - ext[a] || a - b);
          if (eg > 0 && activeG.length < eg) { shortage = true; break; }
          chosenIdx.push(...activeG.slice(0, eg));
          maxOut = Math.max(maxOut, activeG.slice(eg).reduce((max, ci) => Math.max(max, ext[ci]), 0));
        }
        if (shortage) {
          issues.push(issue('error', '箱型拆分失败', `「${group.name}」冗余卡种不足以按组组合出每箱冗余（内部错误，请反馈此配置）。`));
          return null;
        }
        let size = remainingCases;
        if (chosenIdx.length > 0) {
          size = Math.min(remainingCases - maxOut, ...chosenIdx.map(ci => ext[ci]));
          if (size <= 0) size = 1;
        }
        const counts = {};
        demands.forEach((item, ci) => {
          counts[item.code] = base[ci] + (chosenIdx.includes(ci) ? 1 : 0);
        });
        subs.push({ caseCount: size, cardCounts: counts });
        chosenIdx.forEach(ci => { ext[ci] -= size; });
        remainingCases -= size;
      }
      if (remainingCases > 0) {
        issues.push(issue('error', '箱型拆分失败', `「${group.name}」拆分未收敛（内部错误，请反馈此配置）。`));
        return null;
      }
      const subName = index => group.autoDefault
        ? `箱型${index < 26 ? String.fromCharCode(65 + index) : index + 1}`
        : `${group.name}-${index + 1}`;
      subs.forEach((sub, i) => {
        finals.push({
          name: subs.length === 1 ? group.name : subName(i),
          parentName: group.name,
          caseCount: sub.caseCount,
          includes: group.includes.slice(),
          cardCounts: sub.cardCounts,
        });
      });
      if (subs.length > 1) {
        splitNotes.push(`「${group.name}」拆分为 ${subs.length} 个箱型（${subs.map((sub, i) => `${subName(i)}：${sub.caseCount}箱`).join('，')}）`);
      }
    }

    if (splitNotes.length) {
      issues.push(issue('info', '已自动拆分箱型', `出率含小数，同一箱型无法做到每箱配置一致，已自动拆分：${splitNotes.join('；')}。每个箱型内每箱配置一致，按箱数加权后与总需求精确闭合。`));
    }
    return finals;
  }

  // ---------- 盒级约束求解 ----------
  //
  // 箱配下盒与盒本就不同（小数出率的必然结果）。有些项目对「盒」另有硬性要求，
  // 例如：某卡每盒恰好 N 张；两种卡不能同盒；每几盒必有一张指定卡；
  // 出指定卡的盒里其余卡走另一套张数。
  // 这类要求无法靠"摊平"涌现，必须先解出每个盒的完整配置，再在盒内分包。
  //
  // 支持的盒级规则（均为可选，不填则完全走原有逻辑，其他产品零影响）：
  //   boxExact       某卡种每盒恰好 N 张
  //   boxPeriodic    每 every 个盒中，codes 这组卡合计恰好 count 张（等间隔落盒）
  //   boxConditional 含 when 组任一卡的盒里，set 中各卡种恰好为指定张数
  //
  // 返回 profiles[boxIndex][code] = 该盒张数；无盒级规则时返回 null。

  function hasBoxLevelRules(rules) {
    return (rules || []).some(rule => ['boxExact', 'boxPeriodic', 'boxConditional'].includes(rule.type));
  }

  function solveBoxProfiles(parsed, boxType, rules, issues = []) {
    if (!hasBoxLevelRules(rules)) return null;
    const spec = parsed.spec;
    const boxes = Math.round(spec.boxesPerCase);
    const ppb = Math.round(spec.packsPerBox);
    const cardsPerBox = Math.round(spec.cardsPerPack) * ppb;
    const codes = parsed.cards.map(card => card.code);
    const known = new Set(codes);
    const totals = {};
    for (const code of codes) totals[code] = boxType.cardCounts[code] || 0;

    const exactRules = rules.filter(rule => rule.type === 'boxExact' && known.has(rule.code));
    const periodicRules = rules.filter(rule => rule.type === 'boxPeriodic'
      && (rule.codes || []).some(code => known.has(code)));
    const conditionalRules = rules.filter(rule => rule.type === 'boxConditional'
      && (rule.when || []).some(code => known.has(code)));

    const profiles = Array.from({ length: boxes }, () => ({}));
    const fixed = Array.from({ length: boxes }, () => new Set());
    const fail = detail => {
      issues.push(issue('error', '盒级约束无法满足', `${boxType.name}：${detail}`));
      return null;
    };

    // ① 周期规则 → 确定「触发盒」并把触发卡分配进去
    const triggerBoxes = [];
    for (const rule of periodicRules) {
      const every = Math.max(Math.round(rule.every) || 0, 1);
      const need = Math.max(Math.round(rule.count) || 0, 0);
      const members = (rule.codes || []).filter(code => known.has(code));
      if (boxes % every !== 0) {
        return fail(`每 ${every} 盒规则与每箱 ${boxes} 盒不整除。`);
      }
      const windows = boxes / every;
      const demand = members.reduce((sum, code) => sum + totals[code], 0);
      if (demand !== windows * need) {
        return fail(`「每${every}盒${need}张 ${members.join('/')}」需要每箱 ${windows * need} 张，实际箱出合计 ${demand} 张，对不上。`);
      }
      // 等间隔落盒：每个窗口取同一相对位置（居中），保证盒间距均匀
      const offset = Math.floor(every / 2);
      const slots = [];
      for (let w = 0; w < windows; w++) {
        for (let k = 0; k < need; k++) {
          slots.push(w * every + (offset + Math.floor(k * every / Math.max(need, 1))) % every);
        }
      }
      // 按各触发卡的箱出张数依次填入（互斥天然满足：每个触发盒只放1张）
      const queue = [];
      for (const code of members) for (let i = 0; i < totals[code]; i++) queue.push(code);
      if (queue.length !== slots.length) {
        return fail(`触发卡合计 ${queue.length} 张与触发盒 ${slots.length} 个不匹配。`);
      }
      // 交错取卡，避免同一种卡挤在相邻窗口
      const ordered = [];
      const byCode = new Map();
      for (const code of queue) byCode.set(code, (byCode.get(code) || 0) + 1);
      const kinds = Array.from(byCode.entries()).sort((a, b) => b[1] - a[1]);
      let guard = queue.length * 2;
      while (ordered.length < queue.length && guard-- > 0) {
        for (const entry of kinds) {
          if (entry[1] > 0) { ordered.push(entry[0]); entry[1] -= 1; }
          if (ordered.length >= queue.length) break;
        }
      }
      slots.forEach((b, i) => {
        const code = ordered[i];
        profiles[b][code] = (profiles[b][code] || 0) + 1;
        fixed[b].add(code);
        triggerBoxes.push(b);
      });
      for (const code of members) {
        for (let b = 0; b < boxes; b++) {
          if (profiles[b][code] === undefined) { profiles[b][code] = 0; fixed[b].add(code); }
        }
      }
    }
    const triggerSet = new Set(triggerBoxes);

    // ② 条件联动 → 触发盒里锁定各卡种张数
    for (const rule of conditionalRules) {
      const members = (rule.when || []).filter(code => known.has(code));
      for (let b = 0; b < boxes; b++) {
        // negate=「不含」：作用在 when 组一张都没有的盒上。when 组的张数必须已由周期规则定下来，
        // 否则此时全盒都算"不含"，会把所有盒锁死，交由 ⑤ 闭合校验报错。
        const hit = members.some(code => (profiles[b][code] || 0) > 0);
        if (rule.negate ? hit : !hit) continue;
        for (const [code, count] of Object.entries(rule.set || {})) {
          if (!known.has(code)) continue;
          profiles[b][code] = Math.round(count);
          fixed[b].add(code);
        }
      }
    }

    // ③ 每盒恰好 N 张
    for (const rule of exactRules) {
      for (let b = 0; b < boxes; b++) {
        profiles[b][rule.code] = Math.round(rule.count);
        fixed[b].add(rule.code);
      }
    }

    // ④ 其余张数：各卡种把「总量 − 已锁定」摊到未锁定的盒。
    //    先每盒摊基础张数，剩下的余数张要按「每盒缺口」联合分配——不能各卡种自己等间隔撒。
    //    各撒各的会让两个卡种的 +1 落进同一批盒（那批多 1 张、其余少 1 张）。
    //    正确解是两者错开，每盒总张数保持一致。
    const freeBoxesOf = {};
    const extraLeft = {};
    for (const code of codes) {
      const lockedSum = profiles.reduce((sum, p, b) => sum + (fixed[b].has(code) ? (p[code] || 0) : 0), 0);
      const freeBoxes = [];
      for (let b = 0; b < boxes; b++) if (!fixed[b].has(code)) freeBoxes.push(b);
      const rest = totals[code] - lockedSum;
      if (rest < 0) return fail(`${code} 盒级规则锁定 ${lockedSum} 张，超过每箱 ${totals[code]} 张。`);
      if (!freeBoxes.length) {
        if (rest !== 0) return fail(`${code} 每盒张数已被规则锁死，合计 ${lockedSum} 张 ≠ 每箱 ${totals[code]} 张。`);
        freeBoxesOf[code] = [];
        extraLeft[code] = 0;
        continue;
      }
      const base = Math.floor(rest / freeBoxes.length);
      for (const b of freeBoxes) profiles[b][code] = base;
      freeBoxesOf[code] = freeBoxes;
      extraLeft[code] = rest - base * freeBoxes.length;
    }

    // 每盒还差几张 = 每盒应有张数 − 已摊到的张数；余数张总量必然等于缺口总量
    const deficit = profiles.map(p => cardsPerBox - codes.reduce((acc, code) => acc + (p[code] || 0), 0));
    const gotExtra = profiles.map(() => new Set());
    for (let b = 0; b < boxes; b++) {
      if (deficit[b] < 0) return fail(`第${b + 1}盒基础张数已 ${cardsPerBox - deficit[b]} 张，超过每盒 ${cardsPerBox} 张。盒级规则与出率不自洽。`);
    }
    // 缺口大的盒先补；每盒每个卡种最多补 1 张（同卡不在同一盒堆两张余数），卡种按剩余余数多的先给
    const boxOrder = profiles.map((_, b) => b).sort((x, y) => deficit[y] - deficit[x] || x - y);
    for (const b of boxOrder) {
      while (deficit[b] > 0) {
        let pick = '';
        let best = 0;
        for (const code of codes) {
          if (extraLeft[code] <= best) continue;
          if (gotExtra[b].has(code)) continue;
          if (!(freeBoxesOf[code] || []).includes(b)) continue;
          best = extraLeft[code];
          pick = code;
        }
        if (!pick) return fail(`第${b + 1}盒还差 ${deficit[b]} 张，但没有可以再补的卡种（其余卡种都已被规则锁死或已补过）。盒级规则与出率不自洽。`);
        profiles[b][pick] += 1;
        extraLeft[pick] -= 1;
        gotExtra[b].add(pick);
        deficit[b] -= 1;
      }
    }

    // ⑤ 闭合校验：每盒总张数、各卡种总量
    for (let b = 0; b < boxes; b++) {
      const sum = codes.reduce((acc, code) => acc + (profiles[b][code] || 0), 0);
      if (sum !== cardsPerBox) {
        return fail(`第${b + 1}盒合计 ${sum} 张，应为 ${cardsPerBox} 张（每包${spec.cardsPerPack}张 × ${ppb}包）。盒级规则与出率不自洽，请核对触发盒各卡张数。`);
      }
    }
    for (const code of codes) {
      const sum = profiles.reduce((acc, p) => acc + (p[code] || 0), 0);
      if (sum !== totals[code]) {
        return fail(`${code} 各盒合计 ${sum} 张 ≠ 每箱 ${totals[code]} 张。`);
      }
    }
    profiles.triggerBoxes = Array.from(triggerSet).sort((a, b) => a - b);
    return profiles;
  }

  // ---------- 整箱发卡矩阵 ----------
  //
  // 放置按卡种进行：每包先掉「基础张数」（floor(每箱张数/每箱包数)），
  // 浮动张按盒均匀摊开。约束优先级（放不下时按顺序放宽并计入报告）：
  //   ① 有基础张数的卡种浮动张互不同包（组间联动） ② 同卡种每包不堆叠
  //   ③ 特殊规则（每包上限 / 同盒互斥）—— 尽力执行，违反只提示不阻断。
  // 浮动卡从数量大到小放置，避免最后剩下的大数量卡被迫同包堆叠。
  // 最后按机头拆分设置，把卡种张数映射到各机头（机头号递增 = 掉卡顺序）。

  function buildCaseMatrix(parsed, boxType, heads, constraints = {}, cardGroups = null, boxProfiles = null) {
    const mutualPairs = constraints.mutualPairs || [];
    const packMutualPairs = constraints.packMutualPairs || [];
    const packCaps = constraints.packCaps || {};
    const boxCaps = constraints.boxCaps || {};
    const spec = parsed.spec;
    const cap = Math.round(spec.cardsPerPack);
    const ppb = Math.round(spec.packsPerBox);
    const boxes = Math.round(spec.boxesPerCase);
    const packCount = ppb * boxes;
    const codes = parsed.cards.map(card => card.code);
    const counts = {};
    for (const code of codes) counts[code] = boxType.cardCounts[code] || 0;

    const totalCards = codes.reduce((sum, code) => sum + counts[code], 0);
    if (totalCards !== cap * packCount) {
      throw new Error(`每箱总张数 ${totalCards}，应为 ${cap * packCount}。`);
    }

    const codeIndex = new Map(codes.map((code, index) => [code, index]));

    // 卡组：无卡组时全部卡种为一个默认组（= 原行为）；未入组的卡种归入补充组
    const groupList = (cardGroups && cardGroups.length ? cardGroups : [
      { name: '全部', quota: cap, codes: codes.slice() },
    ]).map(group => ({ name: group.name, quota: group.quota, codes: group.codes.filter(code => codeIndex.has(code)) }));
    {
      const groupedSet = new Set(groupList.flatMap(group => group.codes));
      const orphan = codes.filter(code => !groupedSet.has(code));
      if (orphan.length) {
        const quotaUsed = groupList.reduce((sum, group) => sum + group.quota, 0);
        groupList.push({ name: '未分组', quota: cap - quotaUsed, codes: orphan });
      }
    }
    const G = groupList.length;
    const groupOf = {};
    groupList.forEach((group, gi) => group.codes.forEach(code => { groupOf[code] = gi; }));
    for (const group of groupList) {
      const sum = group.codes.reduce((acc, code) => acc + counts[code], 0);
      if (sum !== group.quota * packCount) {
        throw new Error(`卡组「${group.name}」每箱张数 ${sum}，应为 每包${group.quota}张 × ${packCount}包 = ${group.quota * packCount}（卡位约束不闭合）。`);
      }
    }

    const packs = Array.from({ length: packCount }, () => ({
      cardCounts: new Array(codes.length).fill(0),
      total: 0,
      floatTotal: new Array(G).fill(0),
      basedFloat: new Array(G).fill(0),
    }));
    const boxOf = index => Math.floor(index / ppb);
    const boxHas = Array.from({ length: boxes }, () => new Map());

    // 基础张数与浮动张数（按卡组核算浮动池）
    const base = {};
    const extras = {};
    const baseTotalG = new Array(G).fill(0);
    for (const code of codes) {
      base[code] = Math.floor(counts[code] / packCount);
      extras[code] = counts[code] - base[code] * packCount;
      baseTotalG[groupOf[code]] += base[code];
    }
    const floatCapG = groupList.map((group, gi) => group.quota - baseTotalG[gi]);
    groupList.forEach((group, gi) => {
      const extrasSum = group.codes.reduce((sum, code) => sum + extras[code], 0);
      if (extrasSum !== floatCapG[gi] * packCount) {
        throw new Error(`卡组「${group.name}」浮动张数不闭合：${extrasSum} ≠ ${floatCapG[gi]} × ${packCount}（内部错误）。`);
      }
    });

    for (const code of codes) {
      if (base[code] <= 0) continue;
      const ci = codeIndex.get(code);
      for (const pack of packs) {
        pack.cardCounts[ci] += base[code];
        pack.total += base[code];
      }
      for (let b = 0; b < boxes; b++) boxHas[b].set(code, base[code] * ppb);
    }

    const basedCodes = new Set(codes.filter(code => base[code] > 0 && extras[code] > 0));
    const basedCapG = groupList.map(group => {
      const basedExtraSum = group.codes.reduce((sum, code) => sum + (basedCodes.has(code) ? extras[code] : 0), 0);
      return Math.max(1, Math.ceil(basedExtraSum / packCount));
    });
    const extraCap = {};
    for (const code of codes) extraCap[code] = Math.max(1, Math.ceil(extras[code] / packCount));

    function mutualBlocked(boxIdx, code) {
      for (const [a, b] of mutualPairs) {
        if (code === a && (boxHas[boxIdx].get(b) || 0) > 0) return true;
        if (code === b && (boxHas[boxIdx].get(a) || 0) > 0) return true;
      }
      return false;
    }

    function packMutualBlocked(pack, code) {
      for (const [a, b] of packMutualPairs) {
        if (code === a && pack.cardCounts[codeIndex.get(b)] > 0) return true;
        if (code === b && pack.cardCounts[codeIndex.get(a)] > 0) return true;
      }
      return false;
    }

    function boxCapBlocked(boxIdx, code, extraPlanned) {
      const capValue = boxCaps[code];
      if (capValue === undefined) return false;
      return (boxHas[boxIdx].get(code) || 0) + extraPlanned + 1 > capValue;
    }

    function placeFloat(packIdx, code) {
      const pack = packs[packIdx];
      const gi = groupOf[code];
      pack.cardCounts[codeIndex.get(code)] += 1;
      pack.total += 1;
      pack.floatTotal[gi] += 1;
      if (basedCodes.has(code)) pack.basedFloat[gi] += 1;
      const b = boxOf(packIdx);
      boxHas[b].set(code, (boxHas[b].get(code) || 0) + 1);
    }

    function boxFloatFree(b, gi) {
      let free = 0;
      for (let p = b * ppb; p < (b + 1) * ppb; p++) free += floatCapG[gi] - packs[p].floatTotal[gi];
      return free;
    }

    // 盒内步进放置：约束逐级放宽（水位 → 组联动 → 同卡堆叠 → 特殊规则上限），
    // 浮动位容量按卡组独立核算（组配额是硬约束，永不放宽）
    function placeQuota(code, quota, gi, codeSeq) {
      const ruleCap = packCaps[code];
      for (let b = 0; b < boxes; b++) {
        const need = quota[b];
        if (need <= 0) continue;
        const start = b * ppb;
        for (let i = 0; i < need; i++) {
          const idealOffset = Math.floor((i + 0.5) * ppb / need + codeSeq) % ppb;
          // 水位：盒内当前该组最低浮动填充数（只在未满的包里取）
          let boxMinFloat = Infinity;
          for (let p = start; p < start + ppb; p++) {
            if (packs[p].floatTotal[gi] < floatCapG[gi]) boxMinFloat = Math.min(boxMinFloat, packs[p].floatTotal[gi]);
          }
          let placedAt = -1;
          for (let relax = 0; relax < 5 && placedAt < 0; relax++) {
            for (let offset = 0; offset < ppb && placedAt < 0; offset++) {
              for (const dir of [1, -1]) {
                const p = start + ((idealOffset + dir * offset) % ppb + ppb) % ppb;
                const pack = packs[p];
                if (pack.floatTotal[gi] >= floatCapG[gi]) continue;
                const current = pack.cardCounts[codeIndex.get(code)];
                if (relax < 4 && ruleCap !== undefined && current + 1 > ruleCap) continue;
                if (relax < 4 && packMutualBlocked(pack, code)) continue;
                if (relax < 3 && current - base[code] >= extraCap[code]) continue;
                if (relax < 2 && basedCodes.has(code) && pack.basedFloat[gi] >= basedCapG[gi]) continue;
                if (relax < 1 && pack.floatTotal[gi] > boxMinFloat) continue;
                placedAt = p;
                break;
              }
            }
          }
          if (placedAt < 0) {
            throw new Error(`${code} 在第${b + 1}盒放置失败（卡组「${groupList[gi].name}」盒内浮动位已满，内部错误）。`);
          }
          placeFloat(placedAt, code);
        }
      }
    }

    // 放置顺序：按卡组独立放置（各组浮动池互不挤占）；组内：
    // 有基础张数的卡种最先（组间联动），其次互斥卡，其余从少到多。
    // 配合「水位约束」（先填空位少的包，填满一层再进下一层），
    // 最后的大数量卡种始终有独立空位，不会被迫同包堆叠。
    const mutualCodes = new Set(mutualPairs.flat());
    const spreadCodes = [];
    groupList.forEach(group => {
      const groupSpread = group.codes
        .filter(code => extras[code] > 0)
        .sort((a, b) => {
          const ka = basedCodes.has(a) ? 0 : (mutualCodes.has(a) ? 1 : 2);
          const kb = basedCodes.has(b) ? 0 : (mutualCodes.has(b) ? 1 : 2);
          if (ka !== kb) return ka - kb;
          return extras[a] - extras[b];
        });
      spreadCodes.push(...groupSpread);
    });

    spreadCodes.forEach((code, codeSeq) => {
      const m = extras[code];
      const gi = groupOf[code];

      // 盒配额：有盒级方案时直接照搬（盒配置是硬约束），否则均匀摊 + 互斥回避 + 容量限制
      const quota = new Array(boxes).fill(0);
      if (boxProfiles) {
        for (let b = 0; b < boxes; b++) {
          const want = (boxProfiles[b][code] || 0) - base[code] * ppb;
          if (want < 0) {
            throw new Error(`${code} 第${b + 1}盒需 ${boxProfiles[b][code] || 0} 张，少于每包基础张数合计 ${base[code] * ppb} 张（盒级规则与出率冲突）。`);
          }
          quota[b] = want;
        }
        const sum = quota.reduce((a, b2) => a + b2, 0);
        if (sum !== m) {
          throw new Error(`${code} 盒级方案合计浮动 ${sum} 张 ≠ 应有 ${m} 张（内部错误）。`);
        }
        placeQuota(code, quota, gi, codeSeq);
        return;
      }
      const idealPerBox = m / boxes;
      let assigned = 0;
      const orderBoxes = Array.from({ length: boxes }, (_, b) => (b + codeSeq) % boxes);
      for (const b of orderBoxes) {
        if (mutualBlocked(b, code)) continue;
        let allowed = Math.min(Math.floor(idealPerBox), boxFloatFree(b, gi), m - assigned);
        if (boxCaps[code] !== undefined) {
          allowed = Math.min(allowed, Math.max(boxCaps[code] - (boxHas[b].get(code) || 0), 0));
        }
        quota[b] = Math.max(allowed, 0);
        assigned += quota[b];
      }
      // 补齐盒（拿到 +1 的盒）等间隔撒点：箱配下稀有卡不允许一盒挨一盒连续出现。
      // 落点 = (k+0.5)×盒数/剩余张数 + 卡种偏移（不同卡种落盒互相错开），被占/被禁时就近探测。
      let remaining = m - assigned;
      if (remaining > 0) {
        const stride = boxes / remaining;
        for (let k = 0; k < remaining && assigned < m; k++) {
          const ideal = (Math.floor((k + 0.5) * stride) + codeSeq) % boxes;
          for (let probe = 0; probe < boxes; probe++) {
            const step = Math.ceil(probe / 2) * (probe % 2 === 1 ? 1 : -1);
            const b = ((ideal + step) % boxes + boxes) % boxes;
            if (mutualBlocked(b, code)) continue;
            if (boxCapBlocked(b, code, quota[b])) continue;
            if (quota[b] + 1 > boxFloatFree(b, gi)) continue;
            if (quota[b] + 1 - idealPerBox >= 1) continue;
            quota[b] += 1;
            assigned += 1;
            break;
          }
        }
      }
      let cursor = 0;
      let guard = boxes * (cap + 2) * 4;
      while (assigned < m && guard-- > 0) {
        const b = cursor % boxes;
        cursor++;
        if (quota[b] + 1 > boxFloatFree(b, gi)) continue;
        // 同盒互斥是硬约束：宁可报错也不静默突破；盒上限可在最后放宽
        if (mutualBlocked(b, code)) continue;
        if (boxCapBlocked(b, code, quota[b]) && guard > boxes * 2) continue;
        quota[b] += 1;
        assigned += 1;
      }
      if (assigned < m) {
        const blocked = mutualPairs.filter(pair => pair.includes(code)).map(pair => pair.join(' 与 '));
        throw new Error(blocked.length
          ? `${code} 还有 ${m - assigned} 张无处安放：同盒互斥规则（${blocked.join('；')}）与出率冲突——互斥双方每箱张数之和超过了每箱 ${boxes} 盒，做不到不同盒。请调整出率或该规则。`
          : `${code} 浮动张数还有 ${m - assigned} 张放不进任何盒（盒容量不足，内部错误）。`);
      }

      placeQuota(code, quota, gi, codeSeq);
    });

    // 校验、机头映射、掉卡顺序
    const cardTotals = new Array(codes.length).fill(0);
    for (const pack of packs) {
      if (pack.total !== cap) {
        throw new Error(`存在每包 ${pack.total} 张，应为 ${cap} 张（内部错误）。`);
      }
      for (let gi = 0; gi < G; gi++) {
        const groupSum = groupList[gi].codes.reduce((sum, code) => sum + pack.cardCounts[codeIndex.get(code)], 0);
        if (groupSum !== groupList[gi].quota) {
          throw new Error(`存在卡组「${groupList[gi].name}」每包 ${groupSum} 张，应为 ${groupList[gi].quota} 张（内部错误）。`);
        }
      }
      pack.cardCounts.forEach((count, ci) => { cardTotals[ci] += count; });
      pack.headCounts = heads.map(entry => headShare(pack.cardCounts[codeIndex.get(entry.code)], entry.seq, entry.of));
      pack.dropOrder = [];
      pack.headCounts.forEach((count, head) => {
        for (let i = 0; i < count; i++) pack.dropOrder.push(head);
      });
    }
    codes.forEach((code, ci) => {
      if (cardTotals[ci] !== counts[code]) {
        throw new Error(`${code} 矩阵合计 ${cardTotals[ci]}，应为 ${counts[code]}。`);
      }
    });

    packs.heads = heads;
    return packs;
  }


  // ---------- 方案生成入口 ----------

  function buildPlan(parsed, rawBoxTypes, options = {}) {
    const issues = [];
    const spec = parsed.spec;

    if (!spec.cardsPerPack || !spec.packsPerBox || !spec.boxesPerCase || !spec.totalCases) {
      issues.push(issue('error', '产品规格不完整', '必须有 张/包、包/盒、盒/箱 和 预计箱数。请检查上传的表格。'));
    }

    const boxTypes = normalizeBoxTypes(parsed, rawBoxTypes);
    const knownCodes = new Set(parsed.cards.map(card => card.code));
    const customRules = (options.customRules || []).filter(rule => {
      if (rule.type === 'boxMutual' || rule.type === 'packMutual') return knownCodes.has(rule.a) && knownCodes.has(rule.b);
      if (rule.type === 'packCap' || rule.type === 'boxCap') return knownCodes.has(rule.code);
      if (rule.type === 'boxExact') return knownCodes.has(rule.code);
      if (rule.type === 'boxPeriodic') return (rule.codes || []).some(code => knownCodes.has(code));
      if (rule.type === 'boxConditional') return (rule.when || []).some(code => knownCodes.has(code));
      return false;
    });
    const mutualPairs = mapMutualPairs(parsed)
      .concat(customRules.filter(rule => rule.type === 'boxMutual').map(rule => [rule.a, rule.b]));
    const packMutualPairs = customRules.filter(rule => rule.type === 'packMutual').map(rule => [rule.a, rule.b]);
    const packCaps = mapPackCaps(parsed);
    const boxCaps = {};
    for (const rule of customRules) {
      if (rule.type === 'packCap') packCaps[rule.code] = packCaps[rule.code] === undefined ? rule.cap : Math.min(packCaps[rule.code], rule.cap);
      if (rule.type === 'boxCap') boxCaps[rule.code] = boxCaps[rule.code] === undefined ? rule.cap : Math.min(boxCaps[rule.code], rule.cap);
    }
    const constraints = { mutualPairs, packMutualPairs, packCaps, boxCaps };
    const heads = normalizeHeadOrder(parsed, options.headOrder || [], options.headSplit || {});

    // 卡组（卡位约束）：出率表带卡位信息且校验通过时启用
    const groupInfo = deriveCardGroups(parsed);
    const cardGroups = options.useGroups === false ? null : (groupInfo.active ? groupInfo.groups : null);
    for (const note of groupInfo.notes) {
      issues.push(issue('warning', '卡位约束未启用', note));
    }
    let alignment = { aligned: false, problems: [] };
    if (cardGroups) {
      issues.push(issue('info', '卡位约束已启用', `识别出 ${cardGroups.length} 个卡组，每组每包固定张数：${cardGroups.map(group => `${group.name}＝${group.quota}张（${group.codes.join('、')}）`).join('；')}。`));
      alignment = headGroupAlignment(heads, cardGroups);
      if (!alignment.aligned) {
        issues.push(issue('warning', '机头顺序与卡位不一致', `卡位范围无法保证：${alignment.problems.join('；')}。请把同一卡组的机头排在一起，并按卡位先后排列。`));
      }
    }

    let prep = null;
    let finals = null;
    if (!issues.some(item => item.severity === 'error')) {
      prep = validateAllocationInputs(parsed, boxTypes, issues, cardGroups);
    }
    if (prep) {
      // 先尝试不拆分（每个分组内所有箱同配置），不行则自动拆分箱型
      const allocation = trySolveUniform(boxTypes, prep);
      if (allocation) {
        finals = boxTypes.map((box, index) => ({
          name: box.autoDefault ? (boxTypes.length === 1 ? '箱型A' : box.name) : box.name,
          parentName: box.name,
          caseCount: box.caseCount,
          includes: box.includes.slice(),
          cardCounts: Object.fromEntries(parsed.cards.map(card => [card.code, (allocation.get(card.code) || [])[index] || 0])),
        }));
      } else {
        finals = autoSplitAllocation(boxTypes, prep, issues);
      }
    }

    const resultTypes = (finals || boxTypes).map(box => ({
      name: box.name,
      parentName: box.parentName || box.name,
      caseCount: box.caseCount,
      includes: (box.includes || []).slice(),
      cardCounts: box.cardCounts || {},
      matrix: null,
      matrixError: '',
    }));

    if (finals && !issues.some(item => item.severity === 'error')) {
      for (const box of resultTypes) {
        try {
          // 盒级规则存在时先解出每盒配置（硬约束），再在盒内分包
          const profiles = solveBoxProfiles(parsed, box, customRules, issues);
          box.boxProfiles = profiles;
          if (profiles || !hasBoxLevelRules(customRules)) {
            box.matrix = buildCaseMatrix(parsed, box, heads, constraints, cardGroups, profiles);
          }
        } catch (error) {
          box.matrixError = error.message || String(error);
          issues.push(issue('error', '发卡矩阵生成失败', `${box.name}: ${box.matrixError}`));
        }
      }
    }

    const headStats = finals ? computeHeadStats(parsed, resultTypes, heads, cardGroups) : [];
    const compositions = {};
    for (const box of resultTypes) {
      if (box.matrix) compositions[box.name] = computeCompositions(box, heads, spec);
    }

    const ruleReport = buildRuleReport(parsed, resultTypes, heads, constraints, customRules);
    for (const item of ruleReport) {
      if (!item.ok && item.recognized) {
        issues.push(issue('warning', '特殊规则未完全执行（仅提示）', `${item.text}：${item.detail}`));
      }
    }

    const groupReport = buildGroupReport(parsed, cardGroups, prep);
    for (const group of groupReport) {
      if (!group.ok) {
        const bad = group.members.filter(member => member.deviation > 0.01)
          .map(member => `${member.code} 实际 ${(member.actualShare * 100).toFixed(2)}% / 目标 ${(member.targetShare * 100).toFixed(2)}%`);
        issues.push(issue('warning', '卡组配比偏差超过1%', `卡组「${group.name}」：${bad.join('；')}。`));
      }
    }

    const checks = buildChecks(parsed, resultTypes, finals ? prep : null, heads, headStats, cardGroups, customRules);

    return {
      parsed,
      boxTypes: resultTypes,
      demands: prep ? prep.demands : [],
      specialCodes: prep ? Array.from(prep.specialCodes) : [],
      heads,
      headOrder: heads.map(entry => entry.code),
      headStats,
      compositions,
      ruleReport,
      groupReport,
      cardGroups: cardGroups || [],
      groupAligned: alignment.aligned,
      mutualPairs,
      packCaps,
      issues,
      checks,
      ok: !issues.some(item => item.severity === 'error'),
    };
  }

  // 特殊规则执行报告：每条规则 → 已执行 / 未完全执行(N处) / 未识别（仅提示）
  function buildRuleReport(parsed, boxTypes, heads, constraints, customRules = []) {
    const report = [];
    const spec = parsed.spec;
    const ppb = Math.round(spec.packsPerBox);
    const src = (rule) => rule.source === '模板' ? '【模板】' : '【手动】';
    const byCode = new Map();
    const byName = new Map();
    for (const card of parsed.cards) {
      byCode.set(card.code, card.code);
      if (card.sourceCode) byCode.set(card.sourceCode, card.code);
      byName.set(card.name, card.code);
    }
    const resolve = name => byCode.get(name) || byName.get(name) || '';
    const codeIdx = new Map(parsed.cards.map((card, i) => [card.code, i]));

    function cardCountInPack(pack, code) {
      if (pack.cardCounts) return pack.cardCounts[codeIdx.get(code)] || 0;
      let sum = 0;
      heads.forEach((entry, head) => { if (entry.code === code) sum += pack.headCounts[head]; });
      return sum;
    }

    for (const rule of parsed.parsedRules || []) {
      if (!rule.types.length) {
        report.push({ text: rule.text, recognized: false, ok: true, detail: '未识别的规则，仅作提示，配卡时未强制执行。' });
        continue;
      }
      for (const type of rule.types) {
        if (type.type === 'boxMutual') {
          const a = resolve(type.a);
          const b = resolve(type.b);
          if (!a || !b) {
            report.push({ text: rule.text, recognized: false, ok: true, detail: `卡种 ${type.a}/${type.b} 未找到，仅作提示。` });
            continue;
          }
          let violations = 0;
          for (const box of boxTypes) {
            if (!box.matrix) continue;
            const boxes = box.matrix.length / ppb;
            for (let bi = 0; bi < boxes; bi++) {
              let hasA = 0;
              let hasB = 0;
              for (let p = bi * ppb; p < (bi + 1) * ppb; p++) {
                hasA += cardCountInPack(box.matrix[p], a);
                hasB += cardCountInPack(box.matrix[p], b);
              }
              if (hasA > 0 && hasB > 0) violations++;
            }
          }
          report.push({
            text: rule.text, recognized: true, ok: violations === 0,
            detail: violations === 0 ? `已执行：${a} 与 ${b} 不同盒。` : `有 ${violations} 个盒同时出现 ${a} 与 ${b}（已尽力错开，仅提示）。`,
          });
        } else if (type.type === 'packCap') {
          const code = resolve(type.name);
          if (!code) {
            report.push({ text: rule.text, recognized: false, ok: true, detail: `卡种 ${type.name} 未找到，仅作提示。` });
            continue;
          }
          let violations = 0;
          for (const box of boxTypes) {
            if (!box.matrix) continue;
            for (const pack of box.matrix) {
              if (cardCountInPack(pack, code) > type.cap) violations++;
            }
          }
          report.push({
            text: rule.text, recognized: true, ok: violations === 0,
            detail: violations === 0 ? `已执行：${code} 每包不超过 ${type.cap} 张。` : `有 ${violations} 个包超过 ${type.cap} 张（仅提示）。`,
          });
        }
      }
    }

    // 手动添加的结构化规则
    for (const rule of customRules) {
      if (rule.type === 'boxMutual' || rule.type === 'packMutual') {
        const unit = rule.type === 'boxMutual' ? '盒' : '包';
        const text = `${src(rule)}${rule.a} 和 ${rule.b} 不能同时出现在一${unit}`;
        let violations = 0;
        for (const box of boxTypes) {
          if (!box.matrix) continue;
          if (rule.type === 'packMutual') {
            for (const pack of box.matrix) {
              if (cardCountInPack(pack, rule.a) > 0 && cardCountInPack(pack, rule.b) > 0) violations++;
            }
          } else {
            const boxCount = box.matrix.length / ppb;
            for (let bi = 0; bi < boxCount; bi++) {
              let hasA = 0;
              let hasB = 0;
              for (let p = bi * ppb; p < (bi + 1) * ppb; p++) {
                hasA += cardCountInPack(box.matrix[p], rule.a);
                hasB += cardCountInPack(box.matrix[p], rule.b);
              }
              if (hasA > 0 && hasB > 0) violations++;
            }
          }
        }
        report.push({
          text, recognized: true, ok: violations === 0,
          detail: violations === 0 ? '已执行。' : `有 ${violations} 处未错开（已尽力，仅提示）。`,
        });
      } else if (rule.type === 'boxExact') {
        report.push({
          text: `${src(rule)}${rule.code} 每盒恰好 ${rule.count} 张`,
          recognized: true, ok: true,
          detail: '盒级硬约束，已在盒配置中锁定（执行结果见校验项「盒级约束执行」）。',
        });
      } else if (rule.type === 'boxPeriodic') {
        report.push({
          text: `${src(rule)}每 ${rule.every} 盒恰好 ${rule.count} 张 ${(rule.codes || []).join(' 或 ')}`,
          recognized: true, ok: true,
          detail: '盒级硬约束，触发盒按等间隔分布（执行结果见校验项「盒级约束执行」）。',
        });
      } else if (rule.type === 'boxConditional') {
        const sets = Object.entries(rule.set || {}).map(([code, n]) => `${code}=${n}张`).join('、');
        report.push({
          text: `${src(rule)}${rule.negate ? '不含' : '出现'} ${(rule.when || []).join(' 或 ')} 的盒：${sets}`,
          recognized: true, ok: true,
          detail: '盒级硬约束，触发盒配置已锁定（执行结果见校验项「盒级约束执行」）。',
        });
      } else if (rule.type === 'packCap' || rule.type === 'boxCap') {
        const unit = rule.type === 'packCap' ? '包' : '盒';
        const text = `${src(rule)}${rule.code} 每${unit}最多 ${rule.cap} 张`;
        let violations = 0;
        for (const box of boxTypes) {
          if (!box.matrix) continue;
          if (rule.type === 'packCap') {
            for (const pack of box.matrix) {
              if (cardCountInPack(pack, rule.code) > rule.cap) violations++;
            }
          } else {
            const boxCount = box.matrix.length / ppb;
            for (let bi = 0; bi < boxCount; bi++) {
              let sum = 0;
              for (let p = bi * ppb; p < (bi + 1) * ppb; p++) sum += cardCountInPack(box.matrix[p], rule.code);
              if (sum > rule.cap) violations++;
            }
          }
        }
        report.push({
          text, recognized: true, ok: violations === 0,
          detail: violations === 0 ? '已执行。' : `有 ${violations} 处超出（已尽力，仅提示）。`,
        });
      }
    }
    return report;
  }

  // 卡组配比报告：组内每个卡种的实际份额 vs 出率表目标份额（对应原表的 A:B 比例验证，1% 容差）
  function buildGroupReport(parsed, cardGroups, prep) {
    if (!cardGroups || !cardGroups.length || !prep) return [];
    const byCode = new Map(parsed.cards.map(card => [card.code, card]));
    return cardGroups.map(group => {
      const members = group.codes.map(code => {
        const card = byCode.get(code);
        const demandItem = prep.demands.find(item => item.code === code);
        return {
          code,
          name: card ? card.name : code,
          rate: card ? card.combinedRate : 0,
          demand: demandItem ? demandItem.demand : 0,
        };
      });
      const rateSum = members.reduce((sum, item) => sum + item.rate, 0);
      const demandSum = members.reduce((sum, item) => sum + item.demand, 0);
      const rows = members.map(item => {
        const targetShare = rateSum ? item.rate / rateSum : 0;
        const actualShare = demandSum ? item.demand / demandSum : 0;
        return { ...item, targetShare, actualShare, deviation: Math.abs(actualShare - targetShare) };
      });
      return {
        name: group.name,
        slotMin: group.slotMin,
        slotMax: group.slotMax,
        quota: group.quota,
        members: rows,
        ok: rows.every(row => row.deviation <= 0.01),
      };
    });
  }

  function buildChecks(parsed, boxTypes, prep, heads, headStats, cardGroups = null, constraintRules = []) {
    const checks = [];
    if (!prep) return checks;
    const spec = parsed.spec;
    const perCaseTotal = Math.round(spec.cardsPerCase);
    const totalCases = Math.round(spec.totalCases);

    let allCaseTotalsOk = true;
    for (const box of boxTypes) {
      const total = Object.values(box.cardCounts).reduce((a, b) => a + b, 0);
      if (total !== perCaseTotal) allCaseTotalsOk = false;
    }
    checks.push({ name: '每箱总张数闭合', ok: allCaseTotalsOk, detail: `每箱应为 ${perCaseTotal} 张` });

    let demandOk = true;
    const demandDetails = [];
    for (const card of parsed.cards) {
      const demand = prep.demands.find(item => item.code === card.code);
      const actual = boxTypes.reduce((sum, box) => sum + (box.cardCounts[card.code] || 0) * box.caseCount, 0);
      if (!demand || actual !== demand.demand) {
        demandOk = false;
        demandDetails.push(`${card.code}: 分配 ${actual} / 需求 ${demand ? demand.demand : '?'}`);
      }
    }
    checks.push({ name: '各卡种总量闭合', ok: demandOk, detail: demandOk ? `共 ${parsed.cards.length} 个卡种全部一致` : demandDetails.join('；') });

    let matrixOk = true;
    for (const box of boxTypes) {
      if (!box.matrix) { matrixOk = false; continue; }
      const codeTotals = {};
      for (const pack of box.matrix) {
        pack.headCounts.forEach((count, head) => {
          const code = heads[head].code;
          codeTotals[code] = (codeTotals[code] || 0) + count;
        });
      }
      for (const card of parsed.cards) {
        if ((codeTotals[card.code] || 0) !== (box.cardCounts[card.code] || 0)) matrixOk = false;
      }
    }
    checks.push({ name: '发卡矩阵与分配一致', ok: matrixOk, detail: matrixOk ? '矩阵每列合计与每箱分配一致' : '存在矩阵合计与分配不一致，见错误信息' });

    let orderOk = true;
    for (const box of boxTypes) {
      if (!box.matrix) continue;
      for (const pack of box.matrix) {
        const order = pack.dropOrder || [];
        for (let i = 1; i < order.length; i++) {
          if (order[i] < order[i - 1]) orderOk = false;
        }
      }
    }
    checks.push({ name: '掉卡顺序递增', ok: orderOk, detail: '每包内机头号不出现后面比前面小' });

    // 箱配盒间隔：只出现在少数盒的稀有卡，不允许一盒挨一盒连续出现
    {
      const ppbLocal = Math.round(spec.packsPerBox);
      const boxesPerCase = Math.round(spec.boxesPerCase);
      let spacingOk = true;
      const details = [];
      for (const box of boxTypes) {
        if (!box.matrix) continue;
        parsed.cards.forEach((card, ci) => {
          const perBox = [];
          for (let b = 0; b < boxesPerCase; b++) {
            let sum = 0;
            for (let p = b * ppbLocal; p < (b + 1) * ppbLocal; p++) {
              sum += box.matrix[p].cardCounts ? box.matrix[p].cardCounts[ci] : 0;
            }
            perBox.push(sum);
          }
          const presentBoxes = perBox.map((value, index) => (value > 0 ? index + 1 : 0)).filter(Boolean);
          // 出现盒数不超过一半才有“间隔”可言（超过一半必然有相邻）
          if (!presentBoxes.length || presentBoxes.length > boxesPerCase / 2) return;
          for (let i = 1; i < presentBoxes.length; i++) {
            if (presentBoxes[i] - presentBoxes[i - 1] === 1) {
              spacingOk = false;
              if (details.length < 3) details.push(`${box.name} ${card.code} 出现在相邻的第${presentBoxes[i - 1]}、${presentBoxes[i]}盒`);
            }
          }
        });
      }
      checks.push({
        name: '稀有卡盒间隔（箱配防连续出现）',
        ok: spacingOk,
        detail: spacingOk ? '只出现在少数盒的卡种，箱内落盒均已拉开间隔' : details.join('；'),
      });
    }

    // 盒级约束：逐盒核对每条盒级规则是否真的执行到位
    {
      const boxRules = (constraintRules || []).filter(rule => ['boxExact', 'boxPeriodic', 'boxConditional'].includes(rule.type));
      if (boxRules.length) {
        const ppbLocal = Math.round(spec.packsPerBox);
        const boxesPerCase = Math.round(spec.boxesPerCase);
        const codeIdx = new Map(parsed.cards.map((card, i) => [card.code, i]));
        const boxCount = (box, ci, b) => {
          let sum = 0;
          for (let p = b * ppbLocal; p < (b + 1) * ppbLocal; p++) {
            sum += box.matrix[p].cardCounts ? box.matrix[p].cardCounts[ci] : 0;
          }
          return sum;
        };
        let allOk = true;
        const details = [];
        for (const box of boxTypes) {
          if (!box.matrix) continue;
          for (const rule of boxRules) {
            if (rule.type === 'boxExact') {
              const ci = codeIdx.get(rule.code);
              if (ci === undefined) continue;
              for (let b = 0; b < boxesPerCase; b++) {
                const n = boxCount(box, ci, b);
                if (n !== rule.count) {
                  allOk = false;
                  if (details.length < 3) details.push(`${box.name} 第${b + 1}盒 ${rule.code} ${n}张（应${rule.count}张）`);
                }
              }
            } else if (rule.type === 'boxPeriodic') {
              const members = (rule.codes || []).map(code => codeIdx.get(code)).filter(i => i !== undefined);
              for (let w = 0; w * rule.every < boxesPerCase; w++) {
                let sum = 0;
                for (let b = w * rule.every; b < Math.min((w + 1) * rule.every, boxesPerCase); b++) {
                  for (const ci of members) sum += boxCount(box, ci, b);
                }
                if (sum !== rule.count) {
                  allOk = false;
                  if (details.length < 3) details.push(`${box.name} 第${w * rule.every + 1}-${(w + 1) * rule.every}盒 ${(rule.codes || []).join('/')} 合计${sum}张（应${rule.count}张）`);
                }
              }
            } else if (rule.type === 'boxConditional') {
              const whenIdx = (rule.when || []).map(code => codeIdx.get(code)).filter(i => i !== undefined);
              for (let b = 0; b < boxesPerCase; b++) {
                const hit = whenIdx.some(ci => boxCount(box, ci, b) > 0);
                if (rule.negate ? hit : !hit) continue;
                for (const [code, want] of Object.entries(rule.set || {})) {
                  const ci = codeIdx.get(code);
                  if (ci === undefined) continue;
                  const n = boxCount(box, ci, b);
                  if (n !== Math.round(want)) {
                    allOk = false;
                    if (details.length < 3) details.push(`${box.name} 第${b + 1}盒（${rule.negate ? '非触发盒' : '触发盒'}）${code} ${n}张（应${want}张）`);
                  }
                }
              }
            }
          }
        }
        checks.push({
          name: '盒级约束执行（每盒张数/周期/联动）',
          ok: allOk,
          detail: allOk ? `${boxRules.length} 条盒级规则逐盒核对全部满足` : details.join('；'),
        });
      }
    }

    // 卡位约束：每包每个卡组的张数恰好等于组配额（张数对了 + 机头按组排列 = 卡位被锁进区间）
    if (cardGroups && cardGroups.length) {
      const codeIdx = new Map(parsed.cards.map((card, i) => [card.code, i]));
      let groupOk = true;
      const details = [];
      for (const box of boxTypes) {
        if (!box.matrix) continue;
        for (const group of cardGroups) {
          const memberIdx = group.codes.map(code => codeIdx.get(code)).filter(index => index !== undefined);
          for (const pack of box.matrix) {
            const sum = pack.cardCounts
              ? memberIdx.reduce((acc, index) => acc + pack.cardCounts[index], 0)
              : 0;
            if (sum !== group.quota) {
              groupOk = false;
              if (details.length < 3) details.push(`${box.name} 卡组「${group.name}」出现每包 ${sum} 张（应为 ${group.quota} 张）`);
            }
          }
        }
      }
      checks.push({
        name: '每包卡组张数闭合（卡位约束）',
        ok: groupOk,
        detail: groupOk ? cardGroups.map(group => `${group.name}：每包${group.quota}张`).join('；') : details.join('；'),
      });
    }

    if (headStats && headStats.length) {
      let headOk = true;
      const details = [];
      for (const box of boxTypes) {
        if (!box.matrix) continue;
        headStats.forEach((stat, head) => {
          for (const pack of box.matrix) {
            const count = pack.headCounts[head];
            if (count < stat.min || count > stat.max) {
              headOk = false;
              if (details.length < 3) details.push(`${box.name} ${stat.code} 出现 ${count} 张/包（设定 ${stat.min}-${stat.max}）`);
            }
          }
        });
      }
      checks.push({
        name: '机头出卡张数符合设定',
        ok: headOk,
        detail: headOk ? '每个机头每包出卡张数均在设定范围内' : details.join('；'),
      });
    }
    return checks;
  }

  // ---------- 导出数据 ----------

  function severityLabel(severity) {
    if (severity === 'error') return '阻断';
    if (severity === 'warning') return '提醒';
    return '提示';
  }

  function buildBoxSheetRows(parsed, box, headOrder) {
    const { spec } = parsed;
    const headLabels = headOrder.map((_, index) => `${index + 1}号头`);
    const rows = [
      ['张/包', '包/盒', '盒/箱', '每箱包数', '总箱数', '该箱型箱数', '箱型'],
      [spec.cardsPerPack, spec.packsPerBox, spec.boxesPerCase, spec.packsPerCase, spec.totalCases, box.caseCount, box.name],
      [],
      ['箱 号', '盒 号', '序 号', ...headLabels, '合计', '掉卡顺序'],
      ['', '', '单位：包', ...headOrder, '', ''],
    ];
    if (!box.matrix) {
      rows.push(['未生成矩阵', box.matrixError || '']);
      return rows;
    }
    const ppb = Math.round(spec.packsPerBox);
    const headTotals = new Array(headOrder.length).fill(0);
    box.matrix.forEach((pack, i) => {
      const innerBoxNo = Math.floor(i / ppb) + 1;
      const packNo = (i % ppb) + 1;
      const values = pack.headCounts.map((value, index) => {
        headTotals[index] += value;
        return value || '';
      });
      rows.push([
        '第1箱',
        `第${innerBoxNo}盒`,
        `第${packNo}包`,
        ...values,
        pack.total,
        (pack.dropOrder || []).map(head => String(head + 1)).join('-'),
      ]);
    });
    rows.push(['机头合计', '', '', ...headTotals, headTotals.reduce((a, b) => a + b, 0), '']);
    return rows;
  }

  function buildAllocationRows(plan) {
    const { parsed, boxTypes } = plan;
    const rows = [
      ['卡种标识', '卡种', '箱出(出率表)', '总需求',
        ...boxTypes.map(box => `${box.name}(${box.caseCount}箱) 张/箱`),
        '分配总量', '差额'],
    ];
    for (const card of parsed.cards) {
      const demand = plan.demands.find(item => item.code === card.code);
      const perType = boxTypes.map(box => box.cardCounts[card.code] || 0);
      const actual = perType.reduce((sum, value, index) => sum + value * boxTypes[index].caseCount, 0);
      rows.push([
        card.code, card.name, card.perCase, demand ? demand.demand : '',
        ...perType, actual, demand ? actual - demand.demand : '',
      ]);
    }
    const perCaseTotals = boxTypes.map(box => Object.values(box.cardCounts).reduce((a, b) => a + b, 0));
    rows.push(['每箱合计', '', parsed.spec.cardsPerCase, '', ...perCaseTotals, '', '']);
    rows.push([]);
    rows.push(['箱型', '箱数', '包含特殊卡种']);
    for (const box of boxTypes) {
      rows.push([box.name, box.caseCount, box.includes.join('+') || '（全部普通卡）']);
    }
    return rows;
  }

  function buildWorkbookData(plan) {
    const { parsed } = plan;
    const { spec } = parsed;
    const usedNames = new Set();
    const sheets = [];

    const requirementRows = [
      [spec.productName],
      ['张/包', '包/盒', '盒/箱', '每箱包数', '总箱数', '总包数', '每箱张数'],
      [spec.cardsPerPack, spec.packsPerBox, spec.boxesPerCase, spec.packsPerCase, spec.totalCases, spec.packsPerCase * spec.totalCases, spec.cardsPerCase],
      [],
      ['序号', '卡种标识', '卡种', '卡池', '总需求数', '综合出率', '盒出', '箱出'],
    ];
    parsed.cards.forEach((card, index) => {
      const demand = plan.demands.find(item => item.code === card.code);
      requirementRows.push([
        index + 1, card.code, card.name, card.poolCount,
        demand ? demand.demand : card.totalDemand,
        card.combinedRate, card.perInnerBox, card.perCase,
      ]);
    });
    requirementRows.push([]);
    requirementRows.push(['特殊规则', ...parsed.specialRules]);
    if (plan.headStats && plan.headStats.length) {
      requirementRows.push([]);
      requirementRows.push(['机头设定（掉卡顺序 = 机头号递增）']);
      requirementRows.push(['机头', '卡种', '每包张数', '卡位范围']);
      for (const stat of plan.headStats) {
        requirementRows.push([
          `${stat.head}号头`, stat.label || stat.code,
          stat.min === stat.max ? String(stat.min) : `${stat.min}-${stat.max}`,
          stat.min === 0 && stat.max === 0 ? '—' : `第${stat.posMin}${stat.posMax > stat.posMin ? `-${stat.posMax}` : ''}张`,
        ]);
      }
    }
    sheets.push({ name: uniqueSheetName('配卡要求', usedNames), rows: requirementRows });

    const allocationRows = buildAllocationRows(plan);
    const compositionNames = Object.keys(plan.compositions || {});
    if (compositionNames.length) {
      allocationRows.push([]);
      allocationRows.push(['包型统计（核对概率执行）']);
      for (const name of compositionNames) {
        allocationRows.push([name]);
        allocationRows.push(['包内组合', '包数/箱', '约合每盒']);
        for (const item of plan.compositions[name]) {
          allocationRows.push([item.pattern, item.packs, Math.round(item.perInnerBox * 100) / 100]);
        }
      }
    }
    sheets.push({ name: uniqueSheetName('箱型分配', usedNames), rows: allocationRows });

    const checkRows = [['校验项', '结果', '说明']];
    for (const check of plan.checks) checkRows.push([check.name, check.ok ? '通过' : '未通过', check.detail]);
    if (plan.groupReport && plan.groupReport.length) {
      checkRows.push([]);
      checkRows.push(['卡组配比（卡位约束）', '', '']);
      checkRows.push(['卡组', '卡种', '目标份额', '实际份额', '偏差', '结果']);
      for (const group of plan.groupReport) {
        for (const member of group.members) {
          checkRows.push([
            `${group.name}（每包${group.quota}张）`, member.code,
            `${(member.targetShare * 100).toFixed(2)}%`, `${(member.actualShare * 100).toFixed(2)}%`,
            `${(member.deviation * 100).toFixed(2)}%`, member.deviation <= 0.01 ? '≤1% 通过' : '超过1%',
          ]);
        }
      }
    }
    if (plan.ruleReport && plan.ruleReport.length) {
      checkRows.push([]);
      checkRows.push(['特殊规则', '执行情况', '说明']);
      for (const item of plan.ruleReport) {
        checkRows.push([item.text, item.recognized ? (item.ok ? '已执行' : '未完全执行') : '仅提示', item.detail]);
      }
    }
    if (plan.issues.length) {
      checkRows.push([]);
      checkRows.push(['级别', '项目', '说明']);
      for (const item of plan.issues) checkRows.push([severityLabel(item.severity), item.title, item.detail]);
    }
    sheets.push({ name: uniqueSheetName('校验说明', usedNames), rows: checkRows });

    if (plan.ok) {
      for (const box of plan.boxTypes) {
        sheets.push({
          name: uniqueSheetName(box.name, usedNames),
          rows: buildBoxSheetRows(parsed, box, plan.headOrder),
        });
      }
    }

    return { sheets };
  }

  // ---------- 质检表格（大货生产前总配卡方案验证）----------
  //
  // 结构对齐工厂《大货生产前总配卡方案验证》表单：
  //   ① 配卡概率汇总表：按卡种列出理论比例/盒出/箱出，QC 填实际清点，自动算偏差；
  //      指定卡种（特殊卡与稀有卡）需登记卡编。
  //   ② 盒级逐包出卡记录表：逐包记录 + 出卡比率汇总 + 盒级质量检查。
  //      箱配下盒与盒配置不同，按「盒型」去重生成，并标明适用盒号。

  const QUALITY_CHECK_ITEMS = [
    ['划痕/压痕', '卡面无明显划痕、压痕', '目视检查（45°光源）'],
    ['切割偏移', '图案居中，切割偏差≤0.5mm', '目视+卡尺测量'],
    ['颜色偏差', '与标准色样对比，色差ΔE≤3', '色差仪/目视对比'],
    ['烫金/烫印', '烫金完整、位置准确、无脱落', '目视检查'],
    ['覆膜质量', '覆膜平整无气泡、无起皮', '目视检查'],
    ['防伪码', '防伪码清晰可辨、位置正确', '扫码验证'],
    ['卡牌编码', '指定卡种卡编与记录一致', '逐卡核对'],
    ['包装完整性', '包封完好、无破损漏卡', '目视检查'],
  ];

  // 出卡比率：SSR 48包出1张 → 「1:48」；出率≥1 → 「每包N张」
  function formatPackRatio(rate) {
    if (!rate || rate <= 0) return '';
    if (rate >= 1) return `每包${Math.round(rate * 100) / 100}张`;
    const n = 1 / rate;
    const rounded = Math.round(n);
    return `1:${Math.abs(n - rounded) < 0.05 ? rounded : Math.round(n * 10) / 10}`;
  }

  function colLetter(index) {
    let n = index;
    let name = '';
    do {
      name = String.fromCharCode(65 + (n % 26)) + name;
      n = Math.floor(n / 26) - 1;
    } while (n >= 0);
    return name;
  }

  // 需要登记卡编的卡种：箱型特殊卡，或出率 ≤1/12（约一盒一张以下）
  function needsCardId(card, specialSet) {
    return specialSet.has(card.code) || (card.combinedRate > 0 && card.combinedRate <= 1 / 12);
  }

  // ① 配卡概率汇总表（每个箱型一张：不同箱型的每箱张数不同）
  function qcSummarySheet(plan, box, specialSet, multiType) {
    const spec = plan.parsed.spec;
    const boxesPerCase = Math.round(spec.boxesPerCase);
    const rows = [
      ['大货生产前总配卡方案验证 — 配卡概率汇总表'],
      ['项目编号/名称:', spec.productName, '', '日期:', '', '', '抽检箱数:', 2, '箱（1-2箱/项目）', '每箱包数:', spec.packsPerCase],
      ['箱型:', box.name, '该箱型箱数:', box.caseCount, '盒/箱:', boxesPerCase, '包/盒:', Math.round(spec.packsPerBox), '张/包:', Math.round(spec.cardsPerPack), '每箱张数:', Math.round(spec.cardsPerCase)],
      [],
      ['序号', '卡种代码', '卡种名称（中英文）', '配卡比例\n(理论)', '每盒张数\n(理论)', '每箱张数\n(理论)', '抽检箱数', '理论总张数', '实际总张数', '偏差', '偏差率', '判定', '卡编记录\n(指定卡种)', '备注'],
    ];
    const headerRow = rows.length;      // 表头所在行（1-based）
    const firstRow = headerRow + 1;
    const formulas = [];
    plan.parsed.cards.forEach((card, index) => {
      const perCase = box.cardCounts[card.code] || 0;
      const perBox = boxesPerCase ? perCase / boxesPerCase : 0;
      // 出率表未填综合爆率时，按该箱型实际箱出回推每包张数
      const rate = card.combinedRate || (spec.packsPerCase ? perCase / spec.packsPerCase : 0);
      const r = firstRow + index;
      rows.push([
        index + 1, card.code, card.name,
        formatPackRatio(rate),
        Math.round(perBox * 100) / 100,
        perCase,
        null, null, '', null, null, '',
        needsCardId(card, specialSet) ? '需登记' : '', '',
      ]);
      formulas.push({ cell: `G${r}`, f: '$H$2', v: 2 });
      formulas.push({ cell: `H${r}`, f: `F${r}*G${r}`, v: perCase * 2 });
      formulas.push({ cell: `J${r}`, f: `IF(I${r}="","",I${r}-H${r})`, t: 's', v: '' });
      formulas.push({ cell: `K${r}`, f: `IF(OR(I${r}="",H${r}=0),"",J${r}/H${r})`, t: 's', v: '' });
    });
    const lastRow = firstRow + plan.parsed.cards.length - 1;
    const totalRow = lastRow + 1;
    rows.push(['', '', '合  计', '', null, null, '', null, null, null, '', '', '', '']);
    ['E', 'F', 'H', 'I', 'J'].forEach(col => {
      formulas.push({ cell: `${col}${totalRow}`, f: `SUM(${col}${firstRow}:${col}${lastRow})`, v: 0 });
    });
    rows.push([]);
    rows.push(['▼ 卡牌质量检查项目']);
    rows.push(['检查项目', '检查标准', '检查方法', '抽检数量', '合格数', '不合格数', '不合格率', '缺陷描述', '判定', '处理措施']);
    const qcFirst = rows.length + 1;
    QUALITY_CHECK_ITEMS.forEach(item => rows.push([item[0], item[1], item[2], '', '', '', null, '', '', '']));
    const qcLast = rows.length;
    for (let r = qcFirst; r <= qcLast; r++) {
      formulas.push({ cell: `G${r}`, f: `IF(D${r}="","",F${r}/D${r})`, t: 's', v: '' });
    }
    rows.push(['合  计', '', '', null, null, null, '', '', '', '']);
    const qcTotal = rows.length;
    ['D', 'E', 'F'].forEach(col => {
      formulas.push({ cell: `${col}${qcTotal}`, f: `SUM(${col}${qcFirst}:${col}${qcLast})`, v: 0 });
    });
    rows.push([]);
    rows.push(['质检员签名:', '', '', '', '日期:', '', '', '审核人签名:', '', '', '日期:', '']);
    rows.push(['结论:', '', '□ 合格，可进入大货生产    □ 不合格，需返工重验']);
    rows.push([`说明：「配卡比例(理论)」「每盒张数」「每箱张数」由配卡方案自动生成；抽检箱数改 H2 后「理论总张数」自动更新。「卡编记录」标注“需登记”的卡种（箱型特殊卡及出率≤1/12的稀有卡）须逐张登记卡编。${multiType ? '本表仅适用于箱型「' + box.name + '」，抽检前请先按箱唛确认箱型。' : ''}`]);
    return { name: uniqueSheetName(multiType ? `配卡概率汇总-${box.name}` : '配卡概率汇总表', plan._qcNames), rows, formulas };
  }

  // 盒型去重：箱配下盒与盒配置不同，相同配置的盒合并为一张记录表
  function distinctBoxProfiles(parsed, box, spec) {
    const ppb = Math.round(spec.packsPerBox);
    const boxes = Math.round(spec.boxesPerCase);
    const map = new Map();
    for (let b = 0; b < boxes; b++) {
      const counts = parsed.cards.map((_, ci) => {
        let sum = 0;
        for (let p = b * ppb; p < (b + 1) * ppb; p++) {
          sum += box.matrix[p].cardCounts ? box.matrix[p].cardCounts[ci] : 0;
        }
        return sum;
      });
      const key = counts.join(',');
      if (!map.has(key)) map.set(key, { counts, boxNumbers: [], firstBox: b });
      map.get(key).boxNumbers.push(b + 1);
    }
    return Array.from(map.values());
  }

  // ② 盒级逐包出卡记录表（每个盒型一张）
  function qcBoxSheet(plan, box, profile, index, total) {
    const spec = plan.parsed.spec;
    const ppb = Math.round(spec.packsPerBox);
    const cards = plan.parsed.cards;
    const label = total > 1 ? `盒型${index + 1}` : '盒型';
    const rows = [
      ['大货生产前总配卡方案验证 — 盒级逐包出卡记录表'],
      ['项目编号/名称:', spec.productName, '', '外箱号:', '', '', '彩盒号:', '', '', '日期:', ''],
      ['QC结果:', '', '□ 合格    □ 不合格', '', '普卡全套:', '□ 是    □ 否', '', '缺失卡片:', ''],
      ['箱型:', box.name, `${label}:`, `适用盒号 ${profile.boxNumbers.join('、')}（共${profile.boxNumbers.length}盒/箱）`, '每盒包数:', ppb],
      ['卡种代码说明:', cards.map(card => `${card.code}=${card.name}`).join('；')],
      [],
      ['说明：「理论出卡组合」为本方案该盒每包应出的卡，QC 逐包拆检后在左侧记录实际情况；不一致时在备注注明。'],
      ['包序号', '卡种代码', '卡种名称', '卡编/编号', '数量', '备注', '理论出卡组合（本方案）'],
    ];
    const startPack = (profile.firstBox) * ppb;
    for (let i = 0; i < ppb; i++) {
      const pack = box.matrix[startPack + i];
      const combo = cards
        .map((card, ci) => ({ card, n: pack.cardCounts ? pack.cardCounts[ci] : 0 }))
        .filter(item => item.n > 0)
        .map(item => `${item.card.code}×${item.n}`)
        .join(' + ');
      rows.push([i + 1, '', '', '', '', '', combo]);
    }
    rows.push([]);
    rows.push(['▼ 出卡比率汇总（以盒为单位）']);
    rows.push(['卡种代码', '卡种名称', '配卡比例\n(理论)', '本盒理论\n出卡张数', '本盒实际\n出卡张数', '本盒出卡\n比率(1:N)', '理论每包\n张数', '实际每包\n张数', '偏差', '判定']);
    const sumFirst = rows.length + 1;
    const formulas = [];
    cards.forEach((card, ci) => {
      const theory = profile.counts[ci];
      const r = sumFirst + ci;
      rows.push([
        card.code, card.name, formatPackRatio(card.combinedRate),
        theory, '', null, Math.round((theory / ppb) * 1000) / 1000, null, null, '',
      ]);
      formulas.push({ cell: `F${r}`, f: `IF(OR(E${r}="",E${r}=0),"",${ppb}/E${r})`, t: 's', v: '' });
      formulas.push({ cell: `H${r}`, f: `IF(E${r}="","",E${r}/${ppb})`, t: 's', v: '' });
      formulas.push({ cell: `I${r}`, f: `IF(E${r}="","",E${r}-D${r})`, t: 's', v: '' });
    });
    const sumLast = sumFirst + cards.length - 1;
    const sumTotal = sumLast + 1;
    rows.push(['合  计', '', '', null, null, '', null, '', '', '']);
    ['D', 'E'].forEach(col => {
      formulas.push({ cell: `${col}${sumTotal}`, f: `SUM(${col}${sumFirst}:${col}${sumLast})`, v: 0 });
    });
    formulas.push({ cell: `G${sumTotal}`, f: `SUM(G${sumFirst}:G${sumLast})`, v: Math.round(spec.cardsPerPack) });
    rows.push([]);
    rows.push(['▼ 卡牌质量检查（盒级）']);
    rows.push(['检查项目', '检查标准', '合格', '不合格', '不合格描述', '判定']);
    QUALITY_CHECK_ITEMS.forEach(item => rows.push([item[0], item[1], '', '', '', '']));
    rows.push([]);
    rows.push(['质检员:', '', '', '日期:', '', '', '盒级结论:', '□ 合格    □ 不合格']);
    return {
      name: uniqueSheetName(total > 1 ? `盒级记录-${box.name}-${label}` : `盒级记录-${box.name}`, plan._qcNames),
      rows,
      formulas,
    };
  }

  function buildQcPreCheckData(plan) {
    const specialSet = new Set(plan.specialCodes || []);
    const spec = plan.parsed.spec;
    plan._qcNames = new Set();
    const usable = plan.boxTypes.filter(box => box.caseCount > 0);
    const multiType = usable.length > 1;
    const sheets = [];
    for (const box of usable) sheets.push(qcSummarySheet(plan, box, specialSet, multiType));
    for (const box of usable) {
      if (!box.matrix) continue;
      const profiles = distinctBoxProfiles(plan.parsed, box, spec);
      profiles.forEach((profile, index) => {
        sheets.push(qcBoxSheet(plan, box, profile, index, profiles.length));
      });
    }
    delete plan._qcNames;
    return { sheets };
  }

  // 模板填写说明（两种预设共用的尾部说明行；首格是文字、不参与解析）
  const TEMPLATE_NOTES = [
    ['填写说明（这些说明行不影响解析，可以留着）'],
    ['整段选填：一行规则都不填就是没有特殊规则，工具行为和不填时完全一样。'],
    ['「规则」三选一（另有三种备用）：不能同盒共存 / 每盒张数 / 每中盒张数；备用：不能同包共存 / 每包最多 / 每盒最多。'],
    ['「卡种」多个用 / 隔开表示"或"，例如 R1 / S1。'],
    ['「条件」留空=对所有盒生效；要限定范围写「含 R1」或「不含 R1」。'],
    ['「张数」是恰好几张。用「每中盒张数」时，规格行的「盒/中盒」必须填（例如一个中盒4盒就填4）。'],
    ['首格带「示例」的行会被跳过，忘了删也不会当成真规则。'],
    ['卡位列选填（如「1-2」「3」）：全部卡种都填且各组出率合计=组宽度时，启用卡位约束（每包按组固定张数）。'],
    ['爆率两列可以留空：综合爆率 = 盒出 ÷ 包/盒、单卡爆率 = 1 ÷ 综合爆率，工具会自动补算。'],
  ];

  const TEMPLATE_PRESETS = {
    通用: {
      label: '通用模板',
      fileName: '发卡线配率标准输入模板.xlsx',
      rows: [
        ['发卡线配率标准输入模板'],
        ['产品名称', '张/包', '包/盒', '盒/箱', '元/包', '预计箱数', '盒/中盒'],
        ['样例产品', 5, 18, 24, 10, 2000, ''],
        [],
        ['标识', '卡种名称', '卡池数量', '箱出', '盒出', '总需求数', '单卡爆率', '综合爆率', '卡位'],
        ['R', 'R卡', 22, 864, 36, 1728000, 0.5, 2, ''],
        ['SR', 'SR卡', 18, 432, 18, 864000, 1, 1, ''],
        [],
        ['特殊规则'],
        ['规则', '卡种', '条件（选填）', '张数', '备注（选填）'],
        ['（示例·可删）不能同盒共存', 'SP / GP', '', '', 'SP和GP不能同时在一盒出现'],
        [],
        ...TEMPLATE_NOTES,
      ],
    },
    // 五槽标准包：虚构卡种 + 自拟规则，只用来演示卡位和盒级约束，不对应任何已发行产品。
    fiveSlot: {
      label: '五槽标准包（带卡位 + 示例规则）',
      fileName: 'card-rate-template-five-slot.xlsx',
      rows: [
        ['发卡线配率标准输入模板 · 五槽标准包'],
        ['产品名称', '张/包', '包/盒', '盒/箱', '元/包', '预计箱数', '盒/中盒'],
        ['样例五槽包', 5, 18, 20, 10, '', 4],
        [],
        ['标识', '卡种名称', '卡池数量', '箱出', '盒出', '总需求数', '单卡爆率', '综合爆率', '卡位'],
        ['P1', '芯卡', '', '', '', '', '', '', '1-2'],
        ['P2', '骨卡', '', '', '', '', '', '', '3'],
        ['Q1', '潮卡', '', '', '', '', '', '', '4'],
        ['Q2', '岚卡', '', '', '', '', '', '', '4'],
        ['Q3', '烬卡', '', '', '', '', '', '', '4'],
        ['R1', '晶核', '', '', '', '', '', '', '4'],
        ['S1', '余片', '', '', '', '', '', '', '5'],
        ['S2', '残页', '', '', '', '', '', '', '5'],
        ['S3', '残卷', '', '', '', '', '', '', '5'],
        [],
        ['特殊规则'],
        ['规则', '卡种', '条件（选填）', '张数', '备注（选填）'],
        ['不能同盒共存', 'S1 / S2', '', '', '余片和残页不能同时出现'],
        ['每盒张数', 'Q1', '', 3, '潮卡每盒三张'],
        ['每中盒张数', 'R1', '', 1, '每四盒1中盒一定有一张晶核'],
        ['每盒张数', 'Q2', '含 R1', 4, '有晶核的盒岚卡出4张'],
        ['每盒张数', 'S1', '含 R1', 13, '有晶核的盒余片出13张'],
        ['每盒张数', 'S3', '含 R1', 5, '有晶核的盒残卷出5张'],
        ['每盒张数', 'Q2', '不含 R1', 6, '普通盒岚卡出6张'],
        ['每盒张数', 'S2', '不含 R1', 16, '普通盒残页出16张'],
        ['每盒张数', 'S3', '不含 R1', 2, '普通盒残卷出2张'],
        [],
        ['五槽标准包 · 使用说明'],
        ['① 产品名称、预计箱数（元/包按实际改）。'],
        ['② 每个卡种的 卡池数量 / 箱出 / 盒出 / 总需求数 —— 按你自己的出率表填写。箱出 = 装盒总量 ÷ 预计箱数；盒出 = 箱出 ÷ 盒/箱。爆率两列留空即可，工具自动补算。'],
        ['③ 卡种有增减就增删对应行；没有残页(S2)时删掉 S2 行，并把「不能同盒共存」里的 S2 一起去掉。'],
        [''],
        ['卡位列不要删：1-2＝每包前两张是芯卡，3＝第三张骨卡，4＝第四张（潮/岚/烬/晶核），5＝第五张（余片/残页/残卷）。'],
        ['这一列决定「每包按组固定张数」——删掉卡位列后，工具不再保证每包按组固定张数。'],
        ['「每中盒张数」依赖规格行的「盒/中盒」。箱规变了要跟着改。'],
        [''],
        ...TEMPLATE_NOTES,
      ],
    },
  };

  function templatePresetNames() {
    return Object.keys(TEMPLATE_PRESETS).map(key => ({ key, label: TEMPLATE_PRESETS[key].label }));
  }

  function buildStandardTemplateData(preset = '通用') {
    const chosen = TEMPLATE_PRESETS[preset] || TEMPLATE_PRESETS['通用'];
    return { fileName: chosen.fileName, sheets: [{ name: '标准输入', rows: chosen.rows.map(row => row.slice()) }] };
  }

  const Core = {
    parseRows,
    parseStandardTemplateRows,
    parseLolRows,
    parseWorkbook,
    applySpec,
    buildPlan,
    buildWorkbookData,
    buildBoxSheetRows,
    buildAllocationRows,
    buildStandardTemplateData,
    templatePresetNames,
    buildQcPreCheckData,
    normalizeBoxTypes,
    normalizeHeadOrder,
    computeHeadStats,
    deriveCardGroups,
    headGroupAlignment,
    solveBoxProfiles,
    hasBoxLevelRules,
    _private: { toNumber, asInteger, isNearlyInteger, gcd, enumerateCardOptions, validateAllocationInputs, trySolveUniform, autoSplitAllocation, buildCaseMatrix, normalizeHeadOrder, computeHeadStats, computeCompositions, parseSlotText, buildGroupReport },
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = Core;
  global.RateToolCore = Core;
})(typeof window !== 'undefined' ? window : globalThis);
