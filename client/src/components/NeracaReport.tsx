import React, { useEffect, useMemo, useState } from 'react';
import axios from 'axios';
import { formatCurrency, formatMonth, formatNumberDots, parseRupiahInput } from '../utils/accountingUtils';
import RupiahInput from './RupiahInput';
import PlantReportTabs, {
  formalCompanyTitle,
  plantShortLabel,
  usePlants,
} from './PlantReportTabs';
import './AccountingDashboard.css';
import './AccountingFormal.css';

interface OperasionalSnapshot {
  as_of_date: string;
  kas: number;
  bank: number;
  piutang_usaha: number;
  piutang_karyawan: number;
  um_gilingan: number;
  persediaan: number;
  stok_retur_pabrik: number;
}

type LineKey =
  | 'kas'
  | 'bank'
  | 'piutang_usaha'
  | 'piutang_karyawan'
  | 'piutang_lain'
  | 'um_gilingan'
  | 'persediaan'
  | 'stok_retur_pabrik'
  | 'inventaris_mesin'
  | 'inventaris_kendaraan'
  | 'tanah_bangunan'
  | 'aktiva_lain'
  | 'akumulasi_penyusutan'
  | 'tanah_sukabumi'
  | 'hutang_dagang'
  | 'hutang_lain'
  | 'hutang_kendaraan'
  | 'hutang_mesin'
  | 'hutang_bank'
  | 'modal_awal'
  | 'setoran_modal'
  | 'laba_ditahan'
  | 'laba_bulan_lalu'
  | 'laba_bulan_berjalan';

interface LineDef {
  key: LineKey;
  label: string;
  auto?: boolean;
  section: 'aktiva_lancar' | 'aktiva_tetap' | 'aktiva_lain' | 'hutang_pendek' | 'hutang_panjang' | 'modal';
}

const LINE_DEFS: LineDef[] = [
  { key: 'kas', label: 'Kas', auto: true, section: 'aktiva_lancar' },
  { key: 'bank', label: 'Bank', auto: true, section: 'aktiva_lancar' },
  { key: 'piutang_usaha', label: 'Piutang Usaha', auto: true, section: 'aktiva_lancar' },
  { key: 'piutang_karyawan', label: 'Piutang Kary.', auto: true, section: 'aktiva_lancar' },
  { key: 'piutang_lain', label: 'Piutang Lain-lain', section: 'aktiva_lancar' },
  { key: 'um_gilingan', label: 'UM Gilingan', auto: true, section: 'aktiva_lancar' },
  { key: 'persediaan', label: 'Persediaan', auto: true, section: 'aktiva_lancar' },
  { key: 'stok_retur_pabrik', label: 'Stock Retur Dipabrik', auto: true, section: 'aktiva_lancar' },
  { key: 'inventaris_mesin', label: 'INVENTARIS MESIN', section: 'aktiva_tetap' },
  { key: 'inventaris_kendaraan', label: 'INVENTARIS KENDARAAN', section: 'aktiva_tetap' },
  { key: 'tanah_bangunan', label: 'TANAH DAN BANGUNAN', section: 'aktiva_tetap' },
  { key: 'aktiva_lain', label: 'AKTIVA LAIN', section: 'aktiva_tetap' },
  { key: 'akumulasi_penyusutan', label: 'AKUMULASI PENYUSUTAN', section: 'aktiva_tetap' },
  { key: 'tanah_sukabumi', label: 'Tanah & Bgn Sukabumi', section: 'aktiva_lain' },
  { key: 'hutang_dagang', label: 'HUTANG DAGANG', section: 'hutang_pendek' },
  { key: 'hutang_lain', label: 'HUTANG LAIN-LAIN', section: 'hutang_pendek' },
  { key: 'hutang_kendaraan', label: 'HUTANG KENDARAAN', section: 'hutang_pendek' },
  { key: 'hutang_mesin', label: 'HUTANG MESIN', section: 'hutang_panjang' },
  { key: 'hutang_bank', label: 'HUTANG BANK', section: 'hutang_panjang' },
  { key: 'modal_awal', label: 'MODAL AWAL', section: 'modal' },
  { key: 'setoran_modal', label: 'SETORAN MODAL', section: 'modal' },
  { key: 'laba_ditahan', label: 'LABA DITAHAN', section: 'modal' },
  { key: 'laba_bulan_lalu', label: 'LABA/RUGI S/D BULAN LALU', section: 'modal' },
  { key: 'laba_bulan_berjalan', label: 'LABA/RUGI BULAN BERJALAN', section: 'modal' },
];

const AUTO_KEYS: LineKey[] = [
  'kas',
  'bank',
  'piutang_usaha',
  'piutang_karyawan',
  'um_gilingan',
  'persediaan',
  'stok_retur_pabrik',
];
const MANUAL_STORAGE_KEY = 'flamboyant-neraca-manual-v1';

const today = () => new Date().toISOString().slice(0, 10);
const firstOfYear = () => `${new Date().getFullYear()}-01-01`;

interface Period {
  key: string;
  label: string;
  asOfDate: string;
}

const monthEnds = (startDate: string, endDate: string): Period[] => {
  const start = new Date(`${startDate}T00:00:00`);
  const end = new Date(`${endDate}T00:00:00`);
  const cursor = new Date(start.getFullYear(), start.getMonth(), 1);
  const result: Period[] = [];
  while (cursor <= end) {
    const year = cursor.getFullYear();
    const month = cursor.getMonth();
    const key = `${year}-${String(month + 1).padStart(2, '0')}`;
    const lastDay = new Date(year, month + 1, 0).toISOString().slice(0, 10);
    result.push({
      key,
      label: formatMonth(key).toUpperCase(),
      asOfDate: lastDay > endDate ? endDate : lastDay,
    });
    cursor.setMonth(cursor.getMonth() + 1);
  }
  return result;
};

const loadManualStore = (): Record<string, Record<string, number>> => {
  try {
    const raw = localStorage.getItem(MANUAL_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
};

const saveManualStore = (store: Record<string, Record<string, number>>) => {
  try {
    localStorage.setItem(MANUAL_STORAGE_KEY, JSON.stringify(store));
  } catch {
    // ignore
  }
};

const amount = (value: number) => (value === 0 ? '-' : formatNumberDots(value));

const NeracaReport: React.FC = () => {
  const plants = usePlants();
  const [selectedPlantId, setSelectedPlantId] = useState('1');
  const [startDate, setStartDate] = useState(firstOfYear());
  const [endDate, setEndDate] = useState(today());
  const [periods, setPeriods] = useState<Period[]>([]);
  const [autoByDate, setAutoByDate] = useState<Record<string, OperasionalSnapshot>>({});
  const [manualByDate, setManualByDate] = useState<Record<string, Record<string, number>>>(() => loadManualStore());
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState<{ asOfDate: string; key: LineKey } | null>(null);
  const [editValue, setEditValue] = useState('');

  const selectedPlant = plants.find((p) => String(p.id) === selectedPlantId) || null;

  useEffect(() => {
    if (plants.length && !plants.some((p) => String(p.id) === selectedPlantId)) {
      setSelectedPlantId(String(plants[0].id));
    }
  }, [plants, selectedPlantId]);

  const fetchData = async () => {
    setLoading(true);
    try {
      const nextPeriods = monthEnds(startDate, endDate);
      setPeriods(nextPeriods);
      const responses = await Promise.all(
        nextPeriods.map((period) =>
          axios.get('/api/accounting/laporan/neraca-operasional', {
            params: { asOfDate: period.asOfDate },
          })
        )
      );
      const map: Record<string, OperasionalSnapshot> = {};
      responses.forEach((res, i) => {
        map[nextPeriods[i].asOfDate] = res.data.data as OperasionalSnapshot;
      });
      setAutoByDate(map);
    } catch (e) {
      console.error(e);
      setAutoByDate({});
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [startDate, endDate, selectedPlantId]);

  const getLineValue = (asOfDate: string, key: LineKey): number => {
    if (AUTO_KEYS.includes(key)) {
      const snap = autoByDate[asOfDate];
      if (!snap) return 0;
      if (key === 'kas') return Number(snap.kas) || 0;
      if (key === 'bank') return Number(snap.bank) || 0;
      if (key === 'piutang_usaha') return Number(snap.piutang_usaha) || 0;
      if (key === 'piutang_karyawan') return Number(snap.piutang_karyawan) || 0;
      if (key === 'um_gilingan') return Number(snap.um_gilingan) || 0;
      if (key === 'persediaan') return Number(snap.persediaan) || 0;
      if (key === 'stok_retur_pabrik') return Number(snap.stok_retur_pabrik) || 0;
    }
    return Number(manualByDate[asOfDate]?.[key]) || 0;
  };

  const setManualValue = (asOfDate: string, key: LineKey, value: number) => {
    setManualByDate((prev) => {
      const next = {
        ...prev,
        [asOfDate]: {
          ...(prev[asOfDate] || {}),
          [key]: value,
        },
      };
      saveManualStore(next);
      return next;
    });
  };

  const sumSection = (asOfDate: string, section: LineDef['section']) =>
    LINE_DEFS.filter((l) => l.section === section).reduce((s, l) => {
      const v = getLineValue(asOfDate, l.key);
      // akumulasi penyusutan mengurangi aktiva tetap
      if (l.key === 'akumulasi_penyusutan') return s - Math.abs(v);
      return s + v;
    }, 0);

  const totals = useMemo(() => {
    return periods.map((period) => {
      const d = period.asOfDate;
      const aktivaLancar = sumSection(d, 'aktiva_lancar');
      const aktivaTetap = sumSection(d, 'aktiva_tetap');
      const aktivaLain = sumSection(d, 'aktiva_lain');
      const totalAktiva = aktivaLancar + aktivaTetap + aktivaLain;
      const hutangPendek = sumSection(d, 'hutang_pendek');
      const hutangPanjang = sumSection(d, 'hutang_panjang');
      const modal = sumSection(d, 'modal');
      const totalPasiva = hutangPendek + hutangPanjang + modal;
      return {
        asOfDate: d,
        aktivaLancar,
        aktivaTetap,
        aktivaLain,
        totalAktiva,
        hutangPendek,
        hutangPanjang,
        modal,
        totalPasiva,
        difference: totalAktiva - totalPasiva,
      };
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [periods, autoByDate, manualByDate]);

  const startEdit = (asOfDate: string, key: LineKey) => {
    if (AUTO_KEYS.includes(key)) return;
    setEditing({ asOfDate, key });
    setEditValue(formatNumberDots(getLineValue(asOfDate, key)));
  };

  const commitEdit = () => {
    if (!editing) return;
    setManualValue(editing.asOfDate, editing.key, parseRupiahInput(editValue));
    setEditing(null);
    setEditValue('');
  };

  const renderLineCells = (line: LineDef, no: number) => (
    <tr key={line.key}>
      <td className="formal-no">{no}</td>
      <td>
        {line.label}
        {line.auto && <small className="neraca-auto-tag"> otomatis</small>}
      </td>
      {periods.map((period) => {
        const value = getLineValue(period.asOfDate, line.key);
        const isEditing =
          editing?.asOfDate === period.asOfDate && editing?.key === line.key;
        return (
          <td className="formal-number" key={period.key}>
            {line.auto ? (
              amount(value)
            ) : isEditing ? (
              <div className="neraca-edit-wrap" onClick={(e) => e.stopPropagation()}>
                <RupiahInput value={editValue} onChange={setEditValue} />
                <button type="button" className="btn-primary neraca-edit-btn" onClick={commitEdit}>
                  OK
                </button>
                <button
                  type="button"
                  className="btn-secondary neraca-edit-btn"
                  onClick={() => setEditing(null)}
                >
                  Batal
                </button>
              </div>
            ) : (
              <button
                type="button"
                className="neraca-manual-cell"
                title="Klik untuk isi manual"
                onClick={() => startEdit(period.asOfDate, line.key)}
              >
                {amount(value)}
              </button>
            )}
          </td>
        );
      })}
    </tr>
  );

  const sectionLines = (section: LineDef['section']) =>
    LINE_DEFS.filter((l) => l.section === section);

  const valueCellsFrom = (selector: (t: (typeof totals)[0]) => number) =>
    totals.map((t) => (
      <td className="formal-number" key={t.asOfDate}>
        {amount(selector(t))}
      </td>
    ));

  const tableHeader = () => (
    <thead>
      <tr>
        <th className="formal-no">NO</th>
        <th className="formal-description">KETERANGAN</th>
        {periods.map((p) => (
          <th key={p.key}>{p.label}</th>
        ))}
      </tr>
    </thead>
  );

  return (
    <div>
      <div className="section-header">
        <div>
          <h2>Laporan Neraca</h2>
          <p className="section-desc">
            Kas, Bank, Piutang Usaha, Piutang Karyawan, UM Gilingan, Persediaan, dan Stok Retur
            diisi otomatis dari sistem. Baris lain diisi manual (klik angka).
          </p>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <button className="btn-secondary" onClick={() => window.print()}>
            Cetak
          </button>
        </div>
      </div>

      <PlantReportTabs
        plants={plants}
        selectedPlantId={selectedPlantId}
        onSelect={setSelectedPlantId}
        allowAll={false}
      />

      <div className="filters">
        <div className="filter-group">
          <label>Dari Tanggal</label>
          <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
        </div>
        <div className="filter-group">
          <label>Sampai Tanggal</label>
          <input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} />
        </div>
      </div>

      {loading || !periods.length ? (
        <div className="loading">Memuat laporan...</div>
      ) : (
        <>
          <div className={totals.every((t) => Math.abs(t.difference) < 1) ? 'ok-banner' : 'warn-banner'}>
            {totals.every((t) => Math.abs(t.difference) < 1)
              ? `Neraca ${selectedPlant ? plantShortLabel(selectedPlant.code) : ''} seimbang ✓`
              : `Ada periode belum seimbang. Selisih terakhir: ${formatCurrency(
                  totals[totals.length - 1]?.difference || 0
                )}`}
          </div>

          <div className="formal-report-sheet">
            <div className="formal-report-company">
              CV. FLAMBOYANT PLASTIK
              {selectedPlant && (
                <span className={`formal-plant-tag formal-plant-tag-${selectedPlant.code}`}>
                  {' '}
                  ({plantShortLabel(selectedPlant.code)})
                </span>
              )}
            </div>
            <div className="formal-report-title">NERACA</div>
            <div className="formal-report-period">
              {formalCompanyTitle(selectedPlant)} · {startDate} s/d {endDate}
            </div>

            <div className="formal-balance-grid">
              <div className="formal-report-scroll">
                <table className="formal-financial-table formal-balance-table">
                  {tableHeader()}
                  <tbody>
                    <tr className="formal-main-heading">
                      <td colSpan={periods.length + 2}>AKTIVA</td>
                    </tr>
                    <tr className="formal-group-row">
                      <td>I</td>
                      <td colSpan={periods.length + 1}>AKTIVA LANCAR</td>
                    </tr>
                    {sectionLines('aktiva_lancar').map((line, i) => renderLineCells(line, i + 1))}
                    <tr className="formal-highlight-row">
                      <td></td>
                      <td>Jumlah Aktiva lancar</td>
                      {valueCellsFrom((t) => t.aktivaLancar)}
                    </tr>
                    <tr className="formal-group-row">
                      <td>II</td>
                      <td colSpan={periods.length + 1}>AKTIVA TETAP</td>
                    </tr>
                    {sectionLines('aktiva_tetap').map((line, i) => renderLineCells(line, i + 1))}
                    <tr className="formal-highlight-row">
                      <td></td>
                      <td>Jumlah Aktiva tetap</td>
                      {valueCellsFrom((t) => t.aktivaTetap)}
                    </tr>
                    <tr className="formal-group-row">
                      <td>III</td>
                      <td colSpan={periods.length + 1}>AKTIVA LAIN LAIN</td>
                    </tr>
                    {sectionLines('aktiva_lain').map((line, i) => renderLineCells(line, i + 1))}
                    <tr className="formal-grand-row">
                      <td></td>
                      <td>JUMLAH AKTIVA</td>
                      {valueCellsFrom((t) => t.totalAktiva)}
                    </tr>
                  </tbody>
                </table>
              </div>

              <div className="formal-report-scroll">
                <table className="formal-financial-table formal-balance-table">
                  {tableHeader()}
                  <tbody>
                    <tr className="formal-main-heading">
                      <td colSpan={periods.length + 2}>PASIVA</td>
                    </tr>
                    <tr className="formal-group-row">
                      <td>IV</td>
                      <td colSpan={periods.length + 1}>HUTANG JGK. PENDEK</td>
                    </tr>
                    {sectionLines('hutang_pendek').map((line, i) => renderLineCells(line, i + 1))}
                    <tr className="formal-highlight-row">
                      <td></td>
                      <td>JUMLAH HUTANG JANGKA PENDEK</td>
                      {valueCellsFrom((t) => t.hutangPendek)}
                    </tr>
                    <tr className="formal-group-row">
                      <td>V</td>
                      <td colSpan={periods.length + 1}>HUTANG JGK. PANJANG</td>
                    </tr>
                    {sectionLines('hutang_panjang').map((line, i) => renderLineCells(line, i + 1))}
                    <tr className="formal-highlight-row">
                      <td></td>
                      <td>Jumlah Utang Jgk Pjg</td>
                      {valueCellsFrom((t) => t.hutangPanjang)}
                    </tr>
                    <tr className="formal-group-row">
                      <td>VI</td>
                      <td colSpan={periods.length + 1}>MODAL</td>
                    </tr>
                    {sectionLines('modal').map((line, i) => renderLineCells(line, i + 1))}
                    <tr className="formal-highlight-row">
                      <td></td>
                      <td>Jumlah Modal</td>
                      {valueCellsFrom((t) => t.modal)}
                    </tr>
                    <tr className="formal-grand-row">
                      <td></td>
                      <td>JUMLAH PASIVA</td>
                      {valueCellsFrom((t) => t.totalPasiva)}
                    </tr>
                    <tr>
                      <td></td>
                      <td>Selisih (Aktiva − Pasiva)</td>
                      {valueCellsFrom((t) => t.difference)}
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
};

export default NeracaReport;
