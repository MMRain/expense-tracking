(function () {
  'use strict';

  const U = window.Utils;
  const store = new window.LedgerStore();

  const ICON_EDIT = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>';
  const ICON_TRASH = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M19 6l-1 14H6L5 6"/><path d="M10 11v6M14 11v6"/></svg>';
  const ICON_CLOSE = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>';
  const ICON_WALLET = '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 7a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7Z"/><path d="M16 12h4"/><path d="M16 12a1 1 0 1 0 2 0 1 1 0 0 0-2 0Z"/></svg>';

  const state = {
    view: 'dashboard',
    month: U.currentMonth(),
    monthData: { month: '', records: [], sha: null },
    monthLoaded: false,
    monthLoading: false,
    monthError: null,
    filters: { type: 'all', category: 'all', member: 'all', keyword: '' },
    categories: { expense: [], income: [] },
    categoriesSha: null,
    categoriesDirty: false,
    settings: { currency: '¥' },
    settingsSha: null,
    stats: { loading: false, error: null, forMonth: null, trend: [], yearRows: [], slices: [] },
    accountTotal: { loading: false, error: null, forMonth: null, valueCents: 0, hasValue: false, monthCount: 0 },
    editing: null,
    saving: false,
    mutating: false,
    exporting: false
  };

  let dom = {};
  let lastFocused = null;
  let lastAutoRefreshAt = 0;
  let softRefreshing = false;
  let accountTotalSeq = 0;

  /* ---------- 通用工具 ---------- */

  function toast(message, type, duration) {
    if (!dom.toastContainer) return;
    const node = document.createElement('div');
    node.className = 'toast ' + (type || 'info');
    node.textContent = message;
    dom.toastContainer.appendChild(node);
    while (dom.toastContainer.children.length > 4) {
      dom.toastContainer.removeChild(dom.toastContainer.firstElementChild);
    }
    window.setTimeout(function () {
      if (node.parentNode === dom.toastContainer) dom.toastContainer.removeChild(node);
    }, duration || 2800);
  }

  function friendlyError(err) {
    if (!err) return '操作失败，请稍后重试';
    if (typeof err.message === 'string' && err.message) return err.message;
    return '操作失败，请稍后重试';
  }

  function setButtonBusy(btn, busy, busyText) {
    if (!btn) return;
    if (busy) {
      if (!btn.dataset.normalText) btn.dataset.normalText = btn.textContent.trim();
      btn.disabled = true;
      if (busyText) btn.textContent = busyText;
    } else {
      btn.disabled = false;
      if (btn.dataset.normalText) {
        btn.textContent = btn.dataset.normalText;
        delete btn.dataset.normalText;
      }
    }
  }

  function setInlineStatus(el, text, kind) {
    if (!el) return;
    el.textContent = text || '';
    el.className = 'inline-status' + (kind ? ' ' + kind : '');
  }

  function showConfigResult(text, kind) {
    dom.configResult.textContent = text;
    dom.configResult.className = 'form-result' + (kind ? ' ' + kind : '');
  }

  function hideConfigResult() {
    dom.configResult.textContent = '';
    dom.configResult.className = 'form-result hidden';
  }

  /* ---------- 快捷链接（#gl=base64url(JSON)） ---------- */

  function buildQuickLink(member, token) {
    const payload = JSON.stringify({ v: 1, m: member, t: token });
    const encoded = U.utf8ToBase64(payload).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
    return window.location.href.split('#')[0] + '#gl=' + encoded;
  }

  function parseQuickLinkPayload() {
    const rawHash = String(window.location.hash || '').replace(/^#/, '');
    if (!rawHash) return { present: false };
    const match = /(?:^|&)gl=([^&]*)/.exec(rawHash);
    if (!match) return { present: false };
    const encoded = match[1];
    if (!encoded) return { present: true, error: '缺少配置内容' };
    if (!/^[A-Za-z0-9_-]+$/.test(encoded) || encoded.length > 4096) {
      return { present: true, error: '配置内容格式不正确' };
    }
    let parsed;
    try {
      let b64 = encoded.replace(/-/g, '+').replace(/_/g, '/');
      while (b64.length % 4) b64 += '=';
      parsed = JSON.parse(U.base64ToUtf8(b64));
    } catch (ignore) {
      return { present: true, error: '配置内容无法解析' };
    }
    if (!parsed || typeof parsed !== 'object' || parsed.v !== 1 ||
        typeof parsed.m !== 'string' || typeof parsed.t !== 'string') {
      return { present: true, error: '配置内容版本不匹配' };
    }
    const member = parsed.m.trim();
    const token = parsed.t.trim();
    const problem = validateConfig({ member: member, token: token });
    if (problem) return { present: true, error: problem };
    return { present: true, error: null, member: member, token: token };
  }

  function stripQuickHash() {
    try {
      if (window.history && typeof window.history.replaceState === 'function') {
        window.history.replaceState(null, document.title, window.location.href.split('#')[0]);
        return;
      }
    } catch (ignore) {}
    try { window.location.hash = ''; } catch (ignore2) {}
  }

  function importQuickConfigFromHash() {
    const parsed = parseQuickLinkPayload();
    if (!parsed.present) return null;
    stripQuickHash();
    if (parsed.error) return { error: parsed.error };
    store.saveConfig({ member: parsed.member, token: parsed.token });
    return { imported: true, member: parsed.member };
  }

  function clearQuickLink() {
    if (!dom.quicklinkValue) return;
    dom.quicklinkValue.value = '';
    dom.quicklinkValue.classList.add('hidden');
    if (dom.quicklinkCopyBtn) dom.quicklinkCopyBtn.classList.add('hidden');
    if (dom.quicklinkStatus) setInlineStatus(dom.quicklinkStatus, '', '');
  }

  async function copyToClipboard(text) {
    if (navigator.clipboard && window.isSecureContext) {
      try {
        await navigator.clipboard.writeText(text);
        return true;
      } catch (ignore) {}
    }
    if (dom.quicklinkValue) {
      try {
        dom.quicklinkValue.focus();
        dom.quicklinkValue.select();
        dom.quicklinkValue.setSelectionRange(0, text.length);
        if (document.execCommand('copy')) return true;
      } catch (ignore2) {}
    }
    return false;
  }

  function updateMonthUI() {
    if (dom.monthPicker) dom.monthPicker.value = state.month;
    if (dom.monthCaption) dom.monthCaption.textContent = '当前查看：' + U.monthLabel(state.month);
  }

  function syncChrome() {
    if (dom.setupBanner) dom.setupBanner.classList.toggle('hidden', store.hasConfig());
  }

  function resetAccountTotal(forMonth, loading) {
    accountTotalSeq++;
    state.accountTotal = {
      loading: Boolean(loading),
      error: null,
      forMonth: forMonth || state.month,
      valueCents: 0,
      hasValue: false,
      monthCount: 0
    };
  }

  // 账户总额 = 截至所选月份（含）全部月份的收入合计 − 支出合计
  async function loadAccountTotal(targetMonth) {
    const target = targetMonth || state.month;
    if (!store.hasConfig()) {
      resetAccountTotal(target, false);
      renderSummary();
      return { ok: true };
    }
    const seq = ++accountTotalSeq;
    const prev = state.accountTotal || {};
    const keep = prev.forMonth === target && prev.hasValue && !prev.error;
    state.accountTotal = {
      loading: true,
      error: null,
      forMonth: target,
      valueCents: keep ? prev.valueCents : 0,
      hasValue: Boolean(keep),
      monthCount: keep ? prev.monthCount : 0
    };
    renderSummary();
    try {
      const listed = await store.listMonths();
      if (seq !== accountTotalSeq || state.month !== target) return { ok: true };
      const months = listed.filter(function (ym) { return ym <= target; });
      if (state.month === target && state.monthLoaded && state.monthData.records &&
          state.monthData.records.length && months.indexOf(target) === -1) {
        months.push(target);
      }
      const dataList = await Promise.all(months.map(function (ym) {
        if (ym === target && state.month === target && state.monthLoaded && state.monthData.month === target) {
          return Promise.resolve({ month: ym, records: state.monthData.records });
        }
        return store.fetchMonth(ym);
      }));
      if (seq !== accountTotalSeq || state.month !== target) return { ok: true };
      let totalCents = 0;
      dataList.forEach(function (data) {
        (data.records || []).forEach(function (r) {
          if (r.type === 'income') totalCents += U.toCents(r.amount);
          else if (r.type === 'expense') totalCents -= U.toCents(r.amount);
        });
      });
      state.accountTotal = {
        loading: false,
        error: null,
        forMonth: target,
        valueCents: totalCents,
        hasValue: true,
        monthCount: months.length
      };
      renderSummary();
      return { ok: true };
    } catch (err) {
      const message = friendlyError(err);
      if (seq === accountTotalSeq && state.month === target) {
        state.accountTotal = {
          loading: false,
          error: message,
          forMonth: target,
          valueCents: 0,
          hasValue: false,
          monthCount: 0
        };
        renderSummary();
      }
      return { ok: false, error: message };
    }
  }

  function resetStateAfterConfigChange() {
    state.categories = store.getCachedCategories().categories;
    state.categoriesSha = null;
    state.categoriesDirty = false;
    state.settings = store.getCachedSettings().settings;
    state.settingsSha = null;
    state.month = U.currentMonth();
    state.monthData = { month: state.month, records: [], sha: null };
    state.monthLoaded = false;
    state.monthError = null;
    state.monthLoading = false;
    state.filters = { type: 'all', category: 'all', member: 'all', keyword: '' };
    state.stats = { loading: false, error: null, forMonth: null, trend: [], yearRows: [], slices: [] };
    resetAccountTotal(state.month, true);
    syncChrome();
    updateMonthUI();
    renderSettingsView();
  }

  function applyQuickLinkImport(result) {
    resetStateAfterConfigChange();
    renderDashboard();
    renderStats();
    toast('已从快捷链接恢复配置（记账人：' + result.member + '）', 'success');
    loadCategories(false);
    loadSettings(false);
    loadMonth();
    if (state.view === 'stats') loadStats();
  }

  /* ---------- 月度数据 ---------- */

  async function loadMonth() {
    if (!store.hasConfig()) {
      renderDashboard();
      return;
    }
    const requestedMonth = state.month;
    const cached = store.getCachedMonth(requestedMonth);
    if (cached) {
      state.monthData = cached;
      state.monthLoaded = true;
    }
    state.monthLoading = true;
    state.monthError = null;
    updateMonthUI();
    renderDashboard();
    try {
      const res = await store.fetchMonth(requestedMonth);
      if (state.month !== requestedMonth) return;
      state.monthData = res;
      state.monthLoaded = true;
      state.monthError = null;
    } catch (err) {
      if (state.month !== requestedMonth) return;
      state.monthError = friendlyError(err);
    } finally {
      if (state.month === requestedMonth) {
        state.monthLoading = false;
        renderDashboard();
      }
    }
    if (state.month !== requestedMonth) return;
    if (state.monthError) {
      accountTotalSeq++;
      state.accountTotal = {
        loading: false,
        error: state.monthError,
        forMonth: requestedMonth,
        valueCents: 0,
        hasValue: false,
        monthCount: 0
      };
      renderSummary();
      return;
    }
    await loadAccountTotal(requestedMonth);
  }

  async function softRefresh(manual) {
    if (!store.hasConfig()) {
      if (manual) toast('请先配置 GitHub 连接', 'info');
      return;
    }
    if (softRefreshing) return;
    if (state.saving || state.mutating || state.exporting) return;
    if (!dom.recordModal.classList.contains('hidden')) return;
    if (!manual && state.monthLoading) return;
    if (!manual && state.view === 'settings') return;
    const now = Date.now();
    if (!manual && now - lastAutoRefreshAt < 5000) return;
    lastAutoRefreshAt = now;
    softRefreshing = true;
    const month = state.month;
    if (manual && dom.monthRefresh) setButtonBusy(dom.monthRefresh, true, '刷新中…');
    try {
      const tasks = [
        store.fetchMonth(month),
        state.categoriesDirty ? Promise.resolve(null) : store.fetchCategories(),
        store.fetchSettings()
      ];
      const results = await Promise.allSettled(tasks);
      let totalFailure = null;
      if (state.month === month) {
        if (results[0].status === 'fulfilled') {
          state.monthData = results[0].value;
          state.monthLoaded = true;
          state.monthLoading = false;
          state.monthError = null;
        } else if (results[0].reason) {
          state.monthError = friendlyError(results[0].reason);
        }
        if (results[1].status === 'fulfilled' && results[1].value && !state.categoriesDirty) {
          state.categories = results[1].value.categories;
          state.categoriesSha = results[1].value.sha;
          renderCategoryLists();
        }
        if (results[2].status === 'fulfilled' && results[2].value) {
          state.settings = results[2].value.settings;
          state.settingsSha = results[2].value.sha;
        }
        if (state.view === 'dashboard') renderDashboard();
        if (state.view === 'stats' && state.stats.forMonth === month && !state.stats.loading) loadStats();
        if (results[0].status === 'fulfilled') {
          const totalRes = await loadAccountTotal(month);
          if (!totalRes.ok) totalFailure = totalRes.error;
        }
      }
      const failed = results.find(function (r) { return r.status === 'rejected'; });
      if (manual) {
        if (failed) toast('刷新失败：' + friendlyError(failed.reason), 'error');
        else if (totalFailure) toast('明细已刷新，但账户总额读取失败：' + totalFailure, 'error');
        else toast('已刷新为最新数据', 'success');
      }
    } finally {
      softRefreshing = false;
      if (manual && dom.monthRefresh) setButtonBusy(dom.monthRefresh, false);
    }
  }

  function setMonth(ym) {
    if (!U.isValidMonth(ym)) return;
    if (ym === state.month && state.monthLoaded) {
      if (state.view === 'stats') loadStats();
      return;
    }
    state.month = ym;
    state.monthData = { month: ym, records: [], sha: null };
    state.monthLoaded = false;
    state.monthLoading = false;
    state.monthError = null;
    resetAccountTotal(ym, store.hasConfig());
    updateMonthUI();
    renderDashboard();
    if (state.view === 'stats') loadStats();
    if (store.hasConfig()) loadMonth();
  }

  /* ---------- GitHub 配置 ---------- */

  async function loadCategories(notify) {
    if (!store.hasConfig()) return;
    try {
      const res = await store.fetchCategories();
      state.categories = res.categories;
      state.categoriesSha = res.sha;
      state.categoriesDirty = false;
      renderCategoryLists();
      renderDashboard();
      if (state.view === 'stats' && state.stats.forMonth) renderStats();
    } catch (err) {
      if (notify) toast('分类读取失败：' + friendlyError(err), 'error');
    }
  }

  async function loadSettings(notify) {
    if (!store.hasConfig()) return;
    try {
      const res = await store.fetchSettings();
      state.settings = res.settings;
      state.settingsSha = res.sha;
      if (dom.settingsCurrency) dom.settingsCurrency.value = state.settings.currency;
      renderDashboard();
      if (state.view === 'stats' && state.stats.forMonth) renderStats();
    } catch (err) {
      if (notify) toast('偏好设置读取失败：' + friendlyError(err), 'error');
    }
  }

  function readConfigForm() {
    const target = window.LedgerTarget;
    return {
      owner: target.owner,
      repo: target.repo,
      branch: target.branch,
      dataDir: target.dataDir,
      member: dom.cfgMember.value.trim(),
      token: dom.cfgToken.value.trim()
    };
  }

  function validateConfig(cfg) {
    if (!cfg.member) return '请填写记账人名称（显示在每笔账单上）';
    if (cfg.member.length > 20) return '记账人名称不能超过 20 个字符';
    if (/[\u0000-\u001f\u007f]/.test(cfg.member)) return '记账人名称包含不可用字符';
    if (!cfg.token) return '请填写 GitHub Personal Access Token';
    if (/\s/.test(cfg.token)) return 'Token 中不应包含空白字符';
    return null;
  }

  function updateSettingsControls() {
    const configured = store.hasConfig();
    if (dom.categoriesSaveBtn) dom.categoriesSaveBtn.disabled = !configured;
    if (dom.settingsSaveBtn) dom.settingsSaveBtn.disabled = !configured;
    const exportBtns = [dom.exportMonthJson, dom.exportMonthCsv, dom.exportAllJson, dom.exportAllCsv];
    exportBtns.forEach(function (btn) {
      if (btn) btn.disabled = !configured || state.exporting;
    });
  }

  /* ---------- 视图渲染：设置 ---------- */

  function renderSettingsView(keepConfigResult) {
    const cfg = store.getConfig();
    dom.cfgMember.value = cfg.member || '';
    dom.cfgToken.value = cfg.token;
    dom.cfgToken.type = 'password';
    dom.cfgTokenToggle.textContent = '显示';
    if (!keepConfigResult) hideConfigResult();
    const dir = window.LedgerTarget.dataDir;
    dom.categoriesPath.textContent = dir + '/categories.json';
    dom.settingsPath.textContent = dir + '/settings.json';
    dom.settingsCurrency.value = state.settings.currency;
    renderCategoryLists();
    updateSettingsControls();
    setInlineStatus(dom.settingsStatus, '', '');
    setInlineStatus(dom.exportStatus, '', '');
    clearQuickLink();
  }

  function renderCategoryLists() {
    ['expense', 'income'].forEach(function (type) {
      const ul = type === 'expense' ? dom.expenseCategories : dom.incomeCategories;
      const list = state.categories[type] || [];
      if (!list.length) {
        ul.innerHTML = '<li class="category-empty">暂无分类</li>';
        return;
      }
      ul.innerHTML = list.map(function (c) {
        const color = U.normalizeColor(c.color, '#64748b');
        const name = U.escapeHtml(c.name);
        return '<li class="category-item">' +
          '<span class="category-swatch" style="background:' + color + '"></span>' +
          '<span class="category-item-name" title="' + name + '">' + name + '</span>' +
          '<button type="button" class="icon-btn" data-action="delete-category" data-cat-type="' + type + '" data-cat-name="' + name + '" aria-label="删除分类 ' + name + '" title="删除分类">' + ICON_CLOSE + '</button>' +
          '</li>';
      }).join('');
    });
    updateCategoryStatus();
  }

  function updateCategoryStatus() {
    if (!store.hasConfig()) {
      setInlineStatus(dom.categoriesStatus, '请先配置 GitHub 连接后再保存', '');
    } else if (state.categoriesDirty) {
      setInlineStatus(dom.categoriesStatus, '有未保存的修改', '');
    } else {
      setInlineStatus(dom.categoriesStatus, '', '');
    }
  }

  function removeCategory(type, name) {
    if (type !== 'expense' && type !== 'income') return;
    const list = state.categories[type] || [];
    const next = list.filter(function (c) { return c.name !== name; });
    if (next.length === list.length) return;
    state.categories[type] = next;
    state.categoriesDirty = true;
    if (state.filters.category === name) state.filters.category = 'all';
    renderCategoryLists();
    renderDashboard();
    toast('已从分类列表移除，点击「保存分类」后生效', 'info');
  }

  async function saveCategoriesToGitHub() {
    if (!store.hasConfig()) {
      toast('请先配置 GitHub 连接', 'error');
      return;
    }
    setButtonBusy(dom.categoriesSaveBtn, true, '保存中…');
    setInlineStatus(dom.categoriesStatus, '正在写入 categories.json…', '');
    try {
      const res = await store.saveCategories(state.categories, state.categoriesSha);
      state.categories = res.categories;
      state.categoriesSha = res.sha;
      state.categoriesDirty = false;
      renderCategoryLists();
      setInlineStatus(dom.categoriesStatus, '分类已保存到 GitHub', 'success');
      renderDashboard();
      if (state.view === 'stats' && state.stats.forMonth) renderStats();
      toast('分类已保存', 'success');
    } catch (err) {
      setInlineStatus(dom.categoriesStatus, '保存失败：' + friendlyError(err), 'error');
      toast('分类保存失败：' + friendlyError(err), 'error');
    } finally {
      setButtonBusy(dom.categoriesSaveBtn, false);
      updateSettingsControls();
    }
  }

  /* ---------- 视图渲染：明细 ---------- */

  function renderSummary() {
    const loaded = state.monthLoaded;
    const records = state.monthData.records || [];
    let incomeCents = 0;
    let expenseCents = 0;
    records.forEach(function (r) {
      if (r.type === 'income') incomeCents += U.toCents(r.amount);
      else if (r.type === 'expense') expenseCents += U.toCents(r.amount);
    });
    const currency = state.settings.currency;
    dom.summaryIncome.textContent = loaded ? U.formatMoney(U.centsToAmount(incomeCents), currency) : '—';
    dom.summaryExpense.textContent = loaded ? U.formatMoney(U.centsToAmount(expenseCents), currency) : '—';

    const total = state.accountTotal || {};
    const totalCurrent = total.forMonth === state.month;
    const totalLoading = totalCurrent && total.loading && !total.hasValue;
    const totalError = totalCurrent && Boolean(total.error);
    if (totalError) {
      dom.summaryBalance.textContent = '—';
      dom.summaryBalance.classList.remove('income', 'expense');
      dom.summaryBalance.title = total.error;
      dom.summaryCount.textContent = '账户总额读取失败，点刷新重试';
      dom.summaryCount.classList.add('error');
      dom.summaryCount.title = total.error;
    } else if (totalCurrent && total.hasValue) {
      dom.summaryBalance.textContent = U.formatMoney(U.centsToAmount(total.valueCents), currency);
      dom.summaryBalance.classList.toggle('income', total.valueCents > 0);
      dom.summaryBalance.classList.toggle('expense', total.valueCents < 0);
      dom.summaryBalance.title = '截至 ' + U.monthLabel(state.month) + ' 的全部收入 − 全部支出（含历史结余）';
      dom.summaryCount.textContent = (loaded ? '本月 ' + records.length + ' 笔 · ' : '') + '截至 ' + U.monthLabel(state.month);
      dom.summaryCount.classList.remove('error');
      dom.summaryCount.title = dom.summaryBalance.title;
    } else if (totalLoading || (store.hasConfig() && !totalError)) {
      dom.summaryBalance.textContent = '—';
      dom.summaryBalance.classList.remove('income', 'expense');
      dom.summaryBalance.title = '';
      dom.summaryCount.textContent = store.hasConfig() ? '正在汇总历史…' : '';
      dom.summaryCount.classList.remove('error');
      dom.summaryCount.title = '';
    } else {
      dom.summaryBalance.textContent = '—';
      dom.summaryBalance.classList.remove('income', 'expense');
      dom.summaryBalance.title = '';
      dom.summaryCount.textContent = '';
      dom.summaryCount.classList.remove('error');
      dom.summaryCount.title = '';
    }
  }

  function populateFilterCategories() {
    const names = [];
    const seen = Object.create(null);
    ['expense', 'income'].forEach(function (type) {
      (state.categories[type] || []).forEach(function (c) {
        if (c && c.name && !seen[c.name]) {
          seen[c.name] = true;
          names.push(c.name);
        }
      });
    });
    if (state.filters.category !== 'all' && !seen[state.filters.category]) {
      state.filters.category = 'all';
    }
    dom.filterCategory.innerHTML = '<option value="all">全部分类</option>' + names.map(function (name) {
      const safe = U.escapeHtml(name);
      return '<option value="' + safe + '">' + safe + '</option>';
    }).join('');
    dom.filterCategory.value = state.filters.category;
  }

  function populateFilterMembers() {
    const names = [];
    const seen = Object.create(null);
    (state.monthData.records || []).forEach(function (r) {
      const name = r.user || '未注明';
      if (!seen[name]) {
        seen[name] = true;
        names.push(name);
      }
    });
    if (state.filters.member !== 'all' && !seen[state.filters.member]) {
      state.filters.member = 'all';
    }
    names.sort(function (a, b) { return a.localeCompare(b, 'zh-CN'); });
    dom.filterMember.innerHTML = '<option value="all">全部记账人</option>' + names.map(function (name) {
      const safe = U.escapeHtml(name);
      return '<option value="' + safe + '">' + safe + '</option>';
    }).join('');
    dom.filterMember.value = state.filters.member;
  }

  function syncFilterControls() {
    dom.filterType.value = state.filters.type;
    dom.filterKeyword.value = state.filters.keyword;
    dom.filterCategory.value = state.filters.category;
    if (dom.filterMember) dom.filterMember.value = state.filters.member;
  }

  function getFilteredRecords() {
    const records = state.monthData.records || [];
    const keyword = state.filters.keyword.trim().toLowerCase();
    return records.filter(function (r) {
      if (state.filters.type !== 'all' && r.type !== state.filters.type) return false;
      if (state.filters.category !== 'all' && r.category !== state.filters.category) return false;
      if (state.filters.member !== 'all' && (r.user || '未注明') !== state.filters.member) return false;
      if (keyword) {
        const hay = (r.category + ' ' + (r.note || '')).toLowerCase();
        if (hay.indexOf(keyword) === -1) return false;
      }
      return true;
    });
  }

  function renderRecords() {
    const area = dom.recordsArea;
    if (!store.hasConfig()) {
      area.innerHTML = '<div class="state-box">' +
        '<div class="state-icon">' + ICON_WALLET + '</div>' +
        '<h3>填写共享 Token 与记账人名称</h3>' +
        '<p>数据仓库已固定为 MMRain / expense-tracking-data。在设置页填写记账人名称与 Token 后即可开始共同记账，每笔记录会标注记账人。</p>' +
        '<button type="button" class="btn btn-primary" data-view="settings">去配置</button>' +
        '</div>';
      return;
    }

    if (state.monthError && !state.monthLoaded) {
      area.innerHTML = '<div class="state-box error-box">' +
        '<h3>加载失败</h3>' +
        '<p>' + U.escapeHtml(state.monthError) + '</p>' +
        '<button type="button" class="btn" data-action="retry-month">重试</button>' +
        '</div>';
      return;
    }

    if (!state.monthLoaded) {
      area.innerHTML = '<div class="skeleton-list" aria-label="加载中">' +
        '<div class="skeleton skeleton-row"></div>' +
        '<div class="skeleton skeleton-row"></div>' +
        '<div class="skeleton skeleton-row"></div>' +
        '</div>';
      return;
    }

    const allRecords = state.monthData.records || [];
    const filtered = getFilteredRecords();
    const currency = state.settings.currency;
    let html = '';

    if (state.monthError) {
      html += '<div class="offline-banner" role="status"><span>⚠️</span><span>' + U.escapeHtml(state.monthError) + '（当前显示本地缓存）</span>' +
        '<button type="button" class="btn btn-sm btn-ghost" data-action="retry-month">重试</button></div>';
    }

    if (!allRecords.length) {
      html += '<div class="state-box">' +
        '<div class="state-icon">' + ICON_WALLET + '</div>' +
        '<h3>' + U.escapeHtml(U.monthLabel(state.month)) + '还没有记录</h3>' +
        '<p>点击「记一笔」添加第一条收支记录，数据会直接保存到 GitHub 仓库。</p>' +
        '<button type="button" class="btn btn-primary" data-action="open-add">＋ 记一笔</button>' +
        '</div>';
      area.innerHTML = html;
      return;
    }

    if (!filtered.length) {
      html += '<div class="state-box">' +
        '<h3>没有符合条件的记录</h3>' +
        '<p>可以调整类型、分类或搜索关键词，或者重置筛选条件。</p>' +
        '<button type="button" class="btn" data-action="reset-filters">重置筛选</button>' +
        '</div>';
      area.innerHTML = html;
      return;
    }

    const sorted = filtered.slice().sort(function (a, b) {
      return String(b.date).localeCompare(String(a.date)) || String(b.createdAt || '').localeCompare(String(a.createdAt || ''));
    });
    const groups = new Map();
    sorted.forEach(function (r) {
      if (!groups.has(r.date)) groups.set(r.date, []);
      groups.get(r.date).push(r);
    });

    groups.forEach(function (list, date) {
      let dayIncome = 0;
      let dayExpense = 0;
      list.forEach(function (r) {
        if (r.type === 'income') dayIncome += U.toCents(r.amount);
        else dayExpense += U.toCents(r.amount);
      });
      const parts = [];
      if (dayIncome > 0) parts.push('收入 +' + U.formatMoney(U.centsToAmount(dayIncome), currency));
      if (dayExpense > 0) parts.push('支出 -' + U.formatMoney(U.centsToAmount(dayExpense), currency));

      html += '<div class="day-group">';
      html += '<div class="day-head"><span class="day-date">' + U.escapeHtml(U.dateLabel(date)) + '</span>' +
        '<span class="day-total">' + U.escapeHtml(parts.join(' · ')) + '</span></div>';

      list.forEach(function (r) {
        const color = U.colorForCategory(r.category, state.categories);
        const sign = r.type === 'income' ? '+' : '-';
        const amountText = sign + U.formatMoney(r.amount, currency);
        const safeId = U.escapeHtml(r.id);
        const safeNote = r.note ? U.escapeHtml(r.note) : '';
        html += '<div class="record-row">' +
          '<span class="record-dot" style="background:' + color + '"></span>' +
          '<div class="record-main">' +
            '<div class="record-title">' +
              '<span class="record-category">' + U.escapeHtml(r.category) + '</span>' +
              '<span class="record-type-tag">' + (r.type === 'income' ? '收入' : '支出') + '</span>' +
              '<span class="record-user-tag" title="记账人">' + U.escapeHtml(r.user || '未注明') + '</span>' +
            '</div>' +
            (r.note ? '<p class="record-note" title="' + safeNote + '">' + safeNote + '</p>' : '') +
          '</div>' +
          '<span class="record-amount ' + r.type + '">' + U.escapeHtml(amountText) + '</span>' +
          '<div class="record-actions">' +
            '<button type="button" class="icon-btn" data-action="edit" data-id="' + safeId + '" aria-label="编辑记录" title="编辑"' + (state.mutating ? ' disabled' : '') + '>' + ICON_EDIT + '</button>' +
            '<button type="button" class="icon-btn danger" data-action="delete" data-id="' + safeId + '" aria-label="删除记录" title="删除"' + (state.mutating ? ' disabled' : '') + '>' + ICON_TRASH + '</button>' +
          '</div>' +
        '</div>';
      });
      html += '</div>';
    });

    area.innerHTML = html;
  }

  function renderDashboard() {
    if (!dom.viewDashboard) return;
    renderSummary();
    populateFilterCategories();
    populateFilterMembers();
    syncFilterControls();
    renderRecords();
  }

  function resetFilters() {
    state.filters = { type: 'all', category: 'all', member: 'all', keyword: '' };
    syncFilterControls();
    renderRecords();
  }

  /* ---------- 视图渲染：统计 ---------- */

  async function loadStats() {
    const month = state.month;
    if (!store.hasConfig()) {
      state.stats = { loading: false, error: null, forMonth: month, trend: [], yearRows: [], slices: [] };
      renderStats();
      return;
    }
    state.stats = { loading: true, error: null, forMonth: month, trend: [], yearRows: [], slices: [] };
    renderStats();
    try {
      const listed = await store.listMonths();
      const trendMonths = [];
      for (let i = 5; i >= 0; i--) trendMonths.push(U.addMonths(month, -i));
      const needSet = new Set();
      trendMonths.forEach(function (m) {
        if (listed.indexOf(m) !== -1 || m === month) needSet.add(m);
      });
      const yearPrefix = month.slice(0, 4);
      listed.forEach(function (m) {
        if (m.indexOf(yearPrefix) === 0) needSet.add(m);
      });
      const entries = Array.from(needSet);
      const monthMap = {};
      const results = await Promise.all(entries.map(async function (ym) {
        try {
          return [ym, await store.fetchMonth(ym)];
        } catch (err) {
          if (ym === month) throw err;
          return [ym, null];
        }
      }));
      results.forEach(function (pair) {
        if (pair[1]) monthMap[pair[0]] = pair[1];
      });
      let current = monthMap[month];
      if (!current) {
        current = await store.fetchMonth(month);
        monthMap[month] = current;
      }
      if (state.month !== month) return;

      const trend = trendMonths.map(function (ym) {
        const data = monthMap[ym];
        let incomeCents = 0;
        let expenseCents = 0;
        if (data) {
          data.records.forEach(function (r) {
            if (r.type === 'income') incomeCents += U.toCents(r.amount);
            else expenseCents += U.toCents(r.amount);
          });
        }
        return {
          ym: ym,
          income: U.centsToAmount(incomeCents),
          expense: U.centsToAmount(expenseCents)
        };
      });

      const yearMonthsSet = new Set();
      listed.forEach(function (m) {
        if (m.indexOf(yearPrefix) === 0) yearMonthsSet.add(m);
      });
      if (month.indexOf(yearPrefix) === 0) yearMonthsSet.add(month);
      const yearRows = Array.from(yearMonthsSet).sort().map(function (ym) {
        const data = monthMap[ym];
        let incomeCents = 0;
        let expenseCents = 0;
        let count = 0;
        if (data) {
          count = data.records.length;
          data.records.forEach(function (r) {
            if (r.type === 'income') incomeCents += U.toCents(r.amount);
            else expenseCents += U.toCents(r.amount);
          });
        }
        return {
          ym: ym,
          count: count,
          income: U.centsToAmount(incomeCents),
          expense: U.centsToAmount(expenseCents),
          balance: U.centsToAmount(incomeCents - expenseCents)
        };
      }).filter(function (row) {
        return row.count > 0 || row.ym === month;
      });

      const catCents = new Map();
      current.records.forEach(function (r) {
        if (r.type !== 'expense') return;
        catCents.set(r.category, (catCents.get(r.category) || 0) + U.toCents(r.amount));
      });
      const slices = Array.from(catCents.entries()).map(function (entry) {
        return {
          label: entry[0],
          value: U.centsToAmount(entry[1]),
          color: U.colorForCategory(entry[0], state.categories)
        };
      });

      state.stats = { loading: false, error: null, forMonth: month, trend: trend, yearRows: yearRows, slices: slices };
      if (state.month === month) renderStats();
    } catch (err) {
      if (state.month !== month) return;
      state.stats = { loading: false, error: friendlyError(err), forMonth: month, trend: [], yearRows: [], slices: [] };
      renderStats();
    }
  }

  function renderStats() {
    if (!dom.statsContent) return;
    if (!store.hasConfig()) {
      dom.statsContent.innerHTML = '<div class="state-box">' +
        '<h3>还没有连接账本</h3>' +
        '<p>填写 Token 与记账人名称后即可查看月度收支趋势、分类占比与年度汇总。</p>' +
        '<button type="button" class="btn btn-primary" data-view="settings">去配置</button>' +
        '</div>';
      return;
    }
    if (state.stats.loading) {
      dom.statsContent.innerHTML = '<div class="stats-loading">' +
        '<div class="stats-grid"><div class="skeleton skeleton-card"></div><div class="skeleton skeleton-card"></div></div>' +
        '<div class="skeleton skeleton-card"></div>' +
        '</div>';
      return;
    }
    if (state.stats.error) {
      dom.statsContent.innerHTML = '<div class="state-box error-box">' +
        '<h3>统计数据加载失败</h3>' +
        '<p>' + U.escapeHtml(state.stats.error) + '</p>' +
        '<button type="button" class="btn" data-action="retry-stats">重试</button>' +
        '</div>';
      return;
    }

    const currency = state.settings.currency;
    const stats = state.stats;
    const year = state.month.slice(0, 4);
    const startLabel = U.monthLabel(U.addMonths(state.month, -5));

    let rowsHtml = '';
    let totalIncomeCents = 0;
    let totalExpenseCents = 0;
    let totalCount = 0;
    stats.yearRows.forEach(function (row) {
      totalIncomeCents += U.toCents(row.income);
      totalExpenseCents += U.toCents(row.expense);
      totalCount += row.count;
      rowsHtml += '<tr>' +
        '<td>' + U.escapeHtml(U.monthLabel(row.ym)) + '</td>' +
        '<td>' + row.count + '</td>' +
        '<td class="income">' + U.escapeHtml(U.formatMoney(row.income, currency)) + '</td>' +
        '<td class="expense">' + U.escapeHtml(U.formatMoney(row.expense, currency)) + '</td>' +
        '<td>' + U.escapeHtml(U.formatMoney(row.balance, currency)) + '</td>' +
        '</tr>';
    });
    const tableHtml = stats.yearRows.length
      ? '<div class="table-wrap"><table class="year-table">' +
          '<thead><tr><th>月份</th><th>笔数</th><th>收入</th><th>支出</th><th>结余</th></tr></thead>' +
          '<tbody>' + rowsHtml + '</tbody>' +
          '<tfoot><tr>' +
            '<th>合计</th><th>' + totalCount + '</th>' +
            '<th class="income">' + U.escapeHtml(U.formatMoney(U.centsToAmount(totalIncomeCents), currency)) + '</th>' +
            '<th class="expense">' + U.escapeHtml(U.formatMoney(U.centsToAmount(totalExpenseCents), currency)) + '</th>' +
            '<th>' + U.escapeHtml(U.formatMoney(U.centsToAmount(totalIncomeCents - totalExpenseCents), currency)) + '</th>' +
          '</tr></tfoot>' +
        '</table></div>'
      : '<div class="chart-empty">该年度暂无记录</div>';

    dom.statsContent.innerHTML =
      '<div class="stats-grid">' +
        '<section class="card chart-card">' +
          '<h2>近 6 个月收支趋势</h2>' +
          '<p class="chart-desc">' + U.escapeHtml(startLabel) + ' 至 ' + U.escapeHtml(U.monthLabel(state.month)) + '</p>' +
          '<div id="trend-chart" class="chart-box"></div>' +
        '</section>' +
        '<section class="card chart-card">' +
          '<h2>' + U.escapeHtml(U.monthLabel(state.month)) + ' 支出分类占比</h2>' +
          '<p class="chart-desc">按支出金额统计</p>' +
          '<div id="category-donut" class="chart-box"></div>' +
        '</section>' +
      '</div>' +
      '<section class="card chart-card">' +
        '<h2>' + U.escapeHtml(year) + ' 年度汇总</h2>' +
        '<p class="chart-desc">按月统计当年已有记录的月份</p>' +
        tableHtml +
      '</section>';

    const trendEl = document.getElementById('trend-chart');
    const donutEl = document.getElementById('category-donut');
    if (trendEl) window.Charts.renderTrend(trendEl, stats.trend, { currency: currency });
    if (donutEl) window.Charts.renderDonut(donutEl, stats.slices, { currency: currency });
  }

  /* ---------- 记一笔 / 编辑 / 删除 ---------- */

  function getRecordType() {
    const checked = dom.recordForm.querySelector('input[name="record-type"]:checked');
    return checked ? checked.value : 'expense';
  }

  function setRecordType(type) {
    const value = type === 'income' ? 'income' : 'expense';
    dom.recordForm.querySelectorAll('input[name="record-type"]').forEach(function (radio) {
      radio.checked = radio.value === value;
    });
  }

  function populateCategoryOptions(type, keepCategory) {
    const list = (state.categories[type] || []).map(function (c) { return c.name; });
    const names = list.slice();
    if (keepCategory && names.indexOf(keepCategory) === -1) names.unshift(keepCategory);
    if (!names.length) {
      dom.recordCategory.innerHTML = '<option value="">暂无分类，请先到设置页添加</option>';
      dom.recordCategory.value = '';
      return;
    }
    dom.recordCategory.innerHTML = names.map(function (name) {
      const safe = U.escapeHtml(name);
      return '<option value="' + safe + '">' + safe + '</option>';
    }).join('');
    dom.recordCategory.value = keepCategory && names.indexOf(keepCategory) !== -1 ? keepCategory : names[0];
  }

  function defaultRecordDate() {
    const current = U.currentMonth();
    if (state.month === current) return U.todayLocalISO();
    const parts = state.month.split('-').map(Number);
    const daysInMonth = new Date(parts[0], parts[1], 0).getDate();
    const day = Math.min(new Date().getDate(), daysInMonth);
    return state.month + '-' + U.pad2(day);
  }

  function showRecordError(message) {
    dom.recordError.textContent = message;
    dom.recordError.classList.remove('hidden');
  }

  function clearRecordError() {
    dom.recordError.textContent = '';
    dom.recordError.classList.add('hidden');
  }

  function openRecordModal(record) {
    if (!store.hasConfig()) {
      toast('请先在设置页填写 Token 与记账人名称', 'info');
      switchView('settings');
      return;
    }
    if (state.mutating) return;
    lastFocused = document.activeElement;
    const isEdit = Boolean(record);
    state.editing = isEdit ? { id: record.id, month: state.month, original: Object.assign({}, record) } : null;
    dom.recordModalTitle.textContent = isEdit ? '编辑记录' : '记一笔';
    dom.recordSaveBtn.textContent = '保存';
    dom.recordSaveBtn.classList.remove('is-busy');
    clearRecordError();
    if (dom.recordMemberHint) {
      dom.recordMemberHint.textContent = isEdit
        ? '记账人：' + (record.user || '未注明') + '（编辑不会改变原记账人）'
        : '记账人：' + store.getConfig().member;
    }
    const data = record || { type: 'expense', category: '', amount: '', date: defaultRecordDate(), note: '' };
    setRecordType(data.type);
    populateCategoryOptions(data.type, data.category);
    dom.recordAmount.value = record ? String(record.amount) : '';
    dom.recordDate.value = data.date;
    dom.recordNote.value = data.note || '';
    dom.recordModal.classList.remove('hidden');
    window.setTimeout(function () {
      if (isEdit) dom.recordAmount.focus();
      else dom.recordAmount.focus();
      if (dom.recordAmount.select) dom.recordAmount.select();
    }, 30);
  }

  function closeRecordModal() {
    if (state.saving) return;
    dom.recordModal.classList.add('hidden');
    state.editing = null;
    clearRecordError();
    if (lastFocused && typeof lastFocused.focus === 'function') {
      try { lastFocused.focus(); } catch (ignore) {}
    }
    lastFocused = null;
  }

  function validateRecordFields(fields) {
    if (!fields.category) return '请选择分类（如没有分类请先到设置页添加）';
    if (fields.amount == null) return '请输入大于 0 且最多两位小数的金额';
    if (!U.isValidDate(fields.date)) return '请选择有效的日期';
    if (fields.note.length > 120) return '备注不能超过 120 个字符';
    if (!fields.user) return '请先在设置页填写记账人名称';
    return null;
  }

  async function persistRecord(fields) {
    const editing = state.editing;
    if (!editing) {
      const targetMonth = fields.date.slice(0, 7);
      const latest = await store.fetchMonth(targetMonth);
      const newRecord = {
        id: U.uid(fields.date),
        type: fields.type,
        category: fields.category,
        amount: fields.amount,
        date: fields.date,
        note: fields.note,
        user: fields.user || '未注明',
        createdAt: U.nowISO()
      };
      const saved = await store.saveMonth(targetMonth, {
        sha: latest.sha,
        records: latest.records.concat([newRecord])
      });
      const switched = targetMonth !== state.month;
      state.month = targetMonth;
      state.monthData = saved;
      state.monthLoaded = true;
      state.monthLoading = false;
      state.monthError = null;
      updateMonthUI();
      renderDashboard();
      loadAccountTotal(targetMonth);
      if (state.view === 'stats') loadStats();
      if (switched) {
        toast('已保存到 ' + U.monthLabel(targetMonth) + '，已切换到该月份', 'info');
        return;
      }
      renderDashboard();
      return;
    }

    const oldMonth = editing.month;
    const newMonth = fields.date.slice(0, 7);
    const updated = Object.assign({}, editing.original, {
      type: fields.type,
      category: fields.category,
      amount: fields.amount,
      date: fields.date,
      note: fields.note,
      user: editing.original.user || fields.user || '未注明',
      updatedAt: U.nowISO()
    });

    if (oldMonth === newMonth) {
      const latest = await store.fetchMonth(oldMonth);
      if (!latest.records.some(function (r) { return r.id === editing.id; })) {
        throw new window.GitHubError('原记录已不存在，可能已在其他设备删除，请刷新后重试', 0, 'not_found');
      }
      const records = latest.records.map(function (r) {
        return r.id === editing.id ? updated : r;
      });
      const saved = await store.saveMonth(oldMonth, { sha: latest.sha, records: records });
      state.monthData = saved;
      state.monthLoaded = true;
      state.monthError = null;
      renderDashboard();
      loadAccountTotal(oldMonth);
      return;
    }

    const latestOld = await store.fetchMonth(oldMonth);
    if (!latestOld.records.some(function (r) { return r.id === editing.id; })) {
      throw new window.GitHubError('原记录已不存在，可能已在其他设备删除，请刷新后重试', 0, 'not_found');
    }
    const latestNew = await store.fetchMonth(newMonth);
    const oldRecordsAfter = latestOld.records.filter(function (r) { return r.id !== editing.id; });
    const newRecordsAfter = latestNew.records.concat([updated]);
    const savedNew = await store.saveMonth(newMonth, { sha: latestNew.sha, records: newRecordsAfter });
    try {
      await store.saveMonth(oldMonth, { sha: latestOld.sha, records: oldRecordsAfter });
    } catch (err) {
      try {
        await store.saveMonth(newMonth, { sha: savedNew.sha, records: latestNew.records });
      } catch (ignore) {}
      throw err;
    }
    state.month = newMonth;
    state.monthData = savedNew;
    state.monthLoaded = true;
    state.monthLoading = false;
    state.monthError = null;
    updateMonthUI();
    renderDashboard();
    loadAccountTotal(newMonth);
    if (state.view === 'stats') loadStats();
    toast('记录已移至 ' + U.monthLabel(newMonth), 'info');
  }

  async function handleRecordSubmit(event) {
    event.preventDefault();
    if (state.saving) return;
    const wasEditing = Boolean(state.editing);
    const fields = {
      type: getRecordType(),
      category: dom.recordCategory.value.trim(),
      amount: U.parseAmount(dom.recordAmount.value),
      date: dom.recordDate.value,
      note: dom.recordNote.value.trim(),
      user: store.getConfig().member
    };
    const problem = validateRecordFields(fields);
    if (problem) {
      showRecordError(problem);
      return;
    }
    clearRecordError();
    state.saving = true;
    setButtonBusy(dom.recordSaveBtn, true, '保存中…');
    try {
      let lastErr = null;
      let saved = false;
      for (let attempt = 0; attempt < 3 && !saved; attempt++) {
        try {
          await persistRecord(fields);
          saved = true;
        } catch (err) {
          lastErr = err;
          if (!window.isGitHubConflict(err) || attempt === 2) throw err;
          showRecordError('数据刚被其他人更新，正在自动合并重试…');
        }
      }
      if (!saved && lastErr) throw lastErr;
      state.saving = false;
      dom.recordModal.classList.add('hidden');
      state.editing = null;
      if (lastFocused && typeof lastFocused.focus === 'function') {
        try { lastFocused.focus(); } catch (ignore) {}
      }
      lastFocused = null;
      toast(wasEditing ? '记录已更新' : '已记一笔', 'success');
    } catch (err) {
      showRecordError(friendlyError(err));
    } finally {
      state.saving = false;
      setButtonBusy(dom.recordSaveBtn, false);
    }
  }

  async function deleteRecord(record) {
    if (state.mutating) return;
    const currency = state.settings.currency;
    const confirmed = window.confirm('确定删除「' + record.category + ' ' + U.formatMoney(record.amount, currency) + '」这条记录吗？此操作会在 GitHub 仓库产生一次提交。');
    if (!confirmed) return;
    state.mutating = true;
    renderRecords();
    try {
      let deleted = false;
      let missing = false;
      for (let attempt = 0; attempt < 3 && !deleted && !missing; attempt++) {
        const latest = await store.fetchMonth(state.month);
        if (!latest.records.some(function (r) { return r.id === record.id; })) {
          state.monthData = latest;
          state.monthLoaded = true;
          state.monthError = null;
          missing = true;
          break;
        }
        const records = latest.records.filter(function (r) { return r.id !== record.id; });
        try {
          const saved = await store.saveMonth(state.month, { sha: latest.sha, records: records });
          state.monthData = saved;
          state.monthLoaded = true;
          state.monthError = null;
          deleted = true;
        } catch (err) {
          if (!window.isGitHubConflict(err) || attempt === 2) throw err;
        }
      }
      if (missing) toast('记录已不存在，可能已在其他设备删除', 'info');
      else if (deleted) toast('记录已删除', 'success');
    } catch (err) {
      toast('删除失败：' + friendlyError(err), 'error');
    } finally {
      state.mutating = false;
      renderDashboard();
      loadAccountTotal(state.month);
      if (state.view === 'stats') loadStats();
    }
  }

  /* ---------- 导出 ---------- */

  function recordsToCsv(records) {
    const sorted = records.slice().sort(function (a, b) {
      return String(a.date).localeCompare(String(b.date)) || String(a.createdAt || '').localeCompare(String(b.createdAt || ''));
    });
    const header = ['日期', '记账人', '类型', '分类', '金额', '备注', '创建时间'].join(',');
    const rows = sorted.map(function (r) {
      return [
        r.date,
        r.user || '未注明',
        r.type === 'income' ? '收入' : '支出',
        r.category,
        Number(r.amount).toFixed(2),
        r.note || '',
        U.formatIsoForCsv(r.createdAt)
      ].map(U.csvEscape).join(',');
    });
    return '\uFEFF' + [header].concat(rows).join('\r\n') + '\r\n';
  }

  async function handleExport(kind) {
    if (state.exporting) return;
    if (!store.hasConfig()) {
      toast('请先配置 GitHub 连接', 'error');
      return;
    }
    state.exporting = true;
    updateSettingsControls();
    setInlineStatus(dom.exportStatus, '正在读取数据…', '');
    try {
      if (kind === 'month-json' || kind === 'month-csv') {
        const data = await store.fetchMonth(state.month);
        if (kind === 'month-json') {
          const content = JSON.stringify({ month: state.month, records: data.records }, null, 2) + '\n';
          U.downloadFile('ledger-' + state.month + '.json', content, 'application/json;charset=utf-8');
          setInlineStatus(dom.exportStatus, '已导出 ' + state.month + '.json', 'success');
        } else {
          U.downloadFile('ledger-' + state.month + '.csv', recordsToCsv(data.records), 'text/csv;charset=utf-8');
          setInlineStatus(dom.exportStatus, '已导出 ' + state.month + '.csv', 'success');
        }
      } else {
        setInlineStatus(dom.exportStatus, '正在读取全部月份数据…', '');
        const all = await store.fetchAllMonths();
        const months = Object.keys(all).sort();
        if (!months.length) {
          setInlineStatus(dom.exportStatus, '仓库中还没有任何记账数据', '');
          return;
        }
        if (kind === 'all-json') {
          const payload = { exportedAt: U.nowISO(), months: all };
          U.downloadFile('ledger-all-' + U.todayLocalISO() + '.json', JSON.stringify(payload, null, 2) + '\n', 'application/json;charset=utf-8');
          setInlineStatus(dom.exportStatus, '已导出全部月份 JSON（' + months.length + ' 个月）', 'success');
        } else {
          let records = [];
          months.forEach(function (ym) { records = records.concat(all[ym].records); });
          U.downloadFile('ledger-all-' + U.todayLocalISO() + '.csv', recordsToCsv(records), 'text/csv;charset=utf-8');
          setInlineStatus(dom.exportStatus, '已导出全部月份 CSV（' + months.length + ' 个月）', 'success');
        }
      }
      toast('导出完成', 'success');
    } catch (err) {
      setInlineStatus(dom.exportStatus, '导出失败：' + friendlyError(err), 'error');
      toast('导出失败：' + friendlyError(err), 'error');
    } finally {
      state.exporting = false;
      updateSettingsControls();
    }
  }

  /* ---------- 导航与事件 ---------- */

  function switchView(view) {
    if (view !== 'dashboard' && view !== 'stats' && view !== 'settings') view = 'dashboard';
    state.view = view;
    dom.navBtns.forEach(function (btn) {
      const active = btn.dataset.view === view;
      btn.classList.toggle('is-active', active);
      if (active) btn.setAttribute('aria-current', 'page');
      else btn.removeAttribute('aria-current');
    });
    dom.viewDashboard.classList.toggle('hidden', view !== 'dashboard');
    dom.viewStats.classList.toggle('hidden', view !== 'stats');
    dom.viewSettings.classList.toggle('hidden', view !== 'settings');
    dom.monthBar.classList.toggle('hidden', view === 'settings');
    if (view === 'stats') {
      renderStats();
      loadStats();
    } else if (view === 'settings') {
      renderSettingsView();
    } else {
      renderDashboard();
    }
  }

  function handleAction(action, el) {
    switch (action) {
      case 'retry-month':
        loadMonth();
        break;
      case 'retry-stats':
        loadStats();
        break;
      case 'open-add':
        openRecordModal();
        break;
      case 'reset-filters':
        resetFilters();
        break;
      case 'edit': {
        const id = el.dataset.id;
        const rec = (state.monthData.records || []).find(function (r) { return r.id === id; });
        if (rec) openRecordModal(rec);
        break;
      }
      case 'delete': {
        const id = el.dataset.id;
        const rec = (state.monthData.records || []).find(function (r) { return r.id === id; });
        if (rec) deleteRecord(rec);
        break;
      }
      case 'delete-category':
        removeCategory(el.dataset.catType, el.dataset.catName);
        break;
      default:
        break;
    }
  }

  function cacheDom() {
    dom = {
      navBtns: Array.prototype.slice.call(document.querySelectorAll('.nav-btn')),
      viewDashboard: document.getElementById('view-dashboard'),
      viewStats: document.getElementById('view-stats'),
      viewSettings: document.getElementById('view-settings'),
      setupBanner: document.getElementById('setup-banner'),
      monthBar: document.getElementById('month-bar'),
      monthPicker: document.getElementById('month-picker'),
      monthCaption: document.getElementById('month-caption'),
      monthPrev: document.getElementById('month-prev'),
      monthNext: document.getElementById('month-next'),
      monthCurrent: document.getElementById('month-current'),
      monthRefresh: document.getElementById('month-refresh'),
      btnAdd: document.getElementById('btn-add'),
      summaryIncome: document.getElementById('summary-income'),
      summaryExpense: document.getElementById('summary-expense'),
      summaryBalance: document.getElementById('summary-balance'),
      summaryCount: document.getElementById('summary-count'),
      filterType: document.getElementById('filter-type'),
      filterCategory: document.getElementById('filter-category'),
      filterMember: document.getElementById('filter-member'),
      filterKeyword: document.getElementById('filter-keyword'),
      filterReset: document.getElementById('filter-reset'),
      recordsArea: document.getElementById('records-area'),
      statsContent: document.getElementById('stats-content'),
      cfgMember: document.getElementById('cfg-member'),
      cfgToken: document.getElementById('cfg-token'),
      cfgTokenToggle: document.getElementById('cfg-token-toggle'),
      configForm: document.getElementById('config-form'),
      configSaveBtn: document.getElementById('config-save'),
      configTestBtn: document.getElementById('config-test'),
      configResult: document.getElementById('config-result'),
      quicklinkGenerateBtn: document.getElementById('quicklink-generate'),
      quicklinkCopyBtn: document.getElementById('quicklink-copy'),
      quicklinkValue: document.getElementById('quicklink-value'),
      quicklinkStatus: document.getElementById('quicklink-status'),
      categoriesPath: document.getElementById('categories-path'),
      settingsPath: document.getElementById('settings-path'),
      categoryAddForm: document.getElementById('category-add-form'),
      categoryType: document.getElementById('category-type'),
      categoryName: document.getElementById('category-name'),
      categoryColor: document.getElementById('category-color'),
      expenseCategories: document.getElementById('expense-categories'),
      incomeCategories: document.getElementById('income-categories'),
      categoriesSaveBtn: document.getElementById('categories-save'),
      categoriesStatus: document.getElementById('categories-status'),
      settingsForm: document.getElementById('settings-form'),
      settingsCurrency: document.getElementById('settings-currency'),
      settingsSaveBtn: document.getElementById('settings-save'),
      settingsStatus: document.getElementById('settings-status'),
      exportMonthJson: document.getElementById('export-month-json'),
      exportMonthCsv: document.getElementById('export-month-csv'),
      exportAllJson: document.getElementById('export-all-json'),
      exportAllCsv: document.getElementById('export-all-csv'),
      exportStatus: document.getElementById('export-status'),
      clearLocalBtn: document.getElementById('clear-local'),
      recordModal: document.getElementById('record-modal'),
      recordModalTitle: document.getElementById('record-modal-title'),
      recordClose: document.getElementById('record-close'),
      recordForm: document.getElementById('record-form'),
      recordAmount: document.getElementById('record-amount'),
      recordDate: document.getElementById('record-date'),
      recordCategory: document.getElementById('record-category'),
      recordNote: document.getElementById('record-note'),
      recordError: document.getElementById('record-error'),
      recordMemberHint: document.getElementById('record-member-hint'),
      recordCancel: document.getElementById('record-cancel'),
      recordSaveBtn: document.getElementById('record-save'),
      toastContainer: document.getElementById('toast-container')
    };
  }

  function bindEvents() {
    document.addEventListener('click', function (event) {
      const target = event.target;
      if (!(target instanceof Element)) return;
      const viewBtn = target.closest('[data-view]');
      if (viewBtn) {
        switchView(viewBtn.dataset.view);
        return;
      }
      const actionEl = target.closest('[data-action]');
      if (actionEl) {
        handleAction(actionEl.dataset.action, actionEl);
      }
    });

    dom.monthPrev.addEventListener('click', function () { setMonth(U.addMonths(state.month, -1)); });
    dom.monthNext.addEventListener('click', function () { setMonth(U.addMonths(state.month, 1)); });
    dom.monthCurrent.addEventListener('click', function () { setMonth(U.currentMonth()); });
    dom.monthRefresh.addEventListener('click', function () { softRefresh(true); });
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'visible') softRefresh(false);
    });
    window.addEventListener('focus', function () { softRefresh(false); });
    dom.monthPicker.addEventListener('change', function () {
      const value = dom.monthPicker.value;
      if (U.isValidMonth(value)) setMonth(value);
      else dom.monthPicker.value = state.month;
    });

    dom.btnAdd.addEventListener('click', function () { openRecordModal(); });

    dom.filterType.addEventListener('change', function () {
      state.filters.type = dom.filterType.value;
      renderRecords();
    });
    dom.filterCategory.addEventListener('change', function () {
      state.filters.category = dom.filterCategory.value;
      renderRecords();
    });
    dom.filterMember.addEventListener('change', function () {
      state.filters.member = dom.filterMember.value;
      renderRecords();
    });
    dom.filterKeyword.addEventListener('input', function () {
      state.filters.keyword = dom.filterKeyword.value;
      renderRecords();
    });
    dom.filterReset.addEventListener('click', resetFilters);

    dom.recordForm.addEventListener('submit', handleRecordSubmit);
    dom.recordClose.addEventListener('click', closeRecordModal);
    dom.recordCancel.addEventListener('click', closeRecordModal);
    dom.recordModal.addEventListener('click', function (event) {
      if (event.target === dom.recordModal && !state.saving) closeRecordModal();
    });
    dom.recordForm.querySelectorAll('input[name="record-type"]').forEach(function (radio) {
      radio.addEventListener('change', function () {
        if (radio.checked) {
          populateCategoryOptions(radio.value);
          clearRecordError();
        }
      });
    });
    document.addEventListener('keydown', function (event) {
      if (event.key === 'Escape' && !dom.recordModal.classList.contains('hidden') && !state.saving) {
        closeRecordModal();
      }
    });

    dom.cfgTokenToggle.addEventListener('click', function () {
      const isPassword = dom.cfgToken.type === 'password';
      dom.cfgToken.type = isPassword ? 'text' : 'password';
      dom.cfgTokenToggle.textContent = isPassword ? '隐藏' : '显示';
    });

    dom.configForm.addEventListener('submit', async function (event) {
      event.preventDefault();
      const values = readConfigForm();
      const problem = validateConfig(values);
      if (problem) {
        showConfigResult(problem, 'error');
        return;
      }
      store.saveConfig(values);
      resetStateAfterConfigChange();
      showConfigResult('配置已保存，正在测试连接并读取数据…', '');
      setButtonBusy(dom.configSaveBtn, true, '保存中…');
      try {
        const info = await store.client.testConnection();
        showConfigResult('连接成功：' + info.fullName + '（' + (info.isPrivate ? '私有' : '公开') + '仓库，分支 ' + values.branch + '）', 'success');
        await Promise.allSettled([loadCategories(true), loadSettings(true)]);
        await loadMonth();
        if (state.monthError) {
          showConfigResult('连接成功，但读取 ' + state.month + '.json 失败：' + state.monthError, 'error');
        } else {
          toast('GitHub 配置已保存', 'success');
        }
        renderSettingsView(true);
      } catch (err) {
        showConfigResult('配置已保存，但连接失败：' + friendlyError(err), 'error');
        await loadMonth();
      } finally {
        setButtonBusy(dom.configSaveBtn, false);
        updateSettingsControls();
      }
    });

    dom.quicklinkGenerateBtn.addEventListener('click', function () {
      const values = readConfigForm();
      const problem = validateConfig(values);
      if (problem) {
        clearQuickLink();
        setInlineStatus(dom.quicklinkStatus, problem, 'error');
        return;
      }
      dom.quicklinkValue.value = buildQuickLink(values.member, values.token);
      dom.quicklinkValue.classList.remove('hidden');
      dom.quicklinkCopyBtn.classList.remove('hidden');
      setInlineStatus(dom.quicklinkStatus, '已生成快捷链接，请复制并保存到微信收藏（链接含 Token，勿外传）', '');
      try {
        dom.quicklinkValue.focus();
        dom.quicklinkValue.select();
      } catch (ignore) {}
    });

    dom.quicklinkCopyBtn.addEventListener('click', async function () {
      const link = dom.quicklinkValue.value;
      if (!link) {
        setInlineStatus(dom.quicklinkStatus, '请先生成快捷链接', 'error');
        return;
      }
      const ok = await copyToClipboard(link);
      if (ok) {
        setInlineStatus(dom.quicklinkStatus, '已复制快捷链接，请粘贴保存到微信收藏 / 书签', 'success');
        toast('快捷链接已复制', 'success');
      } else {
        setInlineStatus(dom.quicklinkStatus, '复制失败，请长按上方链接手动全选复制', 'error');
        try {
          dom.quicklinkValue.focus();
          dom.quicklinkValue.select();
        } catch (ignore) {}
      }
    });

    dom.cfgMember.addEventListener('input', clearQuickLink);
    dom.cfgToken.addEventListener('input', clearQuickLink);

    window.addEventListener('hashchange', function () {
      const result = importQuickConfigFromHash();
      if (!result) return;
      if (result.error) {
        toast('快捷链接无效：' + result.error, 'error');
        return;
      }
      applyQuickLinkImport(result);
    });

    dom.configTestBtn.addEventListener('click', async function () {
      const values = readConfigForm();
      const problem = validateConfig(values);
      if (problem) {
        showConfigResult(problem, 'error');
        return;
      }
      setButtonBusy(dom.configTestBtn, true, '测试中…');
      showConfigResult('正在测试连接…', '');
      try {
        const client = new window.GitHubClient(values);
        const info = await client.testConnection();
        showConfigResult('连接成功：' + info.fullName + '（' + (info.isPrivate ? '私有' : '公开') + '仓库，分支 ' + values.branch + '）', 'success');
      } catch (err) {
        showConfigResult('连接失败：' + friendlyError(err), 'error');
      } finally {
        setButtonBusy(dom.configTestBtn, false);
      }
    });

    dom.categoryAddForm.addEventListener('submit', function (event) {
      event.preventDefault();
      const type = dom.categoryType.value === 'income' ? 'income' : 'expense';
      const name = dom.categoryName.value.trim();
      const color = U.normalizeColor(dom.categoryColor.value, U.PALETTE[0]);
      if (!name) {
        toast('请输入分类名称', 'error');
        dom.categoryName.focus();
        return;
      }
      if (name.length > 20) {
        toast('分类名称不能超过 20 个字符', 'error');
        return;
      }
      const exists = (state.categories[type] || []).some(function (c) {
        return c.name.toLowerCase() === name.toLowerCase();
      });
      if (exists) {
        toast('该类型下已存在同名分类', 'error');
        return;
      }
      state.categories[type].push({ name: name, color: color });
      state.categoriesDirty = true;
      dom.categoryName.value = '';
      renderCategoryLists();
      renderDashboard();
      toast('已添加到分类列表，点击「保存分类」写入 GitHub', 'info');
    });

    dom.categoriesSaveBtn.addEventListener('click', saveCategoriesToGitHub);

    dom.settingsForm.addEventListener('submit', async function (event) {
      event.preventDefault();
      if (!store.hasConfig()) {
        setInlineStatus(dom.settingsStatus, '请先配置 GitHub 连接', 'error');
        return;
      }
      const currency = dom.settingsCurrency.value.trim().slice(0, 4) || '¥';
      setButtonBusy(dom.settingsSaveBtn, true, '保存中…');
      setInlineStatus(dom.settingsStatus, '正在保存…', '');
      try {
        const res = await store.saveSettings({ currency: currency }, state.settingsSha);
        state.settings = res.settings;
        state.settingsSha = res.sha;
        dom.settingsCurrency.value = state.settings.currency;
        setInlineStatus(dom.settingsStatus, '偏好已保存', 'success');
        renderDashboard();
        if (state.view === 'stats' && state.stats.forMonth) renderStats();
        toast('偏好设置已保存', 'success');
      } catch (err) {
        setInlineStatus(dom.settingsStatus, '保存失败：' + friendlyError(err), 'error');
      } finally {
        setButtonBusy(dom.settingsSaveBtn, false);
        updateSettingsControls();
      }
    });

    dom.exportMonthJson.addEventListener('click', function () { handleExport('month-json'); });
    dom.exportMonthCsv.addEventListener('click', function () { handleExport('month-csv'); });
    dom.exportAllJson.addEventListener('click', function () { handleExport('all-json'); });
    dom.exportAllCsv.addEventListener('click', function () { handleExport('all-csv'); });

    dom.clearLocalBtn.addEventListener('click', function () {
      const confirmed = window.confirm('确定清除当前浏览器保存的 GitHub 配置、Token 与本地缓存吗？GitHub 仓库中的数据不会被删除。');
      if (!confirmed) return;
      store.clearLocal();
      state.month = U.currentMonth();
      state.monthData = { month: state.month, records: [], sha: null };
      state.monthLoaded = false;
      state.monthLoading = false;
      state.monthError = null;
      state.filters = { type: 'all', category: 'all', member: 'all', keyword: '' };
      state.categories = store.getCachedCategories().categories;
      state.categoriesSha = null;
      state.categoriesDirty = false;
      state.settings = store.getCachedSettings().settings;
      state.settingsSha = null;
      state.stats = { loading: false, error: null, forMonth: null, trend: [], yearRows: [], slices: [] };
      state.editing = null;
      resetAccountTotal(state.month, false);
      syncChrome();
      updateMonthUI();
      renderSettingsView();
      renderDashboard();
      renderStats();
      toast('本地配置与缓存已清除', 'success');
    });
  }

  function boot() {
    cacheDom();
    bindEvents();
    const quickImport = importQuickConfigFromHash();
    const cachedCategories = store.getCachedCategories();
    state.categories = cachedCategories.categories;
    state.categoriesSha = cachedCategories.sha;
    const cachedSettings = store.getCachedSettings();
    state.settings = cachedSettings.settings;
    state.settingsSha = cachedSettings.sha;
    const cachedMonth = store.getCachedMonth(state.month);
    if (cachedMonth) {
      state.monthData = cachedMonth;
      state.monthLoaded = true;
    } else {
      state.monthData = { month: state.month, records: [], sha: null };
    }
    updateMonthUI();
    syncChrome();
    renderSettingsView();
    switchView('dashboard');
    if (quickImport && quickImport.imported) {
      toast('已从快捷链接恢复配置（记账人：' + quickImport.member + '）', 'success');
    } else if (quickImport && quickImport.error) {
      toast('快捷链接无效：' + quickImport.error, 'error');
    }
    if (store.hasConfig()) {
      (async function () {
        await Promise.allSettled([loadCategories(false), loadSettings(false)]);
        await loadMonth();
      })();
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();