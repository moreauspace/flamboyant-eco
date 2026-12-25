import React, { useState, useEffect, useRef } from 'react';
import axios from 'axios';
import { useLanguage } from '../context/LanguageContext';
import { useAuth } from '../context/AuthContext';
import {
  buildCalendarDateStr,
  getInitialCalendarDate,
  getJakartaToday,
} from '../utils/dateUtils';
import { exportHtmlAsImage } from '../utils/exportDocumentImage';
import { overlayDismissProps } from '../utils/overlayDismiss';
import { buildNotaPembelianHtml, buildOngkosLines, calculateNotaTransfer, formatSupplierReturnNotaName, parseOngkosExtra } from '../utils/notaPembelianHtml';
import {
  formatThousandsInput,
  parseThousandsNumber,
  parseThousandsInteger,
  parseMoneyDisplayToNumber,
  formatIntegerRupiahInput,
  formatPricePerKgInput,
  parseDecimalPercent,
  formatKgInput,
  parseKgNumber,
} from '../utils/numberFormat';
import SearchableSelect from './SearchableSelect';
import './IncomingStockCalendar.css';

interface IncomingStockItem {
  id: number;
  supplier_name: string;
  goods_name: string;
  weight: number;
  price_per_kg: number;
  total_price: number;
  code: string;
  arrival_date: string;
  information: string;
  is_return_goods: boolean;
  return_type?: 'supplier' | 'factory' | null;
  return_reason?: string;
  jumlah_karung?: number;
  potongan_persen?: number;
  dp_awal?: number;
  sisa_dp?: number;
  ongkos_mode?: string;
  ongkos_total_berat?: number;
  ongkos_harga?: number;
  ongkos_total?: number;
  ongkos_harga_tonase?: number;
  ongkos_harga_non_tonase?: number;
  ongkos_ditanggung?: string;
  ongkos_ditanggung_tonase?: string;
  ongkos_ditanggung_non_tonase?: string;
  ongkos_keterangan?: string;
  ongkos_keterangan_non_tonase?: string;
  ongkos_extra?: unknown;
  created_by_name: string;
}

interface SupplierGroup {
  supplier_name: string;
  supplier_code?: string;
  code: string;
  items: IncomingStockItem[];
  total_bal: number;
  total_kg: number;
  total_amount: number;
  is_barter?: boolean;
  barter_id?: number | null;
  is_factory_return?: boolean;
}

interface FormItem {
  id?: number;
  rowKey: number;
  goods_name: string;
  weight: string;
  jumlah_karung: string;
  price_per_kg: string;
  potongan: string;
  information: string;
}

interface ReturnItem {
  id?: number;
  rowKey: number;
  goods_name: string;
  weight: string;
  jumlah_karung: string;
  price_per_kg: string;
  potongan: string;
  return_reason: string;
}

interface SupplierReturnItem {
  id?: number;
  rowKey: number;
  goods_name: string;
  jumlah_karung: string;
  return_reason: string;
}

type OngkosExtraKind = '' | 'tonase' | 'non_tonase';

interface OngkosExtraFormRow {
  key: string;
  kind: OngkosExtraKind;
  harga: string;
  keterangan: string;
  ditanggung: 'supplier' | 'company';
}

interface SupplierMaster {
  id: number;
  supplier_name: string;
  supplier_code?: string | null;
  address?: string | null;
}

interface ProductType {
  id: number;
  name: string;
  latest_price?: number | null;
}

const MONTH_NAMES = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];

const isRegularIncomingItem = (item: IncomingStockItem) =>
  !item.is_return_goods && item.return_type !== 'supplier' && item.return_type !== 'factory';

const isFactoryReturnItem = (item: IncomingStockItem) =>
  Boolean(item.is_return_goods) || item.return_type === 'factory';

const isSupplierReturnItem = (item: IncomingStockItem) => item.return_type === 'supplier';

const buildFormItemDedupeKey = (item: {
  goods_name: string;
  weight: string;
  jumlah_karung: string;
  price_per_kg: string;
  potongan?: string;
}) =>
  [
    String(item.goods_name || '').trim().toLowerCase(),
    parseKgNumber(item.weight),
    parseThousandsInteger(item.jumlah_karung),
    parseThousandsNumber(item.price_per_kg),
    parseDecimalPercent(item.potongan || '0'),
  ].join('|');

const dedupeFormItems = <T extends FormItem>(items: T[]): T[] => {
  const seen = new Set<string>();
  return items.filter((item) => {
    if (!String(item.goods_name || '').trim()) return true;
    const key = buildFormItemDedupeKey(item);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
};

const dedupeReturnItems = <T extends ReturnItem>(items: T[]): T[] => {
  const seen = new Set<string>();
  return items.filter((item) => {
    if (!String(item.goods_name || '').trim()) return true;
    const key = [
      String(item.goods_name || '').trim().toLowerCase(),
      parseKgNumber(item.weight),
      parseThousandsInteger(item.jumlah_karung),
      parseThousandsNumber(item.price_per_kg),
      parseDecimalPercent(item.potongan || '0'),
      String(item.return_reason || '').trim().toLowerCase(),
    ].join('|');
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
};

const dedupeSupplierReturnItems = <T extends SupplierReturnItem>(items: T[]): T[] => {
  const seen = new Set<string>();
  return items.filter((item) => {
    if (!String(item.goods_name || '').trim()) return true;
    const key = [
      String(item.goods_name || '').trim().toLowerCase(),
      parseThousandsInteger(item.jumlah_karung),
      String(item.return_reason || '').trim().toLowerCase(),
    ].join('|');
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
};

const extractSupplierCodeFromItemCode = (itemCode?: string | null): string => {
  const code = String(itemCode || '').trim();
  if (!code) return '';
  const dash = code.indexOf('-');
  return (dash > 0 ? code.slice(0, dash) : code).trim().toUpperCase();
};

const resolveSupplierCode = (
  supplierCode?: string | null,
  itemCode?: string | null,
): string => {
  const direct = String(supplierCode || '').trim().toUpperCase();
  if (direct) return extractSupplierCodeFromItemCode(direct);
  return extractSupplierCodeFromItemCode(itemCode);
};

const formatSupplierLabel = (
  supplier: {
    supplier_name?: string;
    supplier_code?: string | null;
    address?: string | null;
  } | null | undefined,
): string => {
  if (!supplier) return 'Supplier';
  const name = String(supplier.supplier_name || '').trim();
  const code = String(supplier.supplier_code || '').trim();
  const address = String(supplier.address || '').trim();
  const base = code ? `${name} [${code}]` : name;
  if (base && address) return `${base} — ${address}`;
  return base || address || 'Supplier';
};

const fetchSupplierDpFields = async (supplierName: string, supplierCode?: string | null) => {
  const empty = { dpAwal: '', sisaDp: '', latestAmount: 0, remaining: 0 };
  if (!String(supplierName || '').trim()) return empty;

  try {
    const params = new URLSearchParams({ kind: 'supplier' });
    const code = String(supplierCode || '').trim();
    if (code) params.set('code', code);
    const response = await axios.get(
      `/api/purchasing/supplier-dp/total/${encodeURIComponent(String(supplierName).trim())}?${params.toString()}`,
    );
    // Hanya sisa DP yang belum terpakai — jangan pakai nominal batch awal
    const remaining =
      Number(response.data.dp_awal_for_nota ?? response.data.remaining ?? response.data.total_dp) ||
      0;

    if (remaining <= 0) return empty;

    return {
      dpAwal: formatIntegerRupiahInput(String(Math.round(remaining))),
      sisaDp: '0',
      latestAmount: remaining,
      remaining,
    };
  } catch (error) {
    console.error('Error fetching supplier DP total:', error);
    return empty;
  }
};

const IncomingStockCalendar: React.FC = () => {
  const { t } = useLanguage();
  const { user } = useAuth();
  const [currentDate, setCurrentDate] = useState(getInitialCalendarDate());
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const [suppliers, setSuppliers] = useState<SupplierGroup[]>([]);
  const [selectedSupplier, setSelectedSupplier] = useState<string | null>(null);
  const [selectedSupplierCode, setSelectedSupplierCode] = useState<string>('');
  const [supplierItems, setSupplierItems] = useState<IncomingStockItem[]>([]);
  const [showNewForm, setShowNewForm] = useState(false);
  const [editingStockContext, setEditingStockContext] = useState<{
    date: string;
    originalSupplierName: string;
    originalItemIds: number[];
  } | null>(null);
  const [loading, setLoading] = useState(false);
  const [datesWithData, setDatesWithData] = useState<Set<string>>(new Set());
  const [editingItem, setEditingItem] = useState<IncomingStockItem | null>(null);
  const [editFormData, setEditFormData] = useState({
    goods_name: '',
    weight: '',
    jumlah_karung: '',
    price_per_kg: '',
    potongan: '',
    information: '',
    return_reason: ''
  });
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [supplierToDelete, setSupplierToDelete] = useState<SupplierGroup | null>(null);
  const [showSuccessNotification, setShowSuccessNotification] = useState(false);
  const [successMessage, setSuccessMessage] = useState('');
  const [supplierMasterList, setSupplierMasterList] = useState<SupplierMaster[]>([]);
  const [productTypes, setProductTypes] = useState<ProductType[]>([]);
  const [factoryReturnTypes, setFactoryReturnTypes] = useState<ProductType[]>([]);
  const [showHargaBarangModal, setShowHargaBarangModal] = useState(false);
  const [hargaBarangDraft, setHargaBarangDraft] = useState<Record<number, string>>({});
  const [hargaBarangSaving, setHargaBarangSaving] = useState(false);
  const dpAutoLoadRef = useRef<string>('');
  const nextRowKeyRef = useRef(1);
  const isSavingRef = useRef(false);
  const [isSaving, setIsSaving] = useState(false);
  const [showEntryTypeMenu, setShowEntryTypeMenu] = useState(false);
  /** 'new' = barang baru, 'return' = retur pabrik, 'both' = mode edit (tampilkan semua) */
  const [entryMode, setEntryMode] = useState<'new' | 'return' | 'both'>('new');

  const showNotification = (message: string) => {
    setSuccessMessage(message);
    setShowSuccessNotification(true);
    setTimeout(() => {
      setShowSuccessNotification(false);
      setSuccessMessage('');
    }, 3000); // Notification disappears after 3 seconds
  };

  const allocRowKey = () => nextRowKeyRef.current++;

  const createEmptyFormItem = (): FormItem => ({
    rowKey: allocRowKey(),
    goods_name: '',
    weight: '',
    jumlah_karung: '',
    price_per_kg: '',
    potongan: '',
    information: '',
  });

  const createEmptyReturnItem = (): ReturnItem => ({
    rowKey: allocRowKey(),
    goods_name: '',
    weight: '',
    jumlah_karung: '',
    price_per_kg: '',
    potongan: '',
    return_reason: '',
  });

  const createEmptySupplierReturnItem = (): SupplierReturnItem => ({
    rowKey: allocRowKey(),
    goods_name: '',
    jumlah_karung: '',
    return_reason: '',
  });

  const createEmptyOngkosExtraRow = (): OngkosExtraFormRow => ({
    key: `ox-${allocRowKey()}`,
    kind: '',
    harga: '',
    keterangan: '',
    ditanggung: 'supplier',
  });

  const hydrateOngkosExtraRows = (raw: unknown): OngkosExtraFormRow[] =>
    parseOngkosExtra(raw).map((row) => ({
      key: `ox-${allocRowKey()}`,
      kind: row.kind,
      harga: row.harga ? formatIntegerRupiahInput(String(Math.round(row.harga))) : '',
      keterangan: row.keterangan,
      ditanggung: row.ditanggung,
    }));

  const serializeOngkosExtraRows = (rows: OngkosExtraFormRow[]) =>
    rows
      .filter((row): row is OngkosExtraFormRow & { kind: 'tonase' | 'non_tonase' } =>
        row.kind === 'tonase' || row.kind === 'non_tonase'
      )
      .map((row) => ({
        kind: row.kind,
        harga: parseMoneyDisplayToNumber(row.harga || ''),
        keterangan: String(row.keterangan || '').trim(),
        ditanggung: row.ditanggung,
      }));

  // Form state for new input
  const [formData, setFormData] = useState<{
    supplier_name: string;
    arrival_date: string;
    supplier_code: string;
    dp_awal: string;
    sisa_dp: string;
    ongkos_mode: string;
    ongkos_harga_tonase: string;
    ongkos_harga_non_tonase: string;
    ongkos_keterangan: string;
    ongkos_keterangan_non_tonase: string;
    ongkos_ditanggung_tonase: 'supplier' | 'company';
    ongkos_ditanggung_non_tonase: 'supplier' | 'company';
    ongkos_extra: OngkosExtraFormRow[];
    items: FormItem[];
    supplier_return_items: SupplierReturnItem[];
    return_items: ReturnItem[];
  }>({
    supplier_name: '',
    arrival_date: '',
    supplier_code: '',
    dp_awal: '',
    sisa_dp: '',
    ongkos_mode: 'none',
    ongkos_harga_tonase: '',
    ongkos_harga_non_tonase: '',
    ongkos_keterangan: '',
    ongkos_keterangan_non_tonase: '',
    ongkos_ditanggung_tonase: 'supplier',
    ongkos_ditanggung_non_tonase: 'supplier',
    ongkos_extra: [],
    items: [],
    supplier_return_items: [],
    return_items: []
  });

  useEffect(() => {
    fetchDatesWithData();
    fetchSupplierMasterList();
    fetchProductTypes();
    fetchFactoryReturnTypes();
  }, []);

  useEffect(() => {
    if (selectedDate) {
      fetchSuppliersByDate(selectedDate);
    }
  }, [selectedDate]);

  useEffect(() => {
    if (selectedDate && selectedSupplier) {
      fetchSupplierItems(selectedDate, selectedSupplier, selectedSupplierCode);
    }
  }, [selectedDate, selectedSupplier, selectedSupplierCode]);

  useEffect(() => {
    if (!showNewForm || editingStockContext || !formData.supplier_name || entryMode === 'return') {
      return;
    }

    const supplierName = formData.supplier_name;
    const supplierCode = String(formData.supplier_code || '').trim();
    const dpKey = `${supplierName}::${supplierCode}`;
    if (dpAutoLoadRef.current === dpKey) {
      return;
    }

    let cancelled = false;
    (async () => {
      const { dpAwal } = await fetchSupplierDpFields(supplierName, supplierCode);
      if (cancelled || !dpAwal) return;
      if (dpAutoLoadRef.current === dpKey) return;

      dpAutoLoadRef.current = dpKey;
      setFormData((prev) => {
        if (prev.supplier_name !== supplierName) return prev;
        if (String(prev.dp_awal || '').trim()) return prev;
        return {
          ...prev,
          dp_awal: dpAwal,
          sisa_dp: prev.sisa_dp || '0',
        };
      });
    })();

    return () => {
      cancelled = true;
    };
  }, [showNewForm, editingStockContext, formData.supplier_name, formData.supplier_code, entryMode]);

  const fetchDatesWithData = async () => {
    try {
      const response = await axios.get('/api/purchasing/incoming-stock/dates');
      const dates = new Set<string>(
        (response.data.data || [])
          .map((value: string) => String(value || '').slice(0, 10))
          .filter(Boolean)
      );
      setDatesWithData(dates);
    } catch (error: any) {
      console.error('Error fetching dates:', error);
      alert(error.response?.data?.error || 'Gagal memuat tanggal stok masuk');
    }
  };

  const openRekapSpreadsheet = async () => {
    const previewWindow = window.open('', '_blank');
    if (!previewWindow) {
      alert('Browser memblokir jendela pratinjau. Izinkan pop-up untuk aplikasi ini.');
      return;
    }

    previewWindow.document.write(`
      <!DOCTYPE html>
      <html>
        <head><title>Menyiapkan Rekap Pembelian...</title></head>
        <body style="font-family:Arial,sans-serif;display:flex;align-items:center;justify-content:center;height:100vh;margin:0;background:#f3f4f6;color:#374151;">
          <p>Menyiapkan pratinjau PDF...</p>
        </body>
      </html>
    `);
    previewWindow.document.close();

    try {
      const month = currentDate.getMonth() + 1;
      const year = currentDate.getFullYear();
      const response = await axios.get('/api/purchasing/rekap-pembelian/pdf', {
        params: { month, year },
        responseType: 'blob'
      });

      const monthLabel = String(month).padStart(2, '0');
      const filename = `rekap-pembelian-${year}-${monthLabel}.pdf`;
      const url = window.URL.createObjectURL(new Blob([response.data], { type: 'application/pdf' }));

      previewWindow.document.open();
      previewWindow.document.write(`
        <!DOCTYPE html>
        <html>
          <head>
            <meta charset="utf-8" />
            <title>Pratinjau Rekap Pembelian</title>
            <style>
              * { box-sizing: border-box; }
              body { margin: 0; height: 100vh; overflow: hidden; font-family: Arial, sans-serif; background: #e5e7eb; }
              .toolbar {
                height: 56px;
                display: flex;
                align-items: center;
                justify-content: space-between;
                padding: 0 18px;
                background: #1f2937;
                color: #fff;
              }
              .toolbar h1 { margin: 0; font-size: 16px; }
              .download {
                padding: 9px 16px;
                border-radius: 6px;
                background: #3b82f6;
                color: #fff;
                font-size: 14px;
                font-weight: 700;
                text-decoration: none;
              }
              .download:hover { background: #2563eb; }
              iframe { display: block; width: 100%; height: calc(100vh - 56px); border: 0; background: #fff; }
            </style>
          </head>
          <body>
            <div class="toolbar">
              <h1>Pratinjau Rekap Pembelian ${monthLabel}/${year}</h1>
              <a class="download" href="${url}" download="${filename}">Download PDF</a>
            </div>
            <iframe src="${url}" title="Pratinjau Rekap Pembelian"></iframe>
          </body>
        </html>
      `);
      previewWindow.document.close();

      // Keep the Blob URL alive while the preview tab is open.
      previewWindow.addEventListener('beforeunload', () => {
        window.URL.revokeObjectURL(url);
      });
    } catch (error) {
      console.error('Error previewing rekap pembelian:', error);
      previewWindow.close();
      alert('Gagal membuka pratinjau PDF rekap pembelian');
    }
  };

  const openRekapStok = async () => {
    try {
      const month = currentDate.getMonth() + 1;
      const year = currentDate.getFullYear();
      const response = await axios.get('/api/purchasing/rekap-stok', {
        params: { month, year },
        responseType: 'text'
      });

      const monthLabel = String(month).padStart(2, '0');
      await exportHtmlAsImage(response.data, `rekap-stok-${year}-${monthLabel}`);
    } catch (error) {
      console.error('Error downloading rekap stok:', error);
      alert('Gagal mengunduh PNG rekap stok');
    }
  };

  const fetchSupplierMasterList = async () => {
    try {
      const response = await axios.get('/api/purchasing/suppliers');
      setSupplierMasterList(response.data.data || []);
    } catch (error) {
      console.error('Error fetching supplier master list:', error);
      setSupplierMasterList([]);
    }
  };

  const findSupplierMaster = (supplierName: string, supplierCode?: string | null) => {
    const name = String(supplierName || '').trim().toLowerCase();
    const code = resolveSupplierCode(supplierCode, supplierCode);
    if (code) {
      const byCode = supplierMasterList.find(
        (s) => extractSupplierCodeFromItemCode(s.supplier_code) === code
      );
      if (byCode) return byCode;
    }
    const sameName = supplierMasterList.filter(
      (s) => String(s.supplier_name || '').trim().toLowerCase() === name
    );
    // Nama ganda tanpa kode unik → jangan tebak
    if (sameName.length === 1) return sameName[0];
    return null;
  };

  const findSupplierMasterById = (supplierId: string | number) =>
    supplierMasterList.find((s) => String(s.id) === String(supplierId)) || null;

  const getSelectedSupplierOptionValue = () => {
    const byCode = findSupplierMaster(formData.supplier_name, formData.supplier_code);
    if (byCode) return String(byCode.id);
    const byName = findSupplierMaster(formData.supplier_name);
    return byName ? String(byName.id) : '';
  };

  const getSupplierAddress = (supplierName: string, supplierCode?: string | null) =>
    String(findSupplierMaster(supplierName, resolveSupplierCode(supplierCode, supplierCode))?.address || '').trim();

  const groupSupplierCode = (supplier: SupplierGroup) =>
    resolveSupplierCode(supplier.supplier_code, supplier.code);

  const fetchProductTypes = async () => {
    try {
      const response = await axios.get('/api/purchasing/product-types');
      setProductTypes(response.data.data || []);
    } catch (error) {
      console.error('Error fetching product types:', error);
      setProductTypes([]);
    }
  };

  const openHargaBarangModal = async () => {
    setHargaBarangDraft({});
    await fetchProductTypes();
    setShowHargaBarangModal(true);
  };

  const closeHargaBarangModal = () => {
    if (hargaBarangSaving) return;
    setShowHargaBarangModal(false);
  };

  const updateHargaBarangDraft = (id: number, value: string) => {
    setHargaBarangDraft((prev) => ({
      ...prev,
      [id]: formatPricePerKgInput(value),
    }));
  };

  const getHargaBarangDisplay = (item: ProductType) => {
    if (Object.prototype.hasOwnProperty.call(hargaBarangDraft, item.id)) {
      return hargaBarangDraft[item.id];
    }
    if (item.latest_price == null || Number(item.latest_price) <= 0) return '';
    return formatPricePerKgInput(String(Math.round(Number(item.latest_price))));
  };

  const saveHargaBarang = async () => {
    try {
      setHargaBarangSaving(true);
      const items = productTypes.map((item) => {
        const raw = getHargaBarangDisplay(item);
        const parsed = raw.trim() === '' ? null : parseThousandsNumber(raw);
        if (parsed != null && (Number.isNaN(parsed) || parsed < 0)) {
          throw new Error(`Harga tidak valid untuk ${item.name}`);
        }
        return {
          id: item.id,
          latest_price: parsed,
        };
      });

      await axios.put('/api/purchasing/product-types-prices', { items });
      setHargaBarangDraft({});
      await fetchProductTypes();
      setShowHargaBarangModal(false);
      showNotification('Harga barang berhasil disimpan');
    } catch (error: any) {
      alert(error?.message || error?.response?.data?.error || 'Gagal menyimpan harga barang');
    } finally {
      setHargaBarangSaving(false);
    }
  };

  const getLatestPriceForGoods = (goodsName: string) => {
    const match = productTypes.find(
      (item) => String(item.name || '').trim().toUpperCase() === String(goodsName || '').trim().toUpperCase()
    );
    const price = Number(match?.latest_price);
    return Number.isFinite(price) && price > 0 ? price : null;
  };

  const fetchFactoryReturnTypes = async () => {
    try {
      const response = await axios.get('/api/purchasing/factory-return-types');
      setFactoryReturnTypes(response.data.data || []);
    } catch (error) {
      console.error('Error fetching factory return types:', error);
      setFactoryReturnTypes([]);
    }
  };

  const getGeneratedItemCode = () => {
    if (!formData.supplier_code || !formData.arrival_date) return '';
    const dateParts = formData.arrival_date.split('-');
    const dayOnly = dateParts.length === 3 ? dateParts[2] : '';
    if (!dayOnly) return '';
    return `${formData.supplier_code}-${dayOnly}`;
  };

  const resetStockForm = () => {
    nextRowKeyRef.current = 1;
    setFormData({
      supplier_name: '',
      arrival_date: '',
      supplier_code: '',
      dp_awal: '',
      sisa_dp: '',
      ongkos_mode: 'none',
      ongkos_harga_tonase: '',
      ongkos_harga_non_tonase: '',
      ongkos_keterangan: '',
      ongkos_keterangan_non_tonase: '',
      ongkos_ditanggung_tonase: 'supplier',
      ongkos_ditanggung_non_tonase: 'supplier',
      ongkos_extra: [],
      items: [],
      supplier_return_items: [],
      return_items: []
    });
    setEditingStockContext(null);
    dpAutoLoadRef.current = '';
    setEntryMode('new');
  };

  const populateFormFromSupplierItems = async (
    supplierName: string,
    date: string,
    items: IncomingStockItem[],
    itemCode?: string
  ) => {
    const regular = items.filter(isRegularIncomingItem);
    const supplierReturns = items.filter(isSupplierReturnItem);
    const factoryReturns = items.filter(isFactoryReturnItem);
    const firstItem = items[0];
    const masterSupplier = supplierMasterList.find((s) => {
      const sameName =
        String(s.supplier_name || '').trim().toLowerCase() ===
        String(supplierName || '').trim().toLowerCase();
      if (!sameName) return false;
      const itemBase =
        itemCode && String(itemCode).includes('-')
          ? String(itemCode).split('-')[0]
          : String(itemCode || '');
      if (itemBase) {
        return (
          String(s.supplier_code || '').trim().toUpperCase() ===
          String(itemBase).trim().toUpperCase()
        );
      }
      return true;
    }) || supplierMasterList.find(
      (s) =>
        String(s.supplier_name || '').trim().toLowerCase() ===
        String(supplierName || '').trim().toLowerCase()
    );
    const supplierCode =
      masterSupplier?.supplier_code ||
      (itemCode && itemCode.includes('-') ? itemCode.split('-')[0] : itemCode) ||
      '';

    let dpAwalNum = Number(firstItem?.dp_awal) || 0;
    const savedSisaDp = Number(firstItem?.sisa_dp);
    let sisaDpNum = Number.isFinite(savedSisaDp) ? savedSisaDp : 0;

    // Edit: pakai DP tersimpan di nota. Jangan auto-isi ulang dari master DP
    // (bisa menempelkan DP supplier/batch lain ke nota yang memang tanpa DP).

    setFormData({
      supplier_name: supplierName,
      arrival_date: date,
      supplier_code: supplierCode,
      dp_awal: formatIntegerRupiahInput(String(Math.round(dpAwalNum))),
      sisa_dp: formatIntegerRupiahInput(String(Math.round(sisaDpNum))),
      ongkos_mode: firstItem?.ongkos_mode || 'none',
      ongkos_harga_tonase: formatIntegerRupiahInput(String(Math.round(Number(firstItem?.ongkos_harga_tonase) || 0))),
      ongkos_harga_non_tonase: formatIntegerRupiahInput(String(Math.round(Number(firstItem?.ongkos_harga_non_tonase) || 0))),
      ongkos_keterangan: firstItem?.ongkos_keterangan || '',
      ongkos_keterangan_non_tonase: firstItem?.ongkos_keterangan_non_tonase || '',
      ongkos_ditanggung_tonase:
        String(
          firstItem?.ongkos_ditanggung_tonase || firstItem?.ongkos_ditanggung || 'supplier'
        ).toLowerCase() === 'company'
          ? 'company'
          : 'supplier',
      ongkos_ditanggung_non_tonase:
        String(
          firstItem?.ongkos_ditanggung_non_tonase || firstItem?.ongkos_ditanggung || 'supplier'
        ).toLowerCase() === 'company'
          ? 'company'
          : 'supplier',
      ongkos_extra: hydrateOngkosExtraRows(firstItem?.ongkos_extra),
      items: regular.map((item) => ({
        id: item.id,
        rowKey: item.id ?? allocRowKey(),
        goods_name: item.goods_name,
        weight: formatKgInput(String(item.weight)),
        jumlah_karung: formatThousandsInput(String(item.jumlah_karung || 0)),
        price_per_kg: formatPricePerKgInput(String(parseThousandsNumber(item.price_per_kg))),
        potongan: item.potongan_persen ? String(item.potongan_persen) : '',
        information: item.information || ''
      })),
      supplier_return_items: supplierReturns.map((item) => ({
        id: item.id,
        rowKey: item.id ?? allocRowKey(),
        goods_name: item.goods_name,
        jumlah_karung: formatThousandsInput(String(item.jumlah_karung || 0)),
        return_reason: item.return_reason || item.information || '',
      })),
      return_items: factoryReturns.map((item) => ({
        id: item.id,
        rowKey: item.id ?? allocRowKey(),
        goods_name: item.goods_name,
        weight: formatKgInput(String(item.weight)),
        jumlah_karung: formatThousandsInput(String(item.jumlah_karung || 0)),
        price_per_kg: formatPricePerKgInput(String(parseThousandsNumber(item.price_per_kg))),
        potongan: item.potongan_persen ? String(item.potongan_persen) : '',
        return_reason: item.return_reason || item.information || '',
      })),
    });

    setEntryMode(
      factoryReturns.length > 0 && regular.length === 0 && supplierReturns.length === 0
        ? 'return'
        : factoryReturns.length > 0
          ? 'both'
          : 'new',
    );
  };

  const handleEditSupplier = async (supplier: SupplierGroup, e: React.MouseEvent) => {
    e.stopPropagation();
    if (!selectedDate) return;

    try {
      const code = groupSupplierCode(supplier);
      const params = new URLSearchParams();
      if (code) params.set('supplier_code', code);
      const qs = params.toString();
      const response = await axios.get(
        `/api/purchasing/incoming-stock/by-date-supplier/${selectedDate}/${encodeURIComponent(supplier.supplier_name)}${qs ? `?${qs}` : ''}`
      );
      const items: IncomingStockItem[] = response.data.data || [];
      if (items.length === 0) {
        alert('Tidak ada data untuk diedit');
        return;
      }

      await populateFormFromSupplierItems(supplier.supplier_name, selectedDate, items, code || supplier.code);
      setEditingStockContext({
        date: selectedDate,
        originalSupplierName: supplier.supplier_name,
        originalItemIds: items.map((item) => item.id)
      });
      setShowNewForm(true);
    } catch (error: any) {
      console.error('Error loading supplier for edit:', error);
      alert(error.response?.data?.error || 'Error memuat data supplier');
    }
  };

  const handleOpenNewStockForm = () => {
    setShowEntryTypeMenu(true);
  };

  const handleSelectEntryType = (mode: 'new' | 'return') => {
    setShowEntryTypeMenu(false);
    setEntryMode(mode);
    setEditingStockContext(null);
    dpAutoLoadRef.current = '';
    nextRowKeyRef.current = 1;

    setFormData({
      supplier_name: '',
      arrival_date: '',
      supplier_code: '',
      dp_awal: '',
      sisa_dp: '',
      ongkos_mode: 'none',
      ongkos_harga_tonase: '',
      ongkos_harga_non_tonase: '',
      ongkos_keterangan: '',
      ongkos_keterangan_non_tonase: '',
      ongkos_ditanggung_tonase: 'supplier',
      ongkos_ditanggung_non_tonase: 'supplier',
      ongkos_extra: [],
      items: mode === 'new' ? [createEmptyFormItem()] : [],
      supplier_return_items: [],
      return_items: mode === 'return' ? [createEmptyReturnItem()] : [],
    });

    setShowNewForm(true);
  };

  const handleCloseStockForm = () => {
    setShowNewForm(false);
    setShowEntryTypeMenu(false);
    resetStockForm();
  };

  const makeFactoryReturnCode = (name: string) => {
    const base = String(name || '')
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, '')
      .slice(0, 10);
    return base ? `R-${base}` : 'R-RETUR';
  };

  const handleSupplierSelection = async (supplierIdOrName: string) => {
    // Mode retur pabrik: pilihan dari Daftar Retur Pabrik (bukan Daftar Supplier)
    if (entryMode === 'return') {
      dpAutoLoadRef.current = '';
      setFormData((prev) => ({
        ...prev,
        supplier_name: supplierIdOrName,
        supplier_code: makeFactoryReturnCode(supplierIdOrName),
        dp_awal: '',
        sisa_dp: '',
      }));
      return;
    }

    const selectedSupplier =
      findSupplierMasterById(supplierIdOrName) || findSupplierMaster(supplierIdOrName);
    const supplierName = selectedSupplier?.supplier_name || supplierIdOrName;
    const supplierCode = selectedSupplier?.supplier_code || '';

    setFormData((prev) => ({
      ...prev,
      supplier_name: supplierName,
      supplier_code: supplierCode,
    }));

    const { dpAwal } = await fetchSupplierDpFields(supplierName, supplierCode);

    dpAutoLoadRef.current = `${supplierName}::${supplierCode}`;

    setFormData((prev) => {
      if (prev.supplier_name !== supplierName) return prev;
      if (String(prev.dp_awal || '').trim()) return prev;
      return {
        ...prev,
        dp_awal: dpAwal || prev.dp_awal,
        sisa_dp: dpAwal ? '0' : prev.sisa_dp,
      };
    });
  };

  const fetchSuppliersByDate = async (date: string) => {
    setLoading(true);
    try {
      const response = await axios.get(`/api/purchasing/incoming-stock/by-date/${date}`);
      setSuppliers(response.data.data || []);
      setSelectedSupplier(null);
      setSelectedSupplierCode('');
      setSupplierItems([]);
    } catch (error: any) {
      console.error('Error fetching suppliers:', error);
      setSuppliers([]);
      alert(error.response?.data?.error || 'Gagal memuat data stok masuk');
    } finally {
      setLoading(false);
    }
  };

  const fetchSupplierItems = async (date: string, supplier: string, supplierCode = '') => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      const code = resolveSupplierCode(supplierCode, supplierCode);
      if (code) params.set('supplier_code', code);
      const qs = params.toString();
      const response = await axios.get(
        `/api/purchasing/incoming-stock/by-date-supplier/${date}/${encodeURIComponent(supplier)}${qs ? `?${qs}` : ''}`,
      );
      setSupplierItems(response.data.data || []);
    } catch (error) {
      console.error('Error fetching supplier items:', error);
      setSupplierItems([]);
    } finally {
      setLoading(false);
    }
  };

  const handleDateClick = (dateStr: string) => {
    setSelectedDate(dateStr);
    setSelectedSupplier(null);
    setSelectedSupplierCode('');
    setSupplierItems([]);
  };

  const handleSupplierClick = (supplier: SupplierGroup) => {
    setSelectedSupplier(supplier.supplier_name);
    setSelectedSupplierCode(groupSupplierCode(supplier));
  };

  const handleBackToCalendar = () => {
    setSelectedDate(null);
    setSelectedSupplier(null);
    setSelectedSupplierCode('');
    setSupplierItems([]);
    setSuppliers([]);
  };

  const handleBackToSuppliers = () => {
    setSelectedSupplier(null);
    setSelectedSupplierCode('');
    setSupplierItems([]);
    setEditingItem(null);
  };

  const parseApiErrorMessage = (error: any, fallback: string) => {
    const data = error?.response?.data;
    if (typeof data === 'string') {
      try {
        const parsed = JSON.parse(data);
        if (parsed?.error) return String(parsed.error);
      } catch {
        const trimmed = data.trim();
        if (trimmed && !trimmed.startsWith('<')) return trimmed;
      }
    }
    if (data && typeof data === 'object' && data.error) {
      return String(data.error);
    }
    if (error?.message) return String(error.message);
    return fallback;
  };

  const handlePrintNota = async (supplier: SupplierGroup) => {
    try {
      const code = groupSupplierCode(supplier);
      const response = await axios.get('/api/purchasing/print-nota', {
        params: {
          date: selectedDate,
          supplier: supplier.supplier_name,
          supplier_code: code || undefined,
          supplier_address: getSupplierAddress(supplier.supplier_name, code),
        },
        responseType: 'text'
      });

      const filenamePrefix = supplier.is_factory_return ? 'nota-retur-pabrik' : 'nota-pembelian';
      const filename = `${filenamePrefix}-${selectedDate || 'tanggal'}-${supplier.supplier_name}${code ? `-${code}` : ''}`;
      await exportHtmlAsImage(response.data, filename, { download: false });
    } catch (error: any) {
      console.error('Error exporting nota:', error);
      alert(parseApiErrorMessage(error, 'Error menampilkan nota sebagai gambar'));
    }
  };

  const handleDeleteSupplier = (supplier: SupplierGroup) => {
    setSupplierToDelete(supplier);
    setShowDeleteConfirm(true);
  };

  const handleDeleteConfirm = async () => {
    if (!supplierToDelete || !selectedDate) return;
    
    try {
      const encodedSupplier = encodeURIComponent(supplierToDelete.supplier_name);
      const code = groupSupplierCode(supplierToDelete);
      const params = new URLSearchParams();
      if (code) params.set('supplier_code', code);
      const qs = params.toString();
      await axios.delete(
        `/api/purchasing/incoming-stock/by-date-supplier/${selectedDate}/${encodedSupplier}${qs ? `?${qs}` : ''}`,
      );
      
      // Refresh suppliers list and dates with data
      await fetchSuppliersByDate(selectedDate);
      await fetchDatesWithData();
      
      setShowDeleteConfirm(false);
      setSupplierToDelete(null);
      
      // Show success notification
      showNotification('Data berhasil dihapus');
    } catch (error: any) {
      console.error('Error deleting supplier data:', error);
      alert(error.response?.data?.error || 'Error menghapus data');
      setShowDeleteConfirm(false);
      setSupplierToDelete(null);
    }
  };

  const handleDeleteCancel = () => {
    setShowDeleteConfirm(false);
    setSupplierToDelete(null);
  };

  const handleAddRow = () => {
    setFormData((prev) => ({
      ...prev,
      items: [...prev.items, createEmptyFormItem()],
    }));
  };

  const handleRemoveRow = (index: number) => {
    setFormData((prev) => ({
      ...prev,
      items: prev.items.filter((_, i) => i !== index),
    }));
  };

  const handleItemChange = (index: number, field: string, value: string) => {
    setFormData((prev) => {
      const newItems = [...prev.items];
      const nextItem = { ...newItems[index], [field]: value };
      if (field === 'goods_name') {
        const latestPrice = getLatestPriceForGoods(value);
        if (latestPrice != null) {
          nextItem.price_per_kg = formatPricePerKgInput(String(Math.round(latestPrice)));
        }
      }
      newItems[index] = nextItem;
      return { ...prev, items: newItems };
    });
  };

  const handleItemNumericChange = (index: number, field: 'weight' | 'jumlah_karung' | 'price_per_kg', value: string) => {
    const formatted =
      field === 'price_per_kg'
        ? formatPricePerKgInput(value)
        : field === 'weight'
          ? formatKgInput(value)
          : formatThousandsInput(value);
    handleItemChange(index, field, formatted);
  };

  const handleAddReturnRow = () => {
    setFormData((prev) => ({
      ...prev,
      return_items: [...prev.return_items, createEmptyReturnItem()],
    }));
  };

  const handleAddSupplierReturnRow = () => {
    setFormData((prev) => ({
      ...prev,
      supplier_return_items: [...prev.supplier_return_items, createEmptySupplierReturnItem()],
    }));
  };

  const handleRemoveSupplierReturnRow = (index: number) => {
    setFormData((prev) => ({
      ...prev,
      supplier_return_items: prev.supplier_return_items.filter((_, i) => i !== index),
    }));
  };

  const handleSupplierReturnItemChange = (index: number, field: string, value: string) => {
    setFormData((prev) => {
      const newItems = [...prev.supplier_return_items];
      newItems[index] = { ...newItems[index], [field]: value };
      return { ...prev, supplier_return_items: newItems };
    });
  };

  const handleSupplierReturnKarungChange = (index: number, value: string) => {
    handleSupplierReturnItemChange(index, 'jumlah_karung', formatThousandsInput(value));
  };

  const handleRemoveReturnRow = (index: number) => {
    setFormData((prev) => ({
      ...prev,
      return_items: prev.return_items.filter((_, i) => i !== index),
    }));
  };

  const handleReturnItemChange = (index: number, field: string, value: string) => {
    setFormData((prev) => {
      const newReturnItems = [...prev.return_items];
      newReturnItems[index] = { ...newReturnItems[index], [field]: value };
      return { ...prev, return_items: newReturnItems };
    });
  };

  const handleReturnItemNumericChange = (index: number, field: 'weight' | 'jumlah_karung' | 'price_per_kg', value: string) => {
    const formatted =
      field === 'price_per_kg'
        ? formatPricePerKgInput(value)
        : field === 'weight'
          ? formatKgInput(value)
          : formatThousandsInput(value);
    handleReturnItemChange(index, field, formatted);
  };

  const calculateReturnItemTotal = (index: number) => {
    const item = formData.return_items[index];
    const weight = parseKgNumber(item.weight);
    const pricePerKg = parseThousandsNumber(item.price_per_kg);
    const subtotal = weight * pricePerKg;
    const potongan = parsePotonganPercent(item.potongan || '0');
    return subtotal * (1 - potongan / 100);
  };

  const parsePotonganPercent = (value: string): number => parseDecimalPercent(value);

  const calculateItemTotal = (index: number) => {
    const item = formData.items[index];
    const weight = parseKgNumber(item.weight);
    const pricePerKg = parseThousandsNumber(item.price_per_kg);
    const subtotal = weight * pricePerKg;
    const potongan = parsePotonganPercent(item.potongan || '0');
    return subtotal * (1 - potongan / 100);
  };

  const calculateEditItemTotal = () => {
    const weight = parseKgNumber(editFormData.weight);
    const pricePerKg = parseThousandsNumber(editFormData.price_per_kg);
    const subtotal = weight * pricePerKg;
    const potongan = parsePotonganPercent(editFormData.potongan || '0');
    return subtotal * (1 - potongan / 100);
  };

  const validateStockForm = () => {
    const issues: string[] = [];

    if (entryMode === 'new' || entryMode === 'both') {
      const namedItems = formData.items.filter((item) => item.goods_name);
      if (entryMode === 'new' && namedItems.length === 0) {
        issues.push('Harap tambahkan minimal satu barang baru');
      }
      namedItems.forEach((item, index) => {
        const rowNo = index + 1;
        const weight = parseKgNumber(item.weight);
        const pricePerKg = parseThousandsNumber(item.price_per_kg);

        if (weight <= 0) {
          issues.push(`Barang baru baris ${rowNo} (${item.goods_name}): berat harus diisi`);
        }
        if (pricePerKg <= 0) {
          issues.push(`Barang baru baris ${rowNo} (${item.goods_name}): harga per kg harus diisi`);
        }
      });

      formData.supplier_return_items
        .filter((item) => item.goods_name)
        .forEach((item, index) => {
          const rowNo = index + 1;
          if (!item.goods_name.trim()) {
            issues.push(`Retur supplier baris ${rowNo}: nama barang harus diisi`);
          }
        });
    }

    if (entryMode === 'return' || entryMode === 'both') {
      const namedReturns = formData.return_items.filter((item) => item.goods_name);
      if (entryMode === 'return' && namedReturns.length === 0) {
        issues.push('Harap tambahkan minimal satu barang retur pabrik');
      }
      namedReturns.forEach((item, index) => {
        const rowNo = index + 1;
        const weight = parseKgNumber(item.weight);
        const pricePerKg = parseThousandsNumber(item.price_per_kg);

        if (weight <= 0) {
          issues.push(`Barang retur baris ${rowNo} (${item.goods_name}): berat harus diisi`);
        }
        if (pricePerKg < 0) {
          issues.push(`Barang retur baris ${rowNo} (${item.goods_name}): harga per kg tidak boleh negatif`);
        }
      });
    }

    if (issues.length > 0) {
      alert(issues.join('\n'));
      return false;
    }

    return true;
  };

  const handleDpAwalChange = (raw: string) => {
    const supplierName = String(formData.supplier_name || '').trim();
    const supplierCode = String(formData.supplier_code || '').trim();
    if (supplierName) {
      dpAutoLoadRef.current = `${supplierName}::${supplierCode}`;
    }
    setFormData({ ...formData, dp_awal: formatIntegerRupiahInput(raw) });
  };

  const handleSisaDpChange = (raw: string) => {
    setFormData({ ...formData, sisa_dp: formatIntegerRupiahInput(raw) });
  };

  const handleOngkosModeChange = (mode: 'tonase' | 'non_tonase') => {
    setFormData((prev) => {
      const currentModes = String(prev.ongkos_mode || '')
        .split(',')
        .map((m) => m.trim())
        .filter((m) => m === 'tonase' || m === 'non_tonase');
      const modeSet = new Set(currentModes);
      if (modeSet.has(mode)) {
        modeSet.delete(mode);
      } else {
        modeSet.add(mode);
      }
      const nextModes = Array.from(modeSet);
      return {
        ...prev,
        ongkos_mode: nextModes.length > 0 ? nextModes.join(',') : 'none'
      };
    });
  };

  const handleAddOngkosExtraRow = () => {
    setFormData((prev) => ({
      ...prev,
      ongkos_extra: [...(prev.ongkos_extra || []), createEmptyOngkosExtraRow()],
    }));
  };

  const handleUpdateOngkosExtraRow = (key: string, patch: Partial<OngkosExtraFormRow>) => {
    setFormData((prev) => ({
      ...prev,
      ongkos_extra: (prev.ongkos_extra || []).map((row) =>
        row.key === key ? { ...row, ...patch } : row
      ),
    }));
  };

  const handleDeleteOngkosExtraRow = (key: string) => {
    setFormData((prev) => ({
      ...prev,
      ongkos_extra: (prev.ongkos_extra || []).filter((row) => row.key !== key),
    }));
  };

  const calculateTotalAmount = () => {
    return formData.items.reduce((sum, item, index) => {
      if (!item.goods_name) return sum;
      return sum + calculateItemTotal(index);
    }, 0);
  };

  const calculateTotalWeight = () => {
    return formData.items.reduce((sum, item) => {
      if (!item.goods_name) return sum;
      return sum + parseKgNumber(item.weight);
    }, 0);
  };

  const calculateOngkosTotal = (onlyDeductibleFromNota = false) => {
    const modeSet = new Set(
      String(formData.ongkos_mode || '')
        .split(',')
        .map((m) => m.trim())
        .filter(Boolean)
    );
    const ongkosHargaTonase = parseMoneyDisplayToNumber(formData.ongkos_harga_tonase || '');
    const ongkosHargaNonTonase = parseMoneyDisplayToNumber(formData.ongkos_harga_non_tonase || '');
    const tonaseTotal = modeSet.has('tonase') ? calculateTotalWeight() * ongkosHargaTonase : 0;
    const nonTonaseTotal = modeSet.has('non_tonase') ? ongkosHargaNonTonase : 0;
    const extraTotal = (formData.ongkos_extra || []).reduce((sum, row) => {
      if (row.kind !== 'tonase' && row.kind !== 'non_tonase') return sum;
      const harga = parseMoneyDisplayToNumber(row.harga || '');
      const total = row.kind === 'tonase' ? calculateTotalWeight() * harga : harga;
      if (onlyDeductibleFromNota && row.ditanggung === 'company') return sum;
      return sum + total;
    }, 0);
    if (!onlyDeductibleFromNota) {
      return tonaseTotal + nonTonaseTotal + extraTotal;
    }
    // Hanya ongkos ditanggung supplier yang dipotong dari nota
    let deductible = extraTotal;
    if (modeSet.has('tonase') && formData.ongkos_ditanggung_tonase !== 'company') {
      deductible += tonaseTotal;
    }
    if (modeSet.has('non_tonase') && formData.ongkos_ditanggung_non_tonase !== 'company') {
      deductible += nonTonaseTotal;
    }
    return deductible;
  };

  const calculateFinalPayment = () => {
    const totalAmount = calculateTotalAmount();
    const dpAwal = parseMoneyDisplayToNumber(formData.dp_awal);
    const sisaDp = parseMoneyDisplayToNumber(formData.sisa_dp);
    const ongkosLines = buildOngkosLines({
      ongkos_mode: formData.ongkos_mode,
      ongkos_harga_tonase: parseMoneyDisplayToNumber(formData.ongkos_harga_tonase || ''),
      ongkos_harga_non_tonase: parseMoneyDisplayToNumber(formData.ongkos_harga_non_tonase || ''),
      ongkos_keterangan: formData.ongkos_keterangan,
      ongkos_keterangan_non_tonase: formData.ongkos_keterangan_non_tonase,
      total_berat: calculateTotalWeight(),
      ongkos_ditanggung_tonase: formData.ongkos_ditanggung_tonase,
      ongkos_ditanggung_non_tonase: formData.ongkos_ditanggung_non_tonase,
      ongkos_extra: serializeOngkosExtraRows(formData.ongkos_extra || []),
    });
    return calculateNotaTransfer(totalAmount, dpAwal, sisaDp, ongkosLines);
  };

  const buildNotaPrintData = (notaOrder: number) => {
    const isFactoryReturnNota = entryMode === 'return';
    let totalBal = 0;
    let totalKg = 0;
    let totalAmount = 0;

    if (isFactoryReturnNota) {
      formData.return_items.forEach((item, index) => {
        if (!item.goods_name) return;
        totalBal += parseThousandsInteger(item.jumlah_karung);
        totalKg += parseKgNumber(item.weight);
        totalAmount += calculateReturnItemTotal(index);
      });
    } else {
      formData.items.forEach((item, index) => {
        totalBal += parseThousandsInteger(item.jumlah_karung);
        totalKg += parseKgNumber(item.weight);
        totalAmount += calculateItemTotal(index);
      });
    }

    const dpAwal = isFactoryReturnNota ? 0 : parseMoneyDisplayToNumber(formData.dp_awal);
    const sisaDp = isFactoryReturnNota ? 0 : parseMoneyDisplayToNumber(formData.sisa_dp);

    const ongkos_lines = isFactoryReturnNota
      ? []
      : buildOngkosLines({
          ongkos_mode: formData.ongkos_mode,
          ongkos_harga_tonase: parseMoneyDisplayToNumber(formData.ongkos_harga_tonase || ''),
          ongkos_harga_non_tonase: parseMoneyDisplayToNumber(formData.ongkos_harga_non_tonase || ''),
          ongkos_keterangan: formData.ongkos_keterangan,
          ongkos_keterangan_non_tonase: formData.ongkos_keterangan_non_tonase,
          total_berat: calculateTotalWeight(),
          ongkos_ditanggung_tonase: formData.ongkos_ditanggung_tonase,
          ongkos_ditanggung_non_tonase: formData.ongkos_ditanggung_non_tonase,
          ongkos_extra: serializeOngkosExtraRows(formData.ongkos_extra || []),
        });
    const finalPayment = calculateNotaTransfer(totalAmount, dpAwal, sisaDp, ongkos_lines);

    const factoryReturnNotaItems = formData.return_items
      .map((item, index) => ({ item, index }))
      .filter(({ item }) => item.goods_name)
      .map(({ item, index }) => ({
        goods_name: item.goods_name,
        bal: parseThousandsInteger(item.jumlah_karung),
        kg: parseKgNumber(item.weight),
        potongan: parsePotonganPercent(item.potongan || '0'),
        price: parseThousandsNumber(item.price_per_kg),
        total: calculateReturnItemTotal(index),
        is_supplier_return: false,
      }));

    const regularNotaItems = formData.items
      .map((item, index) => ({ item, index }))
      .filter(({ item }) => item.goods_name)
      .map(({ item, index }) => ({
        goods_name: item.goods_name,
        bal: parseThousandsInteger(item.jumlah_karung),
        kg: parseKgNumber(item.weight),
        potongan: parsePotonganPercent(item.potongan || '0'),
        price: parseThousandsNumber(item.price_per_kg),
        total: calculateItemTotal(index),
        is_supplier_return: false,
      }));

    const supplierReturnNotaItems = formData.supplier_return_items
      .filter((item) => item.goods_name)
      .map((item) => ({
        goods_name: formatSupplierReturnNotaName(
          item.goods_name,
          parseThousandsInteger(item.jumlah_karung),
          item.return_reason,
        ),
        bal: 0,
        kg: 0,
        potongan: 0,
        price: 0,
        total: 0,
        is_supplier_return: true,
      }));

    return {
      title: isFactoryReturnNota ? 'NOTA RETUR PABRIK' : 'NOTA PEMBELIAN',
      supplier_name: formData.supplier_name,
      supplier_address: getSupplierAddress(formData.supplier_name, formData.supplier_code),
      date: formData.arrival_date,
      notaOrder,
      items: isFactoryReturnNota
        ? factoryReturnNotaItems
        : [...regularNotaItems, ...supplierReturnNotaItems],
      total_bal: totalBal,
      total_kg: totalKg,
      total_amount: totalAmount,
      ongkos_lines,
      dp_awal: dpAwal,
      sisa_dp: sisaDp,
      final_payment: finalPayment
    };
  };

  const handleSaveNewStock = async () => {
    if (isSavingRef.current) return;

    try {
      if (!validateStockForm()) {
        return;
      }

      isSavingRef.current = true;
      setIsSaving(true);

      const dedupedItems = dedupeFormItems(formData.items);
      const dedupedSupplierReturns = dedupeSupplierReturnItems(formData.supplier_return_items);
      const dedupedReturnItems = dedupeReturnItems(formData.return_items);

      const namedBefore =
        formData.items.filter((item) => item.goods_name).length +
        formData.supplier_return_items.filter((item) => item.goods_name).length +
        formData.return_items.filter((item) => item.goods_name).length;
      const namedAfter =
        dedupedItems.filter((item) => item.goods_name).length +
        dedupedSupplierReturns.filter((item) => item.goods_name).length +
        dedupedReturnItems.filter((item) => item.goods_name).length;

      if (namedAfter < namedBefore) {
        setFormData((prev) => ({
          ...prev,
          items: dedupedItems,
          supplier_return_items: dedupedSupplierReturns,
          return_items: dedupedReturnItems,
        }));
        alert('Baris duplikat terdeteksi dan dihapus. Periksa daftar lalu simpan kembali.');
        return;
      }

      const dpAwalSave = parseMoneyDisplayToNumber(formData.dp_awal);
      const sisaDpSave = parseMoneyDisplayToNumber(formData.sisa_dp);
      const ongkosModeSave = formData.ongkos_mode;
      const ongkosHargaTonaseSave = parseMoneyDisplayToNumber(formData.ongkos_harga_tonase || '');
      const ongkosHargaNonTonaseSave = parseMoneyDisplayToNumber(formData.ongkos_harga_non_tonase || '');
      const modeSetSave = new Set(
        String(ongkosModeSave || '')
          .split(',')
          .map((m) => m.trim())
          .filter(Boolean)
      );
      const ongkosTotalBeratSave = modeSetSave.has('tonase') ? calculateTotalWeight() : 0;
      const ongkosTotalSave = calculateOngkosTotal();
      const ongkosHargaSave = ongkosHargaTonaseSave + ongkosHargaNonTonaseSave;
      const ongkosExtraSave = serializeOngkosExtraRows(formData.ongkos_extra || []);

      const itemsToSave = dedupedItems
        .filter(item => item.goods_name)
        .map(item => ({
          id: item.id,
          supplier_name: formData.supplier_name,
          goods_name: item.goods_name,
          weight: parseKgNumber(item.weight),
          price_per_kg: parseThousandsNumber(item.price_per_kg),
          code: formData.supplier_code,
          arrival_date: formData.arrival_date,
          information: item.information || '',
          jumlah_karung: parseThousandsInteger(item.jumlah_karung),
          potongan_persen: parsePotonganPercent(item.potongan || '0'),
          is_return_goods: false,
          return_type: null,
          dp_awal: dpAwalSave,
          sisa_dp: sisaDpSave,
          ongkos_mode: ongkosModeSave,
          ongkos_total_berat: ongkosTotalBeratSave,
          ongkos_harga: ongkosHargaSave,
          ongkos_total: ongkosTotalSave,
          ongkos_harga_tonase: ongkosHargaTonaseSave,
          ongkos_harga_non_tonase: ongkosHargaNonTonaseSave,
          ongkos_keterangan: formData.ongkos_keterangan || '',
          ongkos_keterangan_non_tonase: formData.ongkos_keterangan_non_tonase || '',
          ongkos_ditanggung_tonase: formData.ongkos_ditanggung_tonase || 'supplier',
          ongkos_ditanggung_non_tonase: formData.ongkos_ditanggung_non_tonase || 'supplier',
          ongkos_ditanggung:
            formData.ongkos_ditanggung_tonase === 'company' ||
            formData.ongkos_ditanggung_non_tonase === 'company'
              ? formData.ongkos_ditanggung_tonase
              : 'supplier',
          ongkos_extra: ongkosExtraSave,
        }));

      const supplierReturnItemsToSave = dedupedSupplierReturns
        .filter((item) => item.goods_name)
        .map((item) => ({
          id: item.id,
          supplier_name: formData.supplier_name,
          goods_name: item.goods_name,
          weight: 0,
          price_per_kg: 0,
          code: formData.supplier_code,
          arrival_date: formData.arrival_date,
          information: item.return_reason || '',
          jumlah_karung: parseThousandsInteger(item.jumlah_karung),
          potongan_persen: 0,
          is_return_goods: false,
          return_type: 'supplier',
          return_reason: item.return_reason || '',
          dp_awal: dpAwalSave,
          sisa_dp: sisaDpSave,
          ongkos_mode: ongkosModeSave,
          ongkos_total_berat: ongkosTotalBeratSave,
          ongkos_harga: ongkosHargaSave,
          ongkos_total: ongkosTotalSave,
          ongkos_harga_tonase: ongkosHargaTonaseSave,
          ongkos_harga_non_tonase: ongkosHargaNonTonaseSave,
          ongkos_keterangan: formData.ongkos_keterangan || '',
          ongkos_keterangan_non_tonase: formData.ongkos_keterangan_non_tonase || '',
          ongkos_ditanggung_tonase: formData.ongkos_ditanggung_tonase || 'supplier',
          ongkos_ditanggung_non_tonase: formData.ongkos_ditanggung_non_tonase || 'supplier',
          ongkos_ditanggung:
            formData.ongkos_ditanggung_tonase === 'company' ||
            formData.ongkos_ditanggung_non_tonase === 'company'
              ? formData.ongkos_ditanggung_tonase
              : 'supplier',
          ongkos_extra: ongkosExtraSave,
        }));

      const returnItemsToSave = dedupedReturnItems
        .filter(item => item.goods_name)
        .map(item => ({
          id: item.id,
          supplier_name: formData.supplier_name,
          goods_name: item.goods_name,
          weight: parseKgNumber(item.weight),
          price_per_kg: parseThousandsNumber(item.price_per_kg),
          code: formData.supplier_code,
          arrival_date: formData.arrival_date,
          information: item.return_reason || '',
          jumlah_karung: parseThousandsInteger(item.jumlah_karung),
          is_return_goods: true,
          return_type: 'factory',
          return_reason: item.return_reason || '',
          potongan_persen: parsePotonganPercent(item.potongan || '0'),
          dp_awal: dpAwalSave,
          sisa_dp: sisaDpSave,
          ongkos_mode: ongkosModeSave,
          ongkos_total_berat: ongkosTotalBeratSave,
          ongkos_harga: ongkosHargaSave,
          ongkos_total: ongkosTotalSave,
          ongkos_harga_tonase: ongkosHargaTonaseSave,
          ongkos_harga_non_tonase: ongkosHargaNonTonaseSave,
          ongkos_keterangan: formData.ongkos_keterangan || '',
          ongkos_keterangan_non_tonase: formData.ongkos_keterangan_non_tonase || '',
          ongkos_ditanggung_tonase: formData.ongkos_ditanggung_tonase || 'supplier',
          ongkos_ditanggung_non_tonase: formData.ongkos_ditanggung_non_tonase || 'supplier',
          ongkos_ditanggung:
            formData.ongkos_ditanggung_tonase === 'company' ||
            formData.ongkos_ditanggung_non_tonase === 'company'
              ? formData.ongkos_ditanggung_tonase
              : 'supplier',
          ongkos_extra: ongkosExtraSave,
        }));

      const allToSave =
        entryMode === 'return'
          ? returnItemsToSave
          : [...itemsToSave, ...supplierReturnItemsToSave, ...(entryMode === 'both' ? returnItemsToSave : [])];

      if (entryMode === 'return') {
        if (returnItemsToSave.length === 0) {
          alert('Harap tambahkan minimal satu barang retur pabrik');
          return;
        }
      } else if (itemsToSave.length === 0) {
        alert('Harap tambahkan minimal satu barang baru');
        return;
      }

      if (allToSave.length === 0) {
        alert('Harap tambahkan minimal satu barang');
        return;
      }

      const generatedCode = getGeneratedItemCode();
      if (!generatedCode) {
        alert('Kode Barang tidak valid. Pastikan supplier dan tanggal kedatangan sudah diisi.');
        return;
      }

      if (editingStockContext) {
        const keptIds = allToSave.filter((item) => item.id).map((item) => item.id as number);
        const idsToDelete = editingStockContext.originalItemIds.filter((id) => !keptIds.includes(id));

        for (const id of idsToDelete) {
          await axios.delete(`/api/purchasing/incoming-stock/${id}`);
        }

        for (const item of allToSave) {
          const payload = { ...item, code: generatedCode };
          delete (payload as { id?: number }).id;
          if (item.id) {
            await axios.put(`/api/purchasing/incoming-stock/${item.id}`, payload);
          } else {
            await axios.post('/api/purchasing/incoming-stock', payload);
          }
        }

        showNotification('Data berhasil diupdate!');
      } else {
        for (const item of allToSave) {
          const { id, ...payload } = item;
          await axios.post('/api/purchasing/incoming-stock', {
            ...payload,
            code: generatedCode
          });
        }

        showNotification('Data berhasil disimpan!');
      }

      handleCloseStockForm();
      fetchDatesWithData();
      if (selectedDate) {
        fetchSuppliersByDate(selectedDate);
      }
    } catch (error: any) {
      console.error('Error saving stock:', error);
      alert(error.response?.data?.error || 'Error menyimpan data');
    } finally {
      isSavingRef.current = false;
      setIsSaving(false);
    }
  };

  const handlePrintNewNota = async () => {
    if (!editingStockContext && !formData.items.some((item) => item.id)) {
      const proceed = window.confirm(
        'Nota belum disimpan. Nomor nota preview bisa berbeda setelah data disimpan. Lanjutkan preview?',
      );
      if (!proceed) return;
    }

    try {
      const orderResponse = await axios.get(`/api/purchasing/next-nota-order/${formData.arrival_date}`);
      const notaOrder = orderResponse.data.nextOrder || 1;
      const printData = buildNotaPrintData(notaOrder);

      await exportHtmlAsImage(
        buildNotaPembelianHtml(printData),
        `${entryMode === 'return' ? 'nota-retur-pabrik' : 'nota-pembelian'}-${formData.arrival_date}-${formData.supplier_name}`,
        { download: false },
      );
    } catch (error: any) {
      console.error('Error getting nota order:', error);
      const printData = buildNotaPrintData(1);

      await exportHtmlAsImage(
        buildNotaPembelianHtml(printData),
        `${entryMode === 'return' ? 'nota-retur-pabrik' : 'nota-pembelian'}-${formData.arrival_date}-${formData.supplier_name}`,
        { download: false },
      );
    }
  };

  // Calendar component
  const renderCalendar = () => {
    const year = currentDate.getFullYear();
    const month = currentDate.getMonth();
    const firstDay = new Date(year, month, 1).getDay();
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const days: (number | null)[] = [];

    for (let i = 0; i < firstDay; i++) {
      days.push(null);
    }

    for (let day = 1; day <= daysInMonth; day++) {
      days.push(day);
    }

    const monthNames = MONTH_NAMES;
    const dayNames = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];

    const prevMonth = () => {
      setCurrentDate(new Date(year, month - 1, 1));
    };

    const nextMonth = () => {
      setCurrentDate(new Date(year, month + 1, 1));
    };

    const jakartaToday = getJakartaToday();

    const isDateWithData = (dateStr: string) => datesWithData.has(dateStr);

    const isSelectedDate = (dateStr: string) => selectedDate === dateStr;

    return (
      <div className="calendar-container">
        <div className="calendar-header">
          <button onClick={prevMonth} className="calendar-nav-btn">‹</button>
          <h2>{monthNames[month]} {year}</h2>
          <button onClick={nextMonth} className="calendar-nav-btn">›</button>
        </div>
        <div className="calendar-grid">
          {dayNames.map(day => (
            <div key={day} className="calendar-day-header">{day.substring(0, 3)}</div>
          ))}
          {days.map((day, index) => {
            if (!day) {
              return <div key={`empty-${index}`} className="calendar-day empty"></div>;
            }
            const dateStr = buildCalendarDateStr(year, month, day);
            const hasData = isDateWithData(dateStr);
            const isSelected = isSelectedDate(dateStr);
            const isToday = dateStr === jakartaToday;

            return (
              <div
                key={dateStr}
                className={`calendar-day ${hasData ? 'has-data' : ''} ${isSelected ? 'selected' : ''} ${isToday ? 'today' : ''}`}
                onClick={() => handleDateClick(dateStr)}
              >
                {day}
              </div>
            );
          })}
        </div>
      </div>
    );
  };

  const renderIncomingItemTables = (items: IncomingStockItem[]) => {
    const regularItems = items.filter(isRegularIncomingItem);
    const supplierReturnItems = items.filter(isSupplierReturnItem);
    const factoryReturnItems = items.filter(isFactoryReturnItem);
    return (
      <>
        {regularItems.length > 0 && (
          <div className="items-table-container">
            <h3>Barang Masuk ({regularItems.length})</h3>
            <table>
              <thead>
                <tr>
                  <th>No</th>
                  <th>Nama Barang</th>
                  <th>Berat (kg)</th>
                  <th>Jumlah Karung</th>
                  <th>Harga per kg</th>
                  <th>Potongan %</th>
                  <th>Total Harga</th>
                  <th>Keterangan</th>
                  <th>Aksi</th>
                </tr>
              </thead>
              <tbody>
                {regularItems.map((item, index) => (
                  <tr key={item.id}>
                    <td>{index + 1}</td>
                    <td>{item.goods_name}</td>
                    <td>{item.weight}</td>
                    <td>{item.jumlah_karung || 0}</td>
                    <td>Rp {item.price_per_kg.toLocaleString('id-ID')}</td>
                    <td>{item.potongan_persen ? `${item.potongan_persen}%` : '-'}</td>
                    <td>Rp {item.total_price.toLocaleString('id-ID')}</td>
                    <td>{item.information || '-'}</td>
                    <td>
                      <button onClick={() => handleEditItem(item)}>Edit</button>
                      <button onClick={() => handleDeleteItem(item.id)}>Hapus</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {supplierReturnItems.length > 0 && (
          <div className="items-table-container">
            <h3>Barang Retur ke Supplier ({supplierReturnItems.length})</h3>
            <table>
              <thead>
                <tr>
                  <th>No</th>
                  <th>Nama Barang</th>
                  <th>Jumlah Karung</th>
                  <th>Keterangan</th>
                  <th>Aksi</th>
                </tr>
              </thead>
              <tbody>
                {supplierReturnItems.map((item, index) => (
                  <tr key={item.id}>
                    <td>{index + 1}</td>
                    <td>{formatSupplierReturnNotaName(item.goods_name, item.jumlah_karung || 0, item.return_reason)}</td>
                    <td>{item.jumlah_karung || 0}</td>
                    <td>{item.return_reason || '-'}</td>
                    <td>
                      <button onClick={() => handleEditItem(item)}>Edit</button>
                      <button onClick={() => handleDeleteItem(item.id)}>Hapus</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {factoryReturnItems.length > 0 && (
          <div className="items-table-container">
            <h3>Barang Retur Pabrik ({factoryReturnItems.length})</h3>
            <table>
              <thead>
                <tr>
                  <th>No</th>
                  <th>Nama Barang</th>
                  <th>Berat (kg)</th>
                  <th>Jumlah Karung</th>
                  <th>Harga per kg</th>
                  <th>Potongan %</th>
                  <th>Total Harga</th>
                  <th>Alasan Retur</th>
                  <th>Aksi</th>
                </tr>
              </thead>
              <tbody>
                {factoryReturnItems.map((item, index) => (
                  <tr key={item.id}>
                    <td>{index + 1}</td>
                    <td>{item.goods_name}</td>
                    <td>{item.weight}</td>
                    <td>{item.jumlah_karung || 0}</td>
                    <td>Rp {item.price_per_kg.toLocaleString('id-ID')}</td>
                    <td>{item.potongan_persen ? `${item.potongan_persen}%` : '-'}</td>
                    <td>Rp {item.total_price.toLocaleString('id-ID')}</td>
                    <td>{item.return_reason || '-'}</td>
                    <td>
                      <button onClick={() => handleEditItem(item)}>Edit</button>
                      <button onClick={() => handleDeleteItem(item.id)}>Hapus</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </>
    );
  };

  // Render suppliers list
  const renderSuppliersList = () => {
    if (loading) {
      return <div className="loading">Memuat...</div>;
    }

    return (
      <div className="suppliers-container">
        <button className="btn-back" onClick={handleBackToCalendar}>← Kembali ke Kalender</button>
        <h2>Supplier untuk tanggal {selectedDate}</h2>
        {suppliers.length === 0 ? (
          <p>Tidak ada supplier untuk tanggal ini</p>
        ) : (
          <div className="suppliers-list">
            {suppliers.map((supplier, index) => (
              <div key={`${supplier.supplier_name}::${groupSupplierCode(supplier) || index}`} className="supplier-item">
                  <div
                    className={`supplier-name${supplier.is_factory_return ? ' supplier-name-return' : ''}`}
                    onClick={() => handleSupplierClick(supplier)}
                    style={{ cursor: 'pointer' }}
                    title="Klik untuk lihat detail barang"
                  >
                    {(() => {
                      const code = groupSupplierCode(supplier);
                      const master = findSupplierMaster(supplier.supplier_name, code);
                      const address =
                        String(master?.address || '').trim() ||
                        getSupplierAddress(supplier.supplier_name, code);
                      const displayName = formatSupplierLabel({
                        supplier_name: supplier.supplier_name,
                        supplier_code: code || master?.supplier_code,
                        address,
                      });
                      return (
                        <>
                          {displayName}
                          {supplier.is_factory_return && (
                            <span className="return-label"> (RETUR)</span>
                          )}
                          {supplier.is_barter && (
                            <span className="barter-badge" style={{ marginLeft: 8 }}>
                              Barter
                            </span>
                          )}
                        </>
                      );
                    })()}
                  </div>
                  <div style={{ display: 'flex', gap: '8px' }}>
                    <button
                      className="btn-edit-supplier"
                      onClick={(e) => handleEditSupplier(supplier, e)}
                      title="Edit Data"
                    >
                      ✏️
                    </button>
                    <button
                      className="btn-print"
                      onClick={(e) => {
                        e.stopPropagation();
                        handlePrintNota(supplier);
                      }}
                      title={supplier.is_factory_return ? 'Lihat Nota Retur (PNG)' : 'Lihat Nota (PNG)'}
                    >
                      🖨️
                    </button>
                    <button
                      className="btn-delete-supplier"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleDeleteSupplier(supplier);
                      }}
                      title="Hapus Data"
                    >
                      🗑️
                    </button>
                  </div>
              </div>
            ))}
          </div>
        )}
      </div>
    );
  };

  // Render supplier items
  const renderSupplierItems = () => {
    if (loading) {
      return <div className="loading">Memuat...</div>;
    }

    return (
      <div className="supplier-items-container">
        <button className="btn-back" onClick={handleBackToSuppliers}>← Kembali ke Daftar Supplier</button>
        <h2>
          Barang dari{' '}
          {formatSupplierLabel({
            supplier_name: selectedSupplier || '',
            supplier_code: selectedSupplierCode,
            address: getSupplierAddress(selectedSupplier || '', selectedSupplierCode),
          })}{' '}
          - {selectedDate}
        </h2>
        {editingItem && (
          <div className="edit-stock-form">
            <h3>Update Data Barang</h3>
            <div className="form-row">
              <div className="form-group">
                <label>Nama Barang</label>
                <SearchableSelect
                  value={editFormData.goods_name}
                  onChange={(value) => setEditFormData({ ...editFormData, goods_name: value })}
                  placeholder="Pilih Barang"
                  searchPlaceholder="Cari jenis barang…"
                  options={[
                    ...(editFormData.goods_name &&
                    !productTypes.some((option) => option.name === editFormData.goods_name)
                      ? [{ value: editFormData.goods_name, label: editFormData.goods_name }]
                      : []),
                    ...productTypes.map((option) => ({
                      value: option.name,
                      label: option.name,
                    })),
                  ]}
                />
              </div>
              <div className="form-group">
                <label>Berat (kg)</label>
                <input
                  type="text"
                  inputMode="decimal"
                  value={editFormData.weight}
                  onChange={(e) => setEditFormData({ ...editFormData, weight: formatKgInput(e.target.value) })}
                />
              </div>
              <div className="form-group">
                <label>Jumlah Karung</label>
                <input
                  type="text"
                  inputMode="numeric"
                  value={editFormData.jumlah_karung}
                  onChange={(e) => setEditFormData({ ...editFormData, jumlah_karung: formatThousandsInput(e.target.value) })}
                />
              </div>
            </div>

            <div className="form-row">
              <div className="form-group">
                <label>Harga per kg</label>
                <input
                  type="text"
                  inputMode="numeric"
                  value={editFormData.price_per_kg}
                  onChange={(e) => setEditFormData({ ...editFormData, price_per_kg: formatPricePerKgInput(e.target.value) })}
                />
              </div>
              {editingItem.return_type !== 'supplier' && (
                <div className="form-group">
                  <label>Potongan %</label>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={editFormData.potongan}
                    onChange={(e) => setEditFormData({ ...editFormData, potongan: e.target.value.replace(/[^\d.,]/g, '').replace(',', '.') })}
                    placeholder="0"
                  />
                </div>
              )}
              <div className="form-group">
                <label>Total Harga</label>
                <input
                  type="text"
                  value={`Rp ${(editingItem.return_type === 'supplier'
                    ? 0
                    : calculateEditItemTotal()
                  ).toLocaleString('id-ID')}`}
                  readOnly
                />
              </div>
              <div className="form-group">
                {editingItem.is_return_goods ? (
                  <>
                    <label>Alasan Return</label>
                    <input
                      type="text"
                      value={editFormData.return_reason}
                      onChange={(e) => setEditFormData({ ...editFormData, return_reason: e.target.value })}
                      placeholder="Alasan return"
                    />
                  </>
                ) : (
                  <>
                    <label>Keterangan</label>
                    <input
                      type="text"
                      value={editFormData.information}
                      onChange={(e) => setEditFormData({ ...editFormData, information: e.target.value })}
                    />
                  </>
                )}
              </div>
            </div>

            <div className="form-actions">
              <button className="btn-save-form" onClick={handleSaveEdit}>💾 Simpan</button>
              <button className="btn-back" onClick={handleCancelEdit}>Batal</button>
            </div>
          </div>
        )}
        {renderIncomingItemTables(supplierItems)}
      </div>
    );
  };

  const handleEditItem = (item: IncomingStockItem) => {
    setEditingItem(item);
    setEditFormData({
      goods_name: item.goods_name,
      weight: formatKgInput(String(parseKgNumber(item.weight))),
      jumlah_karung: formatThousandsInput(String(parseThousandsInteger(item.jumlah_karung))),
      price_per_kg: formatPricePerKgInput(String(Math.round(parseThousandsNumber(item.price_per_kg)))),
      potongan: item.potongan_persen ? String(item.potongan_persen) : '',
      information: item.information || '',
      return_reason: item.return_reason || ''
    });
  };

  const handleSaveEdit = async () => {
    if (!editingItem) return;
    
    try {
      const dataToSend = {
        supplier_name: editingItem.supplier_name,
        goods_name: editFormData.goods_name,
        weight: parseKgNumber(editFormData.weight),
        price_per_kg: parseThousandsNumber(editFormData.price_per_kg),
        code: editingItem.code,
        arrival_date: editingItem.arrival_date,
        information: editFormData.information || '',
        is_return_goods: editingItem.is_return_goods || false,
        return_reason: editingItem.is_return_goods ? (editFormData.return_reason || '') : (editingItem.return_reason || ''),
        jumlah_karung: parseThousandsInteger(editFormData.jumlah_karung),
        potongan_persen: editingItem.return_type === 'supplier' ? 0 : parsePotonganPercent(editFormData.potongan || '0'),
        dp_awal: editingItem.dp_awal ?? 0,
        sisa_dp: editingItem.sisa_dp ?? 0,
        ongkos_mode: editingItem.ongkos_mode || 'none',
        ongkos_total_berat: editingItem.ongkos_total_berat ?? 0,
        ongkos_harga: editingItem.ongkos_harga ?? 0,
        ongkos_total: editingItem.ongkos_total ?? 0,
        ongkos_harga_tonase: editingItem.ongkos_harga_tonase ?? 0,
        ongkos_harga_non_tonase: editingItem.ongkos_harga_non_tonase ?? 0,
        ongkos_keterangan: editingItem.ongkos_keterangan || '',
        ongkos_keterangan_non_tonase: editingItem.ongkos_keterangan_non_tonase || '',
        ongkos_extra: editingItem.ongkos_extra || [],
      };

      await axios.put(`/api/purchasing/incoming-stock/${editingItem.id}`, dataToSend);
      setEditingItem(null);
      if (selectedDate && selectedSupplier) {
        fetchSupplierItems(selectedDate, selectedSupplier, selectedSupplierCode);
      }
      showNotification('Data berhasil diupdate!');
    } catch (error: any) {
      alert(error.response?.data?.error || 'Error mengupdate data');
    }
  };

  const handleCancelEdit = () => {
    setEditingItem(null);
    setEditFormData({
      goods_name: '',
      weight: '',
      jumlah_karung: '',
      price_per_kg: '',
      potongan: '',
      information: '',
      return_reason: ''
    });
  };

  const handleDeleteItem = async (id: number) => {
    if (!window.confirm('Apakah Anda yakin ingin menghapus data ini?')) return;
    try {
      await axios.delete(`/api/purchasing/incoming-stock/${id}`);
      // Refresh dates with data to update blue indicators
      await fetchDatesWithData();
      if (selectedDate && selectedSupplier) {
        await fetchSupplierItems(selectedDate, selectedSupplier, selectedSupplierCode);
        await fetchSuppliersByDate(selectedDate);
      }
      
      // Show success notification
      setSuccessMessage('Data berhasil dihapus');
      setShowSuccessNotification(true);
      setTimeout(() => {
        setShowSuccessNotification(false);
      }, 3000);
    } catch (error: any) {
      alert(error.response?.data?.error || 'Error menghapus data');
    }
  };

  // Render new form
  const renderNewForm = () => {
    const isEditing = Boolean(editingStockContext);
    const showBebanOngkos = user?.role === 'purchasing';
    const totalBeratOngkos = calculateTotalWeight();
    const ongkosModes = new Set(
      String(formData.ongkos_mode || '')
        .split(',')
        .map((m) => m.trim())
        .filter(Boolean)
    );
    const ongkosHargaTonaseNum = parseMoneyDisplayToNumber(formData.ongkos_harga_tonase || '');
    const ongkosHargaNonTonaseNum = parseMoneyDisplayToNumber(formData.ongkos_harga_non_tonase || '');
    const nonTonaseOngkosRowTotal = ongkosModes.has('non_tonase') ? ongkosHargaNonTonaseNum : 0;
    const ongkosTotalNum = calculateOngkosTotal();

    return (
      <div className="new-stock-form-container">
        <button className="btn-back" onClick={handleCloseStockForm}>← Kembali</button>
        <h2>
          {isEditing
            ? 'Update Barang Masuk'
              : entryMode === 'return'
              ? 'Catat Barang Retur Pabrik'
              : 'Catat Barang Baru dari Supplier'}
        </h2>
        <form onSubmit={(e) => { e.preventDefault(); handleSaveNewStock(); }}>
          <div className="form-section">
            <div className="form-row">
              <div className="form-group">
                <label>{entryMode === 'return' ? 'Lokasi Retur Pabrik *' : 'Nama Supplier *'}</label>
                <SearchableSelect
                  value={entryMode === 'return' ? formData.supplier_name : getSelectedSupplierOptionValue()}
                  onChange={(value) => handleSupplierSelection(value)}
                  required
                  disabled={isEditing}
                  placeholder={entryMode === 'return' ? 'Pilih Lokasi Retur Pabrik' : 'Pilih Supplier'}
                  searchPlaceholder={entryMode === 'return' ? 'Cari lokasi…' : 'Cari supplier…'}
                  options={
                    entryMode === 'return'
                      ? [
                          ...(formData.supplier_name &&
                          !factoryReturnTypes.some((item) => item.name === formData.supplier_name)
                            ? [{ value: formData.supplier_name, label: formData.supplier_name }]
                            : []),
                          ...factoryReturnTypes.map((item) => ({
                            value: item.name,
                            label: item.name,
                          })),
                        ]
                      : supplierMasterList.map((supplier) => ({
                          value: String(supplier.id),
                          label: formatSupplierLabel(supplier),
                        }))
                  }
                />
              </div>
              <div className="form-group">
                <label>Tanggal Kedatangan *</label>
                <input
                  type="date"
                  value={formData.arrival_date}
                  onChange={(e) => setFormData({ ...formData, arrival_date: e.target.value })}
                  required
                  readOnly={isEditing}
                />
              </div>
              <div className="form-group">
                <label>{entryMode === 'return' ? 'Kode Lokasi *' : 'Kode Supplier *'}</label>
                <input
                  type="text"
                  value={formData.supplier_code}
                  readOnly
                  placeholder={
                    entryMode === 'return'
                      ? 'Terisi otomatis dari Daftar Retur Pabrik'
                      : 'Terisi otomatis dari Daftar Supplier'
                  }
                />
              </div>
            </div>
            <div className="form-row">
              <div className="form-group">
                <label>Kode Barang (Otomatis)</label>
                <input
                  type="text"
                  value={getGeneratedItemCode()}
                  readOnly
                  placeholder="Kode Supplier + Tanggal Masuk Barang"
                  required
                />
              </div>
            </div>
            {entryMode !== 'return' && (
            <>
            <div className="dp-summary-box">
              <div className="dp-grid">
                <div className="form-group">
                  <label>Total DP</label>
                  <input
                    type="text"
                    inputMode="numeric"
                    autoComplete="off"
                    value={formData.dp_awal}
                    onChange={(e) => handleDpAwalChange(e.target.value)}
                    placeholder="0"
                    className="dp-money-input"
                    title="Isi manual, atau biarkan terisi otomatis dari menu DP Supplier"
                  />
                </div>
                <div className="form-group">
                  <label>Sisa DP</label>
                  <input
                    type="text"
                    inputMode="numeric"
                    autoComplete="off"
                    value={formData.sisa_dp}
                    onChange={(e) => handleSisaDpChange(e.target.value)}
                    placeholder="0"
                    className="dp-money-input"
                  />
                </div>
              </div>
              <div className="payment-summary">
                <div><strong>Harga Total Barang:</strong> Rp {calculateTotalAmount().toLocaleString('id-ID')}</div>
                <div><strong>Rumus:</strong> Harga total barang - (Total DP - Sisa DP) - Ongkos supplier + Ongkos perusahaan (boleh negatif)</div>
                <div><strong>Harga Akhir Dibayar Supplier:</strong> Rp {calculateFinalPayment().toLocaleString('id-ID')}</div>
              </div>
            </div>
            {showBebanOngkos && (
              <div className="ongkos-box">
                <div className="ongkos-box-header">
                  <h4>Beban Ongkos</h4>
                </div>
                <div className="ongkos-table-wrap">
                  <table className="ongkos-table">
                    <thead>
                      <tr>
                        <th>Jenis Beban Ongkos</th>
                        <th>Total Berat</th>
                        <th>Harga</th>
                        <th>Total Ongkos</th>
                        <th>Keterangan</th>
                        <th>Ditanggung oleh</th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr>
                        <td>
                          <label className="ongkos-check-row">
                            <input
                              type="checkbox"
                              checked={ongkosModes.has('tonase')}
                              onChange={() => handleOngkosModeChange('tonase')}
                            />
                            <span>Tonase</span>
                          </label>
                        </td>
                        <td>
                          <input
                            type="text"
                            readOnly
                            value={ongkosModes.has('tonase') ? totalBeratOngkos.toLocaleString('id-ID') : ''}
                            placeholder="Total Tonase"
                          />
                        </td>
                        <td>
                          <input
                            type="text"
                            inputMode="numeric"
                            value={formData.ongkos_harga_tonase}
                            onChange={(e) => setFormData({ ...formData, ongkos_harga_tonase: formatIntegerRupiahInput(e.target.value) })}
                            placeholder="Harga per Kg"
                          />
                        </td>
                        <td>
                          <input
                            type="text"
                            readOnly
                            value={
                              ongkosModes.has('tonase')
                                ? `= ${totalBeratOngkos.toLocaleString('id-ID')} x ${ongkosHargaTonaseNum.toLocaleString('id-ID')}`
                                : ''
                            }
                            placeholder="= Total Berat x Harga"
                          />
                        </td>
                        <td>
                          <input
                            type="text"
                            value={formData.ongkos_keterangan}
                            onChange={(e) => setFormData({ ...formData, ongkos_keterangan: e.target.value })}
                            placeholder="Contoh: Ongkos Pengambilan"
                          />
                        </td>
                        <td>
                          <select
                            className="ongkos-ditanggung-select"
                            value={formData.ongkos_ditanggung_tonase}
                            onChange={(e) =>
                              setFormData({
                                ...formData,
                                ongkos_ditanggung_tonase:
                                  e.target.value === 'company' ? 'company' : 'supplier',
                              })
                            }
                          >
                            <option value="supplier">Supplier (potong nota)</option>
                            <option value="company">Perusahaan (tambah transfer)</option>
                          </select>
                        </td>
                      </tr>
                      <tr>
                        <td>
                          <label className="ongkos-check-row">
                            <input
                              type="checkbox"
                              checked={ongkosModes.has('non_tonase')}
                              onChange={() => handleOngkosModeChange('non_tonase')}
                            />
                            <span>Non Tonase</span>
                          </label>
                        </td>
                        <td>
                          <input type="text" readOnly value="" placeholder="<empty>" />
                        </td>
                        <td>
                          <input
                            type="text"
                            inputMode="numeric"
                            value={formData.ongkos_harga_non_tonase}
                            onChange={(e) => setFormData({ ...formData, ongkos_harga_non_tonase: formatIntegerRupiahInput(e.target.value) })}
                            placeholder="Input Manual"
                          />
                        </td>
                        <td>
                          <input
                            type="text"
                            readOnly
                            value={
                              ongkosModes.has('non_tonase')
                                ? `= ${nonTonaseOngkosRowTotal.toLocaleString('id-ID')}`
                                : ''
                            }
                            placeholder="= Input Manual"
                          />
                        </td>
                        <td>
                          <input
                            type="text"
                            value={formData.ongkos_keterangan_non_tonase}
                            onChange={(e) => setFormData({ ...formData, ongkos_keterangan_non_tonase: e.target.value })}
                            placeholder="Contoh: Ongkos Bongkar"
                          />
                        </td>
                        <td>
                          <select
                            className="ongkos-ditanggung-select"
                            value={formData.ongkos_ditanggung_non_tonase}
                            onChange={(e) =>
                              setFormData({
                                ...formData,
                                ongkos_ditanggung_non_tonase:
                                  e.target.value === 'company' ? 'company' : 'supplier',
                              })
                            }
                          >
                            <option value="supplier">Supplier (potong nota)</option>
                            <option value="company">Perusahaan (tambah transfer)</option>
                          </select>
                        </td>
                      </tr>
                      {(formData.ongkos_extra || []).map((row) => {
                        const extraHargaNum = parseMoneyDisplayToNumber(row.harga || '');
                        return (
                          <tr key={row.key}>
                            <td>
                              <div className="ongkos-extra-kind">
                                <select
                                  className="ongkos-ditanggung-select"
                                  value={row.kind}
                                  onChange={(e) => {
                                    const kind =
                                      e.target.value === 'tonase' || e.target.value === 'non_tonase'
                                        ? e.target.value
                                        : '';
                                    handleUpdateOngkosExtraRow(row.key, { kind, harga: '' });
                                  }}
                                >
                                  <option value="">Pilih jenis</option>
                                  <option value="tonase">Tonase</option>
                                  <option value="non_tonase">Non Tonase</option>
                                </select>
                                <button
                                  type="button"
                                  className="btn-delete-row"
                                  title="Hapus baris ini"
                                  onClick={() => handleDeleteOngkosExtraRow(row.key)}
                                >
                                  Hapus
                                </button>
                              </div>
                            </td>
                            <td>
                              {row.kind === 'tonase' ? (
                                <input
                                  type="text"
                                  readOnly
                                  value={totalBeratOngkos.toLocaleString('id-ID')}
                                  placeholder="Total Tonase"
                                />
                              ) : row.kind === 'non_tonase' ? (
                                <input type="text" readOnly value="" placeholder="<empty>" />
                              ) : null}
                            </td>
                            <td>
                              {row.kind === 'tonase' ? (
                                <input
                                  type="text"
                                  inputMode="numeric"
                                  value={row.harga}
                                  onChange={(e) =>
                                    handleUpdateOngkosExtraRow(row.key, {
                                      harga: formatIntegerRupiahInput(e.target.value),
                                    })
                                  }
                                  placeholder="Harga per Kg"
                                />
                              ) : row.kind === 'non_tonase' ? (
                                <input
                                  type="text"
                                  inputMode="numeric"
                                  value={row.harga}
                                  onChange={(e) =>
                                    handleUpdateOngkosExtraRow(row.key, {
                                      harga: formatIntegerRupiahInput(e.target.value),
                                    })
                                  }
                                  placeholder="Input Manual"
                                />
                              ) : null}
                            </td>
                            <td>
                              {row.kind === 'tonase' ? (
                                <input
                                  type="text"
                                  readOnly
                                  value={`= ${totalBeratOngkos.toLocaleString('id-ID')} x ${extraHargaNum.toLocaleString('id-ID')}`}
                                  placeholder="= Total Berat x Harga"
                                />
                              ) : row.kind === 'non_tonase' ? (
                                <input
                                  type="text"
                                  readOnly
                                  value={`= ${extraHargaNum.toLocaleString('id-ID')}`}
                                  placeholder="= Input Manual"
                                />
                              ) : null}
                            </td>
                            <td>
                              {row.kind ? (
                                <input
                                  type="text"
                                  value={row.keterangan}
                                  onChange={(e) =>
                                    handleUpdateOngkosExtraRow(row.key, {
                                      keterangan: e.target.value,
                                    })
                                  }
                                  placeholder={
                                    row.kind === 'tonase'
                                      ? 'Contoh: Ongkos Pengambilan'
                                      : 'Contoh: Ongkos Bongkar'
                                  }
                                />
                              ) : null}
                            </td>
                            <td>
                              {row.kind ? (
                                <select
                                  className="ongkos-ditanggung-select"
                                  value={row.ditanggung}
                                  onChange={(e) =>
                                    handleUpdateOngkosExtraRow(row.key, {
                                      ditanggung:
                                        e.target.value === 'company' ? 'company' : 'supplier',
                                    })
                                  }
                                >
                                  <option value="supplier">Supplier (potong nota)</option>
                                  <option value="company">Perusahaan (tambah transfer)</option>
                                </select>
                              ) : null}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                <button
                  type="button"
                  className="ongkos-add-row-btn"
                  onClick={handleAddOngkosExtraRow}
                >
                  + Tambah baris
                </button>
                <div className="payment-summary" style={{ marginTop: '10px' }}>
                  <div><strong>Total Beban Ongkos:</strong> Rp {ongkosTotalNum.toLocaleString('id-ID')}</div>
                  <div style={{ marginTop: 4, color: '#64748b', fontSize: '0.9rem' }}>
                    Supplier dipotong dari nota; perusahaan ditambahkan ke jumlah transfer.
                  </div>
                </div>
              </div>
            )}
            </>
            )}
          </div>

          {(entryMode === 'new' || entryMode === 'both') && (
          <div className="form-section">
            <h3>Tabel Barang Baru</h3>
            <div className="table-container">
                <table>
                  <thead>
                    <tr>
                      <th>No</th>
                      <th>Nama Barang</th>
                      <th>Berat (kg)</th>
                      <th>Jumlah Karung</th>
                      <th>Harga per kg</th>
                      <th>Potongan %</th>
                      <th>Harga Total</th>
                      <th>Keterangan Barang</th>
                      <th>Aksi</th>
                    </tr>
                  </thead>
                  <tbody>
                    {formData.items.length === 0 ? (
                      <tr>
                        <td colSpan={9} style={{ textAlign: 'center', padding: '20px', color: '#999' }}>
                          Tidak ada barang baru. Klik "+ Add Row" untuk menambahkan barang.
                        </td>
                      </tr>
                    ) : (
                      formData.items.map((item, index) => (
                        <tr key={item.rowKey}>
                          <td>{index + 1}</td>
                          <td>
                            <SearchableSelect
                              className="compact"
                              value={item.goods_name}
                              onChange={(value) => handleItemChange(index, 'goods_name', value)}
                              required
                              placeholder="Pilih Barang"
                              searchPlaceholder="Cari jenis barang…"
                              options={[
                                ...(item.goods_name &&
                                !productTypes.some((productType) => productType.name === item.goods_name)
                                  ? [{ value: item.goods_name, label: item.goods_name }]
                                  : []),
                                ...productTypes.map((productType) => ({
                                  value: productType.name,
                                  label: productType.name,
                                })),
                              ]}
                            />
                          </td>
                          <td>
                            <input
                              type="text"
                              inputMode="decimal"
                              value={item.weight}
                              onChange={(e) => handleItemNumericChange(index, 'weight', e.target.value)}
                              required
                            />
                          </td>
                          <td>
                            <input
                              type="text"
                              inputMode="numeric"
                              value={item.jumlah_karung}
                              onChange={(e) => handleItemNumericChange(index, 'jumlah_karung', e.target.value)}
                            />
                          </td>
                          <td>
                            <input
                              type="text"
                              inputMode="numeric"
                              value={item.price_per_kg}
                              onChange={(e) => handleItemNumericChange(index, 'price_per_kg', e.target.value)}
                              required
                            />
                          </td>
                          <td>
                            <input
                              type="text"
                              inputMode="decimal"
                              value={item.potongan}
                              onChange={(e) => handleItemChange(index, 'potongan', e.target.value.replace(/[^\d.,]/g, '').replace(',', '.'))}
                              placeholder="0"
                            />
                          </td>
                          <td>Rp {calculateItemTotal(index).toLocaleString('id-ID')}</td>
                          <td>
                            <input
                              type="text"
                              value={item.information}
                              onChange={(e) => handleItemChange(index, 'information', e.target.value)}
                            />
                          </td>
                          <td>
                            {formData.items.length > 1 ? (
                              <button 
                                type="button" 
                                onClick={() => handleRemoveRow(index)}
                                className="btn-delete-row"
                                title="Hapus baris ini"
                              >
                                🗑️
                              </button>
                            ) : (
                              <button 
                                type="button" 
                                onClick={() => handleRemoveRow(index)}
                                className="btn-delete-row"
                                title="Hapus baris ini"
                              >
                                🗑️
                              </button>
                            )}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
                <button type="button" className="btn-add-row" onClick={handleAddRow}>
                  + Add Row
                </button>
              </div>
          </div>
          )}

          {(entryMode === 'new' || entryMode === 'both') && (
          <div className="form-section">
            <h3>Tabel Barang Retur dari Supplier (Optional)</h3>
            <p className="form-hint">Barang dikembalikan ke supplier — akan muncul di nota pembelian dengan format RETUR.</p>
            <div className="table-container return-goods-table">
              <table>
                <thead>
                  <tr>
                    <th>No</th>
                    <th>Nama Barang</th>
                    <th>Jumlah Karung</th>
                    <th>Keterangan (contoh: (CAMPUR))</th>
                    <th>Preview Nota</th>
                    <th>Aksi</th>
                  </tr>
                </thead>
                <tbody>
                  {formData.supplier_return_items.length === 0 ? (
                    <tr>
                      <td colSpan={6} style={{ textAlign: 'center', padding: '20px', color: '#999' }}>
                        Tidak ada retur supplier. Klik "+ Add Row" jika ada barang dikembalikan ke supplier.
                      </td>
                    </tr>
                  ) : (
                    formData.supplier_return_items.map((item, index) => (
                      <tr key={item.rowKey}>
                        <td>{index + 1}</td>
                        <td>
                          <SearchableSelect
                            className="compact"
                            value={item.goods_name}
                            onChange={(value) => handleSupplierReturnItemChange(index, 'goods_name', value)}
                            placeholder="Pilih Barang"
                            searchPlaceholder="Cari jenis barang…"
                            options={[
                              ...(item.goods_name &&
                              !productTypes.some((productType) => productType.name === item.goods_name)
                                ? [{ value: item.goods_name, label: item.goods_name }]
                                : []),
                              ...productTypes.map((productType) => ({
                                value: productType.name,
                                label: productType.name,
                              })),
                            ]}
                          />
                        </td>
                        <td>
                          <input
                            type="text"
                            inputMode="numeric"
                            value={item.jumlah_karung}
                            onChange={(e) => handleSupplierReturnKarungChange(index, e.target.value)}
                          />
                        </td>
                        <td>
                          <input
                            type="text"
                            value={item.return_reason}
                            onChange={(e) => handleSupplierReturnItemChange(index, 'return_reason', e.target.value)}
                            placeholder="(CAMPUR)"
                          />
                        </td>
                        <td className="nota-preview-cell">
                          {item.goods_name
                            ? formatSupplierReturnNotaName(
                                item.goods_name,
                                parseThousandsInteger(item.jumlah_karung),
                                item.return_reason,
                              )
                            : '-'}
                        </td>
                        <td>
                          <button
                            type="button"
                            onClick={() => handleRemoveSupplierReturnRow(index)}
                            className="btn-delete-row"
                            title="Hapus baris ini"
                          >
                            🗑️
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
              <button type="button" className="btn-add-row" onClick={handleAddSupplierReturnRow}>
                + Add Row
              </button>
            </div>
          </div>
          )}

          {(entryMode === 'return' || entryMode === 'both') && (
          <div className="form-section">
            <h3>{entryMode === 'return' ? 'Tabel Barang Retur Pabrik' : 'Tabel Barang Retur Pabrik (Optional)'}</h3>
            <p className="form-hint">Masuk ke stok barang retur — tidak tercantum di nota pembelian supplier.</p>
            <div className="table-container return-goods-table">
                <table>
                  <thead>
                    <tr>
                      <th>No</th>
                      <th>Nama Barang</th>
                      <th>Berat (kg)</th>
                      <th>Jumlah Karung</th>
                      <th>Harga per kg</th>
                      <th>Potongan %</th>
                      <th>Harga Total</th>
                      <th>Alasan Retur</th>
                      <th>Aksi</th>
                    </tr>
                  </thead>
                  <tbody>
                    {formData.return_items.length === 0 ? (
                      <tr>
                        <td colSpan={9} style={{ textAlign: 'center', padding: '20px', color: '#999' }}>
                          Tidak ada barang retur. Klik "+ Add Row" untuk menambahkan barang retur.
                        </td>
                      </tr>
                    ) : (
                      formData.return_items.map((item, index) => (
                        <tr key={item.rowKey}>
                          <td>{index + 1}</td>
                          <td>
                            <SearchableSelect
                              className="compact"
                              value={item.goods_name}
                              onChange={(value) => handleReturnItemChange(index, 'goods_name', value)}
                              placeholder="Pilih Barang"
                              searchPlaceholder="Cari jenis barang…"
                              options={[
                                ...(item.goods_name &&
                                !productTypes.some((productType) => productType.name === item.goods_name)
                                  ? [{ value: item.goods_name, label: item.goods_name }]
                                  : []),
                                ...productTypes.map((productType) => ({
                                  value: productType.name,
                                  label: productType.name,
                                })),
                              ]}
                            />
                          </td>
                          <td>
                            <input
                              type="text"
                              inputMode="decimal"
                              value={item.weight}
                              onChange={(e) => handleReturnItemNumericChange(index, 'weight', e.target.value)}
                            />
                          </td>
                          <td>
                            <input
                              type="text"
                              inputMode="numeric"
                              value={item.jumlah_karung}
                              onChange={(e) => handleReturnItemNumericChange(index, 'jumlah_karung', e.target.value)}
                            />
                          </td>
                          <td>
                            <input
                              type="text"
                              inputMode="numeric"
                              value={item.price_per_kg}
                              onChange={(e) => handleReturnItemNumericChange(index, 'price_per_kg', e.target.value)}
                            />
                          </td>
                          <td>
                            <input
                              type="text"
                              inputMode="decimal"
                              value={item.potongan}
                              onChange={(e) =>
                                handleReturnItemChange(
                                  index,
                                  'potongan',
                                  e.target.value.replace(/[^\d.,]/g, '').replace(',', '.')
                                )
                              }
                              placeholder="0"
                            />
                          </td>
                          <td>Rp {calculateReturnItemTotal(index).toLocaleString('id-ID')}</td>
                          <td>
                            <input
                              type="text"
                              value={item.return_reason}
                              onChange={(e) => handleReturnItemChange(index, 'return_reason', e.target.value)}
                            />
                          </td>
                          <td>
                            {formData.return_items.length > 1 ? (
                              <button 
                                type="button" 
                                onClick={() => handleRemoveReturnRow(index)}
                                className="btn-delete-row"
                                title="Hapus baris ini"
                              >
                                🗑️
                              </button>
                            ) : (
                              <button 
                                type="button" 
                                onClick={() => handleRemoveReturnRow(index)}
                                className="btn-delete-row"
                                title="Hapus baris ini"
                              >
                                🗑️
                              </button>
                            )}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
                <button type="button" className="btn-add-row" onClick={handleAddReturnRow}>
                  + Add Row
                </button>
              </div>
          </div>
          )}

          <div className="form-actions">
            <button type="button" className="btn-print-form" onClick={handlePrintNewNota}>
              🖼️ Lihat PNG
            </button>
            <button type="submit" className="btn-save-form" disabled={isSaving}>
              💾 {isSaving ? 'Menyimpan...' : isEditing ? 'Update' : 'Simpan'}
            </button>
          </div>
        </form>
      </div>
    );
  };

  // Main render
  const renderContent = () => {
    if (showNewForm) {
      return renderNewForm();
    }

    if (selectedSupplier && selectedDate) {
      return renderSupplierItems();
    }

    if (selectedDate) {
      return renderSuppliersList();
    }

    return renderCalendar();
  };

  return (
    <>
      {!showNewForm && !selectedDate && (
        <div className="calendar-action-bar">
          <div className="calendar-action-group">
            <button type="button" className="btn-action-bar" onClick={openHargaBarangModal}>
              Harga Barang
            </button>
            <button type="button" className="btn-action-bar" onClick={openRekapSpreadsheet}>
              Rekap Pembelian
            </button>
            <button type="button" className="btn-action-bar" onClick={openRekapStok}>
              Rekap Stok
            </button>
          </div>
          <button type="button" className="btn-action-bar btn-action-bar-primary" onClick={handleOpenNewStockForm}>
            + Catat Barang Masuk
          </button>
        </div>
      )}
      {renderContent()}

      {showHargaBarangModal && (
        <div className="harga-barang-overlay" {...overlayDismissProps(closeHargaBarangModal)}>
          <div className="harga-barang-modal" onClick={(e) => e.stopPropagation()}>
            <div className="harga-barang-header">
              <div>
                <h3>Harga Barang</h3>
                <p>Update harga terbaru per jenis barang. Harga ini otomatis mengisi Harga per kg saat Catat Barang Baru dari Supplier.</p>
              </div>
              <button type="button" className="harga-barang-close" onClick={closeHargaBarangModal} disabled={hargaBarangSaving}>
                ×
              </button>
            </div>
            <div className="harga-barang-body">
              {productTypes.length === 0 ? (
                <p className="harga-barang-empty">Belum ada jenis barang. Tambahkan dulu di menu Jenis Barang.</p>
              ) : (
                <table>
                  <thead>
                    <tr>
                      <th>No</th>
                      <th>Jenis Barang</th>
                      <th>Harga Terbaru (per kg)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {productTypes.map((item, index) => (
                      <tr key={item.id}>
                        <td>{index + 1}</td>
                        <td className="harga-barang-name">{item.name}</td>
                        <td>
                          <input
                            type="text"
                            inputMode="numeric"
                            className="harga-barang-input"
                            value={getHargaBarangDisplay(item)}
                            onChange={(e) => updateHargaBarangDraft(item.id, e.target.value)}
                            placeholder="Contoh: 6300"
                            disabled={hargaBarangSaving}
                          />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
            <div className="harga-barang-actions">
              <button type="button" className="btn-harga-cancel" onClick={closeHargaBarangModal} disabled={hargaBarangSaving}>
                Batal
              </button>
              <button
                type="button"
                className="btn-harga-save"
                onClick={saveHargaBarang}
                disabled={hargaBarangSaving || productTypes.length === 0}
              >
                {hargaBarangSaving ? 'Menyimpan...' : 'Simpan Harga'}
              </button>
            </div>
          </div>
        </div>
      )}

      {showEntryTypeMenu && (
        <div className="entry-type-overlay" {...overlayDismissProps(() => setShowEntryTypeMenu(false))}>
          <div className="entry-type-modal" onClick={(e) => e.stopPropagation()}>
            <h3>Pilih Jenis Pencatatan</h3>
            <p>Silakan pilih jenis barang yang akan dicatat.</p>
            <div className="entry-type-actions">
              <button
                type="button"
                className="btn-entry-type btn-entry-new"
                onClick={() => handleSelectEntryType('new')}
              >
                Barang Baru dari Supplier
              </button>
              <button
                type="button"
                className="btn-entry-type btn-entry-return"
                onClick={() => handleSelectEntryType('return')}
              >
                Barang Retur Pabrik
              </button>
            </div>
            <button type="button" className="btn-entry-cancel" onClick={() => setShowEntryTypeMenu(false)}>
              Batal
            </button>
          </div>
        </div>
      )}
      
      {/* Success Notification */}
      {showSuccessNotification && (
        <div 
          className="success-notification"
          style={{
            position: 'fixed',
            top: '20px',
            right: '20px',
            backgroundColor: '#4CAF50',
            color: 'white',
            padding: '16px 24px',
            borderRadius: '8px',
            boxShadow: '0 4px 12px rgba(0, 0, 0, 0.3)',
            zIndex: 2000,
            display: 'flex',
            alignItems: 'center',
            gap: '12px',
            minWidth: '300px'
          }}
        >
          <span style={{ fontSize: '20px' }}>✓</span>
          <span style={{ flex: 1 }}>{successMessage}</span>
          <button
            onClick={() => setShowSuccessNotification(false)}
            style={{
              background: 'transparent',
              border: 'none',
              color: 'white',
              fontSize: '20px',
              cursor: 'pointer',
              padding: '0',
              width: '24px',
              height: '24px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center'
            }}
          >
            ×
          </button>
        </div>
      )}
      
      {/* Delete Confirmation Modal */}
      {showDeleteConfirm && supplierToDelete && (
        <div style={{
          position: 'fixed',
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          backgroundColor: 'rgba(0, 0, 0, 0.5)',
          display: 'flex',
          justifyContent: 'center',
          alignItems: 'center',
          zIndex: 1000
        }}>
          <div style={{
            backgroundColor: 'white',
            padding: '30px',
            borderRadius: '8px',
            boxShadow: '0 4px 20px rgba(0, 0, 0, 0.3)',
            maxWidth: '400px',
            width: '90%'
          }}>
            <h3 style={{ marginTop: 0, marginBottom: '20px', color: '#333' }}>
              Konfirmasi Hapus
            </h3>
            <p style={{ marginBottom: '30px', color: '#666' }}>
              Apakah Anda yakin ingin menghapus semua data dari supplier <strong>{supplierToDelete.supplier_name}</strong> untuk tanggal <strong>{selectedDate}</strong>?
              <br />
              <br />
              Tindakan ini akan menghapus semua incoming stock dan mengurangi total stock warehouse secara otomatis.
            </p>
            <div style={{ display: 'flex', gap: '10px', justifyContent: 'flex-end' }}>
              <button
                onClick={handleDeleteCancel}
                style={{
                  padding: '10px 20px',
                  backgroundColor: '#f0f0f0',
                  border: '1px solid #ddd',
                  borderRadius: '4px',
                  cursor: 'pointer',
                  fontSize: '14px',
                  color: '#333'
                }}
              >
                Cancel
              </button>
              <button
                onClick={handleDeleteConfirm}
                style={{
                  padding: '10px 20px',
                  backgroundColor: '#f44336',
                  border: 'none',
                  borderRadius: '4px',
                  cursor: 'pointer',
                  fontSize: '14px',
                  color: 'white',
                  fontWeight: 'bold'
                }}
              >
                OK
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};

export default IncomingStockCalendar;

