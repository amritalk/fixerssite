/* Power Your Island: model + page. Model tests: tests/js/power-your-island.test.js */
(function () {
  'use strict';

  var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  var ONSHORE_CF = 0.26;   // rough estimate for Samsø's 1 MW onshore turbines
  var OFFSHORE_CF = 0.33;  // rough estimate for the 2.3 MW offshore turbines
  var SOLAR_KWH_PER_KW = 961 * 1.1; // Danish average full-load hours, ~10% more on Samsø (Jantzen et al. 2018)
  var COP = 3;             // heat pump: 3 units of heat per unit of electricity (rough estimate)

  // Seasonal shapes (rough estimates for Denmark). Each is normalized below.
  var HEAT = [15.5, 14, 12, 8.5, 5, 3, 2.5, 2.5, 4, 7.5, 11, 14.5];
  var ELEC = [1.15, 1.1, 1.05, 0.95, 0.9, 0.85, 0.85, 0.88, 0.92, 1.0, 1.1, 1.25];
  var WIND = [1.35, 1.2, 1.1, 0.9, 0.8, 0.7, 0.7, 0.75, 0.95, 1.1, 1.2, 1.25];
  var SUN = [2, 4, 8, 11.5, 14, 14, 14, 12, 9, 6, 3, 2];

  function shares(a) {
    var s = a.reduce(function (x, y) { return x + y; }, 0);
    return a.map(function (x) { return x / s; });
  }
  var heatShare = shares(HEAT), elecShare = shares(ELEC), windShare = shares(WIND), sunShare = shares(SUN);

  var presets = {
    before: { elec: 22, heat: 39, transport: 24, onshore: 0, offshore: 0, solar: 0, biomass: 10, heatpump: 0 },
    y2005: { elec: 21.5, heat: 43, transport: 24, onshore: 11, offshore: 23, solar: 0, biomass: 50, heatpump: 5 },
    today: { elec: 26, heat: 43, transport: 24, onshore: 11, offshore: 23, solar: 3, biomass: 65, heatpump: 20 },
  };

  function sum(a) { return a.reduce(function (x, y) { return x + y; }, 0); }

  function simulate(v) {
    var bioPct = Math.min(100, Math.max(0, v.biomass)) / 100;
    var hpPct = Math.min(1 - bioPct, Math.max(0, v.heatpump) / 100);
    var onYear = v.onshore * ONSHORE_CF * 8.76;      // GWh per year (MW x CF x 8,760 h / 1,000)
    var offYear = v.offshore * OFFSHORE_CF * 8.76;
    var sunYear = v.solar * SOLAR_KWH_PER_KW / 1000;
    var r = {
      months: MONTHS.map(function (_, i) { return i + 1; }), names: MONTHS, cop: COP,
      onshore: [], offshore: [], solar: [], heatDemand: [], heatBiomass: [], heatPumpHeat: [], heatOil: [],
      transport: [], elecDemand: [], elecUsedLocal: [], elecImport: [], elecExport: [], energyNeeded: [],
    };
    for (var m = 0; m < 12; m++) {
      var heat = v.heat * heatShare[m];
      var hpHeat = heat * hpPct;
      var elec = v.elec * elecShare[m] + hpHeat / COP;
      var on = onYear * windShare[m], off = offYear * windShare[m], pv = sunYear * sunShare[m];
      var made = on + off + pv;
      var used = Math.min(made, elec);
      r.onshore.push(on); r.offshore.push(off); r.solar.push(pv);
      r.heatDemand.push(heat);
      r.heatBiomass.push(heat * bioPct);
      r.heatPumpHeat.push(hpHeat);
      r.heatOil.push(heat - heat * bioPct - hpHeat);
      r.elecDemand.push(elec);
      r.elecUsedLocal.push(used);
      r.elecImport.push(elec - used);
      r.elecExport.push(made - used);
      // Energy the island must supply: electricity (incl. heat pumps) + heat burned from fuel
      // + fuel for cars, tractors and ferries (spread evenly over the year).
      r.transport.push((v.transport || 0) / 12);
      r.energyNeeded.push(elec + heat * bioPct + (heat - heat * bioPct - hpHeat) + (v.transport || 0) / 12);
    }
    var renewable = sum(r.onshore) + sum(r.offshore) + sum(r.solar) + sum(r.heatBiomass);
    r.elecDemandTotal = sum(r.elecDemand);
    r.netBalance = renewable / sum(r.energyNeeded);
    r.monthsShort = r.elecImport.filter(function (x) { return x > 1e-9; }).length;
    r.exported = sum(r.elecExport);
    r.imported = sum(r.elecImport);
    r.oilShare = sum(r.heatOil) / v.heat;
    r.windYear = onYear + offYear;
    return r;
  }

  var model = { simulate: simulate, presets: presets };
  if (typeof module === 'object' && module.exports) { module.exports = model; return; }

  var root = document.querySelector('.sim');
  var chart = Sims.lineChart(document.getElementById('chart-main'), {
    x: { values: [1], label: 'Month' }, y: { label: 'GWh per month' }, series: [],
  });
  var trade = Sims.barChart(document.getElementById('chart-trade'), {
    categories: [], series: [], y: { label: 'GWh per month' },
  });

  Sims.bind(root, function (v) {
    var r = simulate(v);
    Sims.stat(root, 'balance', Sims.fmt(r.netBalance * 100, { suffix: '%' }));
    Sims.stat(root, 'short', r.monthsShort + ' of 12');
    Sims.stat(root, 'exported', Sims.fmt(r.exported, { suffix: ' GWh' }));
    Sims.stat(root, 'oil', Sims.fmt(r.oilShare * 100, { suffix: '%' }));

    var text;
    if (r.netBalance >= 1) {
      text = 'Over a whole year the island makes ' + Sims.fmt(r.netBalance * 100) +
        '% of the energy it uses, so it counts as fossil-free on balance. ';
      text += r.monthsShort
        ? 'Even so, it still buys power from the mainland in ' + r.monthsShort +
          (r.monthsShort === 1 ? ' month' : ' months') + ' and sells ' + Sims.fmt(r.exported) + ' GWh in the others: the sea cable is its battery.'
        : 'It makes more electricity than it needs in every month and sells ' + Sims.fmt(r.exported) +
          ' GWh to the mainland, though on calm days it still draws power back through the sea cable.';
    } else {
      text = 'The island makes only ' + Sims.fmt(r.netBalance * 100) +
        '% of the energy it uses. The rest arrives by ship and cable as oil and mainland power. ';
      text += r.monthsShort === 12 ? 'It is short of electricity every month.' :
        'It is short of electricity in ' + r.monthsShort + ' of 12 months.';
    }
    if (r.oilShare > 0.005) text += ' ' + Sims.fmt(r.oilShare * 100) + '% of homes\u2019 heat still comes from oil.';
    root.querySelector('[data-takeaway]').textContent = text;

    var peak = 0;
    r.months.forEach(function (_, m) {
      peak = Math.max(peak, r.energyNeeded[m], r.onshore[m] + r.offshore[m] + r.solar[m] + r.heatBiomass[m]);
    });
    chart.update({
      x: { values: r.months, label: 'Month', labels: r.names },
      y: { label: 'GWh per month', format: { decimals: Sims.niceTicks(0, peak, 5).concat(Sims.niceTicks(0, peak, 4)).some(function (t) { return t % 1; }) ? 1 : 0 }, min: 0 },
      series: [
        { name: 'Onshore wind', values: r.onshore, color: 1, stack: true },
        { name: 'Offshore wind', values: r.offshore, color: 2, stack: true },
        { name: 'Solar', values: r.solar, color: 4, stack: true },
        { name: 'Straw and wood heat', values: r.heatBiomass, color: 3, stack: true },
        { name: 'Energy needed', values: r.energyNeeded, color: 5, dashed: true },
      ],
    });

    trade.update({
      categories: r.names,
      series: [
        { name: 'Bought from mainland', values: r.elecImport, color: 2 },
        { name: 'Sold to mainland', values: r.elecExport, color: 1 },
      ],
      y: { label: 'GWh of electricity per month', format: { decimals: 1 } },
    });
  });
})();
