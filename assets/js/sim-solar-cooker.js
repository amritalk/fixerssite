/* Cook with the Sun: model + page. Model tests: tests/js/solar-cooker.test.js */
(function () {
  'use strict';

  // gain: sunlight that ends up as heat in the pot, as an effective area in m².
  // loss: heat leaking out per degree the pot is hotter than the air, in watts per °C.
  // Rough estimates, tuned so the panel cooker matches field tests (see the page).
  var COOKERS = {
    panel: { name: 'Panel cooker', gain: 0.09, loss: 0.9 },
    box: { name: 'Box cooker', gain: 0.12, loss: 1.0 },
    parabolic: { name: 'Parabolic cooker', gain: 0.45, loss: 3.0 },
  };
  var MINUTES = 240;            // four hours of good midday sun
  var WATER_J_PER_L_C = 4186;   // energy to warm 1 liter of water by 1 °C
  var POT_J_PER_C = 900;        // a 1 kg aluminum pot
  var BOIL = 100, PASTEURIZE = 65, SIMMER = 90;
  var KG_PER_TRIP = 20;         // one head-load of firewood (rough estimate)
  var HOURS_PER_TRIP = 5;       // walking out, cutting and carrying back (rough estimate)
  var KG_PER_TREE = 100;        // firewood from one small dryland tree (rough estimate)

  function heat(cooker, inputs) {
    var c = COOKERS[cooker];
    var capacity = inputs.liters * WATER_J_PER_L_C + POT_J_PER_C;
    var t = inputs.ambient, temps = [t];
    for (var m = 1; m <= MINUTES; m++) {
      var watts = c.gain * inputs.sun - c.loss * (t - inputs.ambient);
      t = Math.min(BOIL, t + watts * 60 / capacity);
      temps.push(t);
    }
    return temps;
  }

  function firstAt(temps, level) {
    for (var i = 0; i < temps.length; i++) if (temps[i] >= level) return i;
    return null;
  }

  function simulate(inputs) {
    var minutes = [], temps = {}, reach65 = {}, reach90 = {};
    for (var m = 0; m <= MINUTES; m++) minutes.push(m);
    Object.keys(COOKERS).forEach(function (k) {
      temps[k] = heat(k, inputs);
      reach65[k] = firstAt(temps[k], PASTEURIZE);
      reach90[k] = firstAt(temps[k], SIMMER);
    });
    var chosen = COOKERS[inputs.cooker] ? inputs.cooker : 'panel';

    // A pot that never gets hot enough to cook replaces no wood fire.
    var sunShare = reach90[chosen] === null ? 0 : inputs.sunShare;
    var woodWithout = inputs.households * inputs.woodPerDay * 365 / 1000;   // tonnes a year
    var woodSavedTonnes = inputs.households * inputs.woodPerDay * inputs.sunnyDays * sunShare / 100 / 1000;
    var savedKgPerHouseholdWeek = inputs.woodPerDay * 7 * (inputs.sunnyDays / 365) * sunShare / 100;
    var tripsSavedPerWeek = savedKgPerHouseholdWeek / KG_PER_TRIP;

    return {
      minutes: minutes, temps: temps, reach65: reach65, reach90: reach90,
      cooker: chosen, cookerName: COOKERS[chosen].name,
      minutesTo65: reach65[chosen], minutesTo90: reach90[chosen],
      maxTemp: Math.max.apply(null, temps[chosen]),
      woodWithout: woodWithout, woodWith: woodWithout - woodSavedTonnes, woodSavedTonnes: woodSavedTonnes,
      tripsSavedPerWeek: tripsSavedPerWeek,
      hoursSavedPerWeek: tripsSavedPerWeek * HOURS_PER_TRIP,
      treesSaved: woodSavedTonnes * 1000 / KG_PER_TREE,
      names: Object.keys(COOKERS).map(function (k) { return COOKERS[k].name; }),
      levels: { pasteurize: PASTEURIZE, boil: BOIL },
    };
  }

  var model = { simulate: simulate };
  if (typeof module === 'object' && module.exports) { module.exports = model; return; }

  var root = document.querySelector('.sim');
  var heatChart = Sims.lineChart(document.getElementById('chart-main'), {
    x: { values: [0], label: 'Minutes' }, y: { label: '°C' }, series: [],
  });
  var woodChart = Sims.barChart(document.getElementById('chart-wood'), {
    categories: ['Today', 'With solar cookers'], series: [], y: { label: 'Tonnes' },
  });
  function short(m) {
    if (m === null) return 'Over 4 h';
    if (m < 60) return m + ' min';
    var r = m % 60;
    return Math.floor(m / 60) + 'h ' + (r < 10 ? '0' : '') + r + 'm';
  }
  function mins(m) {
    if (m === null) return 'Not in 4 hrs';
    if (m < 60) return m + ' min';
    var h = Math.floor(m / 60), r = m % 60;
    return h + ' h ' + (r < 10 ? '0' : '') + r + ' min';
  }

  Sims.bind(root, function (v) {
    var r = simulate(v);
    Sims.stat(root, 'pasteurize', short(r.minutesTo65));
    Sims.stat(root, 'cook', short(r.minutesTo90));
    Sims.stat(root, 'wood', Sims.fmt(r.woodSavedTonnes, { suffix: ' t' }));
    Sims.stat(root, 'hours', Sims.fmt(r.hoursSavedPerWeek, { decimals: 1, suffix: ' hrs' }));

    var cook = r.minutesTo65 === null
      ? 'In this weak sun the ' + r.cookerName.toLowerCase() + ' tops out at ' + Sims.fmt(r.maxTemp) + ' °C, too cool to make water safe.'
      : 'The ' + r.cookerName.toLowerCase() + ' makes ' + Sims.fmt(v.liters, { decimals: 1 }) + ' liters of water safe to drink in ' + mins(r.minutesTo65) +
        (r.minutesTo90 === null ? ', but never gets hot enough to simmer a meal.' : ' and reaches cooking heat in ' + mins(r.minutesTo90) + '.');
    var wood = r.minutesTo90 === null ? ' Without cooking heat, it saves no firewood.' : v.sunShare > 0
      ? ' Across ' + Sims.fmt(v.households) + ' households, cooking ' + v.sunShare + '% of meals with the sun saves ' +
        Sims.fmt(r.woodSavedTonnes) + ' tonnes of firewood a year, about ' + Sims.fmt(r.hoursSavedPerWeek, { decimals: 1 }) + ' hours of wood-gathering per family each week.'
      : '';
    root.querySelector('[data-takeaway]').textContent = cook + wood;

    heatChart.update({
      x: { values: r.minutes, label: 'Minutes', format: { decimals: 0 }, ticks: [0, 60, 120, 180, 240] },
      y: { label: 'Pot temperature (°C)', min: 0, max: 110, format: { decimals: 0 } },
      series: [
        { name: 'Panel', values: r.temps.panel, color: 1, dashed: v.cooker !== 'panel' },
        { name: 'Box', values: r.temps.box, color: 2, dashed: v.cooker !== 'box' },
        { name: 'Parabolic', values: r.temps.parabolic, color: 3, dashed: v.cooker !== 'parabolic' },
      ],
      hLines: [{ y: r.levels.pasteurize, label: 'Water safe (65 °C)' }, { y: r.levels.boil, label: 'Boiling' }],
    });
    woodChart.update({
      categories: ['Today', 'With solar cookers'],
      stacked: true,
      series: [
        { name: 'Firewood burned', values: [r.woodWithout, r.woodWith], color: 1 },
        { name: 'Firewood saved', values: [0, r.woodSavedTonnes], color: 2 },
      ],
      y: { label: 'Tonnes of firewood a year', format: { decimals: 0 } },
      height: 260,
    });
  });
})();
