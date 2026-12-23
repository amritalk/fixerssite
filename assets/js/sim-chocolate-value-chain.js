/* Where Your Chocolate Money Goes: model + page. Model tests: tests/js/chocolate-value-chain.test.js */
(function () {
  'use strict';

  // Shares of the shelf price, from the FAO/BASIC study of dark chocolate bars in France (2018).
  var EXPORT_SHARE = 0.07;      // local buyers, transport and exporters (7.3% in the study)
  var PROCESS_SHARE = 0.075;    // grinding beans and other ingredients (5.8% + 1.7%)
  var TAX_RATE = 0.055;         // sales tax added at the till (France's 5.5% on dark chocolate)
  var FAIRTRADE_UPLIFT = 0.10;  // Fairtrade Premium $240/t on top of the $2,400/t minimum price
  var DIRECT_EXPORT_CUT = 0.5;  // a farmer-owned co-op does half the middle work itself (rough estimate)

  var BAR_GRAMS = 100;
  var BEANS_PER_KG_COCOA = 1.25; // shells and moisture are lost in processing (rough estimate)
  var FARM_HECTARES = 3.5, YIELD_KG_HA = 300, HOUSEHOLD = 6; // a typical West African cocoa family

  var PART_NAMES = ['Farmer', 'Local buyers & exporters', 'Processing & ingredients', 'Brand & maker', 'Store', 'Sales tax'];

  function split(price, farmer, exportShare) {
    var tax = price * TAX_RATE / (1 + TAX_RATE);
    var exporter = price * exportShare;
    var processing = price * PROCESS_SHARE;
    var rest = Math.max(0, price - tax - exporter - processing - farmer);
    farmer = Math.min(farmer, price - tax - exporter - processing);
    // Brands and stores take roughly equal shares in the study (37% each).
    return [farmer, exporter, processing, rest / 2, rest / 2, tax];
  }

  function simulate(inputs) {
    var price = inputs.price;
    var conventionalFarmer = price * inputs.farmShare / 100;
    var slices = [
      split(price, conventionalFarmer, EXPORT_SHARE),
      split(price, conventionalFarmer * (1 + FAIRTRADE_UPLIFT), EXPORT_SHARE),
      split(price, conventionalFarmer * (1 + inputs.premium / 100), EXPORT_SHARE * DIRECT_EXPORT_CUT),
    ];
    var parts = PART_NAMES.map(function (name, i) {
      return { name: name, values: slices.map(function (s) { return s[i]; }) };
    });
    var beansKg = BAR_GRAMS / 1000 * inputs.cocoaPct / 100 * BEANS_PER_KG_COCOA;
    var farmer = parts[0].values;
    var farmgate = farmer.map(function (f) { return f / beansKg; });
    var income = farmgate.map(function (p) { return p * FARM_HECTARES * YIELD_KG_HA / 365 / HOUSEHOLD; });

    return {
      price: price,
      models: ['Conventional', 'Fairtrade', 'Direct trade'],
      parts: parts,
      farmerCents: farmer.map(function (f) { return f * 100; }),
      farmerShare: farmer.map(function (f) { return f / price; }),
      farmgatePerKg: farmgate,
      incomePerPersonDay: income,
      beansGrams: beansKg * 1000,
    };
  }

  var model = { simulate: simulate };
  if (typeof module === 'object' && module.exports) { module.exports = model; return; }

  var root = document.querySelector('.sim');
  var barChart = Sims.barChart(document.getElementById('chart-main'), {
    categories: ['Conventional'], series: [], y: { label: 'Dollars' },
  });
  var incomeChart = Sims.barChart(document.getElementById('chart-income'), {
    categories: ['Conventional'], series: [], y: { label: 'Dollars' },
  });
  var cents = function (c) { return Sims.fmt(c, { suffix: '¢' }); };
  var usd = function (n) { return Sims.fmt(n, { prefix: '$', decimals: 2 }); };

  Sims.bind(root, function (v) {
    var r = simulate(v);
    Sims.stat(root, 'conventional', cents(r.farmerCents[0]));
    Sims.stat(root, 'direct', cents(r.farmerCents[2]));
    Sims.stat(root, 'farmgate', usd(r.farmgatePerKg[0]) + '/kg');
    Sims.stat(root, 'income', usd(r.incomePerPersonDay[0]));

    var brandStore = r.parts[3].values[0] + r.parts[4].values[0];
    root.querySelector('[data-takeaway]').textContent =
      'Of a ' + usd(v.price) + ' bar, the cocoa farmer gets ' + cents(r.farmerCents[0]) + ' in conventional trade while the brand and the store take ' +
      usd(brandStore) + '. That works out to ' + usd(r.incomePerPersonDay[0]) + ' a day for each person in a typical farm family. ' +
      'Direct trade raises the farmer\u2019s cut to ' + cents(r.farmerCents[2]) + ' (' + usd(r.incomePerPersonDay[2]) + ' a day) and the bar still costs the same.';

    barChart.update({
      categories: r.models,
      stacked: true,
      series: r.parts.map(function (p, i) { return { name: p.name, values: p.values, color: i + 1 }; }),
      y: { label: 'Dollars of a ' + usd(v.price) + ' bar', format: { prefix: '$', decimals: 2 } },
      height: 320,
    });
    incomeChart.update({
      categories: r.models,
      series: [{ name: 'Income per person per day', values: r.incomePerPersonDay, color: 1 }],
      y: { label: 'Dollars per person per day', format: { prefix: '$', decimals: 2 } },
      height: 240,
    });
  });
})();
