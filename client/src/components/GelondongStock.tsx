import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import axios from 'axios';
import SearchableSelect from './SearchableSelect';
import { exportHtmlAsImage } from '../utils/exportDocumentImage';
import {
  buildNotaJasaGilingHtml,
  buildNotaSupplierGelasHtml,
  GELONDONG_MILLED_WAREHOUSE_CODE,
} from '../utils/notaGelondongHtml';
import { calculateNotaTransfer } from '../utils/notaPembelianHtml';
import { overlayDismissProps } from '../utils/overlayDismiss';
import {
  buildCalendarDateStr,
  formatDateDisplayId,
  getInitialCalendarDate,
  getJakartaToday,
} from '../utils/dateUtils';
import {
  formatIntegerRupiahInput,
  formatKgInput,
  formatPricePerKgInput,
  formatThousandsInput,
  parseDecimalPercent,
  parseKgNumber,
  parseMoneyDisplayToNumber,
  parseThousandsInteger,
  parseThousandsNumber,
} from '../utils/numberFormat';
import './IncomingStockCalendar.css';
import './GelondongStock.css';

interface GelondongItem {
  id: number;
  jasa_giling_name: string;
  supplier_gelas_name?: string | null;
  goods_name: string;
  weight: number;
  jumlah_karung: number;
  arrival_date: string;
  information?: string | null;
  buy_price_per_kg?: number;
  buy_total?: number;
  potongan_persen?: number;
  dp_awal?: number;
  sisa_dp?: number;
  jasa_dp_awal?: number;
  jasa_sisa_dp?: number;
  ongkos_giling_per_kg?: number;
  ongkos_giling_total?: number;
  status: 'at_mill' | 'milled' | string;
  milled_date?: string | null;
  milled_goods_name?: string | null;
  milled_code?: string | null;
  milled_weight?: number | null;
  created_by_name?: string;
}

interface SummaryRow {
  goods_name: string;
  total_weight: number;
  total_karung: number;
}

interface PartyOption {
  id: number;
  name: string;
  address?: string | null;
}

interface FormItem {
  id?: number;
  key: string;
  goods_name: string;
  weight: string;
  jumlah_karung: string;
  buy_price_per_kg: string;
  potongan: string;
  information: string;
}

interface SupplierGroup {
  supplier_name: string;
  arrival_date?: string;
  items: GelondongItem[];
  total_bal: number;
  total_kg: number;
  total_amount: number;
  dp_awal: number;
  sisa_dp: number;
}

const MONTH_NAMES = [
  'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
  'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember',
];

const getApiErrorMessage = (error: any, fallback: string) => {
  const status = error?.response?.status;
  const serverMessage = error?.response?.data?.error;
  if (serverMessage) return serverMessage;
  if (status === 404) {
    return 'Endpoint stok gelondong belum aktif. Restart server, lalu coba lagi.';
  }
  if (status === 401 || status === 403) {
    return 'Sesi login tidak valid. Silakan login ulang.';
  }
  if (!error?.response) {
    return 'Tidak terhubung ke server. Pastikan server sudah dijalankan.';
  }
  return fallback;
};

const formatNumber = (value: number) =>
  Number(value || 0).toLocaleString('id-ID', { maximumFractionDigits: 3 });

const formatRp = (value: number) =>
  `Rp ${Math.round(Number(value) || 0).toLocaleString('id-ID')}`;

const lineTotal = (weight: number, price: number, potongan: number) => {
  const pct = Math.min(100, Math.max(0, potongan || 0));
  return Math.round(weight * price * (1 - pct / 100) * 1000) / 1000;
};

let formItemSeq = 0;
const newFormItem = (): FormItem => ({
  key: String(++formItemSeq),
  goods_name: '',
  weight: '',
  jumlah_karung: '',
  buy_price_per_kg: '',
  potongan: '',
  information: '',
});

const emptyMillForm = {
  jasa_giling_name: '',
  milled_goods_name: '',
  milled_code: GELONDONG_MILLED_WAREHOUSE_CODE,
  milled_date: getJakartaToday(),
  milled_weight: '',
  ongkos_giling_per_kg: '',
  jasa_dp_awal: '',
  jasa_sisa_dp: '',
  information: '',
};

const GelondongStock: React.FC = () => {
  const [items, setItems] = useState<GelondongItem[]>([]);
  const [summary, setSummary] = useState<SummaryRow[]>([]);
  const [productTypes, setProductTypes] = useState<{ name: string; latest_price?: number | null }[]>([]);
  const [gelondongSuppliers, setGelondongSuppliers] = useState<PartyOption[]>([]);
  const [jasaGilingList, setJasaGilingList] = useState<PartyOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [currentDate, setCurrentDate] = useState(getInitialCalendarDate());
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const [pageView, setPageView] = useState<'queue' | 'history'>('queue');
  const [showNewForm, setShowNewForm] = useState(false);
  const [editingNotaIds, setEditingNotaIds] = useState<number[] | null>(null);
  const [saving, setSaving] = useState(false);
  const [formSupplier, setFormSupplier] = useState('');
  const [formDate, setFormDate] = useState(getJakartaToday());
  const [formDpAwal, setFormDpAwal] = useState('');
  const [formSisaDp, setFormSisaDp] = useState('');
  const [formItems, setFormItems] = useState<FormItem[]>([newFormItem()]);
  const [millItem, setMillItem] = useState<GelondongItem | null>(null);
  const [millForm, setMillForm] = useState(emptyMillForm);
  const savingRef = useRef(false);

  const gelondongOptions = useMemo(() => {
    const names = productTypes
      .map((p) => p.name)
      .filter((name) => String(name).toUpperCase().includes('GELONDONG'));
    const unique = Array.from(new Set(names));
    if (unique.length === 0) {
      return [
        'GELONDONG GELAS BERSIH',
        'GELONDONG GELAS KOTOR',
        'GELONDONG TUTUP BERSIH',
        'GELONDONG TUTUP KOTOR',
      ];
    }
    return unique;
  }, [productTypes]);

  const supplierOptions = useMemo(
    () =>
      gelondongSuppliers
        .filter((s) => String(s.name || '').trim())
        .map((s) => ({
          value: String(s.id),
          label: String(s.address || '').trim()
            ? `${String(s.name).trim()} — ${String(s.address).trim()}`
            : String(s.name).trim(),
          name: String(s.name || '').trim(),
        })),
    [gelondongSuppliers]
  );

  const jasaOptions = useMemo(
    () =>
      jasaGilingList
        .filter((j) => String(j.name || '').trim())
        .map((j) => ({
          value: String(j.id),
          label: String(j.name || '').trim(),
          name: String(j.name || '').trim(),
        })),
    [jasaGilingList]
  );

  const milledOptions = useMemo(
    () => productTypes.map((p) => p.name).filter(Boolean),
    [productTypes]
  );

  const datesWithData = useMemo(() => {
    const dates = new Set<string>();
    items.forEach((item) => {
      const arrival = String(item.arrival_date || '').slice(0, 10);
      const milled = String(item.milled_date || '').slice(0, 10);
      if (arrival) dates.add(arrival);
      if (milled) dates.add(milled);
    });
    return dates;
  }, [items]);

  const groupItemsIntoNotas = (list: GelondongItem[]): SupplierGroup[] => {
    const map = new Map<string, SupplierGroup>();
    list.forEach((item) => {
      const name = String(item.supplier_gelas_name || '').trim() || 'Tanpa supplier';
      const date = String(item.arrival_date || '').slice(0, 10);
      const key = `${date}::${name}`;
      if (!map.has(key)) {
        map.set(key, {
          supplier_name: name,
          arrival_date: date,
          items: [],
          total_bal: 0,
          total_kg: 0,
          total_amount: 0,
          dp_awal: Number(item.dp_awal) || 0,
          sisa_dp: Number(item.sisa_dp) || 0,
        });
      }
      const group = map.get(key)!;
      group.items.push(item);
      group.total_bal += Number(item.jumlah_karung) || 0;
      group.total_kg += Number(item.weight) || 0;
      group.total_amount += Number(item.buy_total) || 0;
      group.dp_awal = Number(item.dp_awal) || group.dp_awal;
      group.sisa_dp = Number(item.sisa_dp) || group.sisa_dp;
    });
    return Array.from(map.values()).sort((a, b) => {
      const byDate = String(b.arrival_date || '').localeCompare(String(a.arrival_date || ''));
      if (byDate) return byDate;
      return a.supplier_name.localeCompare(b.supplier_name);
    });
  };

  const openNotas = useMemo(
    () => groupItemsIntoNotas(items.filter((item) => String(item.status) !== 'milled')),
    [items]
  );

  const supplierGroupsForDate = useMemo((): SupplierGroup[] => {
    if (!selectedDate) return [];
    return groupItemsIntoNotas(
      items.filter((item) => String(item.arrival_date || '').slice(0, 10) === selectedDate)
    );
  }, [items, selectedDate]);

  const milledGroupsForDate = useMemo(() => {
    if (!selectedDate) return [];
    const map = new Map<string, GelondongItem[]>();
    items
      .filter((item) => String(item.status) === 'milled' && String(item.milled_date || '').slice(0, 10) === selectedDate)
      .forEach((item) => {
        const key = `${String(item.jasa_giling_name || '').trim()}|${String(item.supplier_gelas_name || '').trim()}`;
        if (!map.has(key)) map.set(key, []);
        map.get(key)!.push(item);
      });
    return Array.from(map.entries()).map(([key, groupItems]) => {
      const [jasa, supplier] = key.split('|');
      return { jasa, supplier, items: groupItems };
    });
  }, [items, selectedDate]);

  const getLatestPriceForGoods = (goodsName: string): number | null => {
    const match = productTypes.find(
      (item) => String(item.name || '').trim().toUpperCase() === String(goodsName || '').trim().toUpperCase()
    );
    const price = Number(match?.latest_price);
    return Number.isFinite(price) && price > 0 ? price : null;
  };

  const findSupplier = (name: string) =>
    gelondongSuppliers.find((s) => String(s.name || '').trim() === String(name || '').trim());

  const fetchItems = useCallback(async () => {
    try {
      setLoading(true);
      const response = await axios.get('/api/purchasing/gelondong-stock', { params: { status: 'all' } });
      setItems(response.data.data || []);
      setSummary(response.data.summary || []);
    } catch (error: any) {
      console.error('Error fetching gelondong stock:', error);
      alert(getApiErrorMessage(error, 'Gagal mengambil stok gelondong'));
      setItems([]);
      setSummary([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchItems();
  }, [fetchItems]);

  useEffect(() => {
    axios.get('/api/purchasing/product-types').then((res) => setProductTypes(res.data.data || [])).catch(console.error);
    axios.get('/api/purchasing/gelondong-suppliers').then((res) => setGelondongSuppliers(res.data.data || [])).catch(console.error);
    axios.get('/api/purchasing/jasa-giling').then((res) => setJasaGilingList(res.data.data || [])).catch(console.error);
  }, []);

  const fillDpFromSupplier = async (supplierName: string) => {
    if (!String(supplierName || '').trim()) {
      setFormDpAwal('');
      setFormSisaDp('');
      return;
    }
    try {
      const response = await axios.get(
        `/api/purchasing/supplier-dp/total/${encodeURIComponent(String(supplierName).trim())}?kind=gelondong`
      );
      const remaining =
        Number(response.data.dp_awal_for_nota ?? response.data.remaining ?? response.data.total_dp) || 0;
      if (remaining > 0) {
        setFormDpAwal(formatIntegerRupiahInput(String(Math.round(remaining))));
        setFormSisaDp('0');
        return;
      }
    } catch {
      // Gelondong boleh isi DP manual jika tidak ada di DP Supplier
    }
  };

  const applyMillDp = async (jasaName: string, millDate: string) => {
    const name = String(jasaName || '').trim();
    if (!name) {
      setMillForm((prev) => ({ ...prev, jasa_dp_awal: '', jasa_sisa_dp: '' }));
      return;
    }
    const dateKey = String(millDate || '').slice(0, 10);
    try {
      const response = await axios.get('/api/purchasing/gelondong-stock/jasa-nota-dp', {
        params: { jasa: name, date: dateKey },
      });
      const awal = Number(response.data.jasa_dp_awal) || 0;
      const sisa = Number(response.data.jasa_sisa_dp) || 0;
      setMillForm((prev) => {
        if (parseMoneyDisplayToNumber(prev.jasa_dp_awal) > 0) return prev;
        if (awal <= 0) return prev;
        return {
          ...prev,
          jasa_dp_awal: formatIntegerRupiahInput(String(Math.round(awal))),
          jasa_sisa_dp: formatIntegerRupiahInput(String(Math.round(sisa))),
        };
      });
    } catch {
      // Jasa giling boleh isi DP manual jika tidak ada di DP Supplier
    }
  };

  const notaJasaDpFromItems = (list: GelondongItem[]) => {
    let dpAwal = 0;
    let sisaDp = 0;
    list.forEach((item) => {
      const awal = Number(item.jasa_dp_awal) || 0;
      if (awal >= dpAwal) {
        dpAwal = awal;
        sisaDp = Number(item.jasa_sisa_dp) || 0;
      }
    });
    return { dpAwal, sisaDp };
  };

  const openNewForm = (date?: string) => {
    setEditingNotaIds(null);
    setFormDate(date || selectedDate || getJakartaToday());
    setFormSupplier('');
    setFormDpAwal('');
    setFormSisaDp('');
    setFormItems([newFormItem()]);
    setShowNewForm(true);
  };

  const openEditNota = (group: SupplierGroup) => {
    const editable = group.items.filter((item) => String(item.status) !== 'milled');
    const source = editable.length > 0 ? editable : group.items;
    setEditingNotaIds(source.map((item) => item.id));
    setFormDate(String(source[0]?.arrival_date || group.arrival_date || selectedDate || getJakartaToday()).slice(0, 10));
    setFormSupplier(group.supplier_name);
    setFormDpAwal(group.dp_awal ? formatIntegerRupiahInput(String(Math.round(group.dp_awal))) : '');
    setFormSisaDp(formatIntegerRupiahInput(String(Math.round(group.sisa_dp || 0))));
    setFormItems(
      source.map((item) => ({
        id: item.id,
        key: String(item.id),
        goods_name: item.goods_name,
        weight: formatKgInput(String(item.weight ?? '')),
        jumlah_karung: formatThousandsInput(String(item.jumlah_karung ?? '')),
        buy_price_per_kg: formatPricePerKgInput(String(item.buy_price_per_kg ?? '')),
        potongan: item.potongan_persen ? String(item.potongan_persen) : '',
        information: String(item.information || ''),
      }))
    );
    setShowNewForm(true);
  };

  const applyExistingNotaIfPresent = (supplierName: string, date: string) => {
    const existing = items.filter(
      (item) =>
        String(item.arrival_date || '').slice(0, 10) === date &&
        String(item.supplier_gelas_name || '').trim() === String(supplierName || '').trim() &&
        String(item.status) !== 'milled'
    );
    if (existing.length === 0) return false;
    openEditNota({
      supplier_name: String(supplierName || '').trim(),
      items: existing,
      total_bal: existing.reduce((sum, item) => sum + (Number(item.jumlah_karung) || 0), 0),
      total_kg: existing.reduce((sum, item) => sum + (Number(item.weight) || 0), 0),
      total_amount: existing.reduce((sum, item) => sum + (Number(item.buy_total) || 0), 0),
      dp_awal: Number(existing[0]?.dp_awal) || 0,
      sisa_dp: Number(existing[0]?.sisa_dp) || 0,
    });
    return true;
  };

  const handleCloseForm = () => {
    setShowNewForm(false);
    setEditingNotaIds(null);
  };

  const updateFormItem = (index: number, field: keyof FormItem, value: string) => {
    setFormItems((prev) => prev.map((item, i) => (i === index ? { ...item, [field]: value } : item)));
  };

  const handleGoodsChange = (index: number, value: string) => {
    const latest = getLatestPriceForGoods(value);
    setFormItems((prev) =>
      prev.map((item, i) =>
        i === index
          ? {
              ...item,
              goods_name: value,
              buy_price_per_kg:
                latest != null ? formatPricePerKgInput(String(latest)) : item.buy_price_per_kg,
            }
          : item
      )
    );
  };

  const calculateItemTotal = (item: FormItem) =>
    lineTotal(
      parseKgNumber(item.weight),
      parseThousandsNumber(item.buy_price_per_kg),
      parseDecimalPercent(item.potongan || '0')
    );

  const calculateTotalAmount = () => formItems.reduce((sum, item) => sum + calculateItemTotal(item), 0);

  const calculateFinalPayment = () =>
    calculateNotaTransfer(
      calculateTotalAmount(),
      parseMoneyDisplayToNumber(formDpAwal),
      parseMoneyDisplayToNumber(formSisaDp),
      []
    );

  const buildNotaFromItems = (list: GelondongItem[], notaOrder = 1) => {
    const first = list[0];
    const supplierName = String(first.supplier_gelas_name || '').trim();
    const notaItems = list.map((item) => {
      const w = Number(item.weight) || 0;
      const p = Number(item.buy_price_per_kg) || 0;
      const pot = Number(item.potongan_persen) || 0;
      return {
        goods_name: item.goods_name,
        bal: Number(item.jumlah_karung) || 0,
        kg: w,
        price: p,
        potongan: pot,
        total: Number(item.buy_total) || lineTotal(w, p, pot),
        information: item.information || '',
      };
    });
    const totalAmount = notaItems.reduce((s, i) => s + i.total, 0);
    const dpAwal = Number(first.dp_awal) || 0;
    const sisaDp = Number(first.sisa_dp) || 0;
    return buildNotaSupplierGelasHtml({
      supplier_name: supplierName,
      supplier_address: findSupplier(supplierName)?.address || '',
      date: first.arrival_date,
      notaOrder,
      items: notaItems,
      total_bal: notaItems.reduce((s, i) => s + i.bal, 0),
      total_kg: notaItems.reduce((s, i) => s + i.kg, 0),
      total_amount: totalAmount,
      dp_awal: dpAwal,
      sisa_dp: sisaDp,
      final_payment: calculateNotaTransfer(totalAmount, dpAwal, sisaDp, []),
    });
  };

  const printNotaSupplier = async (list: GelondongItem[]) => {
    if (list.length === 0) return;
    const supplierName = String(list[0].supplier_gelas_name || '').trim();
    if (!supplierName) {
      alert('Supplier kosong, tidak bisa cetak nota.');
      return;
    }
    const date = String(list[0].arrival_date || '').slice(0, 10);
    const names = Array.from(
      new Set(
        items
          .filter((item) => String(item.arrival_date || '').slice(0, 10) === date)
          .map((item) => String(item.supplier_gelas_name || '').trim())
          .filter(Boolean)
      )
    );
    const notaOrder = Math.max(1, names.indexOf(supplierName) + 1);
    await exportHtmlAsImage(
      buildNotaFromItems(list, notaOrder),
      `nota-gelondong-${list[0].arrival_date}-${supplierName}`,
      { download: false }
    );
  };

  const printNotaJasa = async (list: GelondongItem[]) => {
    if (list.length === 0) return;
    const first = list[0];
    const jasaName = String(first.jasa_giling_name || '').trim();
    if (!jasaName) {
      alert('Jasa giling belum diisi.');
      return;
    }
    const notaItems = list.map((item) => {
      const milledWeight = Number(item.milled_weight) || 0;
      const price = Number(item.ongkos_giling_per_kg) || 0;
      const total = Number(item.ongkos_giling_total) > 0 ? Number(item.ongkos_giling_total) : milledWeight * price;
      return {
        goods_name: item.goods_name,
        bal: Number(item.jumlah_karung) || 0,
        kg: milledWeight,
        price,
        total,
        information: item.information || '',
      };
    });
    const totalAmount = notaItems.reduce((s, i) => s + i.total, 0);
    let { dpAwal, sisaDp } = notaJasaDpFromItems(list);
    const millDate = String(first.milled_date || first.arrival_date || '').slice(0, 10);
    if (dpAwal <= 0 && jasaName) {
      try {
        const response = await axios.get('/api/purchasing/gelondong-stock/jasa-nota-dp', {
          params: { jasa: jasaName, date: millDate },
        });
        dpAwal = Number(response.data.jasa_dp_awal) || 0;
        sisaDp = Number(response.data.jasa_sisa_dp) || 0;
      } catch {
        // Tetap cetak nota meski sisa DP gagal diambil
      }
    }
    const html = buildNotaJasaGilingHtml({
      jasa_giling_name: jasaName,
      jasa_address: jasaGilingList.find((j) => String(j.name || '').trim() === jasaName)?.address || '',
      date: first.milled_date || first.arrival_date,
      notaOrder: 1,
      supplier_gelas_name: first.supplier_gelas_name || '',
      items: notaItems,
      total_bal: notaItems.reduce((s, i) => s + i.bal, 0),
      total_kg: notaItems.reduce((s, i) => s + i.kg, 0),
      total_amount: totalAmount,
      dp_awal: dpAwal,
      sisa_dp: sisaDp,
      final_payment: calculateNotaTransfer(totalAmount, dpAwal, sisaDp),
      milled_goods_name: Array.from(new Set(list.map((i) => String(i.milled_goods_name || '').trim()).filter(Boolean))).join(', '),
      milled_code: GELONDONG_MILLED_WAREHOUSE_CODE,
      milled_weight: notaItems.reduce((s, i) => s + i.kg, 0),
    });
    await exportHtmlAsImage(
      html,
      `nota-jasa-giling-${first.milled_date || first.arrival_date}-${jasaName}`,
      { download: false }
    );
  };

  const handleSaveForm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingRef.current) return;
    if (!formSupplier.trim() || !formDate) {
      alert('Tanggal masuk dan supplier wajib diisi');
      return;
    }
    const filled = formItems.filter((item) => item.goods_name.trim() && parseKgNumber(item.weight) > 0);
    if (filled.length === 0) {
      alert('Tambahkan minimal satu barang gelondong');
      return;
    }
    try {
      savingRef.current = true;
      setSaving(true);
      const payloadBase = {
        supplier_gelas_name: formSupplier.trim(),
        arrival_date: formDate,
        dp_awal: parseMoneyDisplayToNumber(formDpAwal),
        sisa_dp: parseMoneyDisplayToNumber(formSisaDp),
      };
      const mapped = filled.map((item) => ({
        id: item.id,
        goods_name: item.goods_name.trim(),
        weight: parseKgNumber(item.weight),
        jumlah_karung: parseThousandsInteger(item.jumlah_karung),
        buy_price_per_kg: parseThousandsNumber(item.buy_price_per_kg),
        potongan_persen: parseDecimalPercent(item.potongan || '0'),
        information: item.information.trim(),
      }));

      if (editingNotaIds) {
        const keptIds = mapped.map((item) => item.id).filter((id): id is number => Boolean(id));
        const toDelete = editingNotaIds.filter((id) => !keptIds.includes(id));
        for (const id of toDelete) {
          await axios.delete(`/api/purchasing/gelondong-stock/${id}`);
        }
        for (const item of mapped) {
          const { id, ...body } = item;
          if (id) {
            await axios.put(`/api/purchasing/gelondong-stock/${id}`, { ...payloadBase, ...body });
          } else {
            await axios.post('/api/purchasing/gelondong-stock', { ...payloadBase, items: [body] });
          }
        }
      } else {
        await axios.post('/api/purchasing/gelondong-stock', {
          ...payloadBase,
          items: mapped.map(({ id, ...body }) => body),
        });
      }

      handleCloseForm();
      await fetchItems();
      if (pageView === 'history') {
        setSelectedDate(formDate);
      } else {
        setSelectedDate(null);
        setPageView('queue');
      }
    } catch (error: any) {
      alert(getApiErrorMessage(error, 'Gagal menyimpan barang masuk gelondong'));
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  const handlePrintFormNota = async () => {
    const filled = formItems.filter((item) => item.goods_name.trim() && parseKgNumber(item.weight) > 0);
    if (!formSupplier.trim() || filled.length === 0) {
      alert('Isi supplier dan barang dulu');
      return;
    }
    let notaOrder = 1;
    try {
      const response = await axios.get(`/api/purchasing/gelondong-stock/next-nota-order/${formDate}`);
      notaOrder = Number(response.data.nextOrder) || 1;
    } catch {
      notaOrder = 1;
    }
    const previewItems: GelondongItem[] = filled.map((item, index) => ({
      id: item.id || index,
      jasa_giling_name: '',
      supplier_gelas_name: formSupplier.trim(),
      goods_name: item.goods_name.trim(),
      weight: parseKgNumber(item.weight),
      jumlah_karung: parseThousandsInteger(item.jumlah_karung),
      arrival_date: formDate,
      information: item.information,
      buy_price_per_kg: parseThousandsNumber(item.buy_price_per_kg),
      buy_total: calculateItemTotal(item),
      potongan_persen: parseDecimalPercent(item.potongan || '0'),
      dp_awal: parseMoneyDisplayToNumber(formDpAwal),
      sisa_dp: parseMoneyDisplayToNumber(formSisaDp),
      status: 'at_mill',
    }));
    await exportHtmlAsImage(
      buildNotaFromItems(previewItems, notaOrder),
      `nota-gelondong-${formDate}-${formSupplier}`,
      { download: false }
    );
  };

  const openMillModal = (item: GelondongItem) => {
    const jasaName = String(item.jasa_giling_name || '');
    const millDate = getJakartaToday();
    setMillItem(item);
    setMillForm({
      jasa_giling_name: jasaName,
      milled_goods_name: '',
      milled_code: GELONDONG_MILLED_WAREHOUSE_CODE,
      milled_date: millDate,
      milled_weight: String(item.weight || ''),
      ongkos_giling_per_kg: String(item.ongkos_giling_per_kg || ''),
      jasa_dp_awal: '',
      jasa_sisa_dp: '',
      information: '',
    });
    applyMillDp(jasaName, millDate);
  };

  const handleMill = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!millItem) return;
    if (!millForm.milled_goods_name.trim()) {
      alert('Nama barang hasil giling wajib diisi');
      return;
    }
    if (!millForm.jasa_giling_name.trim()) {
      alert('Nama jasa giling wajib diisi');
      return;
    }
    try {
      setBusyId(millItem.id);
      await axios.put(`/api/purchasing/gelondong-stock/${millItem.id}/milled`, {
        jasa_giling_name: millForm.jasa_giling_name.trim(),
        milled_goods_name: millForm.milled_goods_name.trim(),
        milled_code: GELONDONG_MILLED_WAREHOUSE_CODE,
        milled_date: millForm.milled_date,
        milled_weight: parseFloat(millForm.milled_weight) || 0,
        ongkos_giling_per_kg: parseFloat(millForm.ongkos_giling_per_kg) || 0,
        jasa_dp_awal: parseMoneyDisplayToNumber(millForm.jasa_dp_awal),
        jasa_sisa_dp: parseMoneyDisplayToNumber(millForm.jasa_sisa_dp),
        information: millForm.information.trim(),
      });
      setMillItem(null);
      await fetchItems();
    } catch (error: any) {
      alert(getApiErrorMessage(error, 'Gagal menandai sudah digiling'));
    } finally {
      setBusyId(null);
    }
  };

  const handleRestore = async (item: GelondongItem) => {
    const confirmed = window.confirm(
      `Kembalikan "${item.goods_name}" ke stok gelondong (belum digiling)?\n\nStok gudang hasil giling (kode ${GELONDONG_MILLED_WAREHOUSE_CODE}) akan dihapus.`
    );
    if (!confirmed) return;
    try {
      setBusyId(item.id);
      await axios.put(`/api/purchasing/gelondong-stock/${item.id}/restore`);
      await fetchItems();
    } catch (error: any) {
      alert(getApiErrorMessage(error, 'Gagal mengembalikan data'));
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteItem = async (item: GelondongItem) => {
    if (!window.confirm(`Hapus pencatatan gelondong "${item.goods_name}"?`)) return;
    try {
      setBusyId(item.id);
      await axios.delete(`/api/purchasing/gelondong-stock/${item.id}`);
      await fetchItems();
    } catch (error: any) {
      alert(getApiErrorMessage(error, 'Gagal menghapus data'));
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteGroup = async (group: SupplierGroup) => {
    if (!window.confirm(`Hapus semua barang gelondong dari ${group.supplier_name} pada tanggal ini?`)) return;
    try {
      setBusyId(group.items[0]?.id || 0);
      for (const item of group.items) {
        if (String(item.status) === 'milled') continue;
        await axios.delete(`/api/purchasing/gelondong-stock/${item.id}`);
      }
      await fetchItems();
    } catch (error: any) {
      alert(getApiErrorMessage(error, 'Gagal menghapus nota'));
    } finally {
      setBusyId(null);
    }
  };

  const millCostPreview = (() => {
    if (!millItem) {
      return { susut: 0, buyTotal: 0, ongkosTotal: 0, hppTotal: 0, hppPerKg: 0, outWeight: 0, transfer: 0 };
    }
    const inWeight = Number(millItem.weight) || 0;
    const outWeight = parseFloat(millForm.milled_weight) || 0;
    const buyTotal =
      Number(millItem.buy_total) > 0
        ? Number(millItem.buy_total)
        : lineTotal(inWeight, Number(millItem.buy_price_per_kg) || 0, Number(millItem.potongan_persen) || 0);
    const ongkosRate = parseFloat(millForm.ongkos_giling_per_kg) || 0;
    const ongkosTotal = outWeight * ongkosRate;
    const hppTotal = buyTotal + ongkosTotal;
    const hppPerKg = outWeight > 0 ? Math.round((hppTotal / outWeight) * 100) / 100 : 0;
    const transfer = calculateNotaTransfer(
      ongkosTotal,
      parseMoneyDisplayToNumber(millForm.jasa_dp_awal),
      parseMoneyDisplayToNumber(millForm.jasa_sisa_dp)
    );
    return {
      susut: Math.max(0, inWeight - outWeight),
      buyTotal,
      ongkosTotal,
      hppTotal,
      hppPerKg,
      outWeight,
      transfer,
    };
  })();

  const renderCalendar = () => {
    const year = currentDate.getFullYear();
    const month = currentDate.getMonth();
    const firstDay = new Date(year, month, 1).getDay();
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const days: (number | null)[] = [];
    for (let i = 0; i < firstDay; i++) days.push(null);
    for (let day = 1; day <= daysInMonth; day++) days.push(day);
    const jakartaToday = getJakartaToday();

    return (
      <div className="calendar-container">
        <div className="calendar-header">
          <button type="button" onClick={() => setCurrentDate(new Date(year, month - 1, 1))} className="calendar-nav-btn">‹</button>
          <h2>{MONTH_NAMES[month]} {year}</h2>
          <button type="button" onClick={() => setCurrentDate(new Date(year, month + 1, 1))} className="calendar-nav-btn">›</button>
        </div>
        <div className="calendar-grid">
          {['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'].map((day) => (
            <div key={day} className="calendar-day-header">{day.substring(0, 3)}</div>
          ))}
          {days.map((day, index) => {
            if (!day) return <div key={`empty-${index}`} className="calendar-day empty" />;
            const dateStr = buildCalendarDateStr(year, month, day);
            return (
              <div
                key={dateStr}
                className={`calendar-day ${datesWithData.has(dateStr) ? 'has-data' : ''} ${selectedDate === dateStr ? 'selected' : ''} ${dateStr === jakartaToday ? 'today' : ''}`}
                onClick={() => {
                  setSelectedDate(dateStr);
                }}
              >
                {day}
              </div>
            );
          })}
        </div>
      </div>
    );
  };

  const renderGroupItemTables = (group: SupplierGroup) => {
    const openItems = group.items.filter((item) => String(item.status) !== 'milled');
    const milledItems = group.items.filter((item) => String(item.status) === 'milled');
    return (
      <>
        <p className="supplier-nota-summary">
          <span className="supplier-nota-chip"><strong>{formatNumber(group.total_kg)}</strong> kg</span>
          <span className="supplier-nota-chip">{formatRp(group.total_amount)}</span>
          <span className="supplier-nota-chip">DP {formatRp(group.dp_awal)}</span>
          <span className="supplier-nota-chip">Sisa DP {formatRp(group.sisa_dp)}</span>
        </p>
        {openItems.length > 0 && (
          <div className="items-table-container">
            <h3>Barang Masuk Gelondong ({openItems.length})</h3>
            <table>
              <thead>
                <tr>
                  <th>No</th>
                  <th>Nama Barang</th>
                  <th>Berat (kg)</th>
                  <th>Karung</th>
                  <th>Harga/kg</th>
                  <th>Pot %</th>
                  <th>Total</th>
                  <th>Keterangan</th>
                  <th>Aksi</th>
                </tr>
              </thead>
              <tbody>
                {openItems.map((item, index) => (
                  <tr key={item.id}>
                    <td className="num">{index + 1}</td>
                    <td className="col-name">{item.goods_name}</td>
                    <td className="num">{formatNumber(Number(item.weight))}</td>
                    <td className="num">{item.jumlah_karung || 0}</td>
                    <td className="num">{formatRp(Number(item.buy_price_per_kg) || 0)}</td>
                    <td className="num">{item.potongan_persen ? `${item.potongan_persen}%` : '-'}</td>
                    <td className="num">{formatRp(Number(item.buy_total) || 0)}</td>
                    <td>{item.information || '-'}</td>
                    <td className="nota-row-actions">
                      <button type="button" className="gd-btn gd-btn-accent" onClick={() => openMillModal(item)} disabled={busyId === item.id}>Digiling</button>
                      <button type="button" className="btn-delete-row" onClick={() => handleDeleteItem(item)} title="Hapus">🗑️</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {milledItems.length > 0 && (
          <div className="items-table-container" style={{ marginTop: 16 }}>
            <h3>Sudah Digiling ({milledItems.length})</h3>
            <table>
              <thead>
                <tr>
                  <th>No</th>
                  <th>Gelondong</th>
                  <th>Hasil</th>
                  <th>Kg hasil</th>
                  <th>Jasa</th>
                  <th>Aksi</th>
                </tr>
              </thead>
              <tbody>
                {milledItems.map((item, index) => (
                  <tr key={item.id}>
                    <td className="num">{index + 1}</td>
                    <td className="col-name">{item.goods_name}</td>
                    <td className="col-name">{item.milled_goods_name} · {GELONDONG_MILLED_WAREHOUSE_CODE}</td>
                    <td className="num">{formatNumber(Number(item.milled_weight || 0))}</td>
                    <td>{item.jasa_giling_name || '-'}</td>
                    <td className="nota-row-actions">
                      <button type="button" className="gd-btn gd-btn-quiet" onClick={() => handleRestore(item)} disabled={busyId === item.id}>Kembalikan</button>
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

  const renderNotaCard = (group: SupplierGroup, showDate: boolean) => (
    <div key={`${group.arrival_date || ''}::${group.supplier_name}`} className="supplier-nota-block">
      <div className="supplier-item">
        <div className="supplier-name">
          {group.supplier_name}
          {findSupplier(group.supplier_name)?.address
            ? ` — ${findSupplier(group.supplier_name)?.address}`
            : ''}
          {showDate && group.arrival_date ? (
            <span className="supplier-item-count">{formatDateDisplayId(group.arrival_date)}</span>
          ) : null}
          <span className="supplier-item-count">
            {group.items.filter((i) => i.status !== 'milled').length} belum digiling
          </span>
        </div>
        <div className="supplier-item-actions">
          <button type="button" className="btn-edit-supplier" onClick={() => openEditNota(group)} title="Edit nota">✏️</button>
          <button type="button" className="btn-print" onClick={() => printNotaSupplier(group.items)} title="Lihat Nota (PNG)">🖨️</button>
          <button type="button" className="btn-delete-supplier" onClick={() => handleDeleteGroup(group)} title="Hapus nota">🗑️</button>
        </div>
      </div>
      {renderGroupItemTables(group)}
    </div>
  );

  const renderQueue = () => (
    <div className="suppliers-container suppliers-container-wide">
      <div className="date-page-header">
        <div>
          <h2>Belum digiling</h2>
          <p className="gd-queue-hint">
            Harga, potongan %, DP, dan nota tetap tersimpan per supplier per tanggal. Tombol printer = lihat PNG nota.
          </p>
        </div>
        <button type="button" className="btn-action-bar btn-action-bar-primary" onClick={() => openNewForm()}>
          + Catat Barang Masuk
        </button>
      </div>
      {loading ? (
        <p>Memuat...</p>
      ) : openNotas.length === 0 ? (
        <p>Belum ada gelondong menunggu giling. Klik + Catat Barang Masuk untuk menambah.</p>
      ) : (
        <div className="suppliers-list">
          {openNotas.map((group) => renderNotaCard(group, true))}
        </div>
      )}
    </div>
  );

  const renderSuppliersList = () => (
    <div className="suppliers-container suppliers-container-wide">
      <button type="button" className="btn-back" onClick={() => setSelectedDate(null)}>
        ← Kembali ke Kalender
      </button>
      <div className="date-page-header">
        <h2>Supplier gelondong · {formatDateDisplayId(selectedDate || '')}</h2>
        <button type="button" className="btn-action-bar btn-action-bar-primary" onClick={() => openNewForm(selectedDate || undefined)}>
          + Catat Barang Masuk
        </button>
      </div>
      {loading ? (
        <p>Memuat...</p>
      ) : supplierGroupsForDate.length === 0 && milledGroupsForDate.length === 0 ? (
        <p>Tidak ada gelondong untuk tanggal ini. Klik + Catat Barang Masuk untuk menambah.</p>
      ) : (
        <div className="suppliers-list">
          {supplierGroupsForDate.map((group) => renderNotaCard(group, false))}
          {milledGroupsForDate.length > 0 && (
            <>
              <h3 style={{ marginTop: 24 }}>Sudah digiling hari ini</h3>
              {milledGroupsForDate.map((group) => (
                <div key={`${group.jasa}|${group.supplier}`} className="supplier-nota-block">
                  <div className="supplier-item">
                    <div className="supplier-name">
                      {group.supplier || '-'} → {group.jasa || '-'}
                      <span className="supplier-item-count">DIGILING</span>
                    </div>
                    <div className="supplier-item-actions">
                      <button type="button" className="btn-print" onClick={() => printNotaJasa(group.items)} title="Nota jasa giling">🖨️</button>
                    </div>
                  </div>
                  <p className="supplier-nota-summary">
                    <span className="supplier-nota-chip">DP {formatRp(notaJasaDpFromItems(group.items).dpAwal)}</span>
                    <span className="supplier-nota-chip">Sisa DP {formatRp(notaJasaDpFromItems(group.items).sisaDp)}</span>
                  </p>
                </div>
              ))}
            </>
          )}
        </div>
      )}
    </div>
  );

  const renderNewForm = () => (
    <div className="new-stock-form-container">
      <button type="button" className="btn-back" onClick={handleCloseForm}>← Kembali</button>
      <h2>{editingNotaIds ? 'Update Barang Masuk Gelondong' : 'Catat Barang Masuk Gelondong'}</h2>
      <p className="form-hint">
        Isi harga, potongan %, DP, dan sisa DP seperti Stok Masuk. Setelah simpan, nota pembelian bisa dicetak PNG
        (satu nota per supplier per tanggal). Barang tetap di antrian Belum Digiling sampai diklik Digiling.
      </p>
      <form onSubmit={handleSaveForm}>
        <div className="form-section">
          <div className="form-row">
            <div className="form-group">
              <label>Nama Supplier *</label>
              <SearchableSelect
                value={(() => {
                  const match = gelondongSuppliers.find((s) => String(s.name || '').trim() === formSupplier.trim());
                  return match ? String(match.id) : '';
                })()}
                onChange={(value) => {
                  const selected = gelondongSuppliers.find((s) => String(s.id) === String(value));
                  const name = selected?.name || value;
                  setFormSupplier(name);
                  if (applyExistingNotaIfPresent(name, formDate)) return;
                  fillDpFromSupplier(name);
                }}
                required
                placeholder="Pilih Supplier Gelondong"
                searchPlaceholder="Cari supplier…"
                options={supplierOptions}
              />
              {supplierOptions.length === 0 && (
                <small className="field-hint">
                  Belum ada master. Tambah dulu di <Link to="/purchasing/gelondong-suppliers">List Supplier Gelondong</Link>.
                </small>
              )}
            </div>
            <div className="form-group">
              <label>Tanggal Kedatangan *</label>
              <input
                type="date"
                value={formDate}
                onChange={(e) => {
                  const nextDate = e.target.value;
                  setFormDate(nextDate);
                  if (formSupplier.trim()) applyExistingNotaIfPresent(formSupplier, nextDate);
                }}
                required
              />
            </div>
          </div>
          <div className="dp-summary-box">
            <div className="dp-grid">
              <div className="form-group">
                <label>Total DP</label>
                <input
                  type="text"
                  inputMode="numeric"
                  autoComplete="off"
                  value={formDpAwal}
                  onChange={(e) => setFormDpAwal(formatIntegerRupiahInput(e.target.value))}
                  placeholder="0"
                  className="dp-money-input"
                />
              </div>
              <div className="form-group">
                <label>Sisa DP</label>
                <input
                  type="text"
                  inputMode="numeric"
                  autoComplete="off"
                  value={formSisaDp}
                  onChange={(e) => setFormSisaDp(formatIntegerRupiahInput(e.target.value))}
                  placeholder="0"
                  className="dp-money-input"
                />
              </div>
            </div>
            <div className="payment-summary">
              <div><strong>Harga Total Barang:</strong> {formatRp(calculateTotalAmount())}</div>
              <div><strong>Rumus:</strong> Harga total barang − (Total DP − Sisa DP)</div>
              <div><strong>Harga Akhir Dibayar Supplier:</strong> {formatRp(calculateFinalPayment())}</div>
            </div>
          </div>
        </div>

        <div className="form-section">
          <h3>Tabel Barang Gelondong</h3>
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
                  <th>Keterangan</th>
                  <th>Aksi</th>
                </tr>
              </thead>
              <tbody>
                {formItems.map((item, index) => (
                  <tr key={item.key}>
                    <td>{index + 1}</td>
                    <td>
                      <SearchableSelect
                        className="compact"
                        value={item.goods_name}
                        onChange={(value) => handleGoodsChange(index, value)}
                        required
                        placeholder="Pilih Barang"
                        searchPlaceholder="Cari jenis gelondong…"
                        options={gelondongOptions.map((name) => ({ value: name, label: name }))}
                      />
                    </td>
                    <td>
                      <input type="text" inputMode="decimal" value={item.weight} onChange={(e) => updateFormItem(index, 'weight', formatKgInput(e.target.value))} required />
                    </td>
                    <td>
                      <input type="text" inputMode="numeric" value={item.jumlah_karung} onChange={(e) => updateFormItem(index, 'jumlah_karung', formatThousandsInput(e.target.value))} />
                    </td>
                    <td>
                      <input type="text" inputMode="numeric" value={item.buy_price_per_kg} onChange={(e) => updateFormItem(index, 'buy_price_per_kg', formatPricePerKgInput(e.target.value))} required />
                    </td>
                    <td>
                      <input
                        type="text"
                        inputMode="decimal"
                        value={item.potongan}
                        onChange={(e) => updateFormItem(index, 'potongan', e.target.value.replace(/[^\d.,]/g, '').replace(',', '.'))}
                        placeholder="0"
                      />
                    </td>
                    <td>{formatRp(calculateItemTotal(item))}</td>
                    <td>
                      <input type="text" value={item.information} onChange={(e) => updateFormItem(index, 'information', e.target.value)} />
                    </td>
                    <td>
                      <button type="button" className="btn-delete-row" onClick={() => setFormItems((prev) => (prev.length > 1 ? prev.filter((_, i) => i !== index) : prev))}>🗑️</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <button type="button" className="btn-add-row" onClick={() => setFormItems((prev) => [...prev, newFormItem()])}>
              + Add Row
            </button>
          </div>
        </div>

        <div className="form-actions">
          <button type="button" className="btn-print-form" onClick={handlePrintFormNota}>🖼️ Lihat PNG</button>
          <button type="submit" className="btn-save-form" disabled={saving}>💾 {saving ? 'Menyimpan...' : editingNotaIds ? 'Update' : 'Simpan'}</button>
        </div>
      </form>
    </div>
  );

  const renderContent = () => {
    if (showNewForm) return renderNewForm();
    if (pageView === 'queue') return renderQueue();
    if (selectedDate) return renderSuppliersList();
    return renderCalendar();
  };

  return (
    <>
      {!showNewForm && (
        <>
          <div className="calendar-action-bar gd-top-bar">
            <div className="calendar-action-group">
              <Link to="/purchasing/gelondong-suppliers" className="btn-action-bar">Supplier Gelondong</Link>
              <Link to="/purchasing/jasa-giling" className="btn-action-bar">Jasa Giling</Link>
            </div>
            {!(pageView === 'history' && selectedDate) && (
              <button type="button" className="btn-action-bar btn-action-bar-primary" onClick={() => openNewForm()}>
                + Catat Barang Masuk
              </button>
            )}
          </div>
          <div className="gd-tabs" role="tablist" aria-label="Tampilan stok gelondong">
            <button
              type="button"
              role="tab"
              aria-selected={pageView === 'queue'}
              className={`gd-tab${pageView === 'queue' ? ' active' : ''}`}
              onClick={() => {
                setPageView('queue');
                setSelectedDate(null);
              }}
            >
              Belum Digiling
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={pageView === 'history'}
              className={`gd-tab${pageView === 'history' ? ' active' : ''}`}
              onClick={() => setPageView('history')}
            >
              Riwayat
            </button>
          </div>
        </>
      )}
      {!showNewForm && pageView === 'queue' && summary.length > 0 && (
        <section className="gd-summary" aria-label="Ringkasan stok belum digiling">
          <div className="gd-summary-label">Total belum digiling</div>
          <div className="gd-summary-row">
            {summary.map((row) => (
              <div className="gd-summary-chip" key={row.goods_name}>
                <span className="gd-summary-name">{row.goods_name}</span>
                <strong>{formatNumber(Number(row.total_weight))} kg</strong>
                <span className="gd-summary-meta">{formatNumber(Number(row.total_karung))} karung</span>
              </div>
            ))}
          </div>
        </section>
      )}
      <div className="incoming-stock-calendar">
        {renderContent()}
      </div>

      {millItem && (
        <div className="acct-modal-overlay" {...overlayDismissProps(() => setMillItem(null))}>
          <div className="acct-modal acct-modal-wide" onClick={(e) => e.stopPropagation()}>
            <div className="acct-modal-header">
              <h3>Sudah Digiling → Masuk Stok Gudang</h3>
              <button type="button" className="acct-modal-close" onClick={() => setMillItem(null)} aria-label="Tutup">×</button>
            </div>
            <p className="acct-modal-hint">
              Dari <strong>{millItem.goods_name}</strong> · masuk{' '}
              <strong>{formatNumber(Number(millItem.weight))} kg</strong> · beli {formatRp(millCostPreview.buyTotal)}.
              <br />
              Susut = selisih kg. HPP gudang = (total beli setelah potongan + ongkos atas kg hasil) ÷ kg hasil.
            </p>
            <form onSubmit={handleMill}>
              <div className="form-row">
                <div className="form-group">
                  <label>Jasa Giling *</label>
                  <SearchableSelect
                    value={(() => {
                      const match = jasaGilingList.find(
                        (j) => String(j.name || '').trim() === String(millForm.jasa_giling_name || '').trim()
                      );
                      return match ? String(match.id) : '';
                    })()}
                    onChange={(value) => {
                      const selected = jasaGilingList.find((j) => String(j.id) === String(value));
                      const name = selected?.name || value;
                      setMillForm({ ...millForm, jasa_giling_name: name });
                      applyMillDp(name, millForm.milled_date);
                    }}
                    options={jasaOptions}
                    placeholder="Pilih jasa giling"
                    searchPlaceholder="Cari jasa..."
                    required
                  />
                </div>
                <div className="form-group">
                  <label>Tanggal Giling *</label>
                  <input
                    type="date"
                    value={millForm.milled_date}
                    onChange={(e) => {
                      const nextDate = e.target.value;
                      setMillForm({ ...millForm, milled_date: nextDate });
                      applyMillDp(millForm.jasa_giling_name, nextDate);
                    }}
                    required
                  />
                </div>
              </div>
              <div className="form-row">
                <div className="form-group">
                  <label>Hasil jadi (jenis barang gudang) *</label>
                  <SearchableSelect
                    value={millForm.milled_goods_name}
                    onChange={(value) => setMillForm({ ...millForm, milled_goods_name: value })}
                    options={milledOptions.map((name) => ({ value: name, label: name }))}
                    placeholder="Pilih jenis hasil giling"
                    required
                  />
                </div>
                <div className="form-group">
                  <label>Kode gudang</label>
                  <input type="text" value={GELONDONG_MILLED_WAREHOUSE_CODE} readOnly />
                </div>
              </div>
              <div className="form-row">
                <div className="form-group">
                  <label>Kg hasil *</label>
                  <input type="number" min="0" step="0.001" value={millForm.milled_weight} onChange={(e) => setMillForm({ ...millForm, milled_weight: e.target.value })} required />
                </div>
                <div className="form-group">
                  <label>Ongkos giling / kg</label>
                  <input type="number" min="0" step="1" value={millForm.ongkos_giling_per_kg} onChange={(e) => setMillForm({ ...millForm, ongkos_giling_per_kg: e.target.value })} />
                </div>
              </div>
              <div className="dp-summary-box">
                <div className="dp-grid">
                  <div className="form-group">
                    <label>Total DP</label>
                    <input
                      type="text"
                      inputMode="numeric"
                      autoComplete="off"
                      value={millForm.jasa_dp_awal}
                      onChange={(e) => setMillForm({ ...millForm, jasa_dp_awal: formatIntegerRupiahInput(e.target.value) })}
                      placeholder="0"
                      className="dp-money-input"
                    />
                  </div>
                  <div className="form-group">
                    <label>Sisa DP</label>
                    <input
                      type="text"
                      inputMode="numeric"
                      autoComplete="off"
                      value={millForm.jasa_sisa_dp}
                      onChange={(e) => setMillForm({ ...millForm, jasa_sisa_dp: formatIntegerRupiahInput(e.target.value) })}
                      placeholder="0"
                      className="dp-money-input"
                    />
                  </div>
                </div>
                <small className="field-hint">
                  DP jasa giling dicatat di halaman yang sama dengan DP supplier gelondong.
                </small>
              </div>
              <div className="form-group">
                <label>Keterangan</label>
                <input type="text" value={millForm.information} onChange={(e) => setMillForm({ ...millForm, information: e.target.value })} />
              </div>
              <p className="acct-modal-hint">
                Susut {formatNumber(millCostPreview.susut)} kg · Ongkos {formatRp(millCostPreview.ongkosTotal)} · Transfer {formatRp(millCostPreview.transfer)} · HPP {formatRp(millCostPreview.hppPerKg)}/kg
              </p>
              <div className="form-actions">
                <button type="submit" className="btn-save-form" disabled={busyId === millItem.id}>Simpan ke gudang</button>
                <button type="button" className="btn-back" onClick={() => setMillItem(null)}>Batal</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  );
};

export default GelondongStock;
