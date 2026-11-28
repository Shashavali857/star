const test = require('node:test');
const assert = require('node:assert/strict');
const invoice = require('../lib/invoice');
const orders = require('../lib/orders');
const pricing = require('../lib/pricing');
const reports = require('../lib/reports');

// Use the same line-item shape as POST /api/orders. New order lines carry HSN, price and quantity.
function bill(items, coupon = '') {
  const db = { nextOrderId: 1, orders: [] };
  const checkout = pricing.computeTotals(items, coupon);
  const order = orders.add(db, { ...checkout, items, coupon, date: '01/02/2022' });
  return { checkout, order, printed: invoice.computeInvoiceFigures(order) };
}

const rice = { id: 1, sku: 'R', name: 'Rice', hsn: '1006', price: 100, qty: 2 };
const butter = { id: 2, sku: 'B', name: 'Butter', hsn: '0405', price: 50, qty: 1 };
const tea = { id: 3, sku: 'T', name: 'Tea', hsn: '0902', price: 100, qty: 1 };

test('The printable tea and dal invoice reproduces the billed GST and total', () => {
  const dal = { id: 2, sku: 'D', name: 'Dal', hsn: '0713', price: 165, qty: 2 };
  const { order, printed } = bill([{ ...tea, price: 140, qty: 2 }, dal]);
  assert.deepEqual([order.tax, order.total], [66.90, 676.90]);
  assert.deepEqual([printed.tax, printed.total], [66.90, 676.90]);
  assert.deepEqual(printed.rows.map(row => row.lineTax), [50.40, 16.50]);
  assert.equal(printed.cgst, 33.45);
  assert.equal(printed.sgst, 33.45);
  const html = invoice.render(order);
  assert.match(html, /CGST \+ SGST \(Total GST\)<\/td><td[^>]*>₹66\.90/);
  assert.match(html, /Invoice Total<\/td><td[^>]*>₹676\.90/);
});

test('An 18% HSN sale without a coupon prints the billed tax and total', () => {
  const { order, printed } = bill([tea]);
  assert.equal(order.tax, 18);
  assert.equal(order.total, 118);
  assert.equal(printed.tax, 18);
  assert.equal(printed.cgst, 9);
  assert.equal(printed.sgst, 9);
  assert.equal(printed.total, 118);
  assert.equal(reports.getGstReconciliation({ orders: [order] }).mismatchCount, 0);
  assert.doesNotMatch(invoice.render(order), /Accountant Reconciliation Notice/);
});

test('A historical bill keeps its recorded amounts when its coupon can no longer be priced', () => {
  const order = {
    id: 9, items: [tea], coupon: 'RETIRED', subtotal: 100, discount: 20, tax: 14.40, total: 94.40
  };
  const html = invoice.render(order);
  assert.match(html, /Invoice Total<\/td><td[^>]*>₹94\.40/);
  assert.match(html, /CGST \+ SGST \(Total GST\)<\/td><td[^>]*>₹14\.40/);
  assert.match(html, /Coupon Discount \(RETIRED\)<\/td><td[^>]*>-₹20\.00/);
  assert.match(html, /Accountant Reconciliation Notice/);
  assert.match(html, /Current pricing total: ₹118\.00/);
  assert.match(html, /Difference from billed total: \+₹23\.60/);
  assert.doesNotMatch(html, /<td[^>]*>₹18\.00<\/td>/);
  assert.equal(reports.getGstReconciliation({ orders: [order] }).mismatchCount, 1);
});

test('A partial historical bill recovers its discount from its recorded amounts', () => {
  const order = { items: [tea], coupon: 'RETIRED', subtotal: 100, tax: 14.40, total: 94.40 };
  const html = invoice.render(order);
  assert.match(html, /Coupon Discount \(RETIRED\)<\/td><td[^>]*>-₹20\.00/);
  assert.match(html, /Invoice Total<\/td><td[^>]*>₹94\.40/);
  delete order.tax;
  const incomplete = invoice.render(order);
  assert.match(incomplete, /CGST \+ SGST \(Total GST\)<\/td><td[^>]*>Unknown/);
  assert.match(incomplete, /Coupon Discount \(RETIRED\)<\/td><td[^>]*>Unknown/);
});

test('A reprint distinguishes stored item rates from recalculated rates and taxes', () => {
  const items = [{ ...rice, qty: 1 }, { ...tea, gstRate: 18 }];
  const { order } = bill(items);
  const html = invoice.render(order);
  assert.match(html, /5% \(recalculated\)/);
  assert.match(html, /18% \(recorded\)/);
  assert.match(html, /GST Amt \(recalculated\)/);

  const historical = invoice.render({ ...order, coupon: 'RETIRED', discount: 20, tax: 20.7, total: 200.7 });
  assert.match(historical, /18% \(recorded\)/);
  assert.doesNotMatch(historical, /5% \(recalculated\)/);
});

test('A missing historical total stays unknown even if rounded components agree with current pricing', () => {
  const order = {
    items: [{ ...tea, price: 500.05 }], coupon: 'SAVE10', subtotal: 500.05, discount: 50.01, tax: 81.01
  };
  const html = invoice.render(order);
  assert.match(html, /Invoice Total<\/td><td[^>]*>Unknown/);
  assert.match(html, /Current pricing total: ₹531\.05/);
  assert.doesNotMatch(html, /Difference from billed total/);
});

test('A missing subtotal can be inferred from billed amounts when line items are unavailable', () => {
  const html = invoice.render({ items: [], discount: 0, tax: 18, total: 118 });
  assert.match(html, /Gross Subtotal<\/td><td[^>]*>₹100\.00 \(inferred\)/);
  assert.match(html, /Invoice Total<\/td><td[^>]*>₹118\.00/);
});

test('An explicitly empty coupon allows GST to be recovered from recorded subtotal and total', () => {
  const html = invoice.render({ items: [tea], coupon: '', subtotal: 100, total: 118 });
  assert.match(html, /CGST \+ SGST \(Total GST\)<\/td><td[^>]*>₹18\.00 \(inferred\)/);
  assert.doesNotMatch(html, /Accountant Reconciliation Notice/);
});

test('A mixed bill prints the 5%, 12% and 18% HSN rates used at checkout', () => {
  const { checkout, order, printed } = bill([rice, butter, tea]);
  assert.equal(order.subtotal, 350);
  assert.deepEqual(checkout.lines.map(line => line.tax), [10, 6, 18]);
  assert.equal(order.tax, 34);
  assert.equal(order.total, 384);

  assert.deepEqual(printed.rows.map(row => row.gstPercent), [5, 12, 18]);
  assert.deepEqual(printed.rows.map(row => row.lineTax), [10, 6, 18]);
  assert.equal(printed.tax, 34);
  assert.equal(printed.cgst, 17);
  assert.equal(printed.sgst, 17);
  assert.equal(printed.total, 384);

  const html = invoice.render(order);
  assert.match(html, /CGST \+ SGST \(Total GST\)<\/td><td[^>]*>₹34\.00/);
  assert.match(html, /Invoice Total<\/td><td[^>]*>₹384\.00/);
  assert.doesNotMatch(html, /Accountant Reconciliation Notice/);
});

test('A flat coupon reduces each printed GST line in proportion to its share of the discount', () => {
  const { checkout, order, printed } = bill([rice, butter, tea], 'FLAT50');
  assert.deepEqual(checkout.lines.map(line => line.discount), [28.57, 7.14, 14.29]);
  assert.deepEqual(checkout.lines.map(line => line.tax), [8.57, 5.14, 15.43]);
  assert.equal(order.discount, 50);
  assert.equal(order.tax, 29.14);
  assert.equal(order.total, 329.14);
  assert.equal(printed.discount, 50);
  assert.deepEqual(printed.rows.map(row => row.lineTax), [8.57, 5.14, 15.43]);
  assert.equal(printed.tax, 29.14);
  assert.equal(printed.total, 329.14);
});

test('SAVE10 on a ₹500 sale reconciles the discount, GST and total', () => {
  const { order, printed } = bill([{ ...tea, qty: 5 }], 'SAVE10');
  assert.equal(order.discount, 50);
  assert.equal(order.tax, 81);
  assert.equal(order.total, 531);
  assert.equal(printed.discount, 50);
  assert.equal(printed.tax, 81);
  assert.equal(printed.total, 531);

  const report = reports.getGstReconciliation({ orders: [order] });
  assert.equal(report.mismatchCount, 0);
  assert.equal(report.rows[0].matched, true);
  assert.equal(report.totalDelta, 0);
  assert.doesNotMatch(invoice.render(order), /Accountant Reconciliation Notice/);
});

test('The printed SAVE10 discount respects the ₹150 cap', () => {
  const { order, printed } = bill([{ ...tea, qty: 20 }], 'SAVE10');
  assert.equal(order.discount, 150);
  assert.equal(order.tax, 333);
  assert.equal(order.total, 2183);
  assert.equal(printed.discount, 150);
  assert.equal(printed.tax, 333);
  assert.equal(printed.total, 2183);
});

test('The rounded tax on invoice rows adds up to the printed GST total', () => {
  const items = [{ ...tea, price: 0.03 }, { ...tea, id: 4, sku: 'T2', price: 0.03 }];
  const { order, printed } = bill(items);
  assert.equal(order.tax, 0.02);
  assert.equal(order.total, 0.08);
  assert.deepEqual(printed.rows.map(row => row.lineTax), [0.01, 0.01]);
  assert.equal(printed.tax, 0.02);
  assert.equal(printed.total, 0.08);
});

test('The invoice assigns the odd paise to CGST just as checkout does', () => {
  const { checkout, printed } = bill([{ ...tea, price: 100.05 }]);
  assert.equal(checkout.tax, 18.01);
  assert.equal(printed.tax, 18.01);
  assert.equal(checkout.cgst, 9.01);
  assert.equal(checkout.sgst, 9);
  assert.equal(printed.cgst, 9.01);
  assert.equal(printed.sgst, 9);
});

// Orders that already carry an explicit gstRate take a different path from HSN-only lines.
for (const { name, rate, billedTax, printedTax, printedPercent } of [
  { name: 'An explicit whole percentage is honoured by both calculators',
    rate: 12, billedTax: 12, printedTax: 12, printedPercent: 12 },
  { name: 'A recorded fractional percentage prints with the precision used to bill the item',
    rate: 2.5, billedTax: 2.5, printedTax: 2.5, printedPercent: 2.5 },
  { name: 'A stored decimal rate of 0.05 prints as 5% GST',
    rate: 0.05, billedTax: 5, printedTax: 5, printedPercent: 5 },
  { name: 'A stored zero GST rate prints as 0% with zero tax',
    rate: 0, billedTax: 0, printedTax: 0, printedPercent: 0 }
]) {
  test(name, () => {
    const { order, printed } = bill([{ ...tea, gstRate: rate }]);
    assert.equal(order.tax, billedTax);
    assert.equal(printed.tax, printedTax);
    assert.equal(printed.rows[0].gstPercent, printedPercent);
  });
}
