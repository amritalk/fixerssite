/* Shared helpers for the episode simulations (/simulations/…).
 *
 * Every simulation page loads this file, then its own sim-<name>.js. Keep the
 * model math in the page script as plain functions (tested in tests/js) and use
 * these helpers for everything on screen, so all simulations look and behave
 * the same. See SIMULATIONS.md for the page skeleton.
 *
 *   Sims.fmt(n, {decimals, prefix, suffix, compact})  -> "1,234" / "$5.00" / "2.5M"
 *   Sims.bind(root, update)       sliders/selects -> update(values); returns api
 *   Sims.stat(root, key, text)    fills [data-stat="key"]
 *   Sims.lineChart(el, spec)      -> {update(spec)}
 *   Sims.barChart(el, spec)       -> {update(spec)}
 */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.Sims = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var SVG = 'http://www.w3.org/2000/svg';

  // ---------- numbers ----------

  function fmt(n, opts) {
    opts = opts || {};
    if (n === null || n === undefined || !isFinite(n)) return '–';
    var decimals = opts.decimals || 0;
    var prefix = opts.prefix || '';
    var suffix = opts.suffix || '';
    var sign = n < 0 ? '-' : '';
    var abs = Math.abs(n);
    var body;
    if (opts.compact && abs >= 1000) {
      var units = [[1e12, 'T'], [1e9, 'B'], [1e6, 'M'], [1e3, 'K']];
      for (var i = 0; i < units.length; i++) {
        if (abs >= units[i][0]) {
          var v = abs / units[i][0];
          body = (v >= 100 ? v.toFixed(0) : v.toFixed(1).replace(/\.0$/, '')) + units[i][1];
          break;
        }
      }
    } else {
      body = abs.toLocaleString('en-US', {
        minimumFractionDigits: decimals,
        maximumFractionDigits: decimals,
      });
    }
    return sign + prefix + body + suffix;
  }

  function niceStep(rough) {
    if (rough <= 0) return 1;
    var mag = Math.pow(10, Math.floor(Math.log10(rough)));
    var norm = rough / mag;
    var steps = [1, 2, 2.5, 5, 10];
    for (var i = 0; i < steps.length; i++) {
      if (norm <= steps[i] + 1e-9) return steps[i] * mag;
    }
    return 10 * mag;
  }

  function niceTicks(min, max, count) {
    if (max === min) max = min + 1;
    var step = niceStep((max - min) / (count || 5));
    var start = Math.floor(min / step + 1e-9) * step;
    var end = Math.ceil(max / step - 1e-9) * step;
    var ticks = [];
    for (var t = start; t <= end + step / 2; t += step) {
      ticks.push(Math.round(t * 1e10) / 1e10);
    }
    return ticks;
  }

  // Running totals for stacked areas: stack([[1,2],[3,4]]) -> [[1,2],[4,6]].
  function stack(valueArrays) {
    var out = [];
    valueArrays.forEach(function (values, i) {
      out.push(values.map(function (v, j) {
        return (i ? out[i - 1][j] : 0) + (isFinite(v) ? v : 0);
      }));
    });
    return out;
  }

  // The text for one x value: its label from x.labels, else the number.
  function xLabel(x, value) {
    if (x.labels) {
      var i = x.values.indexOf(value);
      if (i >= 0 && x.labels[i] !== undefined) return String(x.labels[i]);
    }
    return fmt(value, x.format || {});
  }

  // ---------- controls ----------

  function readValue(input) {
    if (input.type === 'checkbox') return input.checked;
    if (input.type === 'range' || input.type === 'number') return parseFloat(input.value);
    return input.value;
  }

  function showValue(scope, input) {
    var out = scope.querySelector('output[data-for="' + input.name + '"]');
    if (!out || input.type !== 'range') return;
    out.textContent = fmt(parseFloat(input.value), {
      decimals: parseInt(input.dataset.decimals || '0', 10),
      prefix: input.dataset.prefix || '',
      suffix: input.dataset.suffix || '',
    });
  }

  /* Wire every named input inside `scope` to `update(values)`.
     Supports range, number, select and checkbox inputs, a .sim-reset button,
     and preset buttons: <button data-preset='{"wind": 11}'>Samsø</button>. */
  function bind(scope, update) {
    var inputs = Array.prototype.slice.call(
      scope.querySelectorAll('input[name], select[name]'));
    var defaults = {};
    inputs.forEach(function (input) {
      defaults[input.name] = input.type === 'checkbox' ? input.checked : input.value;
    });

    function values() {
      var v = {};
      inputs.forEach(function (input) { v[input.name] = readValue(input); });
      return v;
    }
    function run() {
      inputs.forEach(function (input) { showValue(scope, input); });
      update(values());
    }
    function set(newValues) {
      inputs.forEach(function (input) {
        if (!(input.name in newValues)) return;
        if (input.type === 'checkbox') input.checked = !!newValues[input.name];
        else input.value = newValues[input.name];
      });
      run();
    }

    inputs.forEach(function (input) {
      input.addEventListener('input', run);
      input.addEventListener('change', run);
    });
    var reset = scope.querySelector('.sim-reset');
    if (reset) reset.addEventListener('click', function () { set(defaults); });
    Array.prototype.forEach.call(scope.querySelectorAll('[data-preset]'), function (btn) {
      btn.addEventListener('click', function () { set(JSON.parse(btn.dataset.preset)); });
    });
    run();
    return { values: values, set: set, run: run };
  }

  function stat(scope, key, text) {
    var el = scope.querySelector('[data-stat="' + key + '"]');
    if (el) el.textContent = text;
  }

  // ---------- chart plumbing ----------

  function el(name, attrs, parent) {
    var node = document.createElementNS(SVG, name);
    for (var k in attrs) node.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(node);
    return node;
  }

  function seriesColor(container, slot) {
    var v = getComputedStyle(container).getPropertyValue('--sim-series-' + slot).trim();
    return v || '#257de0';
  }

  function cssVar(container, name, fallback) {
    var v = getComputedStyle(container).getPropertyValue(name).trim();
    return v || fallback;
  }

  // The figure keeps its <figcaption>; we own .sim-legend, .sim-plot and
  // .sim-table inside it.
  function scaffold(container) {
    var parts = {};
    ['sim-legend', 'sim-plot'].forEach(function (cls) {
      var node = container.querySelector('.' + cls);
      if (!node) {
        node = document.createElement('div');
        node.className = cls;
        container.appendChild(node);
      }
      parts[cls] = node;
    });
    var table = container.querySelector('details.sim-table');
    if (!table) {
      table = document.createElement('details');
      table.className = 'sim-table';
      table.innerHTML = '<summary>Show the numbers</summary><div class="sim-table-scroll"></div>';
      container.appendChild(table);
    }
    parts.table = table.querySelector('.sim-table-scroll');
    var tip = parts['sim-plot'].querySelector('.sim-tooltip');
    if (!tip) {
      tip = document.createElement('div');
      tip.className = 'sim-tooltip';
      tip.hidden = true;
      parts['sim-plot'].appendChild(tip);
    }
    parts.tip = tip;
    return parts;
  }

  function renderLegend(node, items, container, kind) {
    node.innerHTML = '';
    if (items.length < 2) { node.hidden = true; return; }
    node.hidden = false;
    items.forEach(function (s, i) {
      var item = document.createElement('span');
      item.className = 'sim-legend-item';
      var sw = document.createElement('span');
      sw.className = 'sim-swatch sim-swatch--' + (s.dashed ? 'dashed' : s.stack ? 'bar' : kind);
      sw.style.setProperty('--swatch', seriesColor(container, s.color || i + 1));
      item.appendChild(sw);
      item.appendChild(document.createTextNode(s.name));
      node.appendChild(item);
    });
  }

  function renderTable(node, header, rows) {
    var html = '<table><thead><tr>';
    header.forEach(function (h) { html += '<th scope="col">' + escapeHtml(h) + '</th>'; });
    html += '</tr></thead><tbody>';
    rows.forEach(function (r) {
      html += '<tr>';
      r.forEach(function (c, i) {
        html += i === 0 ? '<th scope="row">' + escapeHtml(c) + '</th>' : '<td>' + escapeHtml(c) + '</td>';
      });
      html += '</tr>';
    });
    node.innerHTML = html + '</tbody></table>';
  }

  function escapeHtml(s) {
    return String(s).replace(/[&<>"]/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c];
    });
  }

  function showTip(tip, plot, html, x, y) {
    tip.innerHTML = html;
    tip.hidden = false;
    var w = plot.clientWidth;
    var tw = tip.offsetWidth;
    var left = x + 14;
    if (left + tw > w) left = x - tw - 14;
    tip.style.left = Math.max(0, left) + 'px';
    tip.style.top = Math.max(0, y - tip.offsetHeight / 2) + 'px';
  }

  function chart(container, spec, draw) {
    var parts = scaffold(container);
    var current = spec;
    function render() { draw(container, parts, current); }
    render();
    if (typeof ResizeObserver !== 'undefined') {
      var lastWidth = parts['sim-plot'].clientWidth;
      new ResizeObserver(function () {
        var w = parts['sim-plot'].clientWidth;
        if (w !== lastWidth) { lastWidth = w; render(); }
      }).observe(parts['sim-plot']);
    }
    return { update: function (next) { current = next; render(); } };
  }

  function axisLayer(svg, container, geo, yTicks, yFmt, yLabel) {
    var grid = cssVar(container, '--sim-grid', 'rgba(43,43,44,0.1)');
    var ink = cssVar(container, '--sim-ink-light', 'rgba(43,43,44,0.72)');
    yTicks.forEach(function (t) {
      var y = geo.y(t);
      el('line', { x1: geo.left, x2: geo.right, y1: y, y2: y, stroke: grid, 'stroke-width': 1 }, svg);
      var label = el('text', {
        x: geo.left - 8, y: y, 'text-anchor': 'end', 'dominant-baseline': 'middle',
        fill: ink, class: 'sim-axis-text',
      }, svg);
      label.textContent = fmt(t, yFmt);
    });
    if (yLabel) {
      var yl = el('text', { x: geo.left, y: 12, fill: ink, class: 'sim-axis-title' }, svg);
      yl.textContent = yLabel;
    }
  }

  // ---------- line chart ----------
  /* spec = {
       x: {values: [..numbers], label: 'Year', format: {fmt opts},
           labels: optional text per value, e.g. month names},
       y: {label: 'Liters per year', format: {...}, min: 0, max: optional},
       series: [{name, values, color: slot 1-6, dashed: bool, area: bool,
                 stack: bool}],   series with stack: true pile up as filled
                                  layers, in order; the rest draw as lines on top
       markers: [{x, label}],      vertical reference lines
       hLines:  [{y, label}],      horizontal reference lines
       height: 320
     } */
  function drawLine(container, parts, spec) {
    var plot = parts['sim-plot'];
    var tip = parts.tip;
    Array.prototype.slice.call(plot.querySelectorAll('svg')).forEach(function (n) { n.remove(); });
    var series = spec.series || [];
    renderLegend(parts['sim-legend'], series, container, 'line');

    var width = Math.max(280, plot.clientWidth || 640);
    var height = spec.height || 320;
    var narrow = width < 480;
    var xs = spec.x.values;
    var xFmt = spec.x.format || {};
    var yFmt = (spec.y && spec.y.format) || {};

    var stackedIdx = [];
    series.forEach(function (s, i) { if (s.stack) stackedIdx.push(i); });
    var tops = stack(stackedIdx.map(function (i) { return series[i].values; }));
    var plotted = series.map(function (s, i) {
      var k = stackedIdx.indexOf(i);
      return k < 0 ? s.values : tops[k];
    });
    var all = [];
    plotted.forEach(function (vals) { vals.forEach(function (v) { if (isFinite(v)) all.push(v); }); });
    (spec.hLines || []).forEach(function (h) { all.push(h.y); });
    var yMin = spec.y && spec.y.min !== undefined ? spec.y.min : Math.min(0, Math.min.apply(null, all));
    var yMax = spec.y && spec.y.max !== undefined ? spec.y.max : Math.max.apply(null, all.concat([yMin + 1]));
    var yTicks = niceTicks(yMin, yMax, narrow ? 4 : 5);
    yMin = yTicks[0];
    yMax = yTicks[yTicks.length - 1];

    // End labels only for plain lines: stacked layers are named by the legend.
    var endLabels = !narrow && stackedIdx.length === 0 && series.length >= 2 && series.length <= 4;
    var longest = 0;
    series.forEach(function (s) { longest = Math.max(longest, s.name.length); });
    var yLabelWidth = 0;
    yTicks.forEach(function (t) { yLabelWidth = Math.max(yLabelWidth, fmt(t, yFmt).length); });

    var geo = {
      left: 14 + yLabelWidth * 7.2,
      right: width - (endLabels ? Math.min(150, 16 + longest * 7) : 16),
      top: 26,
      bottom: height - 34,
    };
    var xMin = xs[0], xMax = xs[xs.length - 1];
    geo.x = function (v) { return geo.left + (xMax === xMin ? 0 : (v - xMin) / (xMax - xMin)) * (geo.right - geo.left); };
    geo.y = function (v) { return geo.bottom - (v - yMin) / (yMax - yMin) * (geo.bottom - geo.top); };

    var svg = el('svg', {
      width: width, height: height, viewBox: '0 0 ' + width + ' ' + height,
      role: 'img', 'aria-label': (container.querySelector('figcaption') || {}).textContent || 'Chart',
    });
    plot.insertBefore(svg, tip);
    axisLayer(svg, container, geo, yTicks, yFmt, spec.y && spec.y.label);

    var ink = cssVar(container, '--sim-ink-light', 'rgba(43,43,44,0.72)');
    var xTicks = spec.x.ticks ||
      (spec.x.labels && xs.length <= (narrow ? 6 : 12) ? xs.slice() :
       spec.x.labels ? xs.filter(function (_, j) { return j % 2 === 0; }) :
       niceTicks(xMin, xMax, narrow ? 4 : 7).filter(function (t) { return t >= xMin && t <= xMax; }));
    xTicks.forEach(function (t) {
      var tx = el('text', { x: geo.x(t), y: geo.bottom + 18, 'text-anchor': 'middle', fill: ink, class: 'sim-axis-text' }, svg);
      tx.textContent = xLabel(spec.x, t);
    });
    if (spec.x.label) {
      var xl = el('text', { x: geo.right, y: height - 2, 'text-anchor': 'end', fill: ink, class: 'sim-axis-title' }, svg);
      xl.textContent = spec.x.label;
    }

    var refInk = cssVar(container, '--sim-ink', '#2B2B2C');
    (spec.hLines || []).forEach(function (h) {
      var y = geo.y(h.y);
      el('line', { x1: geo.left, x2: geo.right, y1: y, y2: y, stroke: refInk, 'stroke-width': 1, 'stroke-dasharray': '4 4', opacity: 0.6 }, svg);
      if (h.label) {
        // Right-aligned, clear of the y-axis title and of marker labels at
        // the top-left; drops below the line when it sits near the top.
        var below = y - 6 < geo.top + 14;
        var t = el('text', {
          x: geo.right - 4, y: below ? y + 14 : y - 6, 'text-anchor': 'end',
          fill: refInk, class: 'sim-ref-text',
        }, svg);
        t.textContent = h.label;
      }
    });
    (spec.markers || []).forEach(function (m) {
      var x = geo.x(m.x);
      el('line', { x1: x, x2: x, y1: geo.top, y2: geo.bottom, stroke: refInk, 'stroke-width': 1, 'stroke-dasharray': '4 4', opacity: 0.6 }, svg);
      if (m.label) {
        // Flip to the left of the line when the label would run off the plot.
        var flip = x + 6 + m.label.length * 6.5 > geo.right;
        var t = el('text', {
          x: flip ? x - 6 : x + 6, y: geo.top + 10, 'text-anchor': flip ? 'end' : 'start',
          fill: refInk, class: 'sim-ref-text',
        }, svg);
        t.textContent = m.label;
      }
    });

    var surface = cssVar(container, '--sim-surface', '#fffefe');
    var ends = [];
    function linePath(vals) {
      var d = '';
      vals.forEach(function (v, j) {
        if (!isFinite(v)) return;
        d += (d ? 'L' : 'M') + geo.x(xs[j]).toFixed(1) + ',' + geo.y(v).toFixed(1);
      });
      return d;
    }
    stackedIdx.forEach(function (i, k) {
      var color = seriesColor(container, series[i].color || i + 1);
      var upper = tops[k];
      var lower = k ? tops[k - 1] : xs.map(function () { return Math.max(yMin, 0); });
      var d = linePath(upper);
      for (var j = xs.length - 1; j >= 0; j--) d += 'L' + geo.x(xs[j]).toFixed(1) + ',' + geo.y(lower[j]).toFixed(1);
      el('path', { d: d + 'Z', fill: color, opacity: 0.9, stroke: 'none' }, svg);
    });
    // 2px surface seam between layers.
    stackedIdx.forEach(function (i, k) {
      if (k === stackedIdx.length - 1) return;
      el('path', { d: linePath(tops[k]), fill: 'none', stroke: surface, 'stroke-width': 2, 'stroke-linejoin': 'round' }, svg);
    });

    series.forEach(function (s, i) {
      if (s.stack) return;
      var color = seriesColor(container, s.color || i + 1);
      var d = '';
      s.values.forEach(function (v, j) {
        if (!isFinite(v)) return;
        d += (d ? 'L' : 'M') + geo.x(xs[j]).toFixed(1) + ',' + geo.y(v).toFixed(1);
      });
      if (s.area && d) {
        el('path', {
          d: d + 'L' + geo.x(xs[xs.length - 1]).toFixed(1) + ',' + geo.y(Math.max(yMin, 0)) +
             'L' + geo.x(xs[0]).toFixed(1) + ',' + geo.y(Math.max(yMin, 0)) + 'Z',
          fill: color, opacity: 0.14, stroke: 'none',
        }, svg);
      }
      el('path', {
        d: d, fill: 'none', stroke: color, 'stroke-width': 2,
        'stroke-linejoin': 'round', 'stroke-linecap': 'round',
        'stroke-dasharray': s.dashed ? '6 5' : 'none',
      }, svg);
      var last = s.values.length - 1;
      while (last > 0 && !isFinite(s.values[last])) last--;
      ends.push({ y: geo.y(s.values[last]), name: s.name, color: color });
    });

    if (endLabels) {
      ends.sort(function (a, b) { return a.y - b.y; });
      for (var k = 1; k < ends.length; k++) {
        if (ends[k].y - ends[k - 1].y < 14) ends[k].y = ends[k - 1].y + 14;
      }
      // If that pushed the lowest label past the plot, shift the pile back up.
      for (var m = ends.length - 1; m >= 0; m--) {
        var limit = m === ends.length - 1 ? geo.bottom : ends[m + 1].y - 14;
        if (ends[m].y > limit) ends[m].y = limit;
      }
      ends.forEach(function (e) {
        var t = el('text', { x: geo.right + 8, y: e.y, 'dominant-baseline': 'middle', fill: refInk, class: 'sim-end-label' }, svg);
        t.textContent = e.name;
      });
    }

    // Hover: crosshair + tooltip at the nearest x.
    var cross = el('line', { y1: geo.top, y2: geo.bottom, stroke: refInk, 'stroke-width': 1, opacity: 0 }, svg);
    var dots = series.map(function (s, i) {
      return el('circle', { r: 4, fill: seriesColor(container, s.color || i + 1), stroke: surface, 'stroke-width': 2, opacity: 0 }, svg);
    });
    var hit = el('rect', { x: geo.left, y: geo.top, width: geo.right - geo.left, height: geo.bottom - geo.top, fill: 'transparent' }, svg);
    function move(evt) {
      var rect = svg.getBoundingClientRect();
      var point = evt.touches ? evt.touches[0] : evt;
      var px = point.clientX - rect.left;
      var best = 0;
      xs.forEach(function (v, j) { if (Math.abs(geo.x(v) - px) < Math.abs(geo.x(xs[best]) - px)) best = j; });
      var cx = geo.x(xs[best]);
      cross.setAttribute('x1', cx); cross.setAttribute('x2', cx); cross.setAttribute('opacity', 0.35);
      var html = '<strong>' + escapeHtml(spec.x.labels ? xLabel(spec.x, xs[best]) :
        (spec.x.label ? spec.x.label + ' ' : '') + fmt(xs[best], xFmt)) + '</strong>';
      series.forEach(function (s, i) {
        var v = s.values[best];
        if (isFinite(v)) {
          dots[i].setAttribute('cx', cx); dots[i].setAttribute('cy', geo.y(plotted[i][best])); dots[i].setAttribute('opacity', 1);
        } else {
          dots[i].setAttribute('opacity', 0);
        }
        html += '<span class="sim-tooltip-row"><span class="sim-swatch sim-swatch--line" style="--swatch:' +
          seriesColor(container, s.color || i + 1) + '"></span>' + escapeHtml(s.name) + ': <b>' + escapeHtml(fmt(v, yFmt)) + '</b></span>';
      });
      showTip(tip, plot, html, cx, (geo.top + geo.bottom) / 2);
    }
    function leave() {
      cross.setAttribute('opacity', 0);
      dots.forEach(function (d) { d.setAttribute('opacity', 0); });
      tip.hidden = true;
    }
    hit.addEventListener('mousemove', move);
    hit.addEventListener('touchmove', move, { passive: true });
    hit.addEventListener('mouseleave', leave);
    hit.addEventListener('touchend', leave);

    // Table view: thin long series to at most ~25 rows.
    var stride = Math.max(1, Math.ceil(xs.length / 25));
    var rows = [];
    for (var r = 0; r < xs.length; r += stride) {
      rows.push([xLabel(spec.x, xs[r])].concat(series.map(function (s) { return fmt(s.values[r], yFmt); })));
    }
    if ((xs.length - 1) % stride !== 0) {
      var lastIdx = xs.length - 1;
      rows.push([xLabel(spec.x, xs[lastIdx])].concat(series.map(function (s) { return fmt(s.values[lastIdx], yFmt); })));
    }
    renderTable(parts.table, [spec.x.label || ''].concat(series.map(function (s) { return s.name; })), rows);
  }

  // ---------- bar chart ----------
  /* spec = {
       categories: ['Farmer', 'Exporter', ...],
       series: [{name, values, color}],
       stacked: false,
       y: {label, format, max},
       height: 300
     } */
  function drawBar(container, parts, spec) {
    var plot = parts['sim-plot'];
    var tip = parts.tip;
    Array.prototype.slice.call(plot.querySelectorAll('svg')).forEach(function (n) { n.remove(); });
    var series = spec.series || [];
    var cats = spec.categories;
    renderLegend(parts['sim-legend'], series, container, 'bar');

    var width = Math.max(280, plot.clientWidth || 640);
    var height = spec.height || 300;
    var narrow = width < 480;
    var yFmt = (spec.y && spec.y.format) || {};

    var totals = cats.map(function (_, j) {
      return spec.stacked
        ? series.reduce(function (sum, s) { return sum + Math.max(0, s.values[j] || 0); }, 0)
        : Math.max.apply(null, series.map(function (s) { return s.values[j] || 0; }));
    });
    var yMax = spec.y && spec.y.max !== undefined ? spec.y.max : Math.max.apply(null, totals.concat([1]));
    var yTicks = niceTicks(0, yMax, narrow ? 4 : 5);
    yMax = yTicks[yTicks.length - 1];
    var yLabelWidth = 0;
    yTicks.forEach(function (t) { yLabelWidth = Math.max(yLabelWidth, fmt(t, yFmt).length); });

    var geo = { left: 14 + yLabelWidth * 7.2, right: width - 12, top: 26, bottom: height - 40 };
    geo.y = function (v) { return geo.bottom - v / yMax * (geo.bottom - geo.top); };
    var svg = el('svg', {
      width: width, height: height, viewBox: '0 0 ' + width + ' ' + height,
      role: 'img', 'aria-label': (container.querySelector('figcaption') || {}).textContent || 'Chart',
    });
    plot.insertBefore(svg, tip);
    axisLayer(svg, container, geo, yTicks, yFmt, spec.y && spec.y.label);

    var ink = cssVar(container, '--sim-ink-light', 'rgba(43,43,44,0.72)');
    var band = (geo.right - geo.left) / cats.length;
    var groupWidth = Math.min(band * 0.7, spec.stacked ? 64 : 40 * series.length);
    var gap = 2;
    var barWidth = spec.stacked ? groupWidth : (groupWidth - gap * (series.length - 1)) / series.length;

    cats.forEach(function (cat, j) {
      var x0 = geo.left + band * j + (band - groupWidth) / 2;
      var base = 0;
      series.forEach(function (s, i) {
        var v = Math.max(0, s.values[j] || 0);
        var color = seriesColor(container, s.color || i + 1);
        var x = spec.stacked ? x0 : x0 + i * (barWidth + gap);
        var yTop = geo.y(base + v);
        var yBottom = geo.y(base);
        var h = Math.max(0, yBottom - yTop - (spec.stacked && base > 0 ? gap : 0));
        if (h > 0) {
          var isTop = !spec.stacked || i === series.length - 1;
          var rr = Math.min(4, barWidth / 2, h);
          var path = isTop
            ? 'M' + x + ',' + (yTop + h) + 'V' + (yTop + rr) + 'Q' + x + ',' + yTop + ' ' + (x + rr) + ',' + yTop +
              'H' + (x + barWidth - rr) + 'Q' + (x + barWidth) + ',' + yTop + ' ' + (x + barWidth) + ',' + (yTop + rr) +
              'V' + (yTop + h) + 'Z'
            : 'M' + x + ',' + (yTop + h) + 'V' + yTop + 'H' + (x + barWidth) + 'V' + (yTop + h) + 'Z';
          el('path', { d: path, fill: color }, svg);
        }
        if (spec.stacked) base += v;
      });
      var label = el('text', { x: geo.left + band * j + band / 2, y: geo.bottom + 18, 'text-anchor': 'middle', fill: ink, class: 'sim-axis-text' }, svg);
      label.textContent = cat;

      var hit = el('rect', { x: geo.left + band * j, y: geo.top, width: band, height: geo.bottom - geo.top, fill: 'transparent' }, svg);
      hit.addEventListener('mousemove', function () {
        var html = '<strong>' + escapeHtml(cat) + '</strong>';
        series.forEach(function (s, i) {
          html += '<span class="sim-tooltip-row"><span class="sim-swatch sim-swatch--bar" style="--swatch:' +
            seriesColor(container, s.color || i + 1) + '"></span>' + escapeHtml(s.name) + ': <b>' + escapeHtml(fmt(s.values[j], yFmt)) + '</b></span>';
        });
        showTip(tip, plot, html, geo.left + band * j + band / 2, geo.y(totals[j]));
      });
      hit.addEventListener('mouseleave', function () { tip.hidden = true; });
    });

    renderTable(parts.table, [''].concat(series.map(function (s) { return s.name; })),
      cats.map(function (cat, j) { return [cat].concat(series.map(function (s) { return fmt(s.values[j], yFmt); })); }));
  }

  return {
    fmt: fmt,
    niceTicks: niceTicks,
    stack: stack,
    xLabel: xLabel,
    bind: bind,
    stat: stat,
    lineChart: function (container, spec) { return chart(container, spec, drawLine); },
    barChart: function (container, spec) { return chart(container, spec, drawBar); },
  };
});
