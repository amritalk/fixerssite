/* Race the Algal Bloom: model + page. Model tests: tests/js/algal-bloom.test.js */
(function () {
  'use strict';

  var SEASON_DAYS = 120;        // June through September
  var START = 0.1;              // thousand cells per mL on day 0 (100 cells/mL)
  var UNSAFE = 100;             // WHO moderate-risk level: 100,000 cells/mL
  var DETECT = {                // bloom size (thousand cells/mL) at which each method notices it
    satellite: 20,              // daily satellite images flag about 20,000 cells/mL (rough estimate)
    sampling: 20,               // lab samples use the same alert level, but only on sample days
    visible: 200,               // green scum people can see (rough estimate)
  };
  var SAMPLE_EVERY = 14, FIRST_SAMPLE = 14;   // one sampling trip every two weeks
  var KILL = 0.4;               // after treatment the bloom keeps 40% of itself per day
  var REGROW = 0.15;            // regrowth speed after treatment, as a share of the normal rate

  function growthRate(temperature) {
    // About 0.2 per day at 25 °C, doubling with every 10 °C warmer (rough estimate).
    return 0.2 * Math.pow(2, (temperature - 25) / 10);
  }

  function detectionDay(series, method) {
    var threshold = DETECT[method] || DETECT.satellite;
    for (var d = 0; d < series.length; d++) {
      var looked = method !== 'sampling' || (d >= FIRST_SAMPLE && (d - FIRST_SAMPLE) % SAMPLE_EVERY === 0);
      if (looked && series[d] >= threshold) return d;
    }
    return null;
  }

  function simulate(inputs) {
    var capacity = inputs.nutrients * 100;          // thousand cells/mL the nutrients can support
    var r = growthRate(inputs.temperature);
    var days = [], untreated = [], treated = [];
    var b = START;
    for (var d = 0; d <= SEASON_DAYS; d++) {
      days.push(d);
      untreated.push(b);
      b += r * b * (1 - b / capacity);
    }

    var detectDay = detectionDay(untreated, inputs.detection);
    var treatDay = detectDay === null ? null : Math.min(SEASON_DAYS, detectDay + inputs.delay);
    var dose = treatDay === null ? 0 : untreated[treatDay];

    b = START;
    var collapsed = false;
    for (d = 0; d <= SEASON_DAYS; d++) {
      if (treatDay === null || d <= treatDay) {
        b = untreated[d];
      } else if (!collapsed) {
        b = Math.max(START, b * KILL);
        if (b <= START) collapsed = true;
      } else {
        b += REGROW * r * b * (1 - b / capacity);
      }
      treated.push(Math.min(b, untreated[d]));
    }

    function count(series) { return series.filter(function (v) { return v >= UNSAFE; }).length; }
    var doseSatellite = inputs.detection === 'satellite' ? dose
      : simulate({ nutrients: inputs.nutrients, temperature: inputs.temperature, detection: 'satellite', delay: inputs.delay }).dose;

    return {
      days: days, treated: treated, untreated: untreated,
      detectDay: detectDay, treatDay: treatDay,
      dose: dose, doseSatellite: doseSatellite,
      doseRatio: doseSatellite > 0 && dose > 0 ? dose / doseSatellite : null,
      peak: Math.max.apply(null, treated), peakUntreated: Math.max.apply(null, untreated),
      unsafeDays: count(treated), unsafeDaysUntreated: count(untreated),
      unsafeLevel: UNSAFE,
    };
  }

  var model = { simulate: simulate };
  if (typeof module === 'object' && module.exports) { module.exports = model; return; }

  var root = document.querySelector('.sim');
  var chart = Sims.lineChart(document.getElementById('chart-main'), {
    x: { values: [0], label: 'Day' }, y: { label: 'Thousand cells per mL' }, series: [],
  });
  var METHOD = { satellite: 'satellite', sampling: 'water samples', visible: 'eye' };

  Sims.bind(root, function (v) {
    var r = simulate(v);
    var cells = function (k) { return Sims.fmt(Math.round(k) * 1000); };
    Sims.stat(root, 'treated', r.treatDay === null ? 'Never' : 'Day ' + r.treatDay);
    Sims.stat(root, 'size', r.treatDay === null ? '–' : Sims.fmt(r.dose, { suffix: 'K/mL' }));
    Sims.stat(root, 'dose', r.doseRatio === null ? '–' : Sims.fmt(r.doseRatio, { decimals: 1, suffix: '×' }));
    Sims.stat(root, 'unsafe', r.unsafeDays + ' vs ' + r.unsafeDaysUntreated);

    var text;
    if (r.treatDay === null) {
      text = r.unsafeDaysUntreated
        ? 'This bloom never gets big enough to be noticed this way, so it is never treated, yet the water is unsafe for swimming on ' + r.unsafeDaysUntreated + ' days. Try satellite monitoring.'
        : 'With this little nutrient runoff the bloom stays below the health warning level all summer, so no treatment is needed.';
    } else if (v.detection === 'satellite') {
      text = 'Spotted from space on day ' + r.detectDay + ', the bloom is treated at about ' + cells(r.dose) +
        ' cells per mL. The lake has ' + (r.unsafeDays ? r.unsafeDays + ' unsafe days' : 'no unsafe days') +
        ', compared with ' + r.unsafeDaysUntreated + ' if nobody acts.';
    } else {
      text = 'Found by ' + METHOD[v.detection] + ' on day ' + r.detectDay + ', the bloom has grown to about ' + cells(r.dose) +
        ' cells per mL by the time it is treated, so it takes ' + Sims.fmt(r.doseRatio, { decimals: 1 }) +
        ' times as much treatment as catching it by satellite. Swimmers lose ' + r.unsafeDays + ' days.';
    }
    root.querySelector('[data-takeaway]').textContent = text;

    chart.update({
      x: { values: r.days, label: 'Day of summer' },
      y: { label: 'Thousand cells per mL', min: 0, format: { decimals: 0 } },
      series: [
        { name: 'Treated', values: r.treated, color: 1 },
        { name: 'No treatment', values: r.untreated, color: 2, dashed: true },
      ],
      markers: r.treatDay === null ? [] : [{ x: r.treatDay, label: 'Treatment' }],
      hLines: [{ y: r.unsafeLevel, label: 'Unsafe for swimming' }],
    });
  });
})();
