/* Design a Village Mini-Grid: model + page. Model tests: tests/js/mini-grid.test.js */
(function () {
  'use strict';

  var SUN_KWH_PER_KW = 4.4;      // daily output of 1 kW of panels: ~5.5 kWh/m² of sun × 80% system efficiency
  // Share of a home's daily use in each hour: a little at night and midday, most after dark (rough estimate).
  var HOME_SHAPE = [2, 2, 2, 2, 2, 3, 4, 3, 2, 2, 2, 2, 2, 2, 2, 2, 2, 5, 12, 14, 13, 10, 6, 3];
  var MILL_START = 8, MILL_END = 16; // the mill or workshop runs 8 a.m. to 4 p.m.
  var MIN_CHARGE = 0.2;          // keep 20% in the battery to protect it
  var CHARGE_EFF = 0.95, DISCHARGE_EFF = 0.95;
  var COST = {                   // build costs (rough estimates)
    solarPerKw: 1000, batteryPerKwh: 400, perConnection: 700,
    upkeepShare: 0.03,           // repairs, staff and fee collection: 3% of build cost a year
  };
  var RATE = 0.10, LIFE = 20, BATTERY_LIFE = 10;

  function annuity(years) { return RATE / (1 - Math.pow(1 + RATE, -years)); }

  function solarShape() {
    var w = [], sum = 0;
    for (var h = 0; h < 24; h++) {
      var v = Math.max(0, Math.sin(Math.PI * (h + 0.5 - 6) / 12));
      w.push(v); sum += v;
    }
    return w.map(function (x) { return x / sum; });
  }
  var SOLAR_SHAPE = solarShape();
  var HOME_TOTAL = HOME_SHAPE.reduce(function (a, b) { return a + b; }, 0);

  function simulate(inputs) {
    var homeDaily = inputs.households * inputs.kwhPerHousehold;
    var hours = [], homes = [], mill = [], load = [], solar = [];
    for (var h = 0; h < 24; h++) {
      hours.push(h);
      homes.push(homeDaily * HOME_SHAPE[h] / HOME_TOTAL);
      mill.push(h >= MILL_START && h < MILL_END ? inputs.millKw : 0);
      load.push(homes[h] + mill[h]);
      solar.push(inputs.solarKw * SUN_KWH_PER_KW * SOLAR_SHAPE[h]);
    }

    var cap = inputs.batteryKwh, floor = cap * MIN_CHARGE;
    var charge = cap;
    var fromSolar, fromBattery, unmet, stored;
    // Run a few days so the battery settles into its daily rhythm; keep the last.
    for (var day = 0; day < 4; day++) {
      fromSolar = []; fromBattery = []; unmet = []; stored = [];
      for (h = 0; h < 24; h++) {
        var direct = Math.min(load[h], solar[h]);
        var short = load[h] - direct;
        var spare = solar[h] - direct;
        var out = Math.min(short, (charge - floor) * DISCHARGE_EFF);
        charge -= out / DISCHARGE_EFF;
        charge = Math.min(cap, charge + spare * CHARGE_EFF);
        fromSolar.push(direct); fromBattery.push(out); unmet.push(short - out);
        stored.push(cap ? charge / cap * 100 : 0);
      }
    }

    function sum(a) { return a.reduce(function (s, x) { return s + x; }, 0); }
    var demandKwh = sum(load), unmetKwh = sum(unmet), servedKwh = demandKwh - unmetKwh;
    var millShare = demandKwh ? sum(mill) / demandKwh : 0;

    var build = {
      solar: inputs.solarKw * COST.solarPerKw,
      battery: inputs.batteryKwh * COST.batteryPerKwh,
      network: inputs.households * COST.perConnection,
    };
    var capex = build.solar + build.battery + build.network;
    var paidByOperator = 1 - inputs.grant / 100;
    var costs = {
      solar: build.solar * paidByOperator * annuity(LIFE),
      battery: build.battery * paidByOperator * annuity(BATTERY_LIFE),
      network: build.network * paidByOperator * annuity(LIFE),
      upkeep: capex * COST.upkeepShare,
    };
    var annualCost = costs.solar + costs.battery + costs.network + costs.upkeep;
    var revenue = servedKwh * inputs.tariff * 365;
    // Sales split in proportion to demand served (unmet energy is shared alike).
    var revenueParts = { mill: revenue * millShare, homes: revenue * (1 - millShare) };
    var yearlyCash = revenue - costs.upkeep;

    return {
      hours: hours, load: load, homes: homes, mill: mill, solar: solar,
      fromSolar: fromSolar, fromBattery: fromBattery, unmet: unmet, batteryLevel: stored,
      demandKwh: demandKwh, servedKwh: servedKwh, unmetKwh: unmetKwh,
      shareMet: demandKwh ? servedKwh / demandKwh : 1,
      capex: capex, operatorCapex: capex * paidByOperator,
      costs: costs, annualCost: annualCost,
      revenue: revenue, revenueParts: revenueParts,
      profit: revenue - annualCost,
      costPerKwh: servedKwh ? annualCost / (servedKwh * 365) : null,
      paybackYears: yearlyCash > 0 ? capex * paidByOperator / yearlyCash : null,
    };
  }

  var model = { simulate: simulate };
  if (typeof module === 'object' && module.exports) { module.exports = model; return; }

  var root = document.querySelector('.sim');
  var dayChart = Sims.lineChart(document.getElementById('chart-main'), {
    x: { values: [0], label: 'Hour' }, y: { label: 'kW' }, series: [],
  });
  var moneyChart = Sims.barChart(document.getElementById('chart-money'), {
    categories: ['Money in', 'Money out'], series: [], y: { label: 'Dollars a year' },
  });
  var usd = function (n, d) { return Sims.fmt(n, { prefix: '$', decimals: d || 0 }); };

  Sims.bind(root, function (v) {
    var r = simulate(v);
    Sims.stat(root, 'met', Sims.fmt(r.shareMet * 100, { suffix: '%' }));
    Sims.stat(root, 'cost', r.costPerKwh === null ? '–' : usd(r.costPerKwh, 2));
    Sims.stat(root, 'profit', (r.profit < 0 ? '\u2212' : '+') + usd(Math.abs(r.profit)));
    Sims.stat(root, 'payback', r.paybackYears === null || r.paybackYears > 40 ? 'Never' : Sims.fmt(r.paybackYears, { decimals: 1, suffix: ' yrs' }));

    var parts = [];
    if (r.servedKwh === 0) {
      root.querySelector('[data-takeaway]').textContent = 'With no solar panels the grid delivers nothing: every home and the mill are left in the dark. Add some panels.';
    }
    parts.push(r.shareMet < 0.95
      ? 'The grid misses ' + Sims.fmt((1 - r.shareMet) * 100, { suffix: '%' }) + ' of demand, mostly after dark, so homes face blackouts.'
      : 'The grid meets ' + Sims.fmt(r.shareMet * 100, { suffix: '%' }) + ' of demand.');
    parts.push('Each kWh costs ' + usd(r.costPerKwh, 2) + ' to supply against a ' + usd(v.tariff, 2) + ' tariff, so the operator ' +
      (r.profit >= 0 ? 'clears ' + usd(r.profit) + ' a year' : 'loses ' + usd(-r.profit) + ' a year') + '.');
    if (v.millKw > 0) {
      parts.push('The daytime mill buys ' + Sims.fmt(r.revenueParts.mill / r.revenue * 100, { suffix: '%' }) +
        ' of the power, using sunshine that would otherwise go to waste.');
    } else {
      parts.push('With no daytime customer, much of the midday sun goes unused while the wires and batteries still have to be paid for.');
    }
    if (r.servedKwh > 0) root.querySelector('[data-takeaway]').textContent = parts.join(' ');

    dayChart.update({
      x: { values: r.hours, label: 'Hour', format: { decimals: 0 }, ticks: [0, 6, 12, 18] },
      y: { label: 'Power (kW)', min: 0, format: { decimals: 0 } },
      series: [
        { name: 'Straight from panels', values: r.fromSolar, color: 1, stack: true },
        { name: 'From battery', values: r.fromBattery, color: 2, stack: true },
        { name: 'Unmet demand', values: r.unmet, color: 3, stack: true },
        { name: 'Sun available', values: r.solar, color: 4, dashed: true },
      ],
    });
    moneyChart.update({
      categories: ['Money in', 'Money out'],
      stacked: true,
      series: [
        { name: 'Homes pay', values: [r.revenueParts.homes, 0], color: 1 },
        { name: 'Mill pays', values: [r.revenueParts.mill, 0], color: 2 },
        { name: 'Panels', values: [0, r.costs.solar], color: 3 },
        { name: 'Batteries', values: [0, r.costs.battery], color: 4 },
        { name: 'Wires & meters', values: [0, r.costs.network], color: 5 },
        { name: 'Upkeep', values: [0, r.costs.upkeep], color: 6 },
      ],
      y: { label: 'Dollars a year', format: { prefix: '$', compact: true } },
      height: 300,
    });
  });
})();
