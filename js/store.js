(function (root) {
  'use strict';

  const KEYS = {
    config: 'gl.config.v1',
    cache: 'gl.months.v1',
    categories: 'gl.categories.v1',
    settings: 'gl.settings.v1'
  };
  const MAX_CACHED_MONTHS = 120;

  // 本账本固定的数据仓库目标（按需求写死，不随个人配置变化）
  const FIXED_TARGET = Object.freeze({
    owner: 'MMRain',
    repo: 'expense-tracking-data',
    branch: 'master',
    dataDir: 'data'
  });

  const DEFAULT_SETTINGS = { currency: '¥' };

  const DEFAULT_CATEGORIES = {
    expense: [
      { name: '餐饮', color: '#f97316' },
      { name: '交通', color: '#0ea5e9' },
      { name: '购物', color: '#ec4899' },
      { name: '居住', color: '#6366f1' },
      { name: '娱乐', color: '#a855f7' },
      { name: '医疗', color: '#ef4444' },
      { name: '其他', color: '#64748b' }
    ],
    income: [
      { name: '工资', color: '#22c55e' },
      { name: '奖金', color: '#84cc16' },
      { name: '理财', color: '#14b8a6' },
      { name: '其他', color: '#64748b' }
    ]
  };

  let memoryStore = {};

  function lsGet(key) {
    try {
      if (root.localStorage) return root.localStorage.getItem(key);
    } catch (ignore) {}
    return Object.prototype.hasOwnProperty.call(memoryStore, key) ? memoryStore[key] : null;
  }

  function lsSet(key, value) {
    try {
      if (root.localStorage) {
        root.localStorage.setItem(key, value);
        return;
      }
    } catch (ignore) {}
    memoryStore[key] = value;
  }

  function lsRemove(key) {
    try {
      if (root.localStorage) {
        root.localStorage.removeItem(key);
        return;
      }
    } catch (ignore) {}
    delete memoryStore[key];
  }

  function readJSON(key, fallback) {
    const raw = lsGet(key);
    if (!raw) return fallback;
    try {
      const parsed = JSON.parse(raw);
      return parsed == null ? fallback : parsed;
    } catch (ignore) {
      return fallback;
    }
  }

  function writeJSON(key, value) {
    try {
      lsSet(key, JSON.stringify(value));
    } catch (ignore) {}
  }

  function clone(obj) {
    return JSON.parse(JSON.stringify(obj));
  }

  function normalizeConfig(raw) {
    const cfg = raw && typeof raw === 'object' ? raw : {};
    return {
      owner: FIXED_TARGET.owner,
      repo: FIXED_TARGET.repo,
      branch: FIXED_TARGET.branch,
      dataDir: FIXED_TARGET.dataDir,
      member: String(cfg.member == null ? (cfg.user == null ? '' : cfg.user) : cfg.member).trim().slice(0, 20),
      token: String(cfg.token || '').trim()
    };
  }

  function normalizeCategories(raw) {
    if (!raw || typeof raw !== 'object' || (!Array.isArray(raw.expense) && !Array.isArray(raw.income))) {
      return clone(DEFAULT_CATEGORIES);
    }
    const result = { expense: [], income: [] };
    ['expense', 'income'].forEach(function (type, typeIndex) {
      const seen = Object.create(null);
      const list = Array.isArray(raw[type]) ? raw[type] : [];
      list.forEach(function (item, index) {
        let name = '';
        let color = '';
        if (typeof item === 'string') {
          name = item;
        } else if (item && typeof item === 'object') {
          name = item.name;
          color = item.color;
        }
        name = String(name == null ? '' : name).trim().slice(0, 20);
        if (!name || seen[name]) return;
        seen[name] = true;
        const fallback = root.Utils.PALETTE[(index + typeIndex * 6) % root.Utils.PALETTE.length];
        result[type].push({
          name: name,
          color: root.Utils.normalizeColor(color, fallback)
        });
      });
    });
    return result;
  }

  function normalizeSettings(raw) {
    const src = raw && typeof raw === 'object' ? raw : {};
    const currency = String(src.currency == null ? DEFAULT_SETTINGS.currency : src.currency).trim().slice(0, 4);
    return { currency: currency || DEFAULT_SETTINGS.currency };
  }

  function sanitizeRecord(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const type = raw.type === 'income' ? 'income' : raw.type === 'expense' ? 'expense' : null;
    if (!type) return null;
    const amount = Number(raw.amount);
    if (!Number.isFinite(amount) || amount <= 0) return null;
    const date = String(raw.date || '');
    if (!root.Utils.isValidDate(date)) return null;
    const category = String(raw.category == null ? '' : raw.category).trim().slice(0, 20) || '未分类';
    const note = String(raw.note == null ? '' : raw.note).slice(0, 120);
    const user = String(raw.user == null ? '' : raw.user).trim().slice(0, 20) || '未注明';
    const id = String(raw.id == null ? '' : raw.id).trim() || root.Utils.uid(date);
    const createdAt = typeof raw.createdAt === 'string' && raw.createdAt ? raw.createdAt : root.Utils.nowISO();
    const record = {
      id: id,
      type: type,
      category: category,
      amount: Math.round(amount * 100) / 100,
      date: date,
      note: note,
      user: user,
      createdAt: createdAt
    };
    if (typeof raw.updatedAt === 'string' && raw.updatedAt) record.updatedAt = raw.updatedAt;
    return record;
  }

  function sanitizeRecords(list) {
    if (!Array.isArray(list)) return [];
    const seen = Object.create(null);
    const out = [];
    list.forEach(function (item) {
      const rec = sanitizeRecord(item);
      if (!rec || seen[rec.id]) return;
      seen[rec.id] = true;
      out.push(rec);
    });
    return out;
  }

  class LedgerStore {
    constructor() {
      this.config = normalizeConfig(readJSON(KEYS.config, {}));
      this.client = null;
      this._buildClient();
      this._cache = this._readCache();
      this._categoriesCache = this._readCategoriesCache();
      this._settingsCache = this._readSettingsCache();
      this._inflight = Object.create(null);
    }

    _buildClient() {
      if (this.hasConfig()) {
        try {
          this.client = new root.GitHubClient(this.config);
        } catch (ignore) {
          this.client = null;
        }
      } else {
        this.client = null;
      }
    }

    hasConfig() {
      return Boolean(this.config.token && this.config.member);
    }

    getConfig() {
      return Object.assign({}, this.config, { token: this.config.token });
    }

    saveConfig(raw) {
      const prev = this.config;
      this.config = normalizeConfig(raw);
      writeJSON(KEYS.config, this.config);
      this._buildClient();
      const changed = prev.owner !== this.config.owner || prev.repo !== this.config.repo || prev.branch !== this.config.branch || prev.dataDir !== this.config.dataDir;
      if (changed) {
        this._cache = {};
        this._inflight = Object.create(null);
        writeJSON(KEYS.cache, {});
        this._categoriesCache = { categories: clone(DEFAULT_CATEGORIES), sha: null };
        this._settingsCache = { settings: clone(DEFAULT_SETTINGS), sha: null };
        lsRemove(KEYS.categories);
        lsRemove(KEYS.settings);
      }
      return this.getConfig();
    }

    clearLocal() {
      lsRemove(KEYS.config);
      lsRemove(KEYS.cache);
      lsRemove(KEYS.categories);
      lsRemove(KEYS.settings);
      memoryStore = {};
      this.config = normalizeConfig({});
      this.client = null;
      this._cache = {};
      this._categoriesCache = { categories: clone(DEFAULT_CATEGORIES), sha: null };
      this._settingsCache = { settings: clone(DEFAULT_SETTINGS), sha: null };
      this._inflight = Object.create(null);
    }

    _requireClient() {
      if (!this.hasConfig() || !this.client) {
        throw new root.GitHubError('尚未配置 GitHub 连接，请先在设置页填写 Token 与记账人名称', 0, 'config');
      }
      return this.client;
    }

    _readCache() {
      const raw = readJSON(KEYS.cache, {});
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
      const out = {};
      Object.keys(raw).forEach(function (ym) {
        if (!root.Utils.isValidMonth(ym)) return;
        const entry = raw[ym];
        if (!entry || typeof entry !== 'object' || !entry.data) return;
        const records = sanitizeRecords(entry.data.records);
        out[ym] = {
          data: { month: ym, records: records },
          sha: typeof entry.sha === 'string' && entry.sha ? entry.sha : null,
          fetchedAt: Number(entry.fetchedAt) || 0
        };
      });
      return out;
    }

    _persistCache() {
      const months = Object.keys(this._cache);
      if (months.length > MAX_CACHED_MONTHS) {
        months.sort((a, b) => (this._cache[a].fetchedAt || 0) - (this._cache[b].fetchedAt || 0));
        const removeCount = months.length - MAX_CACHED_MONTHS;
        for (let i = 0; i < removeCount; i++) delete this._cache[months[i]];
      }
      writeJSON(KEYS.cache, this._cache);
    }

    _readCategoriesCache() {
      const raw = readJSON(KEYS.categories, null);
      if (!raw || typeof raw !== 'object' || !raw.categories) {
        return { categories: clone(DEFAULT_CATEGORIES), sha: null };
      }
      return {
        categories: normalizeCategories(raw.categories),
        sha: typeof raw.sha === 'string' && raw.sha ? raw.sha : null
      };
    }

    _readSettingsCache() {
      const raw = readJSON(KEYS.settings, null);
      if (!raw || typeof raw !== 'object' || !raw.settings) {
        return { settings: clone(DEFAULT_SETTINGS), sha: null };
      }
      return {
        settings: normalizeSettings(raw.settings),
        sha: typeof raw.sha === 'string' && raw.sha ? raw.sha : null
      };
    }

    getCachedCategories() {
      return {
        categories: clone(this._categoriesCache.categories),
        sha: this._categoriesCache.sha
      };
    }

    getCachedSettings() {
      return {
        settings: clone(this._settingsCache.settings),
        sha: this._settingsCache.sha
      };
    }

    getCachedMonth(ym) {
      if (!root.Utils.isValidMonth(ym)) return null;
      const entry = this._cache[ym];
      if (!entry) return null;
      return {
        month: ym,
        records: clone(entry.data.records),
        sha: entry.sha
      };
    }

    async fetchMonth(ym) {
      if (!root.Utils.isValidMonth(ym)) {
        throw new root.GitHubError('月份格式不正确', 0, 'validation');
      }
      const client = this._requireClient();
      if (this._inflight[ym]) return this._inflight[ym];
      const self = this;
      const task = (async function () {
        const fileName = ym + '.json';
        const res = await client.getFile(client.dataPath(fileName), { allowNotFound: true });
        let data;
        let sha = null;
        if (!res.exists) {
          data = { month: ym, records: [] };
        } else {
          let parsed;
          try {
            parsed = JSON.parse(res.content);
          } catch (err) {
            throw new root.GitHubError(fileName + ' 不是合法的 JSON 文件，请检查仓库中的该文件', 0, 'data');
          }
          data = { month: ym, records: sanitizeRecords(parsed && parsed.records) };
          sha = res.sha;
        }
        self._cache[ym] = { data: data, sha: sha, fetchedAt: Date.now() };
        self._persistCache();
        return { month: ym, records: clone(data.records), sha: sha };
      })();
      this._inflight[ym] = task;
      try {
        return await task;
      } finally {
        delete this._inflight[ym];
      }
    }

    async saveMonth(ym, monthObj, options) {
      if (!root.Utils.isValidMonth(ym)) {
        throw new root.GitHubError('月份格式不正确', 0, 'validation');
      }
      const client = this._requireClient();
      const opts = options || {};
      const records = sanitizeRecords(monthObj && monthObj.records);
      const payload = { month: ym, records: records };
      const content = JSON.stringify(payload, null, 2) + '\n';
      const message = opts.message || ('feat(ledger): 更新 ' + ym + ' 记账数据');
      const result = await client.putFile(client.dataPath(ym + '.json'), content, {
        sha: monthObj && monthObj.sha ? monthObj.sha : undefined,
        message: message
      });
      const sha = result.sha;
      this._cache[ym] = { data: payload, sha: sha, fetchedAt: Date.now() };
      this._persistCache();
      return { month: ym, records: clone(records), sha: sha };
    }

    async listMonths() {
      const client = this._requireClient();
      const items = await client.listDir(client.dataDir);
      const months = [];
      items.forEach(function (item) {
        if (!item || item.type !== 'file') return;
        const match = /^(\d{4}-(?:0[1-9]|1[0-2]))\.json$/.exec(item.name);
        if (match) months.push(match[1]);
      });
      months.sort();
      return months;
    }

    async fetchAllMonths() {
      const months = await this.listMonths();
      const result = {};
      for (const ym of months) {
        const data = await this.fetchMonth(ym);
        result[ym] = { month: ym, records: data.records };
      }
      return result;
    }

    async fetchCategories() {
      const client = this._requireClient();
      const res = await client.getFile(client.dataPath('categories.json'), { allowNotFound: true });
      let categories;
      let sha = null;
      if (!res.exists) {
        categories = clone(DEFAULT_CATEGORIES);
      } else {
        let parsed;
        try {
          parsed = JSON.parse(res.content);
        } catch (err) {
          throw new root.GitHubError('categories.json 不是合法的 JSON 文件', 0, 'data');
        }
        categories = normalizeCategories(parsed);
        sha = res.sha;
      }
      this._categoriesCache = { categories: clone(categories), sha: sha };
      writeJSON(KEYS.categories, this._categoriesCache);
      return { categories: clone(categories), sha: sha };
    }

    async saveCategories(categories, sha) {
      const client = this._requireClient();
      const normalized = normalizeCategories(categories);
      const content = JSON.stringify(normalized, null, 2) + '\n';
      const result = await client.putFile(client.dataPath('categories.json'), content, {
        sha: sha || undefined,
        message: 'chore(ledger): 更新收支分类'
      });
      this._categoriesCache = { categories: clone(normalized), sha: result.sha };
      writeJSON(KEYS.categories, this._categoriesCache);
      return { categories: clone(normalized), sha: result.sha };
    }

    async fetchSettings() {
      const client = this._requireClient();
      const res = await client.getFile(client.dataPath('settings.json'), { allowNotFound: true });
      let settings;
      let sha = null;
      if (!res.exists) {
        settings = clone(DEFAULT_SETTINGS);
      } else {
        let parsed;
        try {
          parsed = JSON.parse(res.content);
        } catch (err) {
          throw new root.GitHubError('settings.json 不是合法的 JSON 文件', 0, 'data');
        }
        settings = normalizeSettings(parsed);
        sha = res.sha;
      }
      this._settingsCache = { settings: clone(settings), sha: sha };
      writeJSON(KEYS.settings, this._settingsCache);
      return { settings: clone(settings), sha: sha };
    }

    async saveSettings(settings, sha) {
      const client = this._requireClient();
      const normalized = normalizeSettings(settings);
      const content = JSON.stringify(normalized, null, 2) + '\n';
      const result = await client.putFile(client.dataPath('settings.json'), content, {
        sha: sha || undefined,
        message: 'chore(ledger): 更新偏好设置'
      });
      this._settingsCache = { settings: clone(normalized), sha: result.sha };
      writeJSON(KEYS.settings, this._settingsCache);
      return { settings: clone(normalized), sha: result.sha };
    }
  }

  root.LedgerStore = LedgerStore;
  root.LedgerTarget = FIXED_TARGET;
  root.LedgerDefaults = {
    categories: DEFAULT_CATEGORIES,
    settings: DEFAULT_SETTINGS
  };
})(typeof window !== 'undefined' ? window : globalThis);
