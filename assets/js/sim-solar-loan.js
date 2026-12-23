/* The Solar Light Loan: model + page. Model tests: tests/js/solar-loan.test.js */
(function () {
  'use strict';

  var HORIZON = 60;               // months shown: a five-year system life
  var LENDER_COST = 20;           // lender's cost of money plus running costs, % a year of the balance (rough estimate)
  var RECOVERED_ON_DEFAULT = 0.5; // a borrower who stops paying has paid about half (rough estimate)

  function payment(principal, annualRate, months) {
    var i = annualRate / 100 / 12;
    if (i === 0) return principal / months;
    return principal * i / (1 - Math.pow(1 + i, -months));
  }

  // Profit per $100 lent, for one repayment rate (% of borrowers who pay in full).
  function lenderProfitPer100(principal, pmt, months, repaymentPct) {
    var p = repaymentPct / 100;
    var due = pmt * months;
    var collected = due * (p + (1 - p) * RECOVERED_ON_DEFAULT);
    var averageBalance = principal * (months + 1) / (2 * months);
    var cost = averageBalance * LENDER_COST / 100 * months / 12;
    return (collected - principal - cost) / principal * 100;
  }

  function simulate(inputs) {
    var principal = inputs.price * (1 - inputs.down / 100);
    var downPayment = inputs.price - principal;
    var pmt = payment(principal, inputs.rate, inputs.term);

    var months = [], cashWith = [], cashWithout = [];
    var withSolar = -downPayment, without = 0, breakEven = null;
    for (var m = 0; m <= HORIZON; m++) {
      if (m > 0) {
        without -= inputs.spend;
        if (m <= inputs.term) withSolar -= pmt;
      }
      months.push(m);
      cashWith.push(withSolar);
      cashWithout.push(without);
      if (breakEven === null && m > 0 && withSolar >= without) breakEven = m;
    }

    var rates = [], profit = [];
    for (var r = 60; r <= 100; r++) {
      rates.push(r);
      profit.push(lenderProfitPer100(principal, pmt, inputs.term, r));
    }
    // Profit is a straight line in the repayment rate: solve for zero.
    var at0 = lenderProfitPer100(principal, pmt, inputs.term, 0);
    var at100 = lenderProfitPer100(principal, pmt, inputs.term, 100);
    var breakEvenRepayment = at100 > at0 ? -at0 / (at100 - at0) * 100 : null;

    return {
      months: months, cashWith: cashWith, cashWithout: cashWithout,
      principal: principal, downPayment: downPayment, payment: pmt,
      monthlyGap: inputs.spend - pmt,
      breakEvenMonth: breakEven,
      totalSavings: withSolar - without,
      lender: {
        rates: rates, profitPer100: profit,
        breakEvenRepayment: breakEvenRepayment,
        profitPer100At: lenderProfitPer100(principal, pmt, inputs.term, inputs.repayment),
      },
    };
  }

  var model = { simulate: simulate };
  if (typeof module === 'object' && module.exports) { module.exports = model; return; }

  var root = document.querySelector('.sim');
  var cashChart = Sims.lineChart(document.getElementById('chart-main'), {
    x: { values: [0], label: 'Month' }, y: { label: 'Dollars' }, series: [],
  });
  var lenderChart = Sims.lineChart(document.getElementById('chart-lender'), {
    x: { values: [60], label: 'Repayment rate' }, y: { label: 'Dollars' }, series: [],
  });
  var usd = function (n, d) { return Sims.fmt(n, { prefix: '$', decimals: d || 0 }); };

  Sims.bind(root, function (v) {
    var r = simulate(v);
    var L = r.lender;
    Sims.stat(root, 'payment', usd(r.payment, 2));
    Sims.stat(root, 'breakeven', r.breakEvenMonth === null ? 'Not in 5 years' : 'Month ' + r.breakEvenMonth);
    Sims.stat(root, 'savings', usd(r.totalSavings));
    Sims.stat(root, 'lender', (L.profitPer100At >= 0 ? '+' : '') + usd(L.profitPer100At, 2));

    var family = r.monthlyGap >= 0
      ? 'The ' + usd(r.payment, 2) + ' monthly payment is less than the ' + usd(v.spend, 2) + ' the family already spends on fuel, so the light pays for itself from day one'
      : 'The ' + usd(r.payment, 2) + ' monthly payment is ' + usd(-r.monthlyGap, 2) + ' more than the family\u2019s old fuel spending, a stretch until the loan ends';
    var later = r.totalSavings > 0
      ? '; over five years they come out ' + usd(r.totalSavings) + ' ahead.'
      : ', and over five years solar costs them ' + usd(-r.totalSavings) + ' more than kerosene.';
    var lender = L.breakEvenRepayment === null ? ''
      : ' The lender breaks even if ' + Sims.fmt(L.breakEvenRepayment, { suffix: '%' }) + ' of borrowers repay.';
    root.querySelector('[data-takeaway]').textContent = family + later + lender;

    cashChart.update({
      x: { values: r.months, label: 'Month', format: { decimals: 0 } },
      y: { label: 'Total spent on light and phone charging', format: { prefix: '$', decimals: 0 } },
      series: [
        { name: 'With the solar loan', values: r.cashWith.map(function (c) { return -c; }), color: 1 },
        { name: 'Keep buying kerosene', values: r.cashWithout.map(function (c) { return -c; }), color: 2, dashed: true },
      ],
      markers: [{ x: Math.min(v.term, 60), label: 'Loan paid off' }],
    });
    lenderChart.update({
      x: { values: L.rates, label: 'Repayment rate', format: { suffix: '%' } },
      y: { label: 'Lender profit per $100 lent', format: { prefix: '$', decimals: 0 } },
      series: [{ name: 'Profit per $100 lent', values: L.profitPer100, color: 3 }],
      markers: [{ x: v.repayment, label: 'Your rate' }],
      hLines: [{ y: 0, label: 'Break even' }],
      height: 260,
    });
  });
})();
