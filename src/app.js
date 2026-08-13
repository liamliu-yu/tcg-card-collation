(function () {
  'use strict';

  const Core = window.RateToolCore;
  const state = {
    products: [],
    activeId: '',
  };

  const $ = selector => document.querySelector(selector);

  function text(value) {
    if (value === null || value === undefined) return '';
    return String(value);
  }

  function escapeHtml(value) {
    return text(value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function formatNumber(value, digits = 4) {
    if (value === null || value === undefined || value === '') return '';
    const number = Number(value);
    if (!Number.isFinite(number)) return text(value);
    if (Math.abs(number - Math.round(number)) < 1e-8) return String(Math.round(number));
    return number.toFixed(digits).replace(/0+$/, '').replace(/\.$/, '');
  }

  function setStatus(message, type = 'info') {
    const el = $('#status');
    el.textContent = message;
    el.dataset.type = type;
  }

  function activeProduct() {
    return state.products.find(product => product.id === state.activeId) || null;
  }

  function makeProduct(parsed, fileName) {
    return {
      id: `p_${Date.now()}_${Math.random().toString(16).slice(2)}`,
      name: parsed.spec.productName || fileName || '未命名产品',
      fileName,
      parsed,
      boxTypes: [],
      headOrder: [],
      headSplit: {},
      customRules: (parsed.structuredRules || []).map(rule => ({ ...rule })),   // 模板「特殊规则」表里的规则，上传即生效
      plan: null,
      stale: true,
    };
  }

  // ---------- 状态同步（不重绘，避免输入焦点丢失） ----------

  function markStale() {
    const product = activeProduct();
    if (!product) return;
    product.stale = true;
    updateStaleUI();
  }

  function updateStaleUI() {
    const product = activeProduct();
    const stale = !product || product.stale || !product.plan;
    document.body.classList.toggle('stale', Boolean(product && product.stale && product.plan));
    const disabled = stale || !product.plan.ok;
    $('#exportButton').disabled = disabled;
    if ($('#exportQcPreButton')) $('#exportQcPreButton').disabled = disabled;
  }

  function updateBoxTotalHint() {
    const product = activeProduct();
    if (!product) return;
    const el = $('#boxTotalHint');
    if (!el) return;
    if (!product.boxTypes.length) {
      el.textContent = '未配置分组：将根据出率自动拆分箱型。';
      el.className = 'box-total good';
      return;
    }
    const total = product.boxTypes.reduce((sum, box) => sum + (Math.round(Number(box.caseCount)) || 0), 0);
    const expected = Math.round(Number(product.parsed.spec.totalCases) || 0);
    el.textContent = `分组箱数合计：${total} / 预计箱数：${expected}${total === expected ? '' : '（必须相等）'}`;
    el.className = `box-total ${total === expected ? 'good' : 'bad'}`;
  }

  // ---------- 渲染：产品标签 ----------

  function renderTabs() {
    const target = $('#tabs');
    $('#emptyHero').style.display = state.products.length ? 'none' : '';
    $('#tabsSection').style.display = state.products.length ? '' : 'none';
    if (!state.products.length) {
      target.innerHTML = '';
      return;
    }
    target.innerHTML = state.products.map(product => `
      <button type="button" class="tab ${product.id === state.activeId ? 'active' : ''}" data-tab="${escapeHtml(product.id)}">
        <span class="tab-label">${escapeHtml(product.name)}</span><span class="tab-close" data-close="${escapeHtml(product.id)}" title="移除产品">×</span>
      </button>
    `).join('');
    target.querySelectorAll('[data-tab]').forEach(tab => {
      tab.addEventListener('click', event => {
        const closeId = event.target.closest('[data-close]');
        if (closeId) {
          removeProduct(closeId.dataset.close);
          return;
        }
        switchProduct(tab.dataset.tab);
      });
    });
  }

  function switchProduct(id) {
    if (state.activeId === id) return;
    state.activeId = id;
    renderTabs();
    renderProduct();
  }

  function removeProduct(id) {
    const index = state.products.findIndex(product => product.id === id);
    if (index < 0) return;
    const product = state.products[index];
    if (!window.confirm(`确认移除产品「${product.name}」？`)) return;
    state.products.splice(index, 1);
    if (state.activeId === id) {
      state.activeId = state.products.length ? state.products[Math.min(index, state.products.length - 1)].id : '';
    }
    renderTabs();
    renderProduct();
  }

  // ---------- 渲染：当前产品 ----------

  function renderProduct() {
    const product = activeProduct();
    $('#workspace').style.display = product ? 'grid' : 'none';
    if (!product) {
      document.body.classList.remove('stale');
      return;
    }
    renderSummary(product);
    renderCards(product);
    renderHeadOrder(product);
    renderBoxTypes(product);
    renderRuleEditor(product);
    renderResults(product);
    updateStaleUI();
  }

  function renderSummary(product) {
    const { spec, cards, specialRules } = product.parsed;
    // 特殊规则可能来自模板「特殊规则」表（结构化，已进 customRules），也可能是出率表里的自由文本
    const ruleTexts = product.customRules.map(ruleLabel).filter(Boolean).concat(specialRules);
    const editable = (field, value) => `<input type="number" min="0" step="1" class="metric-input" data-spec-field="${field}" value="${escapeHtml(formatNumber(value))}">`;
    const metrics = [
      ['产品名称', escapeHtml(formatNumber(spec.productName)), 'wide'],
      ['张/包', escapeHtml(formatNumber(spec.cardsPerPack)), ''],
      ['包/盒（可改）', editable('packsPerBox', spec.packsPerBox), ''],
      ['盒/箱（可改）', editable('boxesPerCase', spec.boxesPerCase), ''],
      ['预计箱数（可改）', editable('totalCases', spec.totalCases), ''],
      ['每箱张数', escapeHtml(formatNumber(spec.cardsPerCase)), ''],
      ['卡种数', escapeHtml(formatNumber(cards.length)), ''],
      ['特殊规则', escapeHtml(ruleTexts.length ? ruleTexts.join('；') : '无'), 'wide'],
    ];
    $('#summary').innerHTML = `<div class="metric-grid">${metrics.map(([label, html, cls]) => `
      <div class="metric ${cls}"><span>${escapeHtml(label)}</span><strong>${html}</strong></div>
    `).join('')}</div>
    ${(!spec.packsPerBox || !spec.boxesPerCase || !spec.totalCases) ? '<div class="issue warning" style="margin-top:10px"><b>规格不完整</b><span>出率表中未识别到 包/盒、盒/箱 或 预计箱数（如售前现开有多种包装规格），请在上方直接填写后生成。</span></div>' : ''}`;
    $('#summary').querySelectorAll('[data-spec-field]').forEach(input => {
      input.addEventListener('change', () => {
        Core.applySpec(product.parsed, { [input.dataset.specField]: Number(input.value || 0) });
        renderSummary(product);
        renderCards(product);
        renderHeadOrder(product);
        updateBoxTotalHint();
        markStale();
      });
    });
  }

  function renderCards(product) {
    const { cards, spec } = product.parsed;
    const rows = cards.map((card, index) => `
      <tr>
        <td>${index + 1}</td>
        <td>${escapeHtml(card.code)}</td>
        <td>${escapeHtml(card.name)}</td>
        <td>${escapeHtml(formatNumber(card.poolCount))}</td>
        <td>${escapeHtml(formatNumber(card.perInnerBox))}</td>
        <td>${escapeHtml(formatNumber(card.perCase))}</td>
        <td>${escapeHtml(formatNumber(Math.round(card.perCase * spec.totalCases)))}</td>
      </tr>
    `).join('');
    $('#cards').innerHTML = `
      <div class="table-wrap">
        <table>
          <thead><tr><th>序号</th><th>标识</th><th>卡种</th><th>卡池</th><th>盒出</th><th>箱出</th><th>总需求</th></tr></thead>
          <tbody>${rows}</tbody>
        </table>
      </div>
    `;
  }

  // 机头设定：每个卡种默认一个机头，可拆分多机头；顺序决定卡在包内的位置
  function headStatsFor(product) {
    if (product.plan && product.plan.headStats && product.plan.headStats.length && !product.stale) {
      return product.plan.headStats;
    }
    // 生成前按出率估算（以箱出的平均值近似）
    const fakeBox = {
      caseCount: 1,
      cardCounts: Object.fromEntries(product.parsed.cards.map(card => [card.code, card.perCase])),
    };
    return Core.computeHeadStats(product.parsed, [fakeBox], product.headOrder, cardGroupsFor(product));
  }

  // 卡组（卡位约束）：出率表带卡位信息且校验通过时启用
  function cardGroupsFor(product) {
    if (!product.groupInfo) product.groupInfo = Core.deriveCardGroups(product.parsed);
    return product.groupInfo.active ? product.groupInfo.groups : null;
  }

  // 拆分机头选项对所有卡种开放（最多 4 个机头）
  function cardMaxSplit() {
    return 4;
  }

  // ---------- 特殊规则编辑器 ----------

  const RULE_TYPES = [
    { type: 'boxMutual', label: '两卡种不能同盒', needs: 'pair' },
    { type: 'packMutual', label: '两卡种不能同包', needs: 'pair' },
    { type: 'packCap', label: '某卡种每包最多N张', needs: 'cap' },
    { type: 'boxCap', label: '某卡种每盒最多N张', needs: 'cap' },
    { type: 'boxExact', label: '某卡种每盒恰好N张', needs: 'exact' },
    { type: 'boxPeriodic', label: '每N盒恰好出1张（多选卡种）', needs: 'periodic' },
    { type: 'boxConditional', label: '出现某卡的盒里，其他卡按指定张数', needs: 'conditional' },
  ];

  function ruleLabel(rule) {
    if (rule.type === 'boxMutual') return `${rule.a} 和 ${rule.b} 不能同时出现在一盒`;
    if (rule.type === 'packMutual') return `${rule.a} 和 ${rule.b} 不能同时出现在一包`;
    if (rule.type === 'packCap') return `${rule.code} 每包最多 ${rule.cap} 张`;
    if (rule.type === 'boxCap') return `${rule.code} 每盒最多 ${rule.cap} 张`;
    if (rule.type === 'boxExact') return `${rule.code} 每盒恰好 ${rule.count} 张`;
    if (rule.type === 'boxPeriodic') return `每 ${rule.every} 盒恰好 ${rule.count} 张：${(rule.codes || []).join(' 或 ')}`;
    if (rule.type === 'boxConditional') {
      const sets = Object.entries(rule.set || {}).map(([code, n]) => `${code}=${n}张`).join('、');
      return `${rule.negate ? '不含' : '出现'} ${(rule.when || []).join(' 或 ')} 的盒：${sets}`;
    }
    return '';
  }

  function renderRuleEditor(product) {
    const target = $('#ruleEditor');
    const parsed = product.parsed;
    const cardOptions = parsed.cards.map(card => `<option value="${escapeHtml(card.code)}">${escapeHtml(card.code)}</option>`).join('');
    const textRules = (parsed.parsedRules || []).map(rule => `
      <div class="rule-item ${rule.types.length ? 'ok' : 'info'}">
        <span class="rule-status">${rule.types.length ? '✓ 已识别' : '· 未识别'}</span>
        <span class="rule-text">${escapeHtml(rule.text)}</span>
        <span class="rule-detail">${rule.types.length ? '配卡时将尽力执行，结果见生成后的「特殊规则执行情况」。' : '无法自动执行，仅作提示；如需执行请在下方手动添加等价规则。'}</span>
      </div>
    `).join('');
    const customRules = product.customRules.map((rule, index) => `
      <div class="rule-item ok">
        <span class="rule-status">${rule.source === '模板' ? '模板规则' : '手动规则'}</span>
        <span class="rule-text">${escapeHtml(ruleLabel(rule))}
          <button type="button" class="ghost mini" data-remove-rule="${index}" style="margin-left:10px">删除</button>
        </span>
      </div>
    `).join('');
    // 模板规则表里看不懂的行会被跳过，必须显式提示，否则那条规则等于没生效却没人知道
    const ruleIssues = (parsed.ruleIssues || []).map(text => `
      <div class="rule-item info">
        <span class="rule-status">· 已跳过</span>
        <span class="rule-text">${escapeHtml(text)}</span>
        <span class="rule-detail">这一行没有生效，请回模板「特殊规则」表改正后重新上传。</span>
      </div>
    `).join('');
    target.innerHTML = `
      ${ruleIssues ? `<div class="rule-list">${ruleIssues}</div>` : ''}
      ${textRules ? `<div class="rule-list">${textRules}</div>`
        : (product.customRules.some(rule => rule.source === '模板')
          ? '<div class="empty">规则来自模板「特殊规则」表，已自动生效，见下方列表。</div>'
          : '<div class="empty">出率表里没有特殊规则文字；可以在模板「特殊规则」表里填，或在下方手动添加。</div>')}
      ${customRules ? `<div class="rule-list" style="margin-top:8px">${customRules}</div>` : ''}
      <div class="rule-form">
        <select id="ruleType">${RULE_TYPES.map(item => `<option value="${item.type}">${item.label}</option>`).join('')}</select>
        <span id="rulePairFields">
          <select id="ruleCardA">${cardOptions}</select>
          <span class="subtle">和</span>
          <select id="ruleCardB">${cardOptions}</select>
        </span>
        <span id="ruleCapFields" style="display:none">
          <select id="ruleCardC">${cardOptions}</select>
          <span class="subtle">最多</span>
          <input id="ruleCapN" type="number" min="0" step="1" value="1" style="width:70px">
          <span class="subtle">张</span>
        </span>
        <span id="ruleExactFields" style="display:none">
          <select id="ruleCardD">${cardOptions}</select>
          <span class="subtle">每盒恰好</span>
          <input id="ruleExactN" type="number" min="0" step="1" value="1" style="width:70px">
          <span class="subtle">张</span>
        </span>
        <span id="rulePeriodicFields" style="display:none">
          <span class="subtle">每</span>
          <input id="rulePeriodEvery" type="number" min="1" step="1" value="5" style="width:64px">
          <span class="subtle">盒恰好</span>
          <input id="rulePeriodCount" type="number" min="1" step="1" value="1" style="width:64px">
          <span class="subtle">张，卡种（按住 Ctrl/⌘ 多选）</span>
          <select id="rulePeriodCodes" multiple size="3" style="min-width:150px">${cardOptions}</select>
        </span>
        <span id="ruleCondFields" style="display:none">
          <span class="subtle">出现</span>
          <select id="ruleCondWhen" multiple size="3" style="min-width:130px">${cardOptions}</select>
          <span class="subtle">的盒里：</span>
          <select id="ruleCondCode">${cardOptions}</select>
          <span class="subtle">＝</span>
          <input id="ruleCondN" type="number" min="0" step="1" value="1" style="width:64px">
          <span class="subtle">张</span>
          <button id="addCondItemButton" type="button" class="ghost mini">＋ 再加一项</button>
          <span id="ruleCondPending" class="subtle"></span>
        </span>
        <button id="addRuleButton" type="button" class="ghost">＋ 添加规则</button>
      </div>
    `;
    const typeSelect = $('#ruleType');
    const condPending = {};
    const syncFields = () => {
      const meta = RULE_TYPES.find(item => item.type === typeSelect.value);
      $('#rulePairFields').style.display = meta.needs === 'pair' ? '' : 'none';
      $('#ruleCapFields').style.display = meta.needs === 'cap' ? '' : 'none';
      $('#ruleExactFields').style.display = meta.needs === 'exact' ? '' : 'none';
      $('#rulePeriodicFields').style.display = meta.needs === 'periodic' ? '' : 'none';
      $('#ruleCondFields').style.display = meta.needs === 'conditional' ? '' : 'none';
    };
    const selected = id => Array.from($(id).selectedOptions).map(option => option.value);
    const renderPending = () => {
      const items = Object.entries(condPending).map(([code, n]) => `${code}=${n}张`).join('、');
      $('#ruleCondPending').textContent = items ? `已加：${items}` : '';
    };
    typeSelect.addEventListener('change', syncFields);
    syncFields();
    $('#addCondItemButton').addEventListener('click', () => {
      condPending[$('#ruleCondCode').value] = Math.max(Number($('#ruleCondN').value || 0), 0);
      renderPending();
    });
    $('#addRuleButton').addEventListener('click', () => {
      const type = typeSelect.value;
      const meta = RULE_TYPES.find(item => item.type === type);
      let rule = null;
      if (meta.needs === 'pair') {
        const a = $('#ruleCardA').value;
        const b = $('#ruleCardB').value;
        if (a === b) { setStatus('请选择两个不同的卡种。', 'error'); return; }
        rule = { type, a, b };
      } else if (meta.needs === 'cap') {
        rule = { type, code: $('#ruleCardC').value, cap: Math.max(Number($('#ruleCapN').value || 0), 0) };
      } else if (meta.needs === 'exact') {
        rule = { type, code: $('#ruleCardD').value, count: Math.max(Number($('#ruleExactN').value || 0), 0) };
      } else if (meta.needs === 'periodic') {
        const codes = selected('#rulePeriodCodes');
        if (!codes.length) { setStatus('请至少选择一个卡种。', 'error'); return; }
        rule = {
          type, codes,
          every: Math.max(Number($('#rulePeriodEvery').value || 0), 1),
          count: Math.max(Number($('#rulePeriodCount').value || 0), 1),
        };
      } else {
        const when = selected('#ruleCondWhen');
        const set = { ...condPending };
        const code = $('#ruleCondCode').value;
        const n = Math.max(Number($('#ruleCondN').value || 0), 0);
        if (code) set[code] = n;
        if (!when.length || !Object.keys(set).length) { setStatus('请选择触发卡种并至少设置一项张数。', 'error'); return; }
        rule = { type, when, set };
      }
      product.customRules.push(rule);
      renderRuleEditor(product);
      markStale();
    });
    target.querySelectorAll('[data-remove-rule]').forEach(button => {
      button.addEventListener('click', () => {
        product.customRules.splice(Number(button.dataset.removeRule), 1);
        renderRuleEditor(product);
        markStale();
      });
    });
  }

  function renderHeadOrder(product) {
    const target = $('#headSetup');
    product.headOrder = Core.normalizeHeadOrder(product.parsed, product.headOrder, product.headSplit);
    const byCode = new Map(product.parsed.cards.map(card => [card.code, card]));
    const stats = headStatsFor(product);
    const cardGroups = cardGroupsFor(product);
    const groupNotes = (product.groupInfo && product.groupInfo.notes) || [];
    let groupBanner = '';
    if (cardGroups) {
      const alignment = Core.headGroupAlignment(
        product.headOrder.map(entry => (typeof entry === 'object' ? entry : { code: entry })), cardGroups);
      groupBanner = `
        <div class="rule-item ${alignment.aligned ? 'ok' : 'warn'}" style="margin-bottom:8px">
          <span class="rule-status">${alignment.aligned ? '✓ 卡位约束已启用' : '△ 机头顺序与卡位不一致'}</span>
          <span class="rule-text">${cardGroups.map(group => `${escapeHtml(group.name)}＝每包${group.quota}张`).join('　')}</span>
          <span class="rule-detail">${alignment.aligned
            ? '同组卡种每包合计固定张数，配合机头顺序把每张卡锁进对应卡位区间。'
            : `${escapeHtml(alignment.problems.join('；'))}。请把同一卡组的机头排在一起并按卡位先后排列，否则卡位范围无法保证。`}</span>
        </div>`;
    } else if (groupNotes.length) {
      groupBanner = `
        <div class="rule-item info" style="margin-bottom:8px">
          <span class="rule-status">· 卡位约束未启用</span>
          <span class="rule-detail">${escapeHtml(groupNotes.join('；'))}</span>
        </div>`;
    }
    target.innerHTML = `
      ${groupBanner}
      <div class="table-wrap">
        <table class="head-table">
          <thead><tr><th style="width:34px"></th><th style="width:70px">机头</th><th style="width:110px">卡种</th><th>卡种名称</th><th style="width:100px">每包张数</th><th style="width:120px">卡位（第几张）</th><th style="width:96px">分几个机头</th><th style="width:100px">调整顺序</th></tr></thead>
          <tbody>
            ${stats.map((stat, index) => {
              const card = byCode.get(stat.code);
              const maxSplit = cardMaxSplit();
              const currentSplit = stat.of || 1;
              const splitCell = stat.seq === 0
                ? `
                    <select data-split-code="${escapeHtml(stat.code)}" class="split-select">
                      ${Array.from({ length: maxSplit }, (_, i) => `<option value="${i + 1}" ${currentSplit === i + 1 ? 'selected' : ''}>${i + 1}个</option>`).join('')}
                    </select>`
                : `<span class="subtle">同上</span>`;
              return `
                <tr draggable="true" data-row-index="${index}">
                  <td class="drag-handle" title="拖拽调整顺序">⠿</td>
                  <td class="head-no">${stat.head}号头</td>
                  <td><strong>${escapeHtml(stat.label || stat.code)}</strong></td>
                  <td>${escapeHtml(card ? card.name : '')}</td>
                  <td>${stat.min === stat.max ? stat.min : `${stat.min}-${stat.max}`}</td>
                  <td>${stat.min === 0 && stat.max === 0 ? '—' : `第${stat.posMin}${stat.posMax > stat.posMin ? `-${stat.posMax}` : ''}张`}</td>
                  <td>${splitCell}</td>
                  <td class="head-move">
                    <button type="button" class="ghost mini" data-move-up="${index}" ${index === 0 ? 'disabled' : ''}>↑</button>
                    <button type="button" class="ghost mini" data-move-down="${index}" ${index === stats.length - 1 ? 'disabled' : ''}>↓</button>
                  </td>
                </tr>
              `;
            }).join('')}
          </tbody>
        </table>
      </div>
      <div class="subtle" style="margin-top:8px">掉卡顺序 = 机头号递增，可拖拽行或点 ↑↓ 调整。卡种可拆分到多个机头（如 R 每包2张拆两个头：一头放包首、一头放包尾，中间穿插其他卡）。</div>
    `;

    const move = (from, to) => {
      if (to < 0 || to >= product.headOrder.length || from === to) return;
      const order = product.headOrder;
      const [entry] = order.splice(from, 1);
      order.splice(to, 0, entry);
      renderHeadOrder(product);
      markStale();
    };
    target.querySelectorAll('[data-move-up]').forEach(button => {
      button.addEventListener('click', () => move(Number(button.dataset.moveUp), Number(button.dataset.moveUp) - 1));
    });
    target.querySelectorAll('[data-move-down]').forEach(button => {
      button.addEventListener('click', () => move(Number(button.dataset.moveDown), Number(button.dataset.moveDown) + 1));
    });
    target.querySelectorAll('[data-split-code]').forEach(select => {
      select.addEventListener('change', () => {
        product.headSplit[select.dataset.splitCode] = Number(select.value);
        renderHeadOrder(product);
        markStale();
      });
    });

    // 拖拽排序
    let dragFrom = -1;
    target.querySelectorAll('tr[data-row-index]').forEach(row => {
      row.addEventListener('dragstart', event => {
        dragFrom = Number(row.dataset.rowIndex);
        event.dataTransfer.effectAllowed = 'move';
        row.classList.add('dragging-row');
      });
      row.addEventListener('dragend', () => row.classList.remove('dragging-row'));
      row.addEventListener('dragover', event => {
        event.preventDefault();
        event.dataTransfer.dropEffect = 'move';
        row.classList.add('drag-over');
      });
      row.addEventListener('dragleave', () => row.classList.remove('drag-over'));
      row.addEventListener('drop', event => {
        event.preventDefault();
        row.classList.remove('drag-over');
        const to = Number(row.dataset.rowIndex);
        if (dragFrom >= 0) move(dragFrom, to);
        dragFrom = -1;
      });
    });
  }

  function renderBoxTypes(product) {
    const target = $('#boxTypes');
    const cardOptions = product.parsed.cards.map(card => ({ code: card.code, label: `${card.code} ${card.name}` }));
    const emptyHint = `
      <div class="empty">
        未配置分组。生成时将根据出率<strong>自动拆分箱型</strong>并精确闭合，无需手动填写。<br>
        仅当某些特殊卡（如现编卡）只能出现在部分箱中时，才需要添加分组：指定每组箱数和包含的特殊卡种。
      </div>
    `;
    target.innerHTML = `
      ${product.boxTypes.length ? '' : emptyHint}
      <div class="box-type-list">
        ${product.boxTypes.map((box, index) => `
          <div class="box-type" data-box-row="${index}">
            <div class="box-fields">
              <label>箱型名称<input data-field="name" value="${escapeHtml(box.name)}"></label>
              <label>箱数<input data-field="caseCount" type="number" min="0" step="1" value="${escapeHtml(box.caseCount)}"></label>
              <button type="button" class="ghost" data-remove-box="${index}">删除箱型</button>
            </div>
            <div class="subtle" style="margin-bottom:6px">该箱型包含的特殊卡种：</div>
            <div class="checkbox-grid">
              ${cardOptions.map(card => `
                <label class="check">
                  <input type="checkbox" value="${escapeHtml(card.code)}" ${box.includes.includes(card.code) ? 'checked' : ''}>
                  <span>${escapeHtml(card.label)}</span>
                </label>
              `).join('')}
            </div>
          </div>
        `).join('')}
      </div>
      <div style="margin-top:12px; display:flex; align-items:center; gap:14px;">
        <button id="addBoxType" type="button" class="ghost">＋ 添加特殊卡分组</button>
        <span id="boxTotalHint" class="box-total"></span>
      </div>
    `;

    $('#addBoxType').addEventListener('click', () => {
      product.boxTypes.push({ name: `箱型${'一二三四五六七八九十'[product.boxTypes.length] || product.boxTypes.length + 1}`, caseCount: 0, includes: [] });
      renderBoxTypes(product);
      markStale();
    });
    target.querySelectorAll('[data-remove-box]').forEach(button => {
      button.addEventListener('click', () => {
        product.boxTypes.splice(Number(button.dataset.removeBox), 1);
        renderBoxTypes(product);
        markStale();
      });
    });
    // 输入只更新状态，不重绘 → 不丢焦点
    target.querySelectorAll('[data-box-row]').forEach(row => {
      const index = Number(row.dataset.boxRow);
      row.querySelector('[data-field="name"]').addEventListener('input', event => {
        product.boxTypes[index].name = event.target.value.trim();
        markStale();
      });
      row.querySelector('[data-field="caseCount"]').addEventListener('input', event => {
        product.boxTypes[index].caseCount = Number(event.target.value || 0);
        updateBoxTotalHint();
        markStale();
      });
      row.querySelectorAll('.checkbox-grid input[type="checkbox"]').forEach(input => {
        input.addEventListener('change', () => {
          product.boxTypes[index].includes = Array.from(row.querySelectorAll('.checkbox-grid input:checked')).map(item => item.value);
          markStale();
        });
      });
    });
    updateBoxTotalHint();
  }

  // ---------- 生成与结果 ----------

  function generatePlan() {
    const product = activeProduct();
    if (!product) return;
    setStatus('正在生成配卡方案...', 'info');
    try {
      product.plan = Core.buildPlan(product.parsed, product.boxTypes, {
        headOrder: product.headOrder,
        headSplit: product.headSplit,
        customRules: product.customRules,
      });
      product.stale = false;
      renderHeadOrder(product);
      renderResults(product);
      updateStaleUI();
      if (product.plan.ok) {
        setStatus('配卡方案生成成功，所有校验通过。', 'ok');
      } else {
        setStatus('生成未通过，请查看校验结果中的错误提示。', 'error');
      }
      const section = $('#validationSection');
      if (section) section.scrollIntoView({ behavior: 'smooth', block: 'start' });
    } catch (error) {
      setStatus(error.message || String(error), 'error');
    }
  }

  function renderResults(product) {
    const plan = product.plan;
    if (!plan) {
      $('#validation').innerHTML = '<div class="empty">点击「生成配卡方案」后显示。</div>';
      $('#allocation').innerHTML = '';
      $('#matrixPreview').innerHTML = '';
      $('#qcPreview').innerHTML = '<div class="empty">生成配卡方案后显示质检表格。</div>';
      return;
    }
    renderValidation(plan);
    renderAllocation(plan);
    renderMatrixPreview(plan);
    renderQcPreview(plan);
  }

  // ---------- 质检表格预览 ----------

  function qcSheetTable(rows) {
    const maxCols = rows.reduce((max, row) => Math.max(max, row.length), 0);
    const body = rows.map(row => {
      if (!row.length) return `<tr class="qc-gap"><td colspan="${maxCols}"></td></tr>`;
      const isTitle = row.length === 1 && text(row[0]).length > 12;
      if (isTitle) return `<tr class="qc-title"><td colspan="${maxCols}">${escapeHtml(text(row[0]))}</td></tr>`;
      const cells = row.map(cell => `<td>${escapeHtml(text(cell))}</td>`).join('');
      return `<tr>${cells}${'<td></td>'.repeat(Math.max(maxCols - row.length, 0))}</tr>`;
    }).join('');
    return `<div class="matrix-scroll"><table class="qc-table"><tbody>${body}</tbody></table></div>`;
  }

  function renderQcPreview(plan) {
    const target = $('#qcPreview');
    if (!plan.ok) {
      target.innerHTML = '<div class="empty">校验通过后显示质检表格。</div>';
      return;
    }
    const pre = Core.buildQcPreCheckData(plan);
    const summaries = pre.sheets.filter(sheet => sheet.name.startsWith('配卡概率汇总'));
    const boxSheets = pre.sheets.filter(sheet => sheet.name.startsWith('盒级记录'));
    const block = (title, subtitle, sheets, open) => sheets.length ? `
      <div class="matrix-block">
        <details class="matrix-details" ${open ? 'open' : ''}>
          <summary>${escapeHtml(title)}<span class="subtle">${escapeHtml(subtitle)}</span></summary>
          ${sheets.map(sheet => `
            <h3 class="sub-title" style="margin-top:10px">${escapeHtml(sheet.name)}</h3>
            ${qcSheetTable(sheet.rows)}
          `).join('')}
        </details>
      </div>` : '';
    target.innerHTML = [
      block('① 配卡概率汇总表', `抽检 1~2 箱，按卡种核对理论/实际张数${summaries.length > 1 ? ` · ${summaries.length} 个箱型各一张` : ''}`, summaries, true),
      block('② 盒级逐包出卡记录表', `逐包拆检 + 出卡比率汇总 + 盒级质量检查 · 按盒型去重，共 ${boxSheets.length} 张`, boxSheets, false),
    ].join('');
  }

  function exportQcPre() {
    const product = activeProduct();
    if (!product || !product.plan) return;
    const workbook = sheetsToWorkbook(Core.buildQcPreCheckData(product.plan));
    const name = (product.parsed.spec.productName || '产品').replace(/[\\/?*\[\]:]/g, '');
    XLSX.writeFile(workbook, `${name} 大货生产前总配卡方案验证.xlsx`);
    setStatus('已导出大货生产前总配卡方案验证 Excel。', 'ok');
  }

  function renderValidation(plan) {
    const checkItems = plan.checks.map(check => `
      <div class="check-item ${check.ok ? 'ok' : 'bad'}" title="${escapeHtml(check.detail)}">
        <span class="mark">${check.ok ? '✓' : '✗'}</span>
        <span>${escapeHtml(check.name)}</span>
      </div>
    `).join('');
    const issueItems = plan.issues.map(item => `
      <div class="issue ${escapeHtml(item.severity)}">
        <b>${item.severity === 'error' ? '阻断' : item.severity === 'warning' ? '提醒' : '提示'} · ${escapeHtml(item.title)}</b>
        <span>${escapeHtml(item.detail)}</span>
      </div>
    `).join('');
    const ruleItems = (plan.ruleReport || []).map(item => `
      <div class="rule-item ${item.recognized ? (item.ok ? 'ok' : 'warn') : 'info'}">
        <span class="rule-status">${item.recognized ? (item.ok ? '✓ 已执行' : '△ 未完全执行') : '· 仅提示'}</span>
        <span class="rule-text">${escapeHtml(item.text)}</span>
        <span class="rule-detail">${escapeHtml(item.detail)}</span>
      </div>
    `).join('');
    const groupItems = (plan.groupReport || []).map(group => `
      <div class="rule-item ${group.ok ? 'ok' : 'warn'}">
        <span class="rule-status">${group.ok ? '✓' : '△'} ${escapeHtml(group.name)}</span>
        <span class="rule-text">每包固定 ${group.quota} 张</span>
        <span class="rule-detail">${group.members.map(member =>
          `${escapeHtml(member.code)} 实际${(member.actualShare * 100).toFixed(2)}%（目标${(member.targetShare * 100).toFixed(2)}%）`).join('；')}</span>
      </div>
    `).join('');
    $('#validation').innerHTML = `
      ${checkItems ? `<div class="check-list">${checkItems}</div>` : ''}
      ${groupItems ? `<h3 class="sub-title">卡组配比执行情况<span class="hint">组内实际份额 vs 出率表目标份额（1% 容差）</span></h3><div class="rule-list">${groupItems}</div>` : ''}
      ${ruleItems ? `<h3 class="sub-title">特殊规则执行情况<span class="hint">特殊规则尽力执行，不阻断生成</span></h3><div class="rule-list">${ruleItems}</div>` : ''}
      ${plan.issues.length ? `<div class="issue-list">${issueItems}</div>` : ''}
      ${!checkItems && !plan.issues.length ? '<div class="empty">无校验信息。</div>' : ''}
    `;
  }

  function renderAllocation(plan) {
    if (!plan.demands.length) {
      $('#allocation').innerHTML = '<div class="empty">分配未生成（存在阻断错误）。</div>';
      return;
    }
    const rows = Core.buildAllocationRows(plan);
    const header = rows[0];
    const emptyIndex = rows.findIndex(row => !row.length);
    const dataRows = rows.slice(1, emptyIndex < 0 ? rows.length : emptyIndex);
    const typeCount = plan.boxTypes.length;
    const typeStart = 4;
    const specialSet = new Set(plan.specialCodes || []);
    const bodyHtml = dataRows.map((row, rowIdx) => {
      const isTotal = rowIdx === dataRows.length - 1;
      const typeValues = row.slice(typeStart, typeStart + typeCount).map(Number);
      const differs = !isTotal && typeValues.length > 1 && Math.min(...typeValues) !== Math.max(...typeValues);
      const cells = row.map((cell, colIdx) => {
        const isTypeCol = colIdx >= typeStart && colIdx < typeStart + typeCount;
        const classes = [];
        if (colIdx >= 2) classes.push('num');
        if (isTypeCol && differs) classes.push('diff');
        let content = escapeHtml(formatNumber(cell));
        if (colIdx === 0 && !isTotal && specialSet.has(String(cell))) content += '<span class="badge">特殊卡</span>';
        return `<td class="${classes.join(' ')}">${content}</td>`;
      }).join('');
      return `<tr class="${isTotal ? 'total-row' : ''}">${cells}</tr>`;
    }).join('');
    const compositionNames = Object.keys(plan.compositions || {});
    const compositionHtml = compositionNames.length ? `
      <h3 class="sub-title">包型统计<span class="hint">每种包内组合的出现数量，用于核对概率执行</span></h3>
      <div class="composition-grid">
        ${compositionNames.map(name => `
          <div class="composition-block">
            <div class="composition-name">${escapeHtml(name)}</div>
            <table>
              <thead><tr><th>包内组合</th><th style="width:80px">包数/箱</th><th style="width:80px">约合每盒</th></tr></thead>
              <tbody>
                ${plan.compositions[name].map(item => `
                  <tr>
                    <td class="pattern">${escapeHtml(item.pattern)}</td>
                    <td class="num">${escapeHtml(String(item.packs))}</td>
                    <td class="num">${escapeHtml(String(Math.round(item.perInnerBox * 100) / 100))}</td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        `).join('')}
      </div>
    ` : '';
    $('#allocation').innerHTML = `
      <div class="table-wrap">
        <table class="alloc-table">
          <thead><tr>${header.map((cell, colIdx) => `<th class="${colIdx >= typeStart && colIdx < typeStart + typeCount ? 'type-col' : ''}">${escapeHtml(cell)}</th>`).join('')}</tr></thead>
          <tbody>${bodyHtml}</tbody>
        </table>
      </div>
      ${compositionHtml}
    `;
  }

  function renderMatrixPreview(plan) {
    const target = $('#matrixPreview');
    if (!plan.ok) {
      target.innerHTML = '<div class="empty">校验通过后显示完整发卡矩阵。</div>';
      return;
    }
    const ppb = Math.round(Number(plan.parsed.spec.packsPerBox) || 1);
    const headCount = plan.headOrder.length;
    target.innerHTML = plan.boxTypes.map((box, boxIdx) => {
      const rows = Core.buildBoxSheetRows(plan.parsed, box, plan.headOrder);
      const headerRow = rows[3] || [];
      const codeRow = rows[4] || [];
      const dataRows = rows.slice(5);
      const bodyHtml = dataRows.map((row, rowIdx) => {
        const isTotal = rowIdx === dataRows.length - 1;
        const innerBox = Math.floor(rowIdx / ppb);
        const rowClasses = [];
        if (isTotal) rowClasses.push('total-row');
        else {
          if (rowIdx % ppb === 0 && rowIdx > 0) rowClasses.push('box-start');
          if (innerBox % 2 === 1) rowClasses.push('box-alt');
        }
        const cells = row.map((cell, colIdx) => {
          const isHeadCol = colIdx >= 3 && colIdx < 3 + headCount;
          let cls = '';
          if (colIdx < 3) cls = 'dim';
          else if (isHeadCol) cls = (cell === '' || cell === 0) ? 'cell-empty' : 'cell-val';
          else if (colIdx === row.length - 1) cls = 'drop-order';
          const content = isHeadCol && (cell === '' || cell === 0) && !isTotal ? '·' : escapeHtml(text(cell));
          return `<td class="${cls}">${content}</td>`;
        }).join('');
        return `<tr class="${rowClasses.join(' ')}">${cells}</tr>`;
      }).join('');
      return `
        <div class="matrix-block">
          <details class="matrix-details" ${boxIdx === 0 ? 'open' : ''}>
            <summary>
              ${escapeHtml(box.name)}
              <span class="subtle">${escapeHtml(box.caseCount)} 箱 · 每箱 ${dataRows.length - 1} 包${box.includes.length ? ` · 特殊卡：${escapeHtml(box.includes.join('+'))}` : ''}</span>
            </summary>
            <div class="matrix-scroll">
              <table>
                <thead>
                  <tr>${headerRow.map(cell => `<th>${escapeHtml(cell)}</th>`).join('')}</tr>
                  <tr>${codeRow.map(cell => `<th>${escapeHtml(cell)}</th>`).join('')}</tr>
                </thead>
                <tbody>${bodyHtml}</tbody>
              </table>
            </div>
          </details>
        </div>
      `;
    }).join('');
  }

  // ---------- 文件与导出 ----------

  async function handleFileInput(event) {
    const file = event.target.files && event.target.files[0];
    await handleFile(file);
    event.target.value = '';
  }

  async function handleFile(file) {
    if (!file) return;
    if (!/\.(xlsx|xls)$/i.test(file.name)) {
      setStatus('请上传 .xlsx 或 .xls 文件。', 'error');
      return;
    }
    try {
      setStatus('正在读取 Excel...', 'info');
      const buffer = await file.arrayBuffer();
      const workbook = XLSX.read(buffer, { type: 'array', cellFormula: true, cellDates: false });
      const parsed = Core.parseWorkbook(workbook, XLSX);
      const product = makeProduct(parsed, file.name);
      state.products.push(product);
      state.activeId = product.id;
      renderTabs();
      renderProduct();
      setStatus(`已读取：${file.name}，可直接点击「生成配卡方案」。`, 'ok');
    } catch (error) {
      setStatus(error.message || String(error), 'error');
    }
  }

  function sheetsToWorkbook(data) {
    const workbook = XLSX.utils.book_new();
    for (const sheet of data.sheets) {
      const ws = XLSX.utils.aoa_to_sheet(sheet.rows);
      ws['!cols'] = buildCols(sheet.rows);
      // 质检表的计算列写成 Excel 公式（QC 填入实际数后自动算偏差）
      for (const item of sheet.formulas || []) {
        ws[item.cell] = { t: item.t || 'n', f: item.f, v: item.v === undefined ? 0 : item.v };
      }
      XLSX.utils.book_append_sheet(workbook, ws, sheet.name);
    }
    return workbook;
  }

  function buildCols(rows) {
    const maxCols = rows.reduce((max, row) => Math.max(max, row.length), 0);
    const widths = [];
    for (let c = 0; c < maxCols; c++) {
      let width = 8;
      for (const row of rows.slice(0, 80)) {
        width = Math.max(width, text(row[c]).length + 2);
      }
      widths.push({ wch: Math.min(width, 18) });
    }
    return widths;
  }

  function exportPlan() {
    const product = activeProduct();
    if (!product || !product.plan) return;
    const data = Core.buildWorkbookData(product.plan);
    const workbook = sheetsToWorkbook(data);
    const name = (product.parsed.spec.productName || '产品').replace(/[\\/?*\[\]:]/g, '');
    XLSX.writeFile(workbook, `${name} 配卡方案.xlsx`);
    setStatus('已导出配卡方案 Excel。', 'ok');
  }

  function renderTemplatePresets() {
    const select = $('#templatePreset');
    if (!select) return;
    select.innerHTML = Core.templatePresetNames()
      .map(item => `<option value="${escapeHtml(item.key)}">${escapeHtml(item.label)}</option>`).join('');
  }

  function exportStandardTemplate() {
    const preset = ($('#templatePreset') || {}).value || '通用';
    const data = Core.buildStandardTemplateData(preset);
    const label = (Core.templatePresetNames().find(item => item.key === preset) || {}).label || preset;
    XLSX.writeFile(sheetsToWorkbook(data), data.fileName || '发卡线配率标准输入模板.xlsx');
    setStatus(preset === '通用'
      ? '已下载标准输入模板，请按模板填写后上传。'
      : `已下载「${label}」：卡位和特殊规则已填好，补上各卡种数量即可上传。`, 'ok');
  }

  function boot() {
    $('#rateFile').addEventListener('change', handleFileInput);
    $('#addProductButton').addEventListener('click', () => $('#rateFile').click());
    renderTemplatePresets();
    $('#templateButton').addEventListener('click', exportStandardTemplate);
    $('#generateButton').addEventListener('click', generatePlan);
    $('#exportButton').addEventListener('click', exportPlan);
    $('#exportQcPreButton').addEventListener('click', exportQcPre);

    // 空状态：点击/拖拽上传
    const dropZone = $('#dropZone');
    dropZone.addEventListener('click', event => {
      if (event.target.id === 'heroTemplateLink') return;
      $('#rateFile').click();
    });
    $('#heroTemplateLink').addEventListener('click', event => {
      event.stopPropagation();
      exportStandardTemplate();
    });
    ['dragenter', 'dragover'].forEach(name => document.addEventListener(name, event => {
      event.preventDefault();
      dropZone.classList.add('dragging');
    }));
    ['dragleave', 'drop'].forEach(name => document.addEventListener(name, event => {
      event.preventDefault();
      if (name === 'dragleave' && event.relatedTarget) return;
      dropZone.classList.remove('dragging');
    }));
    document.addEventListener('drop', event => {
      const file = event.dataTransfer && event.dataTransfer.files && event.dataTransfer.files[0];
      if (file) handleFile(file);
    });

    renderTabs();
    renderProduct();
  }

  document.addEventListener('DOMContentLoaded', boot);
})();
