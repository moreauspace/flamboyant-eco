const {
  withRemainingStock,
  stringifyLotCuts,
} = require('./stockAvailability');

const lot = (id, code, weight, karung, extra = {}) => ({
  id,
  goods_name: extra.goods_name || 'HD',
  code,
  weight,
  jumlah_karung: karung,
  arrival_date: extra.arrival_date || '2026-08-01',
  is_return_goods: 0,
  return_type: null,
  price_per_kg: 1000,
});

const out = (product, code, weight, quantity, extra = {}) => ({
  product_name: product,
  supplier_code: code,
  weight,
  quantity,
  departure_date: extra.departure_date || '2026-08-10',
  lot_cuts: extra.lot_cuts || null,
  bypass_warehouse: 0,
});

const remainingOf = (rows, id) => {
  const found = rows.find((row) => Number(row.id) === Number(id));
  if (!found) throw new Error(`lot ${id} missing`);
  return found;
};

let failed = 0;
const assert = (cond, message) => {
  if (!cond) {
    failed += 1;
    console.error(`FAIL: ${message}`);
  } else {
    console.log(`OK: ${message}`);
  }
};
const nearly = (a, b) => Math.abs(Number(a) - Number(b)) < 0.001;

const incoming = [
  lot(1, 'PB-18', 1000, 20, { arrival_date: '2026-07-01' }),
  lot(2, 'PB-20', 500, 10, { arrival_date: '2026-07-20' }),
  lot(3, 'PB', 200, 4, { arrival_date: '2026-06-01' }),
  lot(4, 'AGS-20', 800, 16, { arrival_date: '2026-07-15' }),
  lot(5, 'AGS-20', 400, 8, { arrival_date: '2026-08-15' }),
];

{
  const rows = withRemainingStock(incoming, [out('HD', '', 150, 3)]);
  const pb18 = remainingOf(rows, 1);
  assert(nearly(pb18.remaining_weight, 1000), 'empty-code OUT does not cut PB-18');
  const bare = remainingOf(rows, 3);
  assert(nearly(bare.remaining_weight, 50), 'empty-code OUT cuts prefix lot PB');
}

{
  const rows = withRemainingStock(incoming, [out('HD', 'PB', 80, 1)]);
  const pb18 = remainingOf(rows, 1);
  assert(nearly(pb18.remaining_weight, 1000), 'prefix PB OUT does not cut PB-18');
  const bare = remainingOf(rows, 3);
  assert(nearly(bare.remaining_weight, 120), 'prefix PB OUT cuts lot coded PB');
}

{
  const rows = withRemainingStock(incoming, [out('HD', 'PB-18', 200, 4)]);
  const pb18 = remainingOf(rows, 1);
  assert(nearly(pb18.remaining_weight, 800), 'exact PB-18 OUT cuts PB-18');
  assert(nearly(pb18.original_weight, 1000), 'original PB-18 stays 1000');
}

{
  const rows = withRemainingStock(incoming, [out('HD', 'PB-18,PB-20', 300, 6)]);
  const pb18 = remainingOf(rows, 1);
  const pb20 = remainingOf(rows, 2);
  assert(nearly(pb18.remaining_weight, 850), 'legacy multi-code splits equally on PB-18');
  assert(nearly(pb20.remaining_weight, 350), 'legacy multi-code splits equally on PB-20');
}

{
  const cuts = stringifyLotCuts([
    { incoming_stock_id: 1, code: 'PB-18', weight: 200, karung: 4 },
    { incoming_stock_id: 2, code: 'PB-20', weight: 100, karung: 2 },
  ]);
  const rows = withRemainingStock(incoming, [
    out('HD', 'PB-18,PB-20', 300, 6, { lot_cuts: cuts }),
  ]);
  const pb18 = remainingOf(rows, 1);
  const pb20 = remainingOf(rows, 2);
  assert(nearly(pb18.remaining_weight, 800), 'lot_cuts uses 200kg for PB-18 not equal split');
  assert(nearly(pb20.remaining_weight, 400), 'lot_cuts uses 100kg for PB-20 not equal split');
}

{
  const cuts = stringifyLotCuts([
    { incoming_stock_id: 5, code: 'AGS-20', weight: 100, karung: 2 },
  ]);
  const rows = withRemainingStock(incoming, [
    out('HD', 'AGS-20', 100, 2, { lot_cuts: cuts }),
  ]);
  const july = remainingOf(rows, 4);
  const august = remainingOf(rows, 5);
  assert(nearly(july.remaining_weight, 800), 'same-code later lot cut does not FIFO earlier lot');
  assert(nearly(august.remaining_weight, 300), 'specific August AGS-20 lot is reduced');
}

{
  const rows = withRemainingStock(incoming, [out('HD', 'AGS-20', 100, 2)]);
  const july = remainingOf(rows, 4);
  const august = remainingOf(rows, 5);
  assert(nearly(july.remaining_weight, 700), 'legacy same-code OUT still FIFO to earlier lot');
  assert(nearly(august.remaining_weight, 400), 'later same-code lot stays full without lot_cuts');
}

if (failed > 0) {
  console.error(`\n${failed} test(s) failed`);
  process.exit(1);
}
console.log('\nAll remaining-stock tests passed');
process.exit(0);
