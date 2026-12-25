import React, { useState, useEffect } from 'react';
import axios from 'axios';
import { useLanguage } from '../context/LanguageContext';
import {
  buildCalendarDateStr,
  formatDateDisplayId,
  getInitialCalendarDate,
  getJakartaToday,
} from '../utils/dateUtils';
import { exportHtmlAsImage, printHtmlDocument } from '../utils/exportDocumentImage';
import { overlayDismissProps } from '../utils/overlayDismiss';
import { buildSuratJalanHtml } from '../utils/suratJalanHtml';
import { buildInvoicePenjualanHtml } from '../utils/invoicePenjualanHtml';
import SearchableSelect from './SearchableSelect';
import './OutgoingStockCalendar.css';

interface OutgoingStockItem {
  id: number;
  customer_name: string;
  customer_address?: string;
  departure_date: string;
  account_name: string;
  nama_sopir?: string;
  jenis_kendaraan?: string;
  plat_nomor?: string;
  product_name: string;
  supplier_code?: string;
  weight: number;
  speleng?: number;
  quantity: number;
  buy_price: number;
  sell_price: number;
  revenue_before_fee: number;
  revenue_after_fee: number;
  payment_status: 'paid' | 'unpaid';
  information: string;
  dp_awal?: number;
  sisa_dp?: number;
  ongkos?: number;
  potongan_kualitas?: number;
  potongan_alasan?: string;
  tt_manual?: boolean | number;
  is_barter?: boolean | number;
  barter_id?: number | null;
  nota_uid?: string | null;
  created_by_name: string;
}

interface CustomerGroup {
  customer_name: string;
  account_name: string;
  nota_uid?: string | null;
  legacy_item_ids?: number[];
  items: OutgoingStockItem[];
  total_weight: number;
  total_quantity: number;
  total_revenue: number;
  is_barter?: boolean;
  barter_id?: number | null;
  is_direct_return_ship?: boolean;
}

interface CustomerMaster {
  id: number;
  customer_name: string;
  address?: string | null;
}

interface PaymentAccountMaster {
  id: number;
  account_name: string;
  bank_name: string;
  account_number: string;
  is_invoice?: boolean;
}

interface ProductType {
  id: number;
  name: string;
}

const getTonaseForDocument = (
  weight: number | string | undefined,
  speleng: number | string | undefined = 0
) => (parseFloat(String(weight ?? 0)) || 0) + (parseFloat(String(speleng ?? 0)) || 0);

const formatIntegerRupiahInput = (raw: string): string => {
  const digits = raw.replace(/\D/g, '');
  if (!digits) return '';
  const trimmed = digits.replace(/^0+(?=\d)/, '');
  const core = trimmed || '0';
  return core.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
};

const parseMoneyDisplayToNumber = (value: string): number => {
  const digits = value.replace(/\D/g, '');
  if (!digits) return 0;
  const n = Number(digits);
  return Number.isFinite(n) ? n : 0;
};

/** Tampilkan berat tanpa trailing .000 dari DECIMAL MySQL */
const formatWeightDisplay = (value: number | string | null | undefined): string => {
  const num = Number(value);
  if (!Number.isFinite(num)) return '0';
  return String(parseFloat(num.toFixed(3)));
};

const computeDpUsedFromNota = (dpAwal: number, sisaDp: number, totalGross: number) => {
  if (dpAwal <= 0) return 0;
  if (sisaDp >= 0 && sisaDp < dpAwal) {
    return dpAwal - sisaDp;
  }
  if (totalGross <= 0) return 0;
  return Math.min(dpAwal, totalGross);
};

const computeSisaDpFromNota = (dpAwal: number, totalGross: number) => {
  if (dpAwal <= 0) return 0;
  if (totalGross <= 0) return dpAwal;
  return Math.max(0, dpAwal - Math.min(dpAwal, totalGross));
};

const getRevenueAfterDp = (revenueBefore: number, totalGross: number, dpUsed: number) => {
  if (revenueBefore <= 0 || totalGross <= 0 || dpUsed <= 0) return revenueBefore;
  return revenueBefore - (revenueBefore / totalGross) * dpUsed;
};

const getNotaDpFromItems = (
  items: Array<{ dp_awal?: number; sisa_dp?: number; revenue_before_fee?: number }>
) => {
  const dpAwal = items.reduce((max, item) => Math.max(max, Number(item.dp_awal) || 0), 0);
  const sisaDp = items.reduce((max, item) => Math.max(max, Number(item.sisa_dp) || 0), 0);
  const totalGross = items.reduce((sum, item) => sum + (Number(item.revenue_before_fee) || 0), 0);
  const dpUsed = computeDpUsedFromNota(dpAwal, sisaDp, totalGross);
  return {
    dpAwal,
    sisaDp,
    totalGross,
    dpUsed,
    finalPayment: totalGross - dpUsed
  };
};

const buildNotaPenjualanHtml = (params: {
  notaNo: string;
  customerName: string;
  customerAddress: string;
  accountName: string;
  tanggalDisplay: string;
  items: Array<{
    product_name?: string;
    quantity?: number;
    weight?: number;
    speleng?: number;
    sell_price?: number;
    revenue_before_fee?: number;
  }>;
  dpAwal?: number;
  sisaDp?: number;
  potonganKualitas?: number;
}) => {
  const { notaNo, customerName, customerAddress, accountName, tanggalDisplay, items } = params;
  const notaDp = getNotaDpFromItems(
    items.map((item) => ({
      dp_awal: params.dpAwal,
      sisa_dp: params.sisaDp,
      revenue_before_fee: item.revenue_before_fee ?? (item.weight || 0) * (item.sell_price || 0)
    }))
  );
  const potongan = Math.max(0, Number(params.potonganKualitas) || 0);
  const afterPotongan = Math.max(0, notaDp.totalGross - potongan);
  const finalPayment = Math.max(0, afterPotongan - notaDp.dpUsed);

  const totalKarung = items.reduce((sum, item) => sum + (item.quantity || 0), 0);
  const totalBerat = items.reduce(
    (sum, item) => sum + getTonaseForDocument(item.weight, item.speleng),
    0
  );
  const totalJumlah = items.reduce(
    (sum, item) => sum + (Number(item.revenue_before_fee) || (item.weight || 0) * (item.sell_price || 0)),
    0
  );

  const rowsHtml = items.map((item, idx) => {
    const berat = getTonaseForDocument(item.weight, item.speleng);
    const harga = item.sell_price || 0;
    const jumlah = Number(item.revenue_before_fee) || (item.weight || 0) * harga;
    return `
      <tr>
        <td>${idx + 1}</td>
        <td>${item.product_name || '-'}</td>
        <td>${item.quantity || 0}</td>
        <td>${berat.toLocaleString('id-ID')}</td>
        <td>Rp ${harga.toLocaleString('id-ID')}</td>
        <td>Rp ${jumlah.toLocaleString('id-ID')}</td>
      </tr>
    `;
  }).join('');

  const adjustmentRowsHtml = `
    ${potongan > 0 ? `
    <tr class="summary">
      <td colspan="5">Potongan Kualitas</td>
      <td>Rp ${potongan.toLocaleString('id-ID')}</td>
    </tr>
    ` : ''}
    ${notaDp.dpUsed > 0 ? `
    <tr class="summary">
      <td colspan="5">DP Customer (dipakai)</td>
      <td>Rp ${notaDp.dpUsed.toLocaleString('id-ID')}</td>
    </tr>
    ` : ''}
    ${(potongan > 0 || notaDp.dpUsed > 0) ? `
    <tr class="summary">
      <td colspan="5"><strong>Total Dibayar Customer</strong></td>
      <td><strong>Rp ${finalPayment.toLocaleString('id-ID')}</strong></td>
    </tr>
    ` : ''}
  `;

  return `
    <!DOCTYPE html>
    <html>
    <head>
      <title>Nota Penjualan</title>
      <style>
        body { font-family: Arial, sans-serif; padding: 20px; }
        .header { text-align: center; margin-bottom: 20px; }
        .header h1 { font-size: 24px; font-weight: bold; margin: 0; }
        .header .no-nota { font-size: 14px; margin-top: 5px; }
        .recipient { text-align: right; margin-bottom: 20px; }
        .date { text-align: right; margin-bottom: 20px; }
        table { width: 100%; border-collapse: collapse; margin-bottom: 20px; }
        table th { background-color: #3b82f6; color: white; padding: 10px; text-align: left; }
        table td { padding: 8px; border: 1px solid #ddd; }
        .summary { font-weight: bold; background-color: #f0f0f0; }
        .footer { margin-top: 30px; display: flex; justify-content: space-between; }
        .footer-left { width: 40%; }
        .footer-right { width: 40%; text-align: right; }
      </style>
    </head>
    <body>
      <div class="header">
        <h1>NOTA PENJUALAN</h1>
        <div class="no-nota">No.${notaNo}</div>
      </div>
      <div class="recipient">
        <strong>Kepada Yth.</strong><br>
        ${customerName}<br>
        ${customerAddress || '-'}
      </div>
      <div class="date">${tanggalDisplay}</div>
      <table>
        <thead>
          <tr>
            <th>No</th>
            <th>Nama Barang</th>
            <th>Jumlah Karung</th>
            <th>Total Berat</th>
            <th>Harga Jual</th>
            <th>Jumlah</th>
          </tr>
        </thead>
        <tbody>
          ${rowsHtml}
          <tr class="summary">
            <td colspan="2">Jumlah</td>
            <td>${totalKarung.toLocaleString('id-ID')}</td>
            <td>${totalBerat.toLocaleString('id-ID')}</td>
            <td></td>
            <td>Rp ${totalJumlah.toLocaleString('id-ID')}</td>
          </tr>
          ${adjustmentRowsHtml}
        </tbody>
      </table>
      <div class="footer">
        <div class="footer-left">
          <strong>Yang Menerima</strong><br><br><br>
          (_________________)
        </div>
        <div class="footer-right">
          <strong>Hormat kami</strong><br><br><br>
          (${accountName || '_________________'})
        </div>
      </div>
    </body>
    </html>
  `;
};

const emptyFormItem = () => ({
  id: undefined as number | undefined,
  product_name: '',
  supplier_code: '',
  selected_supplier_codes: [] as string[],
  code_allocations: {} as Record<string, { take_weight: string; take_karung: string; buy_price: string; cut_done: boolean }>,
  arrival_date: '',
  weight: '',
  speleng: '',
  quantity: '',
  jumlah_karung: '',
  buy_price: '',
  sell_price: '',
  revenue_before_fee: '',
  revenue_after_fee: '',
  payment_status: 'unpaid' as 'paid' | 'unpaid',
  information: '',
  stock_cut: false
});

const emptyBarterInItem = () => ({
  product_name: '',
  weight: '',
  quantity: '',
  price: '',
});

const OutgoingStockCalendar: React.FC = () => {
  const { t } = useLanguage();
  const [currentDate, setCurrentDate] = useState(getInitialCalendarDate());
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const [customers, setCustomers] = useState<CustomerGroup[]>([]);
  const [selectedCustomer, setSelectedCustomer] = useState<string | null>(null);
  const [selectedNotaGroup, setSelectedNotaGroup] = useState<CustomerGroup | null>(null);
  const [customerItems, setCustomerItems] = useState<OutgoingStockItem[]>([]);
  const [showNewForm, setShowNewForm] = useState(false);
  const [loading, setLoading] = useState(false);
  const [datesWithData, setDatesWithData] = useState<Set<string>>(new Set());
  const [editingItem, setEditingItem] = useState<OutgoingStockItem | null>(null);
  const [editingCustomerContext, setEditingCustomerContext] = useState<{
    date: string;
    originalCustomerName: string;
    originalItemIds: number[];
    nota_uid?: string | null;
  } | null>(null);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [customerToDelete, setCustomerToDelete] = useState<CustomerGroup | null>(null);
  const [editFormData, setEditFormData] = useState({
    product_name: '',
    weight: '',
    quantity: '',
    buy_price: '',
    sell_price: '',
    revenue_before_fee: '',
    revenue_after_fee: '',
    payment_status: 'unpaid' as 'paid' | 'unpaid',
    information: ''
  });

  const openRekapStok = async () => {
    try {
      const month = currentDate.getMonth() + 1;
      const year = currentDate.getFullYear();
      const response = await axios.get('/api/purchasing/rekap-stok', {
        params: { month, year },
        responseType: 'text',
      });

      const monthLabel = String(month).padStart(2, '0');
      await exportHtmlAsImage(response.data, `rekap-stok-${year}-${monthLabel}`);
    } catch (error) {
      console.error('Error downloading rekap stok:', error);
      setToast({ message: 'Gagal mengunduh PNG rekap stok', type: 'error' });
    }
  };

  const openRekapPenjualan = async () => {
    const previewWindow = window.open('', '_blank');
    if (!previewWindow) {
      setToast({
        message: 'Browser memblokir jendela pratinjau. Izinkan pop-up untuk aplikasi ini.',
        type: 'error',
      });
      return;
    }

    previewWindow.document.write(`
      <!DOCTYPE html>
      <html>
        <head><title>Menyiapkan Rekap Penjualan...</title></head>
        <body style="font-family:Arial,sans-serif;display:flex;align-items:center;justify-content:center;height:100vh;margin:0;background:#f3f4f6;color:#374151;">
          <p>Menyiapkan pratinjau PDF...</p>
        </body>
      </html>
    `);
    previewWindow.document.close();

    try {
      const month = currentDate.getMonth() + 1;
      const year = currentDate.getFullYear();
      const response = await axios.get('/api/sales/rekap-penjualan/pdf', {
        params: { month, year },
        responseType: 'blob',
      });

      const monthLabel = String(month).padStart(2, '0');
      const filename = `rekap-penjualan-${year}-${monthLabel}.pdf`;
      const url = window.URL.createObjectURL(new Blob([response.data], { type: 'application/pdf' }));

      previewWindow.document.open();
      previewWindow.document.write(`
        <!DOCTYPE html>
        <html>
          <head>
            <meta charset="utf-8" />
            <title>Pratinjau Rekap Penjualan</title>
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
              <h1>Pratinjau Rekap Penjualan ${monthLabel}/${year}</h1>
              <a class="download" href="${url}" download="${filename}">Download PDF</a>
            </div>
            <iframe src="${url}" title="Pratinjau Rekap Penjualan"></iframe>
          </body>
        </html>
      `);
      previewWindow.document.close();

      previewWindow.addEventListener('beforeunload', () => {
        window.URL.revokeObjectURL(url);
      });
    } catch (error) {
      console.error('Error previewing rekap penjualan:', error);
      previewWindow.close();
      setToast({ message: 'Gagal membuka pratinjau PDF rekap penjualan', type: 'error' });
    }
  };
  const [stockOptions, setStockOptions] = useState<{ [key: number]: any[] }>({});
  const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' } | null>(null);
  const [openSupplierDropdown, setOpenSupplierDropdown] = useState<number | null>(null);
  const [supplierSearchByRow, setSupplierSearchByRow] = useState<{ [key: number]: string }>({});
  const [addStockModal, setAddStockModal] = useState<{
    rowIndex: number;
    supplierCode: string;
    incomingStockId: number;
    goodsName: string;
    weight: string;
    jumlah_karung: string;
  } | null>(null);
  const [addStockSaving, setAddStockSaving] = useState(false);
  const [uncodedDraftByRow, setUncodedDraftByRow] = useState<{
    [key: number]: { weight: string; karung: string };
  }>({});
  const [uncodedSavingRow, setUncodedSavingRow] = useState<number | null>(null);
  const [suratJalanData, setSuratJalanData] = useState({
    nama_sopir: '',
    jenis_kendaraan: '',
    plat_nomor: ''
  });
  const [masterCustomers, setMasterCustomers] = useState<CustomerMaster[]>([]);
  const [masterPaymentAccounts, setMasterPaymentAccounts] = useState<PaymentAccountMaster[]>([]);
  const [productTypes, setProductTypes] = useState<ProductType[]>([]);

  // Form state for new input
  const [formData, setFormData] = useState({
    customer_name: '',
    customer_address: '',
    departure_date: '',
    account_name: '',
    is_barter: false,
    dp_awal: '',
    sisa_dp: '',
    ongkos_kirim: '',
    items: [emptyFormItem()]
  });
  const [barterInItems, setBarterInItems] = useState([emptyBarterInItem()]);
  const [linkedBarterId, setLinkedBarterId] = useState<number | null>(null);

  useEffect(() => {
    fetchDatesWithData();
    fetchMasterData();
    fetchProductTypes();
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 2000);
    return () => clearTimeout(timer);
  }, [toast]);

  useEffect(() => {
    if (selectedDate) {
      fetchCustomersByDate(selectedDate);
    }
  }, [selectedDate]);

  useEffect(() => {
    if (selectedDate && selectedCustomer) {
      fetchCustomerItems(selectedDate, selectedCustomer, selectedNotaGroup || undefined);
    }
  }, [selectedDate, selectedCustomer, selectedNotaGroup]);

  useEffect(() => {
    if (showNewForm || editingItem) {
      fetchMasterData();
    }
  }, [showNewForm, editingItem]);

  const fetchDatesWithData = async () => {
    try {
      const response = await axios.get('/api/sales/outgoing-stock/dates');
      const dates = new Set<string>(
        (response.data.data || [])
          .map((value: string) => String(value || '').slice(0, 10))
          .filter(Boolean)
      );
      setDatesWithData(dates);
    } catch (error: any) {
      console.error('Error fetching dates:', error);
      alert(error.response?.data?.error || 'Gagal memuat tanggal stok keluar');
    }
  };

  const fetchMasterData = async () => {
    try {
      const [customersRes, accountsRes] = await Promise.all([
        axios.get('/api/sales/customers'),
        axios.get('/api/sales/payment-accounts')
      ]);
      setMasterCustomers(customersRes.data.data || []);
      setMasterPaymentAccounts(accountsRes.data.data || []);
    } catch (error) {
      console.error('Error fetching master data:', error);
    }
  };

  const fetchProductTypes = async () => {
    try {
      const response = await axios.get('/api/sales/product-types');
      setProductTypes(response.data.data || []);
    } catch (error) {
      console.error('Error fetching product types:', error);
      setProductTypes([]);
    }
  };

  const handleCustomerSelect = async (customerName: string) => {
    const selected = masterCustomers.find((c) => c.customer_name === customerName);

    let dpAwal = '';
    let sisaDp = '';
    if (!editingItem && customerName) {
      try {
        const response = await axios.get(
          `/api/sales/customer-dp/total/${encodeURIComponent(customerName)}`
        );
        const totalDp = Number(response.data.remaining ?? response.data.total_dp) || 0;
        if (totalDp > 0) {
          const formatted = formatIntegerRupiahInput(String(Math.round(totalDp)));
          dpAwal = formatted;
          sisaDp = formatted;
        }
      } catch (error) {
        console.error('Error fetching customer DP total:', error);
      }
    }

    setFormData({
      ...formData,
      customer_name: customerName,
      customer_address: selected?.address || '',
      dp_awal: editingItem ? formData.dp_awal : dpAwal,
      sisa_dp: editingItem ? formData.sisa_dp : sisaDp
    });
  };

  const calculateTotalAmount = () => {
    return formData.items.reduce((sum, item) => {
      if (!item.product_name) return sum;
      return sum + (parseFloat(item.revenue_after_fee) || 0);
    }, 0);
  };

  const computeAutoSisaDpNumber = () => {
    const dpAwal = parseMoneyDisplayToNumber(formData.dp_awal);
    const totalAmount = calculateTotalAmount();
    return computeSisaDpFromNota(dpAwal, totalAmount);
  };

  const calculateFinalPayment = () => {
    const dpAwal = parseMoneyDisplayToNumber(formData.dp_awal);
    const totalAmount = calculateTotalAmount();
    const dpUsed = computeDpUsedFromNota(dpAwal, computeAutoSisaDpNumber(), totalAmount);
    return totalAmount - dpUsed;
  };

  const applyDpToItemsForSave = (
    items: typeof formData.items,
    dpAwal: number,
    sisaDp: number
  ) => {
    const grossItems = items.filter((item) => item.product_name && item.product_name.trim() !== '');
    const totalGross = grossItems.reduce(
      (sum, item) => sum + (parseFloat(item.revenue_before_fee) || 0),
      0
    );
    const dpUsed = computeDpUsedFromNota(dpAwal, sisaDp, totalGross);

    return items.map((item) => {
      if (!item.product_name || !item.product_name.trim()) return item;
      const before = parseFloat(item.revenue_before_fee) || 0;
      const after = getRevenueAfterDp(before, totalGross, dpUsed);
      return {
        ...item,
        revenue_before_fee: before.toString(),
        revenue_after_fee: after.toString()
      };
    });
  };

  const handleDpFieldChange = (field: 'dp_awal' | 'sisa_dp' | 'ongkos_kirim', raw: string) => {
    setFormData({ ...formData, [field]: formatIntegerRupiahInput(raw) });
  };

  const fetchCustomersByDate = async (date: string) => {
    setLoading(true);
    try {
      const response = await axios.get(`/api/sales/outgoing-stock/by-date/${date}`);
      setCustomers(response.data.data || []);
      setSelectedCustomer(null);
      setSelectedNotaGroup(null);
      setCustomerItems([]);
    } catch (error) {
      console.error('Error fetching customers:', error);
      setCustomers([]);
    } finally {
      setLoading(false);
    }
  };

  const fetchCustomerItems = async (date: string, customer: string, group?: CustomerGroup) => {
    setLoading(true);
    try {
      const query = group ? buildNotaQuery(group) : '';
      const response = await axios.get(
        `/api/sales/outgoing-stock/by-date-customer/${date}/${encodeURIComponent(customer)}${query}`
      );
      setCustomerItems(response.data.data || []);
    } catch (error) {
      console.error('Error fetching customer items:', error);
      setCustomerItems([]);
    } finally {
      setLoading(false);
    }
  };

  const handleDateClick = (dateStr: string) => {
    setSelectedDate(dateStr);
    setSelectedCustomer(null);
    setSelectedNotaGroup(null);
    setCustomerItems([]);
  };

  const handleCustomerClick = (customer: CustomerGroup) => {
    setSelectedCustomer(customer.customer_name);
    setSelectedNotaGroup(customer);
  };

  const handleBackToCalendar = () => {
    setSelectedDate(null);
    setSelectedCustomer(null);
    setSelectedNotaGroup(null);
    setCustomerItems([]);
    setCustomers([]);
  };

  const handleBackToCustomers = () => {
    setSelectedCustomer(null);
    setCustomerItems([]);
  };

  const getSupplierCodeFromKey = (key: string) => String(key || '').split('@@')[0] || '';

  /** Potong teks kode agar muat di slot; jika kepanjangan tambahkan "....." di akhir. */
  /** H.Beli tanpa desimal: ada pecahan → dibulatkan ke atas (11.111,111 → 11.112). */
  const ceilBuyPrice = (value: number | string | null | undefined) => {
    const n = typeof value === 'number'
      ? value
      : parseFloat(String(value || '').replace(',', '.'));
    if (!Number.isFinite(n) || n <= 0) return 0;
    return Math.ceil(n - 1e-9); // toleransi floating point
  };

  /** Tampilkan kode dipotong hanya di UI; penyimpanan tetap utuh. */
  const truncateSupplierCodeSlot = (value: string, maxLen = 28) => {
    const text = String(value || '').trim();
    if (!text || text.length <= maxLen) return text;
    const suffix = '…..';
    const keep = Math.max(0, maxLen - suffix.length);
    return `${text.slice(0, keep)}${suffix}`;
  };

  /** Gabung semua kode untuk disimpan — jangan potong (kolom TEXT). */
  const joinSupplierCodesForSave = (codes: string[]) => {
    return codes.map(getSupplierCodeFromKey).filter(Boolean).join(',');
  };

  const buildLotCutsForSave = (
    item: { selected_supplier_codes?: string[]; code_allocations?: Record<string, { take_weight: string; take_karung: string }> },
    options: any[] = []
  ) => {
    const codes = item.selected_supplier_codes || [];
    const cuts: Array<{
      incoming_stock_id: number | null;
      incoming_stock_ids: number[];
      code: string;
      weight: number;
      karung: number;
    }> = [];

    codes.forEach((key) => {
      const alloc = item.code_allocations?.[key];
      const stock = findStockByKey(options, key);
      const weight = parseFloat(String(alloc?.take_weight ?? '').replace(',', '.'));
      const karung = parseInt(String(alloc?.take_karung ?? ''), 10);
      const code = getSupplierCodeFromKey(key) || String(stock?.supplier_code || '').trim();
      if (!code || !Number.isFinite(weight) || weight <= 0) return;
      const rawIds = Array.isArray(stock?.incoming_stock_ids) && stock.incoming_stock_ids.length > 0
        ? stock.incoming_stock_ids
        : (Number(stock?.incoming_stock_id) > 0 ? [stock.incoming_stock_id] : []);
      const ids = rawIds
        .map((id: number) => Number(id))
        .filter((id: number) => Number.isInteger(id) && id > 0);
      cuts.push({
        incoming_stock_id: ids[0] || null,
        incoming_stock_ids: ids,
        code,
        weight,
        karung: Number.isFinite(karung) && karung > 0 ? karung : 0,
      });
    });

    return cuts;
  };

  const createNotaUid = () => {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID();
    }
    return `nota-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  };

  const buildNotaQuery = (customer: CustomerGroup) => {
    const params = new URLSearchParams();
    // Kunci sama Tagihan: customer + tanggal + akun
    if (customer.account_name) {
      params.set('account_name', String(customer.account_name));
    } else if (customer.nota_uid && !String(customer.nota_uid).startsWith('legacy:')) {
      params.set('nota_uid', String(customer.nota_uid));
    } else if (customer.legacy_item_ids && customer.legacy_item_ids.length > 0) {
      params.set('ids', customer.legacy_item_ids.join(','));
    } else if (customer.items?.length) {
      params.set('ids', customer.items.map((it) => it.id).filter(Boolean).join(','));
    }
    const q = params.toString();
    return q ? `?${q}` : '';
  };

  /** Kode + lot id: AGS-20 Juli ≠ AGS-20 Agustus. Duplikat kode+tgl digabung di API. */
  const getLotKey = (stock: any) => {
    const supplierCode = String(stock?.supplier_code || '').trim();
    const incomingId = Number(stock?.incoming_stock_id);
    if (supplierCode && Number.isFinite(incomingId) && incomingId > 0) {
      return `${supplierCode}@@${incomingId}`;
    }
    if (supplierCode) {
      const arrival = String(stock?.arrival_date || '').slice(0, 10);
      return arrival ? `${supplierCode}@@${arrival}` : supplierCode;
    }
    if (Number.isFinite(incomingId) && incomingId > 0) {
      return `@@${incomingId}`;
    }
    return '';
  };
  const findStockByKey = (options: any[] = [], key: string) => {
    const exact = options.find((opt: any) => getLotKey(opt) === key);
    if (exact) return exact;
    const supplierCode = getSupplierCodeFromKey(key);
    if (!supplierCode) return undefined;
    const matches = options.filter(
      (opt: any) => String(opt?.supplier_code || '').trim() === supplierCode
    );
    // Hanya fallback jika unik — hindari ambil lot Juli saat maksud Agustus
    return matches.length === 1 ? matches[0] : undefined;
  };

  const resolveSelectedCodesToLotKeys = (codes: string[], options: any[] = []) => {
    return codes.map((code) => {
      const plain = getSupplierCodeFromKey(code);
      const exactLot = options.find((opt: any) => getLotKey(opt) === code);
      if (exactLot) return getLotKey(exactLot);

      const matches = options.filter(
        (opt: any) => String(opt?.supplier_code || '').trim() === plain
      );
      if (matches.length === 1) return getLotKey(matches[0]);
      return plain;
    });
  };

  const loadStockOptionsForEditItems = async (
    items: Array<{ product_name?: string; selected_supplier_codes?: string[]; supplier_code?: string }>
  ) => {
    const nextOptions: { [key: number]: any[] } = {};
    const resolvedSelections: string[][] = [];

    await Promise.all(
      items.map(async (item, index) => {
        const productName = String(item.product_name || '').trim();
        if (!productName) {
          nextOptions[index] = [];
          resolvedSelections[index] = item.selected_supplier_codes || [];
          return;
        }

        try {
          const response = await axios.get(`/api/sales/stock-info/${encodeURIComponent(productName)}`);
          const stockInfo = response.data.data || [];
          nextOptions[index] = stockInfo;
          const currentCodes =
            (item.selected_supplier_codes && item.selected_supplier_codes.length > 0)
              ? item.selected_supplier_codes
              : String(item.supplier_code || '')
                  .split(',')
                  .map((code) => code.trim())
                  .filter(Boolean);
          resolvedSelections[index] = resolveSelectedCodesToLotKeys(currentCodes, stockInfo);
        } catch (error) {
          console.error('Error loading stock options for edit row:', error);
          nextOptions[index] = [];
          resolvedSelections[index] = item.selected_supplier_codes || [];
        }
      })
    );

    setStockOptions(nextOptions);
    return resolvedSelections;
  };

  const populateFormFromCustomerItems = async (
    customerName: string,
    date: string,
    items: OutgoingStockItem[],
  ) => {
    const firstItem = items[0];
    let dpAwalNum = Number(firstItem?.dp_awal) || 0;
    const savedSisaDp = Number(firstItem?.sisa_dp);
    let sisaDpNum = Number.isFinite(savedSisaDp) ? savedSisaDp : 0;
    const ongkosKirimNum = Math.max(
      ...items.map((item) => Number(item.ongkos) || 0),
      0
    );

    try {
      if (dpAwalNum <= 0) {
        const response = await axios.get(
          `/api/sales/customer-dp/total/${encodeURIComponent(customerName)}`,
        );
        const totalDp = Number(response.data.remaining ?? response.data.total_dp) || 0;
        if (totalDp > 0) {
          dpAwalNum = totalDp;
        }
      }
    } catch (error) {
      console.error('Error fetching customer DP for edit form:', error);
    }

    const mappedItems = items.map((item) => {
      const codes = String(item.supplier_code || '')
        .split(',')
        .map((code) => code.trim())
        .filter(Boolean);
      return {
        id: item.id,
        product_name: item.product_name,
        supplier_code: codes.join(','),
        selected_supplier_codes: codes,
        code_allocations: {},
        arrival_date: '',
        weight: String(item.weight),
        speleng: String(item.speleng ?? 0),
        quantity: String(item.quantity),
        jumlah_karung: String(item.quantity),
        buy_price: (() => {
          const c = ceilBuyPrice(item.buy_price);
          return c > 0 ? String(c) : '';
        })(),
        sell_price: String(item.sell_price),
        revenue_before_fee: String(item.revenue_before_fee),
        revenue_after_fee: String(item.revenue_after_fee),
        payment_status: item.payment_status,
        information: item.information || '',
        stock_cut: true,
      };
    });

    if (items.some((item) => String(item.supplier_code || '').includes('.....'))) {
      setToast({
        message: 'Beberapa kode sempat terpotong saat simpan lama. Cek ulang kode (mis. BB-31) lalu Update.',
        type: 'error',
      });
    }

    const resolvedSelections = await loadStockOptionsForEditItems(mappedItems);
    const itemsWithResolvedCodes = mappedItems.map((item, index) => {
      const codes = resolvedSelections[index] || item.selected_supplier_codes || [];
      return {
        ...item,
        selected_supplier_codes: codes,
        supplier_code: codes.map(getSupplierCodeFromKey).join(','),
      };
    });

    setFormData({
      customer_name: customerName,
      customer_address: firstItem.customer_address || '',
      departure_date: date,
      account_name: firstItem.account_name || '',
      is_barter: Boolean(firstItem.is_barter) || Boolean(firstItem.barter_id) || items.some((it) => it.is_barter || it.barter_id),
      dp_awal: formatIntegerRupiahInput(String(Math.round(dpAwalNum))),
      sisa_dp: formatIntegerRupiahInput(String(Math.round(sisaDpNum))),
      ongkos_kirim: formatIntegerRupiahInput(String(Math.round(ongkosKirimNum))),
      items: itemsWithResolvedCodes,
    });
    setSuratJalanData({
      nama_sopir: firstItem.nama_sopir || '',
      jenis_kendaraan: firstItem.jenis_kendaraan || '',
      plat_nomor: firstItem.plat_nomor || '',
    });

    const barterId =
      Number(firstItem.barter_id) ||
      items.map((it) => Number(it.barter_id)).find((id) => Number.isFinite(id) && id > 0) ||
      null;
    setLinkedBarterId(barterId || null);
    if (barterId) {
      try {
        const barterRes = await axios.get(`/api/sales/barter/${barterId}`);
        const inRows = (barterRes.data?.data?.items || []).filter(
          (it: any) => String(it.direction) === 'in'
        );
        if (inRows.length > 0) {
          setBarterInItems(
            inRows.map((it: any) => ({
              product_name: String(it.product_name || ''),
              weight: String(it.weight ?? ''),
              quantity: String(it.quantity ?? ''),
              price: String(it.price ?? ''),
            }))
          );
        } else {
          setBarterInItems([emptyBarterInItem()]);
        }
      } catch (error) {
        console.error('Error loading barter in items:', error);
        setBarterInItems([emptyBarterInItem()]);
      }
    } else if (
      Boolean(firstItem.is_barter) ||
      items.some((it) => it.is_barter)
    ) {
      setBarterInItems([emptyBarterInItem()]);
    } else {
      setBarterInItems([emptyBarterInItem()]);
    }
  };

  const handleEditCustomer = async (customer: CustomerGroup, e: React.MouseEvent) => {
    e.stopPropagation();
    if (!selectedDate) return;

    try {
      const response = await axios.get(
        `/api/sales/outgoing-stock/by-date-customer/${selectedDate}/${encodeURIComponent(customer.customer_name)}${buildNotaQuery(customer)}`,
      );
      const items: OutgoingStockItem[] = response.data.data || [];
      if (items.length === 0) {
        alert('Tidak ada data untuk diedit');
        return;
      }

      await populateFormFromCustomerItems(customer.customer_name, selectedDate, items);
      setEditingCustomerContext({
        date: selectedDate,
        originalCustomerName: customer.customer_name,
        originalItemIds: items.map((item) => item.id),
        nota_uid: customer.nota_uid && !String(customer.nota_uid).startsWith('legacy:')
          ? customer.nota_uid
          : (items.find((it: any) => it.nota_uid)?.nota_uid || null),
      });
      setEditingItem(null);
      setShowNewForm(true);
    } catch (error: any) {
      console.error('Error loading customer for edit:', error);
      alert(error.response?.data?.error || 'Error memuat data customer');
    }
  };

  const handleDeleteCustomer = (customer: CustomerGroup) => {
    setCustomerToDelete(customer);
    setShowDeleteConfirm(true);
  };

  const handleDeleteConfirm = async () => {
    if (!customerToDelete || !selectedDate) return;

    try {
      const encodedCustomer = encodeURIComponent(customerToDelete.customer_name);
      await axios.delete(
        `/api/sales/outgoing-stock/by-date-customer/${selectedDate}/${encodedCustomer}${buildNotaQuery(customerToDelete)}`
      );

      await fetchCustomersByDate(selectedDate);
      await fetchDatesWithData();

      setShowDeleteConfirm(false);
      setCustomerToDelete(null);
      setToast({ message: 'Data berhasil dihapus', type: 'success' });
    } catch (error: any) {
      console.error('Error deleting customer data:', error);
      alert(error.response?.data?.error || 'Error menghapus data');
      setShowDeleteConfirm(false);
      setCustomerToDelete(null);
    }
  };

  const handleDeleteCancel = () => {
    setShowDeleteConfirm(false);
    setCustomerToDelete(null);
  };

  const handleAddRow = () => {
    const newIndex = formData.items.length;
    setFormData({
      ...formData,
      items: [...formData.items, emptyFormItem()]
    });
    setStockOptions({ ...stockOptions, [newIndex]: [] });
  };

  const handleRemoveRow = (index: number) => {
    const newItems = formData.items.filter((_, i) => i !== index);
    setFormData({ ...formData, items: newItems });
    if (openSupplierDropdown === index) {
      setOpenSupplierDropdown(null);
    }
  };

  const recalculateRowFromAllocations = (item: typeof formData.items[0], options: any[] = []) => {
    const codes = item.selected_supplier_codes || [];
    let totalWeight = 0;
    let totalKarung = 0;
    let totalPrice = 0;
    let allCut = codes.length > 0;

    codes.forEach((code) => {
      const alloc = item.code_allocations?.[code];
      if (!alloc) {
        allCut = false;
        return;
      }
      if (!alloc.cut_done) {
        allCut = false;
      }

      const weight = parseFloat(alloc.take_weight) || 0;
      const karung = parseInt(alloc.take_karung, 10) || 0;
      const stock = findStockByKey(options, code);
      const buyPrice = parseFloat(alloc.buy_price) || parseFloat(stock?.buy_price) || 0;

      totalWeight += weight;
      totalKarung += karung;
      if (weight > 0 && buyPrice > 0) {
        totalPrice += weight * buyPrice;
      }
    });

    const sellPrice = parseFloat(item.sell_price) || 0;
    const avgBuyPrice = totalWeight > 0 && totalPrice > 0
      ? ceilBuyPrice(totalPrice / totalWeight)
      : 0;
    const revenue = totalWeight * sellPrice;

    return {
      ...item,
      weight: totalWeight > 0 ? totalWeight.toString() : '',
      quantity: totalKarung > 0 ? totalKarung.toString() : '',
      jumlah_karung: totalKarung > 0 ? totalKarung.toString() : '',
      buy_price: avgBuyPrice > 0 ? String(avgBuyPrice) : '',
      revenue_before_fee: revenue.toString(),
      revenue_after_fee: revenue.toString(),
      stock_cut: allCut
    };
  };

  const applySelectedSupplierCodes = (index: number, selectedCodes: string[]) => {
    const options = stockOptions[index] || [];
    const newItems = [...formData.items];
    const currentItem = newItems[index];
    const newAllocations = { ...(currentItem.code_allocations || {}) };

    Object.keys(newAllocations).forEach((code) => {
      if (!selectedCodes.includes(code)) {
        delete newAllocations[code];
      }
    });

    selectedCodes.forEach((code) => {
      if (!newAllocations[code]) {
        const stock = findStockByKey(options, code);
        newAllocations[code] = {
          take_weight: stock?.weight != null ? formatWeightDisplay(stock.weight) : '',
          take_karung: stock?.jumlah_karung > 0 ? String(stock.jumlah_karung) : '',
          buy_price: stock?.buy_price != null && Number(stock.buy_price) > 0
            ? String(ceilBuyPrice(stock.buy_price))
            : '',
          cut_done: false
        };
      }
    });

    newItems[index] = recalculateRowFromAllocations({
      ...currentItem,
      selected_supplier_codes: selectedCodes,
      supplier_code: selectedCodes.map(getSupplierCodeFromKey).join(','),
      code_allocations: newAllocations,
      arrival_date: selectedCodes.length === 1
        ? (findStockByKey(options, selectedCodes[0])?.arrival_date || '')
        : ''
    }, options);

    setFormData({ ...formData, items: newItems });
  };

  const formatDateDisplay = (dateStr: string) => {
    if (!dateStr) return '';
    const [year, month, day] = dateStr.split('-');
    if (!year || !month || !day) return dateStr;
    const monthNames = [
      'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
      'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'
    ];
    const monthIdx = Math.max(0, Math.min(11, parseInt(month, 10) - 1));
    return `${parseInt(day, 10)} ${monthNames[monthIdx]} ${year}`;
  };

  const formatSuratJalanNumber = (dateStr: string, noteNumber: number) => {
    if (!dateStr) return `-`;
    const [year, month, day] = dateStr.split('-');
    return `${day}${month}${year}-${noteNumber}`;
  };

  const getPreviewNoteNumber = (dateStr: string) => {
    const key = `sales-note-count-${dateStr}`;
    const current = parseInt(localStorage.getItem(key) || '0', 10);
    return current + 1;
  };

  const incrementSavedNoteNumber = (dateStr: string) => {
    const key = `sales-note-count-${dateStr}`;
    const current = parseInt(localStorage.getItem(key) || '0', 10);
    localStorage.setItem(key, String(current + 1));
  };

  const handlePrintSuratJalan = async () => {
    if (!formData.departure_date) {
      setToast({ message: 'Tanggal keberangkatan wajib diisi sebelum print', type: 'error' });
      return;
    }
    if (!formData.customer_name.trim()) {
      setToast({ message: 'Nama customer wajib diisi sebelum print', type: 'error' });
      return;
    }

    const printableItems = formData.items.filter((item) => item.product_name && item.product_name.trim() !== '');
    if (printableItems.length === 0) {
      setToast({ message: 'Tambahkan minimal 1 barang sebelum print', type: 'error' });
      return;
    }

    const noteNumber = getPreviewNoteNumber(formData.departure_date);
    const suratJalanNo = formatSuratJalanNumber(formData.departure_date, noteNumber);
    const tanggalDisplay = formatDateDisplay(formData.departure_date);

    const suratJalanHtml = buildSuratJalanHtml({
      suratJalanNo,
      tanggalDisplay,
      customerName: formData.customer_name,
      customerAddress: formData.customer_address,
      accountName: formData.account_name,
      jenisKendaraan: suratJalanData.jenis_kendaraan,
      platNomor: suratJalanData.plat_nomor,
      copiesPerPage: 1,
      items: printableItems.map((item) => ({
        product_name: item.product_name,
        quantity: item.quantity,
        weight: item.weight,
        speleng: item.speleng,
        information: item.information,
      })),
    });

    try {
      await printHtmlDocument(suratJalanHtml);
    } catch (error: any) {
      setToast({
        message: error?.message || 'Gagal mencetak surat jalan',
        type: 'error',
      });
    }
  };

  const handlePrintNotaPenjualan = async () => {
    if (!formData.departure_date) {
      setToast({ message: 'Tanggal keberangkatan wajib diisi sebelum print', type: 'error' });
      return;
    }
    if (!formData.customer_name.trim()) {
      setToast({ message: 'Nama customer wajib diisi sebelum print', type: 'error' });
      return;
    }

    const printableItems = formData.items.filter((item) => item.product_name && item.product_name.trim() !== '');
    if (printableItems.length === 0) {
      setToast({ message: 'Tambahkan minimal 1 barang sebelum print', type: 'error' });
      return;
    }

    const noteNumber = getPreviewNoteNumber(formData.departure_date);
    const notaNo = formatSuratJalanNumber(formData.departure_date, noteNumber);
    const tanggalDisplay = formatDateDisplay(formData.departure_date);
    const dpAwal = parseMoneyDisplayToNumber(formData.dp_awal);
    const sisaDp = computeAutoSisaDpNumber();

    const selectedAccount = masterPaymentAccounts.find(
      (account) => account.account_name === formData.account_name
    );
    const useInvoice = Boolean(selectedAccount?.is_invoice);

    const documentHtml = useInvoice
      ? buildInvoicePenjualanHtml({
          notaNo,
          customerName: formData.customer_name,
          customerAddress: formData.customer_address,
          date: formData.departure_date,
          bankName: selectedAccount?.bank_name || '',
          accountNumber: selectedAccount?.account_number || '',
          accountName: formData.account_name,
          items: printableItems.map((item) => {
            const volume = (parseFloat(item.weight) || 0) + (parseFloat(item.speleng) || 0);
            const harga = parseFloat(item.sell_price) || 0;
            return {
              product_name: item.product_name,
              volume_kg: volume,
              harga,
              jumlah: parseFloat(item.revenue_before_fee) || volume * harga,
            };
          }),
        })
      : buildNotaPenjualanHtml({
          notaNo,
          customerName: formData.customer_name,
          customerAddress: formData.customer_address,
          accountName: formData.account_name,
          tanggalDisplay,
          items: printableItems.map((item) => ({
            product_name: item.product_name,
            quantity: parseFloat(item.quantity) || 0,
            weight: parseFloat(item.weight) || 0,
            speleng: parseFloat(item.speleng) || 0,
            sell_price: parseFloat(item.sell_price) || 0,
            revenue_before_fee: parseFloat(item.revenue_before_fee) || 0
          })),
          dpAwal,
          sisaDp
        });

    try {
      if (useInvoice) {
        await printHtmlDocument(documentHtml);
      } else {
        await exportHtmlAsImage(
          documentHtml,
          `nota-penjualan-${formData.departure_date}-${formData.customer_name}`
        );
      }
    } catch {
      setToast({
        message: useInvoice
          ? 'Gagal mencetak invoice'
          : 'Gagal menyimpan nota penjualan sebagai gambar',
        type: 'error',
      });
    }
  };

  const handlePrintSuratJalanFromCustomer = async (customer: CustomerGroup, orderNumber: number) => {
    const date = selectedDate || getJakartaToday();
    const tanggalDisplay = formatDateDisplay(date);
    const suratJalanNo = formatSuratJalanNumber(date, orderNumber);
    const items = customer.items || [];
    if (items.length === 0) return;

    const firstItem = items[0];
    const suratJalanHtml = buildSuratJalanHtml({
      suratJalanNo,
      tanggalDisplay,
      customerName: customer.customer_name,
      customerAddress: firstItem.customer_address || '',
      accountName: customer.account_name,
      jenisKendaraan: firstItem.jenis_kendaraan,
      platNomor: firstItem.plat_nomor,
      copiesPerPage: 1,
      items: items.map((item) => ({
        product_name: item.product_name,
        quantity: item.quantity,
        weight: item.weight,
        speleng: item.speleng,
        information: item.information,
      })),
    });

    try {
      await printHtmlDocument(suratJalanHtml);
    } catch (error: any) {
      setToast({
        message: error?.message || 'Gagal mencetak surat jalan',
        type: 'error',
      });
    }
  };

  const handlePrintNotaPenjualanFromCustomer = async (customer: CustomerGroup, orderNumber: number) => {
    const date = selectedDate || getJakartaToday();
    const tanggalDisplay = formatDateDisplay(date);
    const notaNo = formatSuratJalanNumber(date, orderNumber);
    const items = customer.items || [];
    if (items.length === 0) return;

    const firstItem = items[0];
    const notaDp = getNotaDpFromItems(items);
    const potonganKualitas = items.reduce((max, item) => Math.max(max, Number(item.potongan_kualitas) || 0), 0);

    const selectedAccount = masterPaymentAccounts.find(
      (account) => account.account_name === customer.account_name
    );
    const useInvoice = Boolean(selectedAccount?.is_invoice);

    const documentHtml = useInvoice
      ? buildInvoicePenjualanHtml({
          notaNo,
          customerName: customer.customer_name,
          customerAddress: firstItem.customer_address || '',
          date,
          bankName: selectedAccount?.bank_name || '',
          accountNumber: selectedAccount?.account_number || '',
          accountName: customer.account_name,
          items: items.map((item) => {
            const volume = getTonaseForDocument(item.weight, item.speleng);
            const harga = Number(item.sell_price) || 0;
            return {
              product_name: item.product_name,
              volume_kg: volume,
              harga,
              jumlah: Number(item.revenue_before_fee) || volume * harga,
            };
          }),
        })
      : buildNotaPenjualanHtml({
          notaNo,
          customerName: customer.customer_name,
          customerAddress: firstItem.customer_address || '',
          accountName: customer.account_name,
          tanggalDisplay,
          items: items.map((item) => ({
            product_name: item.product_name,
            quantity: item.quantity,
            weight: item.weight,
            speleng: item.speleng,
            sell_price: item.sell_price,
            revenue_before_fee: item.revenue_before_fee
          })),
          dpAwal: notaDp.dpAwal,
          sisaDp: notaDp.sisaDp,
          potonganKualitas
        });

    try {
      if (useInvoice) {
        await printHtmlDocument(documentHtml);
      } else {
        await exportHtmlAsImage(
          documentHtml,
          `nota-penjualan-${date}-${customer.customer_name}`
        );
      }
    } catch {
      setToast({
        message: useInvoice
          ? 'Gagal mencetak invoice'
          : 'Gagal menyimpan nota penjualan sebagai gambar',
        type: 'error',
      });
    }
  };

  const fetchStockInfo = async (productName: string, index: number) => {
    if (!productName) {
      // Clear stock options if product is cleared
      setStockOptions({ ...stockOptions, [index]: [] });
      return;
    }
    
    try {
      console.log('Fetching stock info for:', productName);
      const response = await axios.get(`/api/sales/stock-info/${encodeURIComponent(productName)}`);
      const stockInfo = response.data.data;
      
      console.log('Stock info response:', stockInfo);
      
      // Store all stock options for this product
      setStockOptions({ ...stockOptions, [index]: stockInfo || [] });
      
      if (stockInfo && stockInfo.length > 0) {
        const newItems = [...formData.items];
        newItems[index] = {
          ...newItems[index],
          product_name: productName,
          supplier_code: '',
          selected_supplier_codes: [],
          code_allocations: {},
          arrival_date: '',
          weight: '',
          speleng: '',
          jumlah_karung: '',
          quantity: '',
          buy_price: '',
          revenue_before_fee: '0',
          revenue_after_fee: '0',
          stock_cut: false
        };
        console.log('Updated item:', newItems[index]);
        setFormData({ ...formData, items: newItems });
      } else {
        console.warn('No stock info found for:', productName);
        // If no stock info found, just update the product name and clear other fields
        const newItems = [...formData.items];
        newItems[index] = { 
          ...newItems[index], 
          product_name: productName,
          supplier_code: '',
          selected_supplier_codes: [],
          code_allocations: {},
          arrival_date: '',
          weight: '',
          speleng: '',
          jumlah_karung: '',
          quantity: '',
          buy_price: '',
          revenue_before_fee: '0',
          revenue_after_fee: '0',
          stock_cut: false
        };
        setFormData({ ...formData, items: newItems });
      }
    } catch (error: any) {
      console.error('Error fetching stock info:', error);
      console.error('Error details:', error.response?.data);
      // Still update the product name even if fetch fails
      const newItems = [...formData.items];
      newItems[index] = { 
        ...newItems[index], 
        product_name: productName,
        supplier_code: '',
        selected_supplier_codes: [],
        code_allocations: {},
        arrival_date: '',
        weight: '',
        speleng: '',
        jumlah_karung: '',
        quantity: '',
        buy_price: '',
        revenue_before_fee: '0',
        revenue_after_fee: '0',
        stock_cut: false
      };
      setFormData({ ...formData, items: newItems });
      setStockOptions({ ...stockOptions, [index]: [] });
    }
  };

  const fetchStockInfoByCode = async (supplierCode: string, index: number) => {
    if (!supplierCode || supplierCode.trim() === '') return;
    
    try {
      console.log('Fetching stock info by supplier code:', supplierCode);
      const response = await axios.get(`/api/sales/stock-info-by-code/${encodeURIComponent(supplierCode)}`);
      const stockInfo = response.data.data;
      
      console.log('Stock info by code response:', stockInfo);
      
      if (stockInfo && stockInfo.length > 0) {
        // Use the most recent stock entry
        const latestStock = stockInfo[0];
        const newItems = [...formData.items];
        newItems[index] = recalculateRowFromAllocations({
          ...newItems[index],
          supplier_code: supplierCode,
          selected_supplier_codes: [supplierCode],
          product_name: latestStock.goods_name || newItems[index].product_name,
          arrival_date: latestStock.arrival_date || '',
          code_allocations: {
            [supplierCode]: {
              take_weight: latestStock.weight != null ? formatWeightDisplay(latestStock.weight) : '',
              take_karung: latestStock.jumlah_karung?.toString() || '0',
              buy_price: latestStock.buy_price != null && Number(latestStock.buy_price) > 0
                ? String(ceilBuyPrice(latestStock.buy_price))
                : '',
              cut_done: false
            }
          }
        }, stockInfo);
        console.log('Updated item by supplier code:', newItems[index]);
        setFormData({ ...formData, items: newItems });
      }
    } catch (error: any) {
      console.error('Error fetching stock info by code:', error);
      console.error('Error details:', error.response?.data);
    }
  };

  const getStockRowLimits = (rowIndex: number, supplierCode: string) => {
    const stock = findStockByKey(stockOptions[rowIndex] || [], supplierCode);
    const maxKarung = parseInt(stock?.jumlah_karung, 10) || 0;
    return {
      maxWeight: parseFloat(stock?.weight) || 0,
      // Stok karung 0 = data awal belum diisi, izinkan input manual tanpa batas atas
      maxKarung: maxKarung > 0 ? maxKarung : Number.MAX_SAFE_INTEGER,
      hasKarungStock: maxKarung > 0
    };
  };

  const handleStockKarungChange = (rowIndex: number, supplierCode: string, value: string) => {
    const parsed = parseInt(value, 10);
    const nextKarung = Number.isNaN(parsed) || parsed < 0 ? 0 : parsed;
    const newOptions = { ...stockOptions };
    const options = [...(newOptions[rowIndex] || [])];
    const optionIndex = options.findIndex((opt: any) => getLotKey(opt) === supplierCode);

    if (optionIndex === -1) return;

    options[optionIndex] = {
      ...options[optionIndex],
      jumlah_karung: nextKarung
    };
    newOptions[rowIndex] = options;
    setStockOptions(newOptions);
  };

  const openAddStockModal = (rowIndex: number, supplierCode: string) => {
    const stock = findStockByKey(stockOptions[rowIndex] || [], supplierCode);
    if (!stock) {
      setToast({ message: 'Data stok tidak ditemukan', type: 'error' });
      return;
    }
    if (!stock.incoming_stock_id) {
      setToast({ message: 'ID stok masuk tidak tersedia untuk lot ini', type: 'error' });
      return;
    }

    setAddStockModal({
      rowIndex,
      supplierCode,
      incomingStockId: Number(stock.incoming_stock_id),
      goodsName: String(stock.goods_name || formData.items[rowIndex]?.product_name || ''),
      weight: formatWeightDisplay(stock.weight),
      jumlah_karung: String(stock.jumlah_karung ?? 0),
    });
  };

  const handleSaveAddStock = async () => {
    if (!addStockModal) return;

    const nextWeight = parseFloat(String(addStockModal.weight).replace(',', '.'));
    const nextKarung = parseInt(addStockModal.jumlah_karung, 10);

    if (isNaN(nextWeight) || nextWeight < 0) {
      setToast({ message: 'Stok (kg) tidak valid', type: 'error' });
      return;
    }
    if (isNaN(nextKarung) || nextKarung < 0) {
      setToast({ message: 'Stok karung tidak valid', type: 'error' });
      return;
    }

    try {
      setAddStockSaving(true);
      const response = await axios.post('/api/sales/adjust-stock', {
        incoming_stock_id: addStockModal.incomingStockId,
        weight: nextWeight,
        jumlah_karung: nextKarung,
      });

      const saved = response.data?.data || {};
      const updatedWeight = Number(saved.weight ?? nextWeight);
      const updatedKarung = Number(saved.jumlah_karung ?? nextKarung);

      setStockOptions((prev) => {
        const next = { ...prev };
        Object.keys(next).forEach((key) => {
          const idx = Number(key);
          next[idx] = (prev[idx] || []).map((opt: any) => {
            const sameLot = Number(opt.incoming_stock_id) === addStockModal.incomingStockId;
            if (!sameLot) return opt;
            return {
              ...opt,
              weight: updatedWeight,
              jumlah_karung: updatedKarung,
              original_weight: Number(saved.original_weight ?? opt.original_weight ?? updatedWeight),
              original_jumlah_karung: Number(
                saved.original_jumlah_karung ?? opt.original_jumlah_karung ?? updatedKarung
              ),
            };
          });
        });
        return next;
      });

      setAddStockModal(null);
      setToast({
        message: `Stok ${addStockModal.supplierCode} diperbarui: ${formatWeightDisplay(updatedWeight)} kg / ${updatedKarung} karung`,
        type: 'success',
      });
    } catch (error: any) {
      setToast({
        message: error.response?.data?.error || 'Gagal menyesuaikan stok',
        type: 'error',
      });
    } finally {
      setAddStockSaving(false);
    }
  };

  const clampTakeValue = (
    field: 'take_weight' | 'take_karung',
    value: string,
    maxWeight: number,
    maxKarung: number
  ): string => {
    if (value === '' || value === '-') return value;

    if (field === 'take_weight') {
      const num = parseFloat(value);
      if (isNaN(num)) return value;
      if (num < 0) return '0';
      if (maxWeight > 0 && num > maxWeight) return String(maxWeight);
      return value;
    }

    const num = parseInt(value, 10);
    if (isNaN(num)) return value;
    if (num < 0) return '0';
    if (maxKarung > 0 && num > maxKarung) return String(maxKarung);
    return value;
  };

  const handleSupplierCodeToggle = (index: number, supplierCode: string, checked: boolean) => {
    const currentCodes = formData.items[index].selected_supplier_codes || [];
    const plain = getSupplierCodeFromKey(supplierCode);
    const withoutSameLot = currentCodes.filter(
      (code) => code !== supplierCode && getSupplierCodeFromKey(code) !== plain
    );
    const updatedCodes = checked ? [...withoutSameLot, supplierCode] : withoutSameLot;
    applySelectedSupplierCodes(index, updatedCodes);
  };

  const resolveRowBuyPrice = (item: typeof formData.items[0], options: any[] = []) => {
    const fromRow = ceilBuyPrice(String(item.buy_price || '').replace(',', '.'));
    if (fromRow > 0) return fromRow;

    const codes = item.selected_supplier_codes || [];
    let totalW = 0;
    let totalValue = 0;
    codes.forEach((code) => {
      const alloc = item.code_allocations?.[code];
      const stock = findStockByKey(options, code);
      const w = parseFloat(alloc?.take_weight || '') || 0;
      const p = ceilBuyPrice(
        parseFloat(alloc?.buy_price || '') ||
        parseFloat(stock?.buy_price) ||
        0
      );
      if (w > 0 && p > 0) {
        totalW += w;
        totalValue += w * p;
      }
    });
    if (totalW > 0 && totalValue > 0) return ceilBuyPrice(totalValue / totalW);
    return 0;
  };

  const handleApplyUncodedStock = async (rowIndex: number) => {
    const item = formData.items[rowIndex];
    if (!item?.product_name) {
      setToast({ message: 'Pilih produk terlebih dahulu', type: 'error' });
      return;
    }
    if (editingItem !== null) {
      setToast({ message: 'Koreksi tanpa kode tidak tersedia saat edit item tunggal', type: 'error' });
      return;
    }

    const draft = uncodedDraftByRow[rowIndex] || { weight: '', karung: '' };
    const takeWeight = parseFloat(String(draft.weight).replace(',', '.'));
    const takeKarung = parseInt(draft.karung, 10);
    const buyPrice = resolveRowBuyPrice(item, stockOptions[rowIndex] || []);

    if (isNaN(takeWeight) || takeWeight <= 0) {
      setToast({ message: 'Isi berat (kg) koreksi tanpa kode', type: 'error' });
      return;
    }
    if (isNaN(takeKarung) || takeKarung <= 0) {
      setToast({ message: 'Isi jumlah karung koreksi tanpa kode', type: 'error' });
      return;
    }
    if (!(buyPrice > 0)) {
      setToast({
        message: 'Isi H.Beli di Tabel Barang dulu (atau pilih kode stok agar H.Beli terisi), baru terapkan koreksi tanpa kode',
        type: 'error',
      });
      return;
    }

    try {
      setUncodedSavingRow(rowIndex);
      const response = await axios.post('/api/sales/uncoded-stock', {
        product_name: item.product_name,
        weight: takeWeight,
        jumlah_karung: takeKarung,
        buy_price: buyPrice,
        arrival_date: formData.departure_date || getJakartaToday(),
      });

      const lot = response.data?.data;
      if (!lot?.supplier_code) {
        throw new Error('Respons lot tanpa kode tidak valid');
      }

      const lotKey = getLotKey(lot);
      const options = [...(stockOptions[rowIndex] || [])];
      const existingIdx = options.findIndex((opt: any) => getLotKey(opt) === lotKey);
      const lotOption = {
        incoming_stock_id: lot.incoming_stock_id,
        supplier_code: lot.supplier_code,
        supplier_name: lot.supplier_name || 'TANPA KODE',
        goods_name: lot.goods_name || item.product_name,
        arrival_date: lot.arrival_date || formData.departure_date || getJakartaToday(),
        weight: 0, // langsung "dipotong" di UI (tambah lalu kurangi)
        jumlah_karung: 0,
        original_weight: Number(lot.original_weight ?? takeWeight),
        original_jumlah_karung: Number(lot.original_jumlah_karung ?? takeKarung),
        buy_price: Number(lot.buy_price) || buyPrice,
        is_uncoded_correction: true,
      };
      if (existingIdx >= 0) options[existingIdx] = lotOption;
      else options.unshift(lotOption);

      const currentCodes = item.selected_supplier_codes || [];
      const nextCodes = currentCodes.includes(lotKey) ? currentCodes : [...currentCodes, lotKey];
      const nextAllocations = {
        ...(item.code_allocations || {}),
        [lotKey]: {
          take_weight: formatWeightDisplay(takeWeight),
          take_karung: String(takeKarung),
          buy_price: String(buyPrice),
          cut_done: true,
        },
      };

      const newItems = [...formData.items];
      newItems[rowIndex] = recalculateRowFromAllocations(
        {
          ...item,
          selected_supplier_codes: nextCodes,
          supplier_code: nextCodes.map(getSupplierCodeFromKey).join(','),
          code_allocations: nextAllocations,
        },
        options
      );

      setStockOptions((prev) => ({ ...prev, [rowIndex]: options }));
      setFormData({ ...formData, items: newItems });
      setUncodedDraftByRow({
        ...uncodedDraftByRow,
        [rowIndex]: { weight: '', karung: '' },
      });
      setToast({
        message: `Koreksi tanpa kode diterapkan: +${formatWeightDisplay(takeWeight)} kg / ${takeKarung} karung @ Rp ${buyPrice.toLocaleString('id-ID')}/kg (net stok 0)`,
        type: 'success',
      });
    } catch (error: any) {
      setToast({
        message: error.response?.data?.error || 'Gagal menerapkan koreksi tanpa kode',
        type: 'error',
      });
    } finally {
      setUncodedSavingRow(null);
    }
  };

  const handlePotongStokCode = async (rowIndex: number, supplierCode: string) => {
    const item = formData.items[rowIndex];
    if (!item.product_name) {
      setToast({ message: 'Pilih produk terlebih dahulu', type: 'error' });
      return;
    }

    const alloc = item.code_allocations?.[supplierCode];
    if (!alloc) {
      setToast({ message: 'Centang kode supplier terlebih dahulu', type: 'error' });
      return;
    }

    if (alloc.cut_done) {
      setToast({ message: `Stok ${supplierCode} sudah dipotong`, type: 'error' });
      return;
    }

    const cutWeight = parseFloat(alloc.take_weight);
    const cutKarung = parseInt(alloc.take_karung, 10);
    const { maxWeight, maxKarung, hasKarungStock } = getStockRowLimits(rowIndex, supplierCode);

    if (isNaN(cutWeight) || cutWeight <= 0) {
      setToast({ message: 'Isi berat ambil (kg) untuk potong stok', type: 'error' });
      return;
    }
    if (isNaN(cutKarung) || cutKarung <= 0) {
      setToast({ message: 'Isi jumlah karung ambil untuk potong stok', type: 'error' });
      return;
    }
    if (cutWeight > maxWeight) {
      setToast({ message: `Berat ambil maksimal ${maxWeight} kg (stok tersedia)`, type: 'error' });
      return;
    }
    if (hasKarungStock && cutKarung > maxKarung) {
      setToast({ message: `Karung ambil maksimal ${maxKarung} (stok tersedia)`, type: 'error' });
      return;
    }

    try {
      const supplierCodeForApi = getSupplierCodeFromKey(supplierCode);
      const stockForCut = findStockByKey(stockOptions[rowIndex] || [], supplierCode);
      const incomingIds = Array.isArray(stockForCut?.incoming_stock_ids) && stockForCut.incoming_stock_ids.length > 0
        ? stockForCut.incoming_stock_ids
        : (stockForCut?.incoming_stock_id ? [stockForCut.incoming_stock_id] : []);
      await axios.post('/api/sales/potong-stok', {
        product_name: item.product_name,
        supplier_codes: [supplierCodeForApi],
        incoming_stock_ids: incomingIds,
        arrival_date: stockForCut?.arrival_date || undefined,
        weight: cutWeight,
        quantity: cutKarung,
        departure_date: formData.departure_date || getJakartaToday()
      });

      // Jangan andalkan refetch server untuk sisa: potong tidak mengubah incoming_stock.
      // Kurangi sisa di UI lokal sampai nota tersimpan (baru masuk outgoing_stock).
      const stock = stockForCut || findStockByKey(stockOptions[rowIndex] || [], supplierCode);
      const updatedStockInfo = (stockOptions[rowIndex] || []).map((opt: any) => {
        if (getLotKey(opt) !== supplierCode) return opt;
        return {
          ...opt,
          weight: Math.max(0, (Number(opt.weight) || 0) - cutWeight),
          jumlah_karung: Math.max(0, (Number(opt.jumlah_karung) || 0) - cutKarung)
        };
      });

      const newItems = [...formData.items];
      const updatedAllocations = {
        ...(newItems[rowIndex].code_allocations || {}),
        [supplierCode]: {
          ...alloc,
          buy_price: alloc.buy_price
            ? String(ceilBuyPrice(alloc.buy_price))
            : (stock?.buy_price != null ? String(ceilBuyPrice(stock.buy_price)) : ''),
          cut_done: true
        }
      };

      newItems[rowIndex] = recalculateRowFromAllocations({
        ...newItems[rowIndex],
        code_allocations: updatedAllocations
      }, updatedStockInfo);

      setStockOptions((prev) => {
        const next = { ...prev };
        next[rowIndex] = updatedStockInfo;
        newItems.forEach((row, idx) => {
          if (idx !== rowIndex && row.product_name === item.product_name) {
            next[idx] = (prev[idx] || []).map((opt: any) => {
              if (getLotKey(opt) !== supplierCode) return opt;
              return {
                ...opt,
                weight: Math.max(0, (Number(opt.weight) || 0) - cutWeight),
                jumlah_karung: Math.max(0, (Number(opt.jumlah_karung) || 0) - cutKarung)
              };
            });
          }
        });
        return next;
      });

      setFormData({ ...formData, items: newItems });
      setToast({ message: `Stok ${supplierCode} berhasil dialokasikan`, type: 'success' });
    } catch (error: any) {
      setToast({
        message: error.response?.data?.error || 'Error memotong stok',
        type: 'error'
      });
    }
  };

  const handleCodeAllocationChange = (
    rowIndex: number,
    supplierCode: string,
    field: 'take_weight' | 'take_karung',
    value: string
  ) => {
    const newItems = [...formData.items];
    const currentItem = newItems[rowIndex];
    const currentAlloc = currentItem.code_allocations?.[supplierCode] || {
      take_weight: '',
      take_karung: '',
      buy_price: '',
      cut_done: false
    };

    if (currentAlloc.cut_done) return;

    const { maxWeight, maxKarung, hasKarungStock } = getStockRowLimits(rowIndex, supplierCode);
    const clampedValue = clampTakeValue(field, value, maxWeight, maxKarung);
    const stock = findStockByKey(stockOptions[rowIndex] || [], supplierCode);

    if (clampedValue !== value && value !== '') {
      const label = field === 'take_weight'
        ? `${maxWeight} kg`
        : (hasKarungStock ? `${maxKarung} karung` : 'tanpa batas');
      setToast({ message: `Maksimal ambil ${label} untuk kode ini`, type: 'error' });
    }

    newItems[rowIndex] = recalculateRowFromAllocations({
      ...currentItem,
      code_allocations: {
        ...(currentItem.code_allocations || {}),
        [supplierCode]: {
          ...currentAlloc,
          buy_price: currentAlloc.buy_price
            ? String(ceilBuyPrice(currentAlloc.buy_price))
            : (stock?.buy_price != null ? String(ceilBuyPrice(stock.buy_price)) : ''),
          [field]: clampedValue,
          cut_done: false
        }
      },
      stock_cut: false
    }, stockOptions[rowIndex] || []);
    setFormData({ ...formData, items: newItems });
  };

  const handleItemChange = async (index: number, field: string, value: string) => {
    // If product name changes, fetch stock info first
    if (field === 'product_name' && value) {
      await fetchStockInfo(value, index);
      return; // fetchStockInfo will update the formData
    }
    
    const newItems = [...formData.items];
    newItems[index] = { ...newItems[index], [field]: value };

    if (field === 'quantity') {
      newItems[index].jumlah_karung = value;
    }

    if (field === 'buy_price') {
      // Biarkan user mengetik; pembulatan ke atas saat blur / hitung ulang
      newItems[index].buy_price = value;
    }
    
    // Auto-calculate revenue based on weight x sell price
    if (field === 'sell_price') {
      const weight = parseFloat(newItems[index].weight) || 0;
      const sellPrice = parseFloat(value) || 0;
      const revenueBeforeFee = weight * sellPrice;
      newItems[index].revenue_before_fee = revenueBeforeFee.toString();
      newItems[index].revenue_after_fee = revenueBeforeFee.toString();
    }
    
    setFormData({ ...formData, items: newItems });
  };

  const handleBuyPriceBlur = (index: number) => {
    const newItems = [...formData.items];
    const raw = newItems[index]?.buy_price;
    const ceiled = ceilBuyPrice(raw);
    newItems[index] = {
      ...newItems[index],
      buy_price: ceiled > 0 ? String(ceiled) : (raw === '' || raw === undefined ? '' : '0'),
    };
    setFormData({ ...formData, items: newItems });
  };

  const handleSaveNewStock = async () => {
    if (editingItem) {
      try {
        const dpAwalSave = parseMoneyDisplayToNumber(formData.dp_awal);
        const sisaDpSave = computeAutoSisaDpNumber();
        const ongkosKirimSave = parseMoneyDisplayToNumber(formData.ongkos_kirim);
        const syncedItems = applyDpToItemsForSave(formData.items, dpAwalSave, sisaDpSave);
        const firstItem = syncedItems[0];
        const dataToSend = {
          customer_name: formData.customer_name,
          customer_address: formData.customer_address || '',
          departure_date: formData.departure_date,
          account_name: formData.account_name,
          is_barter: formData.is_barter,
          nama_sopir: suratJalanData.nama_sopir || '',
          jenis_kendaraan: suratJalanData.jenis_kendaraan || '',
          plat_nomor: suratJalanData.plat_nomor || '',
          product_name: firstItem.product_name,
          supplier_code: (firstItem.selected_supplier_codes && firstItem.selected_supplier_codes.length > 0)
            ? joinSupplierCodesForSave(firstItem.selected_supplier_codes)
            : String(firstItem.supplier_code || '').trim(),
          weight: parseFloat(firstItem.weight) || 0,
          speleng: parseFloat(firstItem.speleng) || 0,
          quantity: parseFloat(firstItem.quantity) || 0,
          buy_price: ceilBuyPrice(firstItem.buy_price),
          sell_price: parseFloat(firstItem.sell_price) || 0,
          revenue_before_fee: parseFloat(firstItem.revenue_before_fee) || 0,
          revenue_after_fee: parseFloat(firstItem.revenue_after_fee) || 0,
          payment_status: firstItem.payment_status,
          information: firstItem.information || '',
          dp_awal: dpAwalSave,
          sisa_dp: sisaDpSave,
          ongkos: ongkosKirimSave,
          lot_cuts: buildLotCutsForSave(firstItem, stockOptions[0] || []),
        };

        await axios.put(`/api/sales/outgoing-stock/${editingItem.id}`, dataToSend);
        setToast({ message: 'Data berhasil diupdate!', type: 'success' });
        setEditingItem(null);
        setShowNewForm(false);
        if (selectedDate && selectedCustomer) {
          fetchCustomerItems(selectedDate, selectedCustomer);
        }
        if (selectedDate) {
          fetchCustomersByDate(selectedDate);
        }
      } catch (error: any) {
        setToast({ message: error.response?.data?.error || 'Error mengupdate data', type: 'error' });
      }
      return;
    }

    if (editingCustomerContext) {
      try {
        const itemsWithProduct = formData.items.filter((item) => item.product_name && item.product_name.trim() !== '');
        for (const item of itemsWithProduct) {
          if (item.id) continue;
          const codes = (item.selected_supplier_codes && item.selected_supplier_codes.length > 0)
            ? item.selected_supplier_codes
            : (item.supplier_code ? [item.supplier_code] : []);
          if (codes.length > 0 && !item.stock_cut) {
            setToast({ message: 'Potong stok setiap kode supplier di modal pemilihan kode', type: 'error' });
            return;
          }
        }

        const dpAwalSave = parseMoneyDisplayToNumber(formData.dp_awal);
        const sisaDpSave = computeAutoSisaDpNumber();
        const ongkosKirimSave = parseMoneyDisplayToNumber(formData.ongkos_kirim);
        const syncedItems = applyDpToItemsForSave(formData.items, dpAwalSave, sisaDpSave);

        const itemsToSave = syncedItems
          .map((item, index) => ({ item, index }))
          .filter(({ item }) => item.product_name && item.product_name.trim() !== '')
          .map(({ item, index }) => ({
            id: item.id,
            customer_name: formData.customer_name,
            customer_address: formData.customer_address || '',
            departure_date: formData.departure_date,
            account_name: formData.account_name,
            is_barter: formData.is_barter,
            nota_uid: editingCustomerContext.nota_uid || null,
            nama_sopir: suratJalanData.nama_sopir || '',
            jenis_kendaraan: suratJalanData.jenis_kendaraan || '',
            plat_nomor: suratJalanData.plat_nomor || '',
            product_name: item.product_name,
            supplier_code: (item.selected_supplier_codes && item.selected_supplier_codes.length > 0)
              ? joinSupplierCodesForSave(item.selected_supplier_codes)
              : String(item.supplier_code || '').trim(),
            weight: parseFloat(item.weight) || 0,
            speleng: parseFloat(item.speleng) || 0,
            quantity: parseFloat(item.quantity) || 0,
            buy_price: ceilBuyPrice(item.buy_price),
            sell_price: parseFloat(item.sell_price) || 0,
            revenue_before_fee: parseFloat(item.revenue_before_fee) || 0,
            revenue_after_fee: parseFloat(item.revenue_after_fee) || 0,
            payment_status: item.payment_status,
            information: item.information || '',
            stock_already_cut: item.stock_cut || Boolean(item.id),
            dp_awal: dpAwalSave,
            sisa_dp: sisaDpSave,
            ongkos: ongkosKirimSave,
            lot_cuts: buildLotCutsForSave(item, stockOptions[index] || []),
          }));

        if (itemsToSave.length === 0) {
          setToast({ message: 'Harap tambahkan minimal satu barang', type: 'error' });
          return;
        }

        // Pastikan semua baris update punya nota_uid yang sama (pisah dari nota lain)
        const notaUidForUpdate = editingCustomerContext.nota_uid || createNotaUid();
        itemsToSave.forEach((item) => {
          (item as any).nota_uid = notaUidForUpdate;
        });

        const keptIds = itemsToSave.filter((item) => item.id).map((item) => item.id as number);
        const idsToDelete = editingCustomerContext.originalItemIds.filter((id) => !keptIds.includes(id));

        for (const id of idsToDelete) {
          await axios.delete(`/api/sales/outgoing-stock/${id}`);
        }

        for (const item of itemsToSave) {
          const { id, ...payload } = item;
          if (id) {
            await axios.put(`/api/sales/outgoing-stock/${id}`, payload);
          } else {
            await axios.post('/api/sales/outgoing-stock', payload);
          }
        }

        setToast({ message: 'Data berhasil diupdate!', type: 'success' });
        setEditingCustomerContext(null);
        setShowNewForm(false);
        setLinkedBarterId(null);
        setBarterInItems([emptyBarterInItem()]);
        setSuratJalanData({ nama_sopir: '', jenis_kendaraan: '', plat_nomor: '' });
        setFormData({
          customer_name: '',
          customer_address: '',
          departure_date: '',
          account_name: '',
          is_barter: false,
          dp_awal: '',
          sisa_dp: '',
          ongkos_kirim: '',
          items: [emptyFormItem()],
        });
        setStockOptions({});
        fetchDatesWithData();
        const refreshedDate = formData.departure_date || selectedDate;
        if (refreshedDate) {
          setSelectedDate(refreshedDate);
          fetchCustomersByDate(refreshedDate);
        }
      } catch (error: any) {
        setToast({ message: error.response?.data?.error || 'Error mengupdate data', type: 'error' });
      }
      return;
    }

    try {
      const itemsWithProduct = formData.items.filter((item) => item.product_name && item.product_name.trim() !== '');
      const barterInFilled = barterInItems.filter((row) => {
        const name = String(row.product_name || '').trim();
        const weight = parseFloat(String(row.weight).replace(',', '.')) || 0;
        return name && weight > 0;
      });

      // Catatan baru + barter + isi tabel masuk → simpan sebagai transaksi barter lengkap
      if (formData.is_barter && barterInFilled.length > 0) {
        if (itemsWithProduct.length === 0) {
          setToast({ message: 'Harap tambahkan minimal satu barang keluar', type: 'error' });
          return;
        }
        try {
          await axios.post('/api/sales/barter', {
            customer_name: formData.customer_name,
            customer_address: formData.customer_address || '',
            barter_date: formData.departure_date,
            account_name: formData.account_name,
            notes: 'Dicatat dari Stok Keluar (barter)',
            items_out: itemsWithProduct.map((item) => ({
              product_name: item.product_name,
              weight: parseFloat(item.weight) || 0,
              quantity: parseFloat(item.quantity) || 0,
              price: parseFloat(item.sell_price) || 0,
              supplier_code: (item.selected_supplier_codes && item.selected_supplier_codes.length > 0)
                ? joinSupplierCodesForSave(item.selected_supplier_codes)
                : String(item.supplier_code || '').trim() || null,
            })),
            items_in: barterInFilled.map((row) => ({
              product_name: String(row.product_name).trim(),
              weight: parseFloat(String(row.weight).replace(',', '.')) || 0,
              quantity: parseFloat(String(row.quantity).replace(',', '.')) || 0,
              price: parseFloat(String(row.price).replace(',', '.')) || 0,
            })),
          });
          setToast({ message: 'Transaksi barter berhasil disimpan!', type: 'success' });
          setShowNewForm(false);
          setEditingCustomerContext(null);
          setLinkedBarterId(null);
          setBarterInItems([emptyBarterInItem()]);
          setSuratJalanData({ nama_sopir: '', jenis_kendaraan: '', plat_nomor: '' });
          setFormData({
            customer_name: '',
            customer_address: '',
            departure_date: '',
            account_name: '',
            is_barter: false,
            dp_awal: '',
            sisa_dp: '',
            ongkos_kirim: '',
            items: [emptyFormItem()],
          });
          setStockOptions({});
          fetchDatesWithData();
          const refreshedDate = formData.departure_date || selectedDate;
          if (refreshedDate) {
            setSelectedDate(refreshedDate);
            fetchCustomersByDate(refreshedDate);
          }
        } catch (error: any) {
          setToast({ message: error.response?.data?.error || 'Error menyimpan barter', type: 'error' });
        }
        return;
      }

      for (const item of itemsWithProduct) {
        const codes = (item.selected_supplier_codes && item.selected_supplier_codes.length > 0)
          ? item.selected_supplier_codes
          : (item.supplier_code ? [item.supplier_code] : []);
        if (codes.length > 0 && !item.stock_cut) {
          setToast({ message: 'Potong stok setiap kode supplier di modal pemilihan kode', type: 'error' });
          return;
        }
      }

      const dpAwalSave = parseMoneyDisplayToNumber(formData.dp_awal);
      const sisaDpSave = computeAutoSisaDpNumber();
      const ongkosKirimSave = parseMoneyDisplayToNumber(formData.ongkos_kirim);
      const syncedItems = applyDpToItemsForSave(formData.items, dpAwalSave, sisaDpSave);

      const notaUid = createNotaUid();
      const itemsToSave = syncedItems
        .map((item, index) => ({ item, index }))
        .filter(({ item }) => item.product_name && item.product_name.trim() !== '')
        .map(({ item, index }) => ({
        customer_name: formData.customer_name,
        customer_address: formData.customer_address || '',
        departure_date: formData.departure_date,
        account_name: formData.account_name,
        is_barter: formData.is_barter,
        nota_uid: notaUid,
        nama_sopir: suratJalanData.nama_sopir || '',
        jenis_kendaraan: suratJalanData.jenis_kendaraan || '',
        plat_nomor: suratJalanData.plat_nomor || '',
        product_name: item.product_name,
        supplier_code: (item.selected_supplier_codes && item.selected_supplier_codes.length > 0)
          ? joinSupplierCodesForSave(item.selected_supplier_codes)
          : String(item.supplier_code || '').trim(),
        weight: parseFloat(item.weight) || 0,
        speleng: parseFloat(item.speleng) || 0,
        quantity: parseFloat(item.quantity) || 0,
        buy_price: ceilBuyPrice(item.buy_price),
        sell_price: parseFloat(item.sell_price) || 0,
        revenue_before_fee: parseFloat(item.revenue_before_fee) || 0,
        revenue_after_fee: parseFloat(item.revenue_after_fee) || 0,
        payment_status: item.payment_status,
        information: item.information || '',
        stock_already_cut: item.stock_cut || false,
        dp_awal: dpAwalSave,
        sisa_dp: sisaDpSave,
        ongkos: ongkosKirimSave,
        lot_cuts: buildLotCutsForSave(item, stockOptions[index] || []),
      }));

      if (itemsToSave.length === 0) {
        setToast({ message: 'Harap tambahkan minimal satu barang', type: 'error' });
        return;
      }

      // Save all items
      for (const item of itemsToSave) {
        await axios.post('/api/sales/outgoing-stock', item);
      }

      incrementSavedNoteNumber(formData.departure_date);
      setToast({ message: 'Data berhasil disimpan!', type: 'success' });
      setShowNewForm(false);
      setLinkedBarterId(null);
      setBarterInItems([emptyBarterInItem()]);
      setSuratJalanData({
        nama_sopir: '',
        jenis_kendaraan: '',
        plat_nomor: ''
      });
      setFormData({
        customer_name: '',
        customer_address: '',
        departure_date: '',
        account_name: '',
        is_barter: false,
        dp_awal: '',
        sisa_dp: '',
        ongkos_kirim: '',
        items: [emptyFormItem()]
      });
      setStockOptions({});
      fetchDatesWithData();
      if (selectedDate) {
        fetchCustomersByDate(selectedDate);
      }
    } catch (error: any) {
      console.error('Error saving stock:', error);
      setToast({
        message:
          error.response?.data?.details
            ? `${error.response?.data?.error || 'Error menyimpan data'}: ${error.response.data.details}`
            : error.response?.data?.error || 'Error menyimpan data',
        type: 'error',
      });
    }
  };

  const handleEditItem = async (item: OutgoingStockItem) => {
    setEditingItem(item);
    setShowNewForm(true);

    let dpAwal = formatIntegerRupiahInput(String(item.dp_awal || 0));
    let sisaDp = formatIntegerRupiahInput(String(item.sisa_dp || 0));
    if ((!item.dp_awal || item.dp_awal <= 0) && item.customer_name) {
      try {
        const response = await axios.get(
          `/api/sales/customer-dp/total/${encodeURIComponent(item.customer_name)}`
        );
        const totalDp = Number(response.data.remaining ?? response.data.total_dp) || 0;
        if (totalDp > 0) {
          const formatted = formatIntegerRupiahInput(String(Math.round(totalDp)));
          dpAwal = formatted;
          sisaDp = formatted;
        }
      } catch (error) {
        console.error('Error fetching customer DP for edit:', error);
      }
    }

    setFormData({
      customer_name: item.customer_name,
      customer_address: item.customer_address || '',
      departure_date: item.departure_date,
      account_name: item.account_name,
      is_barter: Boolean(item.is_barter) || Boolean(item.barter_id),
      dp_awal: dpAwal,
      sisa_dp: sisaDp,
      ongkos_kirim: formatIntegerRupiahInput(String(Math.round(Number(item.ongkos) || 0))),
      items: [{
        id: item.id,
        product_name: item.product_name,
        supplier_code: '',
        selected_supplier_codes: [],
        code_allocations: {},
        arrival_date: '',
        weight: item.weight.toString(),
        speleng: (item.speleng ?? 0).toString(),
        quantity: item.quantity.toString(),
        jumlah_karung: item.quantity.toString(),
        buy_price: item.buy_price.toString(),
        sell_price: item.sell_price.toString(),
        revenue_before_fee: item.revenue_before_fee.toString(),
        revenue_after_fee: item.revenue_after_fee.toString(),
        payment_status: item.payment_status,
        information: item.information || '',
        stock_cut: true
      }]
    });
    setLinkedBarterId(Number(item.barter_id) || null);
    setBarterInItems([emptyBarterInItem()]);
    if (item.barter_id) {
      try {
        const barterRes = await axios.get(`/api/sales/barter/${item.barter_id}`);
        const inRows = (barterRes.data?.data?.items || []).filter(
          (it: any) => String(it.direction) === 'in'
        );
        if (inRows.length > 0) {
          setBarterInItems(
            inRows.map((it: any) => ({
              product_name: String(it.product_name || ''),
              weight: String(it.weight ?? ''),
              quantity: String(it.quantity ?? ''),
              price: String(it.price ?? ''),
            }))
          );
        }
      } catch (error) {
        console.error('Error loading barter in items for single edit:', error);
      }
    } else if (item.is_barter) {
      setBarterInItems([emptyBarterInItem()]);
    }
    setSuratJalanData({
      nama_sopir: item.nama_sopir || '',
      jenis_kendaraan: item.jenis_kendaraan || '',
      plat_nomor: item.plat_nomor || ''
    });
  };

  const handleSaveEdit = async () => {
    if (!editingItem) return;
    
    try {
      const dataToSend = {
        customer_name: editingItem.customer_name,
        customer_address: editingItem.customer_address || '',
        departure_date: editingItem.departure_date,
        account_name: editingItem.account_name,
        product_name: editFormData.product_name,
        nama_sopir: editingItem.nama_sopir || '',
        jenis_kendaraan: editingItem.jenis_kendaraan || '',
        plat_nomor: editingItem.plat_nomor || '',
        weight: parseFloat(editFormData.weight) || 0,
        speleng: editingItem.speleng ?? 0,
        quantity: parseFloat(editFormData.quantity) || 0,
        buy_price: parseFloat(editFormData.buy_price) || 0,
        sell_price: parseFloat(editFormData.sell_price) || 0,
        revenue_before_fee: editingItem.revenue_before_fee,
        revenue_after_fee: parseFloat(editFormData.revenue_after_fee) || editingItem.revenue_after_fee,
        payment_status: editFormData.payment_status,
        information: editFormData.information || '',
        dp_awal: editingItem.dp_awal ?? 0,
        sisa_dp: editingItem.sisa_dp ?? 0,
      };

      await axios.put(`/api/sales/outgoing-stock/${editingItem.id}`, dataToSend);
      setEditingItem(null);
      if (selectedDate && selectedCustomer) {
        fetchCustomerItems(selectedDate, selectedCustomer);
      }
      alert('Data berhasil diupdate!');
    } catch (error: any) {
      alert(error.response?.data?.error || 'Error mengupdate data');
    }
  };

  const handleCancelEdit = () => {
    setEditingItem(null);
    setEditFormData({
      product_name: '',
      weight: '',
      quantity: '',
      buy_price: '',
      sell_price: '',
      revenue_before_fee: '',
      revenue_after_fee: '',
      payment_status: 'unpaid',
      information: ''
    });
  };

  const handleDeleteItem = async (id: number) => {
    if (!window.confirm('Apakah Anda yakin ingin menghapus data ini?')) return;
    try {
      await axios.delete(`/api/sales/outgoing-stock/${id}`);
      if (selectedDate && selectedCustomer) {
        fetchCustomerItems(selectedDate, selectedCustomer);
      }
      fetchDatesWithData();
    } catch (error: any) {
      alert(error.response?.data?.error || 'Error menghapus data');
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

    const monthNames = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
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

  // Render customers list
  const renderCustomersList = () => {
    if (loading) {
      return <div className="loading">Memuat...</div>;
    }

    return (
      <div className="customers-container">
        <button className="btn-back" onClick={handleBackToCalendar}>← Kembali ke Kalender</button>
        <h2>Customer untuk tanggal {selectedDate}</h2>
        {customers.length === 0 ? (
          <p>Tidak ada customer untuk tanggal ini</p>
        ) : (
          <div className="customers-list">
            {customers.map((customer, index) => (
              <div key={`${customer.customer_name}-${customer.account_name}-${index}`} className="customer-item">
                <div
                  className="customer-name"
                  onClick={() => handleCustomerClick(customer)}
                  style={{ cursor: 'pointer' }}
                  title="Klik untuk lihat detail barang"
                >
                  {customer.customer_name}
                  {customer.account_name && (
                    <div style={{ fontSize: 12, fontWeight: 400, color: '#64748b', marginTop: 2 }}>
                      {customer.account_name}
                      {customer.items?.length > 1 ? ` · ${customer.items.length} baris` : ''}
                    </div>
                  )}
                  {customer.is_barter && (
                    <span className="barter-badge" style={{ marginLeft: 8 }}>
                      Barter
                    </span>
                  )}
                  {customer.is_direct_return_ship && (
                    <span
                      className="barter-badge"
                      style={{ marginLeft: 8, background: '#ffedd5', color: '#c2410c' }}
                      title="Dari retur pabrik — kirim langsung tanpa masuk gudang"
                    >
                      Dari Retur
                    </span>
                  )}
                </div>
                <div style={{ display: 'flex', gap: '8px' }}>
                  <button
                    type="button"
                    className="btn-edit-customer"
                    onClick={(e) => handleEditCustomer(customer, e)}
                    title="Edit Data"
                  >
                    ✏️
                  </button>
                  <button
                    type="button"
                    className="btn-print"
                    onClick={(e) => {
                      e.stopPropagation();
                      handlePrintNotaPenjualanFromCustomer(customer, index + 1);
                    }}
                    title={
                      masterPaymentAccounts.find((a) => a.account_name === customer.account_name)?.is_invoice
                        ? 'Cetak Invoice'
                        : 'Lihat Nota (PNG)'
                    }
                  >
                    🖨️
                  </button>
                  <button
                    type="button"
                    className="btn-delete-customer"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleDeleteCustomer(customer);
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

  // Render customer items
  const renderCustomerItems = () => {
    if (loading) {
      return <div className="loading">Memuat...</div>;
    }

    const notaDpInfo = getNotaDpFromItems(customerItems);

    return (
      <div className="customer-items-container">
        <button className="btn-back" onClick={handleBackToCustomers}>← Kembali ke Daftar Customer</button>
        <h2>Barang dari {selectedCustomer} - {selectedDate}</h2>
        {notaDpInfo.dpUsed > 0 && (
          <div className="nota-dp-banner">
            DP dipakai: Rp {notaDpInfo.dpUsed.toLocaleString('id-ID')} |
            Total dibayar customer: Rp {notaDpInfo.finalPayment.toLocaleString('id-ID')}
          </div>
        )}
        <div className="items-table-container">
          <table>
            <thead>
              <tr>
                <th>No</th>
                <th>Nama Produk</th>
                <th>Berat (kg)</th>
                <th>Jumlah</th>
                <th>Harga Beli</th>
                <th>Harga Jual</th>
                <th>Pendapatan (Sebelum)</th>
                <th>Pendapatan (Sesudah)</th>
                <th>Status</th>
                <th>Keterangan</th>
                <th>Aksi</th>
              </tr>
            </thead>
            <tbody>
              {customerItems.length === 0 ? (
                <tr>
                  <td colSpan={11} className="empty-state">Tidak ada data</td>
                </tr>
              ) : (
                customerItems.map((item, index) => (
                  editingItem && editingItem.id === item.id ? (
                    <tr key={item.id} className="editing-row">
                      <td>{index + 1}</td>
                      <td>
                        <SearchableSelect
                          className="compact"
                          value={editFormData.product_name}
                          onChange={(value) => setEditFormData({ ...editFormData, product_name: value })}
                          placeholder="Pilih Produk"
                          searchPlaceholder="Cari jenis barang…"
                          options={[
                            ...(editFormData.product_name &&
                            !productTypes.some((productType) => productType.name === editFormData.product_name)
                              ? [{ value: editFormData.product_name, label: editFormData.product_name }]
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
                          type="number"
                          step="0.01"
                          value={editFormData.weight}
                          onChange={(e) => setEditFormData({ ...editFormData, weight: e.target.value })}
                        />
                      </td>
                      <td>
                        <input
                          type="number"
                          value={editFormData.quantity}
                          onChange={(e) => setEditFormData({ ...editFormData, quantity: e.target.value })}
                        />
                      </td>
                      <td>
                        <input
                          type="number"
                          step="0.01"
                          value={editFormData.buy_price}
                          onChange={(e) => setEditFormData({ ...editFormData, buy_price: e.target.value })}
                        />
                      </td>
                      <td>
                        <input
                          type="number"
                          step="0.01"
                          value={editFormData.sell_price}
                          onChange={(e) => setEditFormData({ ...editFormData, sell_price: e.target.value })}
                        />
                      </td>
                      <td>Rp {((parseFloat(editFormData.weight) || 0) * (parseFloat(editFormData.sell_price) || 0)).toLocaleString('id-ID')}</td>
                      <td>
                        <input
                          type="number"
                          step="0.01"
                          value={editFormData.revenue_after_fee}
                          onChange={(e) => setEditFormData({ ...editFormData, revenue_after_fee: e.target.value })}
                        />
                      </td>
                      <td>
                        <select
                          value={editFormData.payment_status}
                          onChange={(e) => setEditFormData({ ...editFormData, payment_status: e.target.value as 'paid' | 'unpaid' })}
                        >
                          <option value="unpaid">Belum Bayar</option>
                          <option value="paid">Sudah Bayar</option>
                        </select>
                      </td>
                      <td>
                        <input
                          type="text"
                          value={editFormData.information}
                          onChange={(e) => setEditFormData({ ...editFormData, information: e.target.value })}
                        />
                      </td>
                      <td>
                        <button onClick={handleSaveEdit}>Simpan</button>
                        <button onClick={handleCancelEdit}>Batal</button>
                      </td>
                    </tr>
                  ) : (
                    <tr key={item.id}>
                      <td>{index + 1}</td>
                      <td>{item.product_name}</td>
                      <td>{item.weight}</td>
                      <td>{item.quantity}</td>
                      <td>Rp {item.buy_price.toLocaleString('id-ID')}</td>
                      <td>Rp {item.sell_price.toLocaleString('id-ID')}</td>
                      <td>Rp {item.revenue_before_fee.toLocaleString('id-ID')}</td>
                      <td>Rp {getRevenueAfterDp(
                        item.revenue_before_fee,
                        notaDpInfo.totalGross,
                        notaDpInfo.dpUsed
                      ).toLocaleString('id-ID')}</td>
                      <td>
                        <span className={`status-badge ${item.payment_status}`}>
                          {item.payment_status === 'paid' ? 'Sudah Bayar' : 'Belum Bayar'}
                        </span>
                      </td>
                      <td>{item.information || '-'}</td>
                      <td>
                        <button onClick={() => handleEditItem(item)}>Edit</button>
                        <button onClick={() => handleDeleteItem(item.id)}>Hapus</button>
                      </td>
                    </tr>
                  )
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    );
  };

  // Render new form
  const renderNewForm = () => {
    const isEditingNota = Boolean(editingCustomerContext);
    return (
      <div className="new-stock-form-container">
        <button
          className="btn-back"
          onClick={() => {
            setShowNewForm(false);
            setEditingItem(null);
            setEditingCustomerContext(null);
            setLinkedBarterId(null);
            setBarterInItems([emptyBarterInItem()]);
          }}
        >
          ← Kembali
        </button>
        <h2>
          {isEditingNota
            ? 'Update Barang Keluar'
            : editingItem
              ? 'Edit Barang Keluar'
              : 'Catat Barang Keluar'}
        </h2>
        <form onSubmit={(e) => { e.preventDefault(); handleSaveNewStock(); }}>
          <div className="form-section">
            <div className="form-row">
              <div className="form-group">
                <label>Nama Customer *</label>
                <SearchableSelect
                  value={formData.customer_name}
                  onChange={(value) => handleCustomerSelect(value)}
                  required
                  disabled={isEditingNota}
                  placeholder="-- Pilih Customer --"
                  searchPlaceholder="Cari customer…"
                  options={[
                    ...(formData.customer_name &&
                    !masterCustomers.some((c) => c.customer_name === formData.customer_name)
                      ? [{ value: formData.customer_name, label: formData.customer_name }]
                      : []),
                    ...masterCustomers.map((customer) => ({
                      value: customer.customer_name,
                      label: customer.customer_name,
                    })),
                  ]}
                />
              </div>
              <div className="form-group">
                <label>Alamat Customer</label>
                <input
                  type="text"
                  value={formData.customer_address}
                  readOnly
                  placeholder="Otomatis dari Daftar Customer"
                />
              </div>
              <div className="form-group">
                <label>Tanggal Keberangkatan *</label>
                <input
                  type="date"
                  value={formData.departure_date}
                  onChange={(e) => setFormData({ ...formData, departure_date: e.target.value })}
                  required
                />
              </div>
            </div>
            <div className="form-row">
              <div className="form-group">
                <label>Nama Akun Pembayaran *</label>
                <SearchableSelect
                  value={formData.account_name}
                  onChange={(value) => setFormData({ ...formData, account_name: value })}
                  required
                  placeholder="-- Pilih Akun Pembayaran --"
                  searchPlaceholder="Cari akun pembayaran…"
                  options={[
                    ...(formData.account_name &&
                    !masterPaymentAccounts.some((a) => a.account_name === formData.account_name)
                      ? [{ value: formData.account_name, label: formData.account_name }]
                      : []),
                    ...masterPaymentAccounts.map((account) => ({
                      value: account.account_name,
                      label: `${account.account_name} - ${account.bank_name} (${account.account_number})`,
                    })),
                  ]}
                />
              </div>
              <div className="form-group form-group-barter-check">
                <label>Barter</label>
                <label className="barter-checkbox-label">
                  <input
                    type="checkbox"
                    checked={formData.is_barter}
                    onChange={(e) => {
                      const checked = e.target.checked;
                      setFormData({ ...formData, is_barter: checked });
                      if (checked) {
                        setBarterInItems((prev) =>
                          prev.length > 0 ? prev : [emptyBarterInItem()]
                        );
                      }
                    }}
                  />
                  <span>Transaksi ini barter</span>
                </label>
                <small className="barter-checkbox-hint">
                  Centang untuk menandai barter dan mengisi tabel barang diterima dari customer.
                </small>
              </div>
            </div>
            <div className="dp-summary-box">
              <div className="dp-grid">
                <div className="form-group">
                  <label>DP Awal</label>
                  <input
                    type="text"
                    inputMode="numeric"
                    autoComplete="off"
                    value={formData.dp_awal}
                    onChange={(e) => handleDpFieldChange('dp_awal', e.target.value)}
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
                    value={formatIntegerRupiahInput(String(Math.round(computeAutoSisaDpNumber())))}
                    readOnly
                    placeholder="0"
                    className="dp-money-input"
                  />
                </div>
              </div>
              <div className="payment-summary">
                <div><strong>Total Pendapatan:</strong> Rp {calculateTotalAmount().toLocaleString('id-ID')}</div>
                <div><strong>Rumus:</strong> Total pendapatan - (DP awal - Sisa DP)</div>
                <div><strong>Harga Akhir Dibayar Customer:</strong> Rp {calculateFinalPayment().toLocaleString('id-ID')}</div>
              </div>
            </div>

            <div className="ongkos-kirim-box">
              <div className="form-group">
                <label>Ongkos Kirim</label>
                <input
                  type="text"
                  inputMode="numeric"
                  autoComplete="off"
                  value={formData.ongkos_kirim}
                  onChange={(e) => handleDpFieldChange('ongkos_kirim', e.target.value)}
                  placeholder="0"
                  className="dp-money-input"
                />
              </div>
            </div>
          </div>

          <div className="form-section">
            <h3>Tabel Barang</h3>
            <div className="table-container outgoing-form-table-wrap">
                <table className="outgoing-form-table">
                  <thead>
                    <tr>
                      <th>No</th>
                      <th>Produk</th>
                      <th>Kode</th>
                      <th>Berat</th>
                      <th>Spl</th>
                      <th>Karung</th>
                      <th>H.Beli</th>
                      <th>H.Jual</th>
                      <th>Pendapatan</th>
                      <th>Status</th>
                      <th>Ket</th>
                      <th>Aksi</th>
                    </tr>
                  </thead>
                  <tbody>
                    {formData.items.map((item, index) => (
                      <tr key={index}>
                        <td>{index + 1}</td>
                        <td>
                          <SearchableSelect
                            className="compact"
                            value={item.product_name}
                            onChange={(value) => handleItemChange(index, 'product_name', value)}
                            required
                            placeholder="Pilih Produk"
                            searchPlaceholder="Cari jenis barang…"
                            options={[
                              ...(item.product_name &&
                              !productTypes.some((productType) => productType.name === item.product_name)
                                ? [{ value: item.product_name, label: item.product_name }]
                                : []),
                              ...productTypes.map((productType) => ({
                                value: productType.name,
                                label: productType.name,
                              })),
                            ]}
                          />
                        </td>
                        <td>
                          {item.product_name ? (
                            <div className="multi-supplier-select">
                              <button
                                type="button"
                                className="multi-supplier-trigger"
                                title={
                                  (item.selected_supplier_codes || []).length > 0
                                    ? (item.selected_supplier_codes || [])
                                        .map(getSupplierCodeFromKey)
                                        .join(', ')
                                    : 'Pilih Kode Supplier'
                                }
                                onClick={async () => {
                                  const isOpen = openSupplierDropdown === index;
                                  if (isOpen) {
                                    setOpenSupplierDropdown(null);
                                    return;
                                  }

                                  // Pastikan opsi stok tersedia saat edit / ganti produk
                                  if (!stockOptions[index] || stockOptions[index].length === 0) {
                                    try {
                                      const response = await axios.get(
                                        `/api/sales/stock-info/${encodeURIComponent(item.product_name)}`
                                      );
                                      const stockInfo = response.data.data || [];
                                      setStockOptions((prev) => ({ ...prev, [index]: stockInfo }));
                                      if (stockInfo.length === 0) {
                                        setToast({
                                          message: `Tidak ada sisa stok untuk ${item.product_name}`,
                                          type: 'error',
                                        });
                                      }
                                    } catch (error: any) {
                                      setToast({
                                        message: error.response?.data?.error || 'Gagal memuat kode stok',
                                        type: 'error',
                                      });
                                      return;
                                    }
                                  }

                                  setOpenSupplierDropdown(index);
                                  setSupplierSearchByRow({ ...supplierSearchByRow, [index]: '' });
                                }}
                              >
                                {(item.selected_supplier_codes || []).length > 0
                                  ? truncateSupplierCodeSlot(
                                      (item.selected_supplier_codes || [])
                                        .map(getSupplierCodeFromKey)
                                        .join(', '),
                                      28
                                    )
                                  : 'Pilih Kode Supplier'}
                              </button>
                            </div>
                          ) : (
                            <input
                              type="text"
                              value={item.supplier_code}
                              disabled
                              placeholder="Pilih produk dulu"
                            />
                          )}
                        </td>
                        <td>
                          <input
                            type="number"
                            step="0.01"
                            min="0"
                            value={item.weight}
                            readOnly
                            className="fixed-field"
                            required
                          />
                        </td>
                        <td>
                          <input
                            type="number"
                            step="0.01"
                            min="0"
                            value={item.speleng}
                            onChange={(e) => handleItemChange(index, 'speleng', e.target.value)}
                            placeholder="0"
                          />
                        </td>
                        <td>
                          <input
                            type="number"
                            min="0"
                            value={item.quantity}
                            onChange={(e) => handleItemChange(index, 'quantity', e.target.value)}
                            placeholder="0"
                            title="Jumlah karung dapat diisi manual"
                          />
                        </td>
                        <td>
                          <input
                            type="number"
                            step="1"
                            min="0"
                            value={item.buy_price}
                            onChange={(e) => handleItemChange(index, 'buy_price', e.target.value)}
                            onBlur={() => handleBuyPriceBlur(index)}
                            placeholder="0"
                            title="Harga beli bulat ke atas (tanpa koma)"
                          />
                        </td>
                        <td>
                          <input
                            type="number"
                            step="0.01"
                            value={item.sell_price}
                            onChange={(e) => handleItemChange(index, 'sell_price', e.target.value)}
                            required
                          />
                        </td>
                        <td className="revenue-cell">
                          Rp {((parseFloat(item.weight) || 0) * (parseFloat(item.sell_price) || 0)).toLocaleString('id-ID')}
                        </td>
                        <td>
                          <select
                            value={item.payment_status}
                            onChange={(e) => handleItemChange(index, 'payment_status', e.target.value)}
                            required
                          >
                            <option value="unpaid">Belum</option>
                            <option value="paid">Lunas</option>
                          </select>
                        </td>
                        <td>
                          <input
                            type="text"
                            value={item.information}
                            onChange={(e) => handleItemChange(index, 'information', e.target.value)}
                          />
                        </td>
                        <td>
                          {formData.items.length > 1 && (
                            <button type="button" className="btn-row-delete" onClick={() => handleRemoveRow(index)}>×</button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <button type="button" className="btn-add-row" onClick={handleAddRow}>
                  + Add Row
                </button>
              </div>
          </div>

          {formData.is_barter && (
            <div className="form-section barter-in-section">
              <h3>Tabel Barang Barter (Diterima dari Customer)</h3>
              <p className="barter-in-hint">
                Isi barang yang diterima sebagai tukar. Pada catatan baru, isi tabel ini agar sistem
                menyimpan barter lengkap (keluar + masuk). Status barter juga tampil di Tagihan.
              </p>
              <div className="table-container outgoing-form-table-wrap">
                <table className="outgoing-form-table barter-in-table">
                  <thead>
                    <tr>
                      <th>No</th>
                      <th>Produk</th>
                      <th>Berat (kg)</th>
                      <th>Karung</th>
                      <th>Harga / kg</th>
                      <th>Nilai</th>
                      <th>Aksi</th>
                    </tr>
                  </thead>
                  <tbody>
                    {barterInItems.map((row, index) => {
                      const weight = parseFloat(String(row.weight).replace(',', '.')) || 0;
                      const price = parseFloat(String(row.price).replace(',', '.')) || 0;
                      const nilai = weight * price;
                      return (
                        <tr key={`barter-in-${index}`}>
                          <td>{index + 1}</td>
                          <td>
                            <SearchableSelect
                              className="compact"
                              value={row.product_name}
                              onChange={(value) => {
                                setBarterInItems((prev) =>
                                  prev.map((r, i) =>
                                    i === index ? { ...r, product_name: value } : r
                                  )
                                );
                              }}
                              placeholder="Pilih Produk"
                              searchPlaceholder="Cari jenis barang…"
                              options={[
                                ...(row.product_name &&
                                !productTypes.some((p) => p.name === row.product_name)
                                  ? [{ value: row.product_name, label: row.product_name }]
                                  : []),
                                ...productTypes.map((p) => ({
                                  value: p.name,
                                  label: p.name,
                                })),
                              ]}
                              disabled={Boolean(linkedBarterId)}
                            />
                          </td>
                          <td>
                            <input
                              type="number"
                              step="0.01"
                              min="0"
                              value={row.weight}
                              onChange={(e) => {
                                const value = e.target.value;
                                setBarterInItems((prev) =>
                                  prev.map((r, i) =>
                                    i === index ? { ...r, weight: value } : r
                                  )
                                );
                              }}
                              placeholder="0"
                              disabled={Boolean(linkedBarterId)}
                            />
                          </td>
                          <td>
                            <input
                              type="number"
                              min="0"
                              value={row.quantity}
                              onChange={(e) => {
                                const value = e.target.value;
                                setBarterInItems((prev) =>
                                  prev.map((r, i) =>
                                    i === index ? { ...r, quantity: value } : r
                                  )
                                );
                              }}
                              placeholder="0"
                              disabled={Boolean(linkedBarterId)}
                            />
                          </td>
                          <td>
                            <input
                              type="number"
                              step="0.01"
                              min="0"
                              value={row.price}
                              onChange={(e) => {
                                const value = e.target.value;
                                setBarterInItems((prev) =>
                                  prev.map((r, i) =>
                                    i === index ? { ...r, price: value } : r
                                  )
                                );
                              }}
                              placeholder="0"
                              disabled={Boolean(linkedBarterId)}
                            />
                          </td>
                          <td className="revenue-cell">
                            Rp {Math.round(nilai).toLocaleString('id-ID')}
                          </td>
                          <td>
                            {!linkedBarterId && (
                              <button
                                type="button"
                                className="btn-remove-row"
                                onClick={() => {
                                  setBarterInItems((prev) =>
                                    prev.length <= 1
                                      ? [emptyBarterInItem()]
                                      : prev.filter((_, i) => i !== index)
                                  );
                                }}
                              >
                                Hapus
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              {!linkedBarterId && (
                <button
                  type="button"
                  className="btn-add-row"
                  onClick={() => setBarterInItems((prev) => [...prev, emptyBarterInItem()])}
                >
                  + Tambah Barang Barter
                </button>
              )}
              {linkedBarterId && (
                <small className="barter-in-hint">
                  Barang masuk dari transaksi barter terkait (ID {linkedBarterId}). Ubah lewat menu Barter.
                </small>
              )}
            </div>
          )}

          {openSupplierDropdown !== null && formData.items[openSupplierDropdown] && (
            (() => {
              const rowIndex = openSupplierDropdown;
              const currentItem = formData.items[rowIndex];
              const usedByOtherRows = formData.items
                .filter((it, j) => j !== rowIndex && it.product_name === currentItem.product_name)
                .flatMap((it) => it.selected_supplier_codes || []);
              const isCodeSelected = (selected: string[], stock: any) => {
                const lotKey = getLotKey(stock);
                if (selected.includes(lotKey)) return true;
                const plain = String(stock?.supplier_code || '').trim();
                if (!plain || !selected.includes(plain)) return false;
                // Legacy: plain code hanya cocok jika cuma 1 lot kode itu
                const sameCodeCount = (stockOptions[rowIndex] || []).filter(
                  (o: any) => String(o?.supplier_code || '').trim() === plain
                ).length;
                return sameCodeCount === 1;
              };
              const isCodeUsedElsewhere = (stock: any) => {
                const lotKey = getLotKey(stock);
                const plain = String(stock?.supplier_code || '').trim();
                return usedByOtherRows.some((code) => {
                  if (code === lotKey) return true;
                  // Legacy plain code tanpa lot id = blok semua lot kode itu
                  if (plain && code === plain) return true;
                  return false;
                });
              };
              const availableOptions = (stockOptions[rowIndex] || []).filter(
                (opt: { supplier_code: string; goods_name?: string }) => {
                  const product = String(currentItem.product_name || '').trim().toUpperCase();
                  const optName = String(opt.goods_name || '').trim().toUpperCase();
                  // Abaikan stok yang nama barangnya beda (jika API mengirim goods_name)
                  if (product && optName && optName !== product) return false;
                  return (
                    isCodeSelected(currentItem.selected_supplier_codes || [], opt) ||
                    !isCodeUsedElsewhere(opt)
                  );
                }
              );
              return (
                <div className="supplier-modal-overlay" {...overlayDismissProps(() => setOpenSupplierDropdown(null))}>
                  <div className="supplier-modal-window" onClick={(e) => e.stopPropagation()}>
                    <button
                      type="button"
                      className="supplier-modal-close"
                      onClick={() => setOpenSupplierDropdown(null)}
                    >
                      ×
                    </button>
                    <div className="multi-supplier-tab">
                      {currentItem.product_name || 'Pilih Produk Dulu'}
                    </div>
                    <div className="multi-supplier-search-wrap">
                      <input
                        type="text"
                        className="multi-supplier-search"
                        placeholder="Cari kode / retur / supplier..."
                        value={supplierSearchByRow[rowIndex] || ''}
                        onChange={(e) => setSupplierSearchByRow({ ...supplierSearchByRow, [rowIndex]: e.target.value })}
                      />
                    </div>
                    <div className="supplier-cut-table-wrap">
                      <table className="supplier-cut-table">
                        <thead>
                          <tr>
                            <th className="col-check"></th>
                            <th>Kode Barang</th>
                            <th>Supplier</th>
                            <th>Tgl Masuk</th>
                            <th className="col-num">Stok (kg)</th>
                            <th className="col-num">Stok Karung</th>
                            <th className="col-ambil">Ambil (kg)</th>
                            <th className="col-ambil">Ambil Karung</th>
                            <th className="col-action">Aksi</th>
                          </tr>
                        </thead>
                        <tbody>
                          {availableOptions
                            .filter((stock: {
                              supplier_code: string;
                              display_code?: string;
                              supplier_name?: string;
                              return_origin?: string;
                            }) => {
                              const q = (supplierSearchByRow[rowIndex] || '').toLowerCase().trim();
                              if (!q) return true;
                              return (
                                String(stock.display_code || stock.supplier_code || '').toLowerCase().includes(q) ||
                                String(stock.supplier_code || '').toLowerCase().includes(q) ||
                                String(stock.supplier_name || '').toLowerCase().includes(q) ||
                                String(stock.return_origin || '').toLowerCase().includes(q)
                              );
                            })
                            .map((stock: {
                              supplier_code: string;
                              display_code?: string;
                              supplier_name?: string;
                              arrival_date?: string;
                              weight?: number;
                              jumlah_karung?: number;
                              incoming_stock_id?: number;
                              is_return_goods?: boolean;
                              return_origin?: string;
                            }, stockIndex: number) => {
                              const lotKey = getLotKey(stock);
                              const isSelected = isCodeSelected(currentItem.selected_supplier_codes || [], stock);
                              const alloc = currentItem.code_allocations?.[lotKey]
                                || currentItem.code_allocations?.[stock.supplier_code];
                              const codeLabel = stock.display_code || stock.supplier_code;
                              return (
                                <tr
                                  key={stockIndex}
                                  className={`${isSelected ? 'is-selected' : ''}${stock.is_return_goods ? ' is-return-lot' : ''}`}
                                >
                                  <td className="col-check">
                                    <input
                                      type="checkbox"
                                      checked={isSelected}
                                      onChange={(e) => handleSupplierCodeToggle(rowIndex, lotKey, e.target.checked)}
                                    />
                                  </td>
                                  <td className="col-code" title={codeLabel}>
                                    {codeLabel}
                                    {stock.is_return_goods ? (
                                      <span
                                        style={{
                                          marginLeft: 6,
                                          fontSize: 10,
                                          fontWeight: 700,
                                          color: '#9a3412',
                                          background: '#ffedd5',
                                          borderRadius: 3,
                                          padding: '1px 4px',
                                        }}
                                      >
                                        RETUR
                                      </span>
                                    ) : null}
                                  </td>
                                  <td className="col-supplier" title={stock.supplier_name || stock.return_origin || ''}>
                                    {stock.supplier_name || '-'}
                                  </td>
                                  <td>{stock.arrival_date ? formatDateDisplayId(stock.arrival_date) : '-'}</td>
                                  <td className="col-num">{formatWeightDisplay(stock.weight)}</td>
                                  <td className="col-num">
                                    <input
                                      type="number"
                                      className="supplier-cut-input"
                                      min="0"
                                      value={stock.jumlah_karung ?? 0}
                                      onChange={(e) => handleStockKarungChange(rowIndex, lotKey, e.target.value)}
                                      title="Stok karung dapat disesuaikan manual"
                                    />
                                  </td>
                                  <td className="col-ambil">
                                    <input
                                      type="number"
                                      className="supplier-cut-input"
                                      min="0"
                                      max={Number(stock.weight) > 0 ? Number(stock.weight) : undefined}
                                      step="0.01"
                                      disabled={!isSelected || alloc?.cut_done}
                                      value={isSelected ? (alloc?.take_weight ?? '') : ''}
                                      onChange={(e) => handleCodeAllocationChange(rowIndex, lotKey, 'take_weight', e.target.value)}
                                      placeholder="0"
                                      title={`Maks ${formatWeightDisplay(stock.weight)} kg`}
                                    />
                                  </td>
                                  <td className="col-ambil">
                                    <input
                                      type="number"
                                      className="supplier-cut-input"
                                      min="0"
                                      max={Number(stock.jumlah_karung) > 0 ? Number(stock.jumlah_karung) : undefined}
                                      disabled={!isSelected || alloc?.cut_done}
                                      value={isSelected ? (alloc?.take_karung ?? '') : ''}
                                      onChange={(e) => handleCodeAllocationChange(rowIndex, lotKey, 'take_karung', e.target.value)}
                                      placeholder="0"
                                      title={Number(stock.jumlah_karung) > 0
                                        ? `Maks ${stock.jumlah_karung} karung`
                                        : 'Isi stok karung manual jika perlu'}
                                    />
                                  </td>
                                  <td className="col-action">
                                    <div className="supplier-cut-actions">
                                      <button
                                        type="button"
                                        className={`btn-potong-stok btn-potong-stok-sm${alloc?.cut_done ? ' is-cut' : ''}`}
                                        disabled={!isSelected || alloc?.cut_done || editingItem !== null}
                                        onClick={() => handlePotongStokCode(rowIndex, lotKey)}
                                      >
                                        {alloc?.cut_done ? 'Sudah' : 'Potong'}
                                      </button>
                                      <button
                                        type="button"
                                        className="btn-tambah-stok btn-tambah-stok-sm"
                                        disabled={!stock.incoming_stock_id}
                                        onClick={() => openAddStockModal(rowIndex, lotKey)}
                                        title="Darurat: sesuaikan stok tersedia"
                                      >
                                        Tambah Stok
                                      </button>
                                    </div>
                                  </td>
                                </tr>
                              );
                            })}
                        </tbody>
                      </table>
                    </div>
                    <div className="uncoded-stock-panel">
                      <div className="uncoded-stock-panel-title">
                        Koreksi tanpa kode (human error)
                      </div>
                      <p className="uncoded-stock-panel-hint">
                        Isi kg &amp; karung yang tidak punya kode. Harga beli memakai{' '}
                        <strong>H.Beli</strong> di Tabel Barang. Sistem menambah stok lalu
                        memotongnya kembali (net stok gudang tetap 0), agar berat tetap masuk nota.
                      </p>
                      <div className="uncoded-stock-row">
                        <div className="uncoded-stock-label">
                          <strong>TANPA KODE</strong>
                          <span>Koreksi / Human Error</span>
                        </div>
                        <label className="uncoded-stock-field">
                          <span>Ambil (kg)</span>
                          <input
                            type="number"
                            min="0"
                            step="0.01"
                            className="supplier-cut-input"
                            value={(uncodedDraftByRow[rowIndex] || { weight: '' }).weight}
                            onChange={(e) =>
                              setUncodedDraftByRow({
                                ...uncodedDraftByRow,
                                [rowIndex]: {
                                  weight: e.target.value,
                                  karung: (uncodedDraftByRow[rowIndex] || { karung: '' }).karung,
                                },
                              })
                            }
                            placeholder="0"
                            disabled={uncodedSavingRow === rowIndex || editingItem !== null}
                          />
                        </label>
                        <label className="uncoded-stock-field">
                          <span>Ambil Karung</span>
                          <input
                            type="number"
                            min="0"
                            step="1"
                            className="supplier-cut-input"
                            value={(uncodedDraftByRow[rowIndex] || { karung: '' }).karung}
                            onChange={(e) =>
                              setUncodedDraftByRow({
                                ...uncodedDraftByRow,
                                [rowIndex]: {
                                  weight: (uncodedDraftByRow[rowIndex] || { weight: '' }).weight,
                                  karung: e.target.value,
                                },
                              })
                            }
                            placeholder="0"
                            disabled={uncodedSavingRow === rowIndex || editingItem !== null}
                          />
                        </label>
                        <button
                          type="button"
                          className="btn-uncoded-apply"
                          disabled={uncodedSavingRow === rowIndex || editingItem !== null}
                          onClick={() => handleApplyUncodedStock(rowIndex)}
                        >
                          {uncodedSavingRow === rowIndex ? 'Menyimpan…' : 'Terapkan (+/−)'}
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })()
          )}

          {addStockModal && (
            <div className="add-stock-modal-overlay" {...overlayDismissProps(() => { if (!addStockSaving) setAddStockModal(null); })}>
              <div className="add-stock-modal" onClick={(e) => e.stopPropagation()}>
                <div className="add-stock-modal-header">
                  <div>
                    <h3>Tambah / Sesuaikan Stok</h3>
                    <p>
                      {addStockModal.goodsName || 'Produk'} · {addStockModal.supplierCode}
                    </p>
                  </div>
                  <button
                    type="button"
                    className="add-stock-modal-close"
                    onClick={() => !addStockSaving && setAddStockModal(null)}
                  >
                    ×
                  </button>
                </div>
                <p className="add-stock-modal-hint">
                  Untuk keadaan darurat bila stok tersedia kurang dari yang akan dikirim.
                  Nilai di bawah adalah sisa stok saat ini dan bisa diubah.
                </p>
                <div className="add-stock-modal-grid">
                  <div className="form-group">
                    <label>Stok (kg) *</label>
                    <input
                      type="number"
                      min="0"
                      step="0.001"
                      value={addStockModal.weight}
                      onChange={(e) =>
                        setAddStockModal({ ...addStockModal, weight: e.target.value })
                      }
                      disabled={addStockSaving}
                      autoFocus
                    />
                  </div>
                  <div className="form-group">
                    <label>Stok Karung *</label>
                    <input
                      type="number"
                      min="0"
                      step="1"
                      value={addStockModal.jumlah_karung}
                      onChange={(e) =>
                        setAddStockModal({ ...addStockModal, jumlah_karung: e.target.value })
                      }
                      disabled={addStockSaving}
                    />
                  </div>
                </div>
                <div className="add-stock-modal-actions">
                  <button
                    type="button"
                    className="btn-cancel"
                    onClick={() => setAddStockModal(null)}
                    disabled={addStockSaving}
                  >
                    Batal
                  </button>
                  <button
                    type="button"
                    className="btn-save-form"
                    onClick={handleSaveAddStock}
                    disabled={addStockSaving}
                  >
                    {addStockSaving ? 'Menyimpan...' : 'Simpan Stok'}
                  </button>
                </div>
              </div>
            </div>
          )}

          <div className="form-section">
            <h3>Surat Jalan</h3>
            <div className="form-row">
              <div className="form-group">
                <label>Nama Sopir</label>
                <input
                  type="text"
                  value={suratJalanData.nama_sopir}
                  onChange={(e) => setSuratJalanData({ ...suratJalanData, nama_sopir: e.target.value })}
                  placeholder="Nama Sopir"
                />
              </div>
              <div className="form-group">
                <label>Jenis Kendaraan</label>
                <select
                  value={suratJalanData.jenis_kendaraan}
                  onChange={(e) => setSuratJalanData({ ...suratJalanData, jenis_kendaraan: e.target.value })}
                >
                  <option value="">Pilih Jenis Kendaraan</option>
                  <option value="Colt Diesel">Colt Diesel</option>
                  <option value="FUSO">FUSO</option>
                </select>
              </div>
              <div className="form-group">
                <label>Plat Nomor</label>
                <input
                  type="text"
                  value={suratJalanData.plat_nomor}
                  onChange={(e) => setSuratJalanData({ ...suratJalanData, plat_nomor: e.target.value })}
                  placeholder="Plat Nomor"
                />
              </div>
            </div>
          </div>

          <div className="form-actions">
            <button type="button" className="btn-print-surat-jalan" onClick={handlePrintSuratJalan}>
              🖼️ Unduh Surat Jalan (PNG)
            </button>
            <button type="button" className="btn-print-nota-penjualan" onClick={handlePrintNotaPenjualan}>
              {masterPaymentAccounts.find((a) => a.account_name === formData.account_name)?.is_invoice
                ? '🖨️ Cetak Invoice'
                : '🖼️ Unduh Nota Penjualan (PNG)'}
            </button>
            <button type="submit" className="btn-save-form">
              {editingItem ? '💾 Update' : '💾 Simpan'}
            </button>
          </div>
        </form>
      </div>
    );
  };

  const handleOpenNewForm = () => {
    setEditingItem(null);
    setEditingCustomerContext(null);
    setLinkedBarterId(null);
    setBarterInItems([emptyBarterInItem()]);
    setFormData({
      customer_name: '',
      customer_address: '',
      departure_date: '',
      account_name: '',
      is_barter: false,
      dp_awal: '',
      sisa_dp: '',
      ongkos_kirim: '',
      items: [emptyFormItem()],
    });
    setSuratJalanData({ nama_sopir: '', jenis_kendaraan: '', plat_nomor: '' });
    setShowNewForm(true);
  };

  // Main render
  const renderContent = () => {
    if (showNewForm) return renderNewForm();
    if (selectedCustomer) return renderCustomerItems();
    if (selectedDate) return renderCustomersList();
    return renderCalendar();
  };

  return (
    <>
      {!showNewForm && !selectedDate && (
        <div className="calendar-action-bar">
          <div className="calendar-action-group">
            <button type="button" className="btn-action-bar" onClick={openRekapStok}>
              Rekap Stok
            </button>
            <button type="button" className="btn-action-bar" onClick={openRekapPenjualan}>
              Rekap Penjualan
            </button>
          </div>
          <button type="button" className="btn-action-bar btn-action-bar-primary" onClick={handleOpenNewForm}>
            + Catat Barang Keluar
          </button>
        </div>
      )}
      {toast && (
        <div className={`outgoing-toast outgoing-toast-${toast.type}`} role="alert">
          {toast.type === 'success' && <span className="outgoing-toast-icon">✓</span>}
          {toast.type === 'error' && <span className="outgoing-toast-icon">!</span>}
          {toast.message}
        </div>
      )}
      {renderContent()}

      {showDeleteConfirm && customerToDelete && (
        <div style={{
          position: 'fixed',
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          backgroundColor: 'rgba(0, 0, 0, 0.5)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          zIndex: 3000
        }}>
          <div style={{
            backgroundColor: 'white',
            padding: '30px',
            borderRadius: '8px',
            maxWidth: '400px',
            boxShadow: '0 4px 20px rgba(0, 0, 0, 0.3)'
          }}>
            <h3 style={{ marginTop: 0, marginBottom: '15px', color: '#333' }}>Konfirmasi Hapus</h3>
            <p style={{ marginBottom: '20px', color: '#666', lineHeight: '1.5' }}>
              Apakah Anda yakin ingin menghapus semua data barang keluar dari{' '}
              <strong>{customerToDelete.customer_name}</strong> pada tanggal{' '}
              <strong>{selectedDate}</strong>?
              <br />
              Stok akan dikembalikan secara otomatis.
            </p>
            <div style={{ display: 'flex', gap: '10px', justifyContent: 'flex-end' }}>
              <button
                type="button"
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
                Batal
              </button>
              <button
                type="button"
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
                Hapus
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};

export default OutgoingStockCalendar;

