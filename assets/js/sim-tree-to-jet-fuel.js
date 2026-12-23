/* From Tree to Jet Fuel: model + page. Model tests: tests/js/tree-to-jet-fuel.test.js */
(function () {
  'use strict';

  var YEARS = 15;
  var FIRST_BEANS = 4;          // trees start flowering at 3-4 years (Fu et al. 2021)
  var FULL_YIELD = 8;           // rough estimate: full crop a few years after first beans
  var HA_PER_ACRE = 1 / 2.471;
  var OIL_KG_PER_L = 0.92;      // typical density of vegetable oil
  var JET_MJ_PER_L = 34.5;      // ~43 MJ/kg x 0.8 kg/L
  var FOSSIL_G_PER_MJ = 89;     // ICAO CORSIA baseline for fossil jet fuel
  var LITERS_PER_FLIGHT = 7500; // 737-800, 1,000 nautical miles: ~6,000 kg of fuel
  var LOW_T_PER_HA = 2, HIGH_T_PER_HA = 4; // published Pongamia oil yields (Fu et al. 2021)

  // Crops for comparison, tonnes of oil per acre per year.
  var CROPS = {
    Soybean: 50 * 11.65 / 2204.6,   // ~50 bu/acre x 11.65 lb oil per bushel (USDA ERS)
    Rapeseed: 0.7 * HA_PER_ACRE,    // ~0.7 t/ha (Our World in Data)
    'Oil palm': 2.9 * HA_PER_ACRE,  // ~2.9 t/ha (Our World in Data)
  };

  function ramp(year) {
    if (year < FIRST_BEANS) return 0;
    return Math.min(1, (year - FIRST_BEANS + 1) / (FULL_YIELD - FIRST_BEANS + 1));
  }

  function safFromOil(oilTonnes, jetPct) {
    return oilTonnes * 1000 / OIL_KG_PER_L * jetPct / 100;
  }

  function simulate(v) {
    var oilPerAcre = v.trees * v.seedKg * (v.oilPct / 100) / 1000;    // tonnes/acre at maturity
    var lowOilPerAcre = LOW_T_PER_HA * HA_PER_ACRE;
    var highOilPerAcre = HIGH_T_PER_HA * HA_PER_ACRE;
    var years = [], oil = [], saf = [], safLow = [], safHigh = [];
    for (var y = 0; y <= YEARS; y++) {
      var f = ramp(y);
      years.push(y);
      oil.push(v.acres * oilPerAcre * f);
      saf.push(safFromOil(v.acres * oilPerAcre * f, v.jetPct));
      safLow.push(safFromOil(v.acres * lowOilPerAcre * f, v.jetPct));
      safHigh.push(safFromOil(v.acres * highOilPerAcre * f, v.jetPct));
    }
    var matureSaf = saf[YEARS];
    var total = saf.reduce(function (a, b) { return a + b; }, 0);
    var co2PerLiter = JET_MJ_PER_L * FOSSIL_G_PER_MJ / 1e6;          // tonnes CO2e per liter of fossil jet fuel
    return {
      years: years, oil: oil, saf: saf, safLow: safLow, safHigh: safHigh,
      oilPerAcre: oilPerAcre, lowOilPerAcre: lowOilPerAcre, highOilPerAcre: highOilPerAcre,
      matureSaf: matureSaf, totalSaf: total,
      litersPerFlight: LITERS_PER_FLIGHT,
      flights: matureSaf / LITERS_PER_FLIGHT,
      co2Avoided: matureSaf * co2PerLiter * v.cutPct / 100,
      crops: CROPS,
      soyAcresEquivalent: v.acres * oilPerAcre / CROPS.Soybean,
      firstBeans: FIRST_BEANS, fullYield: FULL_YIELD,
    };
  }

  var model = { simulate: simulate };
  if (typeof module === 'object' && module.exports) { module.exports = model; return; }

  var root = document.querySelector('.sim');
  var chart = Sims.lineChart(document.getElementById('chart-main'), {
    x: { values: [0], label: 'Year' }, y: { label: 'Liters of jet fuel per year' }, series: [],
  });
  var bars = Sims.barChart(document.getElementById('chart-crops'), {
    categories: [], series: [], y: { label: 'Tonnes of oil per acre per year' },
  });

  // "about 34,000" / "5.9 million": two significant figures, in words.
  function about(n) {
    if (n >= 1e6) return Sims.fmt(n / 1e6, { decimals: n >= 1e7 ? 0 : 1 }) + ' million';
    var p = Math.pow(10, Math.max(0, Math.floor(Math.log10(Math.max(n, 1))) - 1));
    return Sims.fmt(Math.round(n / p) * p);
  }

  Sims.bind(root, function (v) {
    var r = simulate(v);
    Sims.stat(root, 'saf', Sims.fmt(r.matureSaf, { compact: true, suffix: ' L' }));
    Sims.stat(root, 'flights', Sims.fmt(r.flights));
    Sims.stat(root, 'co2', Sims.fmt(Math.round(r.co2Avoided / 10) * 10, { suffix: ' t' }));
    Sims.stat(root, 'total', Sims.fmt(r.totalSaf, { compact: true, suffix: ' L' }));

    var soy = r.soyAcresEquivalent;
    var inRange = r.oilPerAcre >= r.lowOilPerAcre && r.oilPerAcre <= r.highOilPerAcre;
    root.querySelector('[data-takeaway]').textContent =
      'Once the trees mature in year ' + r.fullYield + ', ' + Sims.fmt(v.acres) +
      ' acres of degraded land could make about ' + about(r.matureSaf) +
      ' liters of jet fuel a year, enough for ' + Sims.fmt(r.flights) +
      ' medium-length flights. Getting the same oil from soybeans would take about ' +
      about(soy) + ' acres of farmland. ' +
      (inRange ? 'Your yield sits inside the range researchers have published.'
        : r.oilPerAcre > r.highOilPerAcre ? 'Careful: your yield is above the range researchers have published.'
        : 'Your yield is below the range researchers have published, a cautious case.');

    chart.update({
      x: { values: r.years, label: 'Year', format: { decimals: 0 }, ticks: [0, 3, 6, 9, 12, 15] },
      y: { label: 'Liters of jet fuel per year', format: { compact: true }, min: 0 },
      series: [
        { name: 'Your settings', values: r.saf, color: 1 },
        { name: 'High estimate', values: r.safHigh, color: 2, dashed: true },
        { name: 'Low estimate', values: r.safLow, color: 3, dashed: true },
      ],
      markers: [{ x: r.firstBeans, label: 'First beans' }],
    });

    bars.update({
      categories: ['Soybean', 'Rapeseed', 'Oil palm', 'Pongamia'],
      series: [{
        name: 'Oil per acre',
        values: [r.crops.Soybean, r.crops.Rapeseed, r.crops['Oil palm'], r.oilPerAcre],
        color: 1,
      }],
      y: { label: 'Tonnes of oil per acre per year', format: { decimals: 2 } },
    });
  });
})();
