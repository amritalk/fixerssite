/* Keep the Lights On for 24 Hours: model + page. Model tests: tests/js/24-hour-grid.test.js */
(function () {
  'use strict';

  var AVG_DEMAND = 1000; // MW, a city of very roughly 700,000 people (rough estimate)

  // Hourly demand shapes (rough estimates of typical load curves), scaled to average 1.
  var DEMAND = {
    summer: [0.78, 0.74, 0.71, 0.70, 0.70, 0.73, 0.80, 0.88, 0.95, 1.01, 1.06, 1.11,
             1.15, 1.19, 1.22, 1.25, 1.27, 1.27, 1.24, 1.18, 1.11, 1.02, 0.92, 0.84],
    winter: [0.82, 0.78, 0.76, 0.75, 0.77, 0.84, 0.97, 1.10, 1.12, 1.08, 1.04, 1.01,
             0.99, 0.97, 0.97, 1.00, 1.08, 1.20, 1.24, 1.21, 1.15, 1.07, 0.98, 0.89],
  };
  var DAYLIGHT = { summer: [5.5, 20.5], winter: [8, 16] }; // sunrise, sunset (hour)
  var SUN_PEAK = { summer: 0.8, winter: 0.5 };            // panel output at noon, clear sky (rough)
  var CLOUD = 0.25;                                        // overcast output vs clear (rough)
  var WIND = { windy: 0.55, average: 0.33, calm: 0.08 };   // average output vs capacity
  var BATTERY_HOURS = 4;    // a "4-hour" battery: power = energy / 4
  var ROUND_TRIP = 0.85;    // energy back out per unit stored

  // Lifecycle emissions, g CO2e per kWh = t per MWh / 1000 (IPCC AR5 medians)
  var CO2 = { nuclear: 12, wind: 11, solar: 48, gas: 490 };
  // Cost per MWh (midpoints of Lazard 2026 LCOE ranges); battery and backup are rough estimates
  var COST = { nuclear: 215, wind: 68, solar: 69, gas: 90, batteryPerMWhDay: 120, gasStandbyPerMWDay: 100 };
  var TYPICAL_CF = { nuclear: 0.91, wind: 0.34, solar: 0.24 }; // EIA 2025 averages
  // Land, acres per MW: solar (NREL, direct area), wind (NREL, total spread incl. spacing);
  // nuclear and gas are rough estimates.
  var ACRES = { nuclear: 1, wind: 84, solar: 7.3, gas: 1 };

  function demandCurve(season) {
    var shape = DEMAND[season] || DEMAND.summer;
    var mean = shape.reduce(function (a, b) { return a + b; }, 0) / 24;
    return shape.map(function (x) { return x / mean * AVG_DEMAND; });
  }

  function solarShape(season, sky) {
    var d = DAYLIGHT[season] || DAYLIGHT.summer;
    var peak = (SUN_PEAK[season] || 0.8) * (sky === 'cloudy' ? CLOUD : 1);
    var out = [];
    for (var h = 0; h < 24; h++) {
      var mid = h + 0.5; // middle of the hour
      out.push(mid <= d[0] || mid >= d[1] ? 0 : peak * Math.sin(Math.PI * (mid - d[0]) / (d[1] - d[0])));
    }
    return out;
  }

  function windShape(level) {
    var avg = WIND[level] !== undefined ? WIND[level] : WIND.average;
    var out = [];
    // Breezier at night, a little calmer around midday (rough).
    for (var h = 0; h < 24; h++) out.push(avg * (1 + 0.2 * Math.cos(2 * Math.PI * (h - 2) / 24)));
    return out;
  }

  function dispatch(v, demand, windAvail, solarAvail, startSoc) {
    var cap = v.battery || 0, power = cap / BATTERY_HOURS, gasCap = v.gas || 0;
    var soc = startSoc;
    var r = { nuclearUsed: [], windUsed: [], solarUsed: [], batteryOut: [], batteryIn: [], gasUsed: [],
              unmet: [], curtailed: [], soc: [] };
    for (var h = 0; h < 24; h++) {
      var need = demand[h];
      var nuc = Math.min(need, v.nuclear || 0); need -= nuc;
      var w = Math.min(need, windAvail[h]); need -= w;
      var s = Math.min(need, solarAvail[h]); need -= s;
      var surplus = (v.nuclear || 0) - nuc + windAvail[h] - w + solarAvail[h] - s;
      var charge = 0, out = 0, gas = 0;
      if (need <= 0) {
        charge = Math.min(surplus, power, (cap - soc) / ROUND_TRIP);
        soc += charge * ROUND_TRIP;
      } else {
        out = Math.min(need, power, soc); soc -= out; need -= out;
        gas = Math.min(need, gasCap); need -= gas;
      }
      r.nuclearUsed.push(nuc); r.windUsed.push(w); r.solarUsed.push(s);
      r.batteryIn.push(charge); r.batteryOut.push(out); r.gasUsed.push(gas);
      r.unmet.push(Math.max(0, need)); r.curtailed.push(surplus - charge); r.soc.push(soc);
    }
    return r;
  }

  function sum(a) { return a.reduce(function (x, y) { return x + y; }, 0); }

  function simulate(v) {
    var season = v.season === 'winter' ? 'winter' : 'summer';
    var demand = demandCurve(season);
    var windAvail = windShape(v.windLevel).map(function (f) { return f * (v.wind || 0); });
    var solarAvail = solarShape(season, v.sky).map(function (f) { return f * (v.solar || 0); });
    // Run the day twice so the battery starts the day where a day like this leaves it.
    var first = dispatch(v, demand, windAvail, solarAvail, (v.battery || 0) / 2);
    var r = dispatch(v, demand, windAvail, solarAvail, first.soc[23]);

    var served = sum(demand) - sum(r.unmet);
    var lowCarbon = sum(r.nuclearUsed) + sum(r.windUsed) + sum(r.solarUsed) + sum(r.batteryOut);
    var co2 = (sum(r.nuclearUsed) * CO2.nuclear + sum(r.windUsed) * CO2.wind +
               sum(r.solarUsed) * CO2.solar + sum(r.gasUsed) * CO2.gas) / 1000; // tonnes
    var cost = (v.nuclear || 0) * 24 * TYPICAL_CF.nuclear * COST.nuclear +
               (v.wind || 0) * 24 * TYPICAL_CF.wind * COST.wind +
               (v.solar || 0) * 24 * TYPICAL_CF.solar * COST.solar +
               sum(r.gasUsed) * COST.gas + (v.gas || 0) * COST.gasStandbyPerMWDay +
               (v.battery || 0) * COST.batteryPerMWhDay;
    var acres = (v.nuclear || 0) * ACRES.nuclear + (v.wind || 0) * ACRES.wind +
                (v.solar || 0) * ACRES.solar + (v.gas || 0) * ACRES.gas;

    r.hours = demand.map(function (_, h) { return h; });
    r.demand = demand;
    r.windAvail = windAvail;
    r.solarAvail = solarAvail;
    r.gasCap = v.gas || 0;
    r.unmetTotal = sum(r.unmet);
    r.blackoutHours = r.unmet.filter(function (u) { return u > 0.5; }).length;
    r.lowCarbonShare = served > 0 ? lowCarbon / served : 0;
    r.co2 = co2;
    r.costPerMWh = served > 0 ? cost / served : NaN;
    r.landKm2 = acres * 0.004047;
    r.windLandShare = acres > 0 ? (v.wind || 0) * ACRES.wind / acres : 0;
    r.curtailedTotal = sum(r.curtailed);
    r.gasTotal = sum(r.gasUsed);
    r.demandTotal = sum(demand);
    return r;
  }

  var model = { simulate: simulate };
  if (typeof module === 'object' && module.exports) { module.exports = model; return; }

  var root = document.querySelector('.sim');
  var chart = Sims.lineChart(document.getElementById('chart-main'), {
    x: { values: [0], label: 'Hour' }, y: { label: 'Megawatts' }, series: [],
  });

  Sims.bind(root, function (v) {
    var r = simulate(v);
    Sims.stat(root, 'blackout', r.blackoutHours + (r.blackoutHours === 1 ? ' hour' : ' hours'));
    Sims.stat(root, 'lowcarbon', Sims.fmt(r.lowCarbonShare * 100, { suffix: '%' }));
    Sims.stat(root, 'co2', Sims.fmt(r.co2, { suffix: ' t' }));
    Sims.stat(root, 'cost', Sims.fmt(r.costPerMWh, { prefix: '$' }));

    var text;
    if (r.blackoutHours) {
      text = 'The lights go out for ' + r.blackoutHours + (r.blackoutHours === 1 ? ' hour' : ' hours') +
        ': ' + Sims.fmt(r.unmetTotal) + ' MWh of demand goes unmet. Add steady power, storage or backup to fill the gaps.';
    } else if (r.gasTotal > 1) {
      text = 'The city stays lit all day. Gas fills the gaps (' + Sims.fmt(r.gasTotal) +
        ' MWh), which is where almost all of the ' + Sims.fmt(r.co2) + ' tonnes of CO₂ comes from.';
    } else {
      text = 'The city stays lit all day on low-carbon power alone, emitting about ' + Sims.fmt(r.co2) + ' tonnes of CO₂.';
    }
    if (r.curtailedTotal > 0.05 * r.demandTotal) {
      text += ' ' + Sims.fmt(r.curtailedTotal) + ' MWh of extra power is wasted because nothing can use or store it.';
    }
    if (r.landKm2 >= 1) {
      text += ' The plants are spread over about ' + Sims.fmt(r.landKm2) + ' km² of land' +
        (r.windLandShare > 0.5 ? ', mostly the open space between wind turbines, which can still be farmed.' : '.');
    }
    root.querySelector('[data-takeaway]').textContent = text;

    chart.update({
      x: { values: r.hours, label: 'Hour', format: { decimals: 0 }, ticks: [0, 4, 8, 12, 16, 20] },
      y: { label: 'Megawatts', format: { decimals: 0 }, min: 0 },
      series: [
        { name: 'Nuclear', values: r.nuclearUsed, color: 1, stack: true },
        { name: 'Wind', values: r.windUsed, color: 3, stack: true },
        { name: 'Solar', values: r.solarUsed, color: 4, stack: true },
        { name: 'Batteries', values: r.batteryOut, color: 5, stack: true },
        { name: 'Gas', values: r.gasUsed, color: 2, stack: true },
        { name: 'Demand', values: r.demand, color: 6, dashed: true },
      ],
    });
  });
})();
