(function (root) {
  'use strict';

  const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
  const DATE_RE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
  const PALETTE = [
    '#f97316', '#ef4444', '#ec4899', '#a855f7', '#6366f1',
    '#3b82f6', '#0ea5e9', '#14b8a6', '#22c55e', '#84cc16',
    '#eab308', '#f59e0b', '#78716c', '#64748b'
  ];

  function pad2(n) {
    return String(n).padStart(2, '0');
  }

  function isValidMonth(ym) {
    return typeof ym === 'string' && MONTH_RE.test(ym);
  }

  function isValidDate(str) {
    if (typeof str !== 'string' || !DATE_RE.test(str)) return false;
    const parts = str.split('-').map(Number);
    const d = new Date(parts[0], parts[1] - 1, parts[2]);
    return d.getFullYear() === parts[0] && d.getMonth() === parts[1] - 1 && d.getDate() === parts[2];
  }

  function todayLocalISO() {
    const now = new Date();
    return now.getFullYear() + '-' + pad2(now.getMonth() + 1) + '-' + pad2(now.getDate());
  }

  function currentMonth() {
    return todayLocalISO().slice(0, 7);
  }

  function nowISO() {
    return new Date().toISOString();
  }

  function addMonths(ym, delta) {
    const parts = String(ym).split('-').map(Number);
    const d = new Date(parts[0], parts[1] - 1 + delta, 1);
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1);
  }

  function monthLabel(ym) {
    if (!isValidMonth(ym)) return String(ym || '');
    const parts = ym.split('-');
    return parts[0] + '年' + Number(parts[1]) + '月';
  }

  function dateLabel(dateStr) {
    if (!isValidDate(dateStr)) return String(dateStr || '');
    const parts = dateStr.split('-').map(Number);
    const d = new Date(parts[0], parts[1] - 1, parts[2]);
    const weekdays = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
    return parts[0] + '年' + Number(parts[1]) + '月' + Number(parts[2]) + '日 ' + weekdays[d.getDay()];
  }

  function toCents(amount) {
    const n = Number(amount);
    if (!Number.isFinite(n)) return 0;
    return Math.round(n * 100);
  }

  function centsToAmount(cents) {
    return Math.round(cents) / 100;
  }

  function parseAmount(input) {
    const raw = String(input == null ? '' : input)
      .trim()
      .replace(/[¥￥$,\s]/g, '');
    if (!/^\d{1,9}(\.\d{1,2})?$/.test(raw)) return null;
    const num = Number(raw);
    if (!Number.isFinite(num) || num <= 0) return null;
    return Math.round(num * 100) / 100;
  }

  function formatMoney(value, currency) {
    const cur = currency || '¥';
    const num = Number(value);
    if (!Number.isFinite(num)) return cur + '0.00';
    const abs = Math.abs(num);
    const text = abs.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    return (num < 0 ? '-' : '') + cur + text;
  }

  function formatCompactMoney(value) {
    const n = Number(value) || 0;
    const abs = Math.abs(n);
    const sign = n < 0 ? '-' : '';
    if (abs >= 100000000) {
      const v = abs / 100000000;
      return sign + (Number.isInteger(v) ? v : v.toFixed(1)) + '亿';
    }
    if (abs >= 10000) {
      const v = abs / 10000;
      return sign + (Number.isInteger(v) ? v : v.toFixed(1)) + '万';
    }
    return sign + Math.round(abs).toLocaleString('zh-CN');
  }

  function uid(dateStr) {
    const base = (dateStr && /^\d{4}-\d{2}-\d{2}$/.test(dateStr) ? dateStr : todayLocalISO()).replace(/-/g, '');
    const t = Date.now().toString(36);
    const r = Math.random().toString(36).slice(2, 5);
    return base + '_' + t + r;
  }

  function utf8ToBase64(str) {
    const bytes = new TextEncoder().encode(String(str));
    let binary = '';
    const chunkSize = 0x8000;
    for (let i = 0; i < bytes.length; i += chunkSize) {
      const chunk = bytes.subarray(i, i + chunkSize);
      binary += String.fromCharCode.apply(null, chunk);
    }
    return btoa(binary);
  }

  function base64ToUtf8(b64) {
    const clean = String(b64 || '').replace(/\s+/g, '');
    const binary = atob(clean);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return new TextDecoder('utf-8').decode(bytes);
  }

  function escapeHtml(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (ch) {
      switch (ch) {
        case '&': return '&amp;';
        case '<': return '&lt;';
        case '>': return '&gt;';
        case '"': return '&quot;';
        case "'": return '&#39;';
        default: return ch;
      }
    });
  }

  function normalizeColor(color, fallback) {
    if (typeof color === 'string' && /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(color)) {
      return color;
    }
    return fallback || '#64748b';
  }

  function hashString(str) {
    let h = 0;
    for (let i = 0; i < String(str).length; i++) {
      h = (h * 31 + String(str).charCodeAt(i)) >>> 0;
    }
    return h;
  }

  function colorForCategory(name, categories) {
    const key = String(name || '');
    const groups = categories && [categories.expense, categories.income];
    if (groups) {
      for (const list of groups) {
        if (!Array.isArray(list)) continue;
        const found = list.find(function (c) { return c && c.name === key; });
        if (found && found.color) return normalizeColor(found.color, PALETTE[hashString(key) % PALETTE.length]);
      }
    }
    return PALETTE[hashString(key) % PALETTE.length];
  }

  function csvEscape(value) {
    let s = value == null ? '' : String(value);
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
    if (/[",\n\r]/.test(s)) s = '"' + s.replace(/"/g, '""') + '"';
    return s;
  }

  function downloadFile(filename, content, mime) {
    if (typeof document === 'undefined') return;
    const blob = new Blob([content], { type: mime || 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1500);
  }

  function formatIsoForCsv(value) {
    if (!value) return '';
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return String(value);
    const y = d.getFullYear();
    const m = pad2(d.getMonth() + 1);
    const day = pad2(d.getDate());
    const hh = pad2(d.getHours());
    const mm = pad2(d.getMinutes());
    const ss = pad2(d.getSeconds());
    return y + '-' + m + '-' + day + ' ' + hh + ':' + mm + ':' + ss;
  }

  root.Utils = {
    PALETTE: PALETTE,
    pad2: pad2,
    isValidMonth: isValidMonth,
    isValidDate: isValidDate,
    todayLocalISO: todayLocalISO,
    currentMonth: currentMonth,
    nowISO: nowISO,
    addMonths: addMonths,
    monthLabel: monthLabel,
    dateLabel: dateLabel,
    toCents: toCents,
    centsToAmount: centsToAmount,
    parseAmount: parseAmount,
    formatMoney: formatMoney,
    formatCompactMoney: formatCompactMoney,
    uid: uid,
    utf8ToBase64: utf8ToBase64,
    base64ToUtf8: base64ToUtf8,
    escapeHtml: escapeHtml,
    normalizeColor: normalizeColor,
    colorForCategory: colorForCategory,
    csvEscape: csvEscape,
    downloadFile: downloadFile,
    formatIsoForCsv: formatIsoForCsv
  };
})(typeof window !== 'undefined' ? window : globalThis);
