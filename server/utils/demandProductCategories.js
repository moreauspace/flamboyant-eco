/**
 * Pemetaan jenis barang → kategori forecast.
 * Variasi warna/tipe digabung (contoh: PPW MERAH/BIRU/HIJAU → PP).
 */

const FORECAST_CATEGORY_ORDER = [
  'PP',
  'GELAS',
  'MESRAN',
  'BLW',
  'NASO',
  'DECOLID',
  'TUTUP',
];

const normalizeName = (name) =>
  String(name || '')
    .trim()
    .replace(/\s+/g, ' ')
    .toUpperCase();

/**
 * Tentukan kategori forecast dari nama produk.
 * Produk di luar aturan utama tetap memakai namanya sendiri.
 */
const resolveForecastCategory = (productName) => {
  const name = normalizeName(productName);
  if (!name) return '';

  // PP: semua PPW (+ keleman PPW), serta varian "PP ..." (bukan PPH/P3)
  if (
    name.startsWith('PPW') ||
    name.startsWith('KELEMAN PPW') ||
    name === 'KELEMAN BLEJET' ||
    /^PP(\s|$)/.test(name)
  ) {
    return 'PP';
  }

  if (name.startsWith('GELAS')) return 'GELAS';
  if (name.startsWith('MESRAN')) return 'MESRAN';
  if (name.startsWith('BLW')) return 'BLW';
  if (name.startsWith('NASO')) return 'NASO';
  if (name.startsWith('DECOLID')) return 'DECOLID';
  if (name.startsWith('TUTUP')) return 'TUTUP';

  return String(productName || '').trim();
};

const categorySortKey = (category) => {
  const idx = FORECAST_CATEGORY_ORDER.indexOf(category);
  return idx >= 0 ? idx : FORECAST_CATEGORY_ORDER.length + 1;
};

/**
 * Bangun daftar kategori dari daftar nama produk.
 * @returns {{ category: string, products: string[] }[]}
 */
const buildForecastCategories = (productNames) => {
  const map = new Map();
  (productNames || []).forEach((raw) => {
    const name = String(raw || '').trim();
    if (!name) return;
    const category = resolveForecastCategory(name);
    if (!category) return;
    if (!map.has(category)) map.set(category, new Set());
    map.get(category).add(name);
  });

  return [...map.entries()]
    .map(([category, products]) => ({
      category,
      products: [...products].sort((a, b) => a.localeCompare(b)),
    }))
    .sort((a, b) => {
      const byOrder = categorySortKey(a.category) - categorySortKey(b.category);
      if (byOrder !== 0) return byOrder;
      return a.category.localeCompare(b.category);
    });
};

/**
 * Filter baris demand_history yang termasuk kategori tertentu.
 */
const filterRowsByCategory = (rows, category) => {
  const target = String(category || '').trim();
  if (!target) return [];
  return (rows || []).filter(
    (row) => resolveForecastCategory(row.product_name) === target
  );
};

module.exports = {
  FORECAST_CATEGORY_ORDER,
  normalizeName,
  resolveForecastCategory,
  buildForecastCategories,
  filterRowsByCategory,
};
