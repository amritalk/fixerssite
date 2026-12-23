/* Grow a Reef: model + page. Model tests: tests/js/reef-recovery.test.js */
(function () {
  'use strict';

  // All rates are per month. Stylized values; see the page's Assumptions.
  var COVER_GROWTH = 0.6;     // life covers bare concrete within about a year (episode)
  var COVER_START = 0.01;
  var COVER_LOSS_PER_PASS = 0.06;  // seabed life removed per otter-trawl pass (Hiddink et al. 2017)
  var BLOCK_LOSS_PER_PASS = 0.002; // share of blocks toppled or buried per pass (rough estimate)
  var FISH_GROWTH = 0.3;      // fish fill the reef in roughly 1-2 years (rough estimate)
  var FISH_LOSS_PER_PASS = 0.03;   // reef fish caught or scattered per pass (rough estimate)
  var HARVEST = 0.02;         // fishermen's hook-and-line catch per month (rough estimate)
  var KG_PER_BLOCK = 40;      // fish a fully grown block can support (rough estimate)
  var BARE_CATCH = 10;        // kg per trip over bare, trawled seabed (rough estimate)
  var CATCH_PER_KG = 0.40;    // extra kg per trip per kg of fish per block; sets ~2.5x (episode)

  function grow(v, passes) {
    var months = Math.round(v.years * 12);
    var cover = COVER_START, blocks = v.modules, fish = 1 * v.modules;
    var out = { cover: [], blocks: [], fish: [], capacity: [] };
    function record() {
      var k = KG_PER_BLOCK * blocks * (0.2 + 0.8 * cover);
      if (fish > k) fish = k; // fish without shelter move away
      out.cover.push(cover); out.blocks.push(blocks); out.fish.push(fish); out.capacity.push(k);
      return k;
    }
    var k = record();
    for (var m = 1; m <= months; m++) {
      cover += COVER_GROWTH * cover * (1 - cover);
      cover *= Math.pow(1 - COVER_LOSS_PER_PASS, passes);
      blocks *= Math.pow(1 - BLOCK_LOSS_PER_PASS, passes);
      fish += FISH_GROWTH * fish * (1 - fish / k) - HARVEST * fish;
      fish *= Math.pow(1 - FISH_LOSS_PER_PASS, passes);
      fish = Math.max(0, fish);
      k = record();
    }
    return out;
  }

  function firstTime(series, test) {
    for (var i = 0; i < series.length; i++) if (test(series[i], i)) return i / 12;
    return null;
  }

  function catchPerTrip(fish, blocks) {
    return BARE_CATCH + CATCH_PER_KG * (blocks > 0 ? fish / blocks : 0);
  }

  function simulate(v) {
    var passes = v.trawling * (1 - v.protection / 100);
    var a = grow(v, passes);
    var b = grow(v, 0);
    var n = a.fish.length - 1;
    var t = a.fish.map(function (_, i) { return i / 12; });
    return {
      t: t,
      cover: a.cover, blocks: a.blocks, fish: a.fish, capacity: a.capacity,
      fishNoTrawl: b.fish, coverNoTrawl: b.cover,
      passes: passes,
      finalFish: a.fish[n],
      finalNoTrawl: b.fish[n],
      habitat: 100 * a.cover[n] * a.blocks[n] / v.modules,
      blocksLeft: a.blocks[n] / v.modules,
      coverHalfYear: firstTime(a.cover, function (c) { return c >= 0.5; }),
      fishHalfYear: firstTime(a.fish, function (f) { return f >= 0.5 * KG_PER_BLOCK * v.modules; }),
      catchBare: BARE_CATCH,
      catchReef: catchPerTrip(a.fish[n], v.modules),
      catchNoTrawl: catchPerTrip(b.fish[n], v.modules),
    };
  }

  var model = { simulate: simulate };
  if (typeof module === 'object' && module.exports) { module.exports = model; return; }

  var root = document.querySelector('.sim');
  var chart = Sims.lineChart(document.getElementById('chart-main'), {
    x: { values: [0], label: 'Year' }, y: { label: 'Fish on the reef (kg)' }, series: [],
  });
  var bars = Sims.barChart(document.getElementById('chart-catch'), {
    categories: [], series: [], y: { label: 'kg per trip' },
  });

  function when(years) {
    if (years === null) return null;
    return years < 1 ? Math.max(1, Math.round(years * 12)) + ' months' : Sims.fmt(years, { decimals: 1 }) + ' years';
  }

  function yearTicks(years) {
    var step = Math.max(1, Math.ceil(years / 6)), ticks = [];
    for (var y = 0; y <= years; y += step) ticks.push(y);
    return ticks;
  }

  Sims.bind(root, function (v) {
    var r = simulate(v);
    Sims.stat(root, 'fish', Sims.fmt(r.finalFish / 1000, { decimals: 1, suffix: ' t' }));
    Sims.stat(root, 'habitat', Sims.fmt(r.habitat) + ' / 100');
    Sims.stat(root, 'catch', Sims.fmt(r.catchReef / r.catchBare, { decimals: 1, suffix: '×' }));
    Sims.stat(root, 'blocks', Sims.fmt(r.blocksLeft * 100, { suffix: '%' }));

    var lost = r.finalNoTrawl > 0 ? 1 - r.finalFish / r.finalNoTrawl : 0;
    var text = r.coverHalfYear !== null
      ? 'Living growth covers half the blocks after ' + when(r.coverHalfYear) + '. '
      : 'Trawling scrapes the blocks clean faster than life can settle on them. ';
    text += 'After ' + v.years + ' years the reef holds about ' + Sims.fmt(r.finalFish / 1000, { decimals: 1 }) +
      ' tonnes of fish, and fishermen bring home ' + Sims.fmt(r.catchReef / r.catchBare, { decimals: 1 }) +
      ' times the catch per trip they got over bare seabed.';
    if (lost > 0.02) text += ' Trawling costs ' + Sims.fmt(lost * 100) + '% of the fish a protected reef would hold.';
    root.querySelector('[data-takeaway]').textContent = text;

    var markers = [];
    if (r.coverHalfYear !== null) markers.push({ x: r.coverHalfYear, label: 'Covered in life' });
    if (r.fishHalfYear !== null && (r.coverHalfYear === null || r.fishHalfYear - r.coverHalfYear > 0.12 * v.years)) {
      markers.push({ x: r.fishHalfYear, label: 'Half full of fish' });
    }
    chart.update({
      x: { values: r.t, label: 'Year', format: { decimals: 0 }, ticks: yearTicks(v.years) },
      y: { label: 'Fish on the reef (kg)', format: { compact: true }, min: 0 },
      series: [
        { name: 'Your reef', values: r.fish, color: 1 },
        { name: 'With no trawling', values: r.fishNoTrawl, color: 2, dashed: true },
      ],
      markers: markers,
    });

    bars.update({
      categories: ['Bare seabed', 'Your reef', 'No trawling'],
      series: [{ name: 'Catch per trip', values: [r.catchBare, r.catchReef, r.catchNoTrawl], color: 1 }],
      y: { label: 'Fishermen\u2019s catch, kg per trip', format: { decimals: 0 } },
    });
  });
})();
