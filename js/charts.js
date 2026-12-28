(function (root) {
  'use strict';

  const SVG_NS = 'http://www.w3.org/2000/svg';

  function el(tag, attrs, text) {
    const node = document.createElementNS(SVG_NS, tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (key) {
        node.setAttribute(key, attrs[key]);
      });
    }
    if (text != null) node.textContent = text;
    return node;
  }

  function clear(node) {
    while (node.firstChild) node.removeChild(node.firstChild);
  }

  function niceMax(value) {
    if (!(value > 0)) return 100;
    const exp = Math.floor(Math.log10(value));
    const base = Math.pow(10, exp);
    const frac = value / base;
    let nice;
    if (frac <= 1) nice = 1;
    else if (frac <= 2) nice = 2;
    else if (frac <= 5) nice = 5;
    else nice = 10;
    return nice * base;
  }

  function legendItem(label, color, isVar) {
    const item = document.createElement('span');
    item.className = 'legend-item';
    const dot = document.createElement('span');
    dot.className = 'legend-dot';
    dot.style.background = isVar ? 'var(' + color + ')' : color;
    item.appendChild(dot);
    item.appendChild(document.createTextNode(label));
    return item;
  }

  function renderTrend(container, points, options) {
    clear(container);
    const opts = options || {};
    const list = Array.isArray(points) ? points : [];
    const hasData = list.some(function (p) {
      return (Number(p.income) || 0) > 0 || (Number(p.expense) || 0) > 0;
    });
    if (!list.length || !hasData) {
      const empty = document.createElement('div');
      empty.className = 'chart-empty';
      empty.textContent = '暂无收支数据，记一笔后这里会显示月度趋势';
      container.appendChild(empty);
      return;
    }

    const width = 720;
    const height = 280;
    const pad = { left: 54, right: 14, top: 16, bottom: 38 };
    const chartW = width - pad.left - pad.right;
    const chartH = height - pad.top - pad.bottom;
    const maxValue = Math.max.apply(null, list.map(function (p) {
      return Math.max(Number(p.income) || 0, Number(p.expense) || 0);
    }));
    const top = niceMax(maxValue);

    const svg = el('svg', {
      viewBox: '0 0 ' + width + ' ' + height,
      role: 'img',
      'aria-label': '近 ' + list.length + ' 个月收支趋势柱状图'
    });
    svg.appendChild(el('title', null, '月度收支趋势（收入 ' + (opts.currency || '¥') + '，支出）'));

    const ticks = 4;
    for (let i = 0; i <= ticks; i++) {
      const value = (top / ticks) * i;
      const y = pad.top + chartH - (value / top) * chartH;
      svg.appendChild(el('line', {
        x1: pad.left,
        x2: width - pad.right,
        y1: y,
        y2: y,
        class: 'chart-grid-line'
      }));
      svg.appendChild(el('text', {
        x: pad.left - 8,
        y: y + 4,
        'text-anchor': 'end',
        class: 'chart-axis-text'
      }, root.Utils.formatCompactMoney(value)));
    }

    const groupW = chartW / list.length;
    const barW = Math.min(20, Math.max(8, groupW * 0.26));
    const gap = Math.min(6, groupW * 0.06);
    const multiYear = new Set(list.map(function (p) { return String(p.ym).slice(0, 4); })).size > 1;

    list.forEach(function (point, index) {
      const centerX = pad.left + groupW * index + groupW / 2;
      const baseY = pad.top + chartH;
      const income = Number(point.income) || 0;
      const expense = Number(point.expense) || 0;
      const currency = opts.currency || '¥';

      const incomeH = (income / top) * chartH;
      if (income > 0) {
        const rect = el('rect', {
          x: centerX - gap / 2 - barW,
          y: baseY - incomeH,
          width: barW,
          height: Math.max(incomeH, 1.5),
          rx: 3,
          class: 'bar-income'
        });
        rect.appendChild(el('title', null, point.ym + ' 收入 ' + root.Utils.formatMoney(income, currency)));
        svg.appendChild(rect);
      }

      const expenseH = (expense / top) * chartH;
      if (expense > 0) {
        const rect = el('rect', {
          x: centerX + gap / 2,
          y: baseY - expenseH,
          width: barW,
          height: Math.max(expenseH, 1.5),
          rx: 3,
          class: 'bar-expense'
        });
        rect.appendChild(el('title', null, point.ym + ' 支出 ' + root.Utils.formatMoney(expense, currency)));
        svg.appendChild(rect);
      }

      const monthNum = Number(String(point.ym).slice(5, 7));
      const label = multiYear
        ? String(point.ym).slice(2, 4) + '/' + monthNum + '月'
        : monthNum + '月';
      svg.appendChild(el('text', {
        x: centerX,
        y: baseY + 22,
        'text-anchor': 'middle',
        class: 'chart-axis-text'
      }, label));
    });

    container.appendChild(svg);

    const legend = document.createElement('div');
    legend.className = 'chart-legend';
    legend.appendChild(legendItem('收入', '--income', true));
    legend.appendChild(legendItem('支出', '--expense', true));
    container.appendChild(legend);
  }

  function renderDonut(container, slices, options) {
    clear(container);
    const opts = options || {};
    const currency = opts.currency || '¥';
    const items = (Array.isArray(slices) ? slices : [])
      .filter(function (s) { return s && Number(s.value) > 0; })
      .sort(function (a, b) { return Number(b.value) - Number(a.value); });
    const total = items.reduce(function (sum, s) { return sum + Number(s.value); }, 0);

    if (!items.length || total <= 0) {
      const empty = document.createElement('div');
      empty.className = 'chart-empty';
      empty.textContent = '本月暂无支出分类数据';
      container.appendChild(empty);
      return;
    }

    const wrap = document.createElement('div');
    wrap.className = 'donut-wrap';

    const svg = el('svg', {
      viewBox: '0 0 200 200',
      class: 'donut-svg',
      role: 'img',
      'aria-label': '本月支出分类占比环形图'
    });
    const r = 70;
    const circumference = 2 * Math.PI * r;
    svg.appendChild(el('circle', {
      cx: 100,
      cy: 100,
      r: r,
      fill: 'none',
      stroke: 'var(--bg-soft)',
      'stroke-width': 26
    }));

    let offset = 0;
    items.forEach(function (slice) {
      const value = Number(slice.value);
      const dash = (value / total) * circumference;
      const circle = el('circle', {
        cx: 100,
        cy: 100,
        r: r,
        fill: 'none',
        stroke: root.Utils.normalizeColor(slice.color, '#64748b'),
        'stroke-width': 26,
        'stroke-dasharray': dash + ' ' + Math.max(circumference - dash, 0),
        'stroke-dashoffset': -offset,
        transform: 'rotate(-90 100 100)'
      });
      circle.appendChild(el('title', null, slice.label + ' ' + root.Utils.formatMoney(value, currency) + '（' + ((value / total) * 100).toFixed(1) + '%）'));
      svg.appendChild(circle);
      offset += dash;
    });

    svg.appendChild(el('text', {
      x: 100,
      y: 96,
      'text-anchor': 'middle',
      class: 'donut-center-value'
    }, root.Utils.formatMoney(total, currency)));
    svg.appendChild(el('text', {
      x: 100,
      y: 115,
      'text-anchor': 'middle',
      class: 'donut-center-label'
    }, '本月支出'));

    wrap.appendChild(svg);

    const legend = document.createElement('div');
    legend.className = 'donut-legend';
    items.forEach(function (slice) {
      const row = document.createElement('div');
      row.className = 'donut-legend-row';
      const dot = document.createElement('span');
      dot.className = 'legend-dot';
      dot.style.background = root.Utils.normalizeColor(slice.color, '#64748b');
      const name = document.createElement('span');
      name.className = 'donut-legend-name';
      name.textContent = slice.label;
      name.title = slice.label;
      const value = document.createElement('span');
      value.className = 'donut-legend-value';
      value.textContent = root.Utils.formatMoney(Number(slice.value), currency);
      const pct = document.createElement('span');
      pct.className = 'donut-legend-pct';
      pct.textContent = ((Number(slice.value) / total) * 100).toFixed(1) + '%';
      row.appendChild(dot);
      row.appendChild(name);
      row.appendChild(value);
      row.appendChild(pct);
      legend.appendChild(row);
    });
    wrap.appendChild(legend);
    container.appendChild(wrap);
  }

  root.Charts = {
    renderTrend: renderTrend,
    renderDonut: renderDonut
  };
})(typeof window !== 'undefined' ? window : globalThis);
