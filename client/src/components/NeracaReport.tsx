import React, { useEffect, useState } from 'react';
import axios from 'axios';
import { formatCurrency, formatMonth, formatNumberDots } from '../utils/accountingUtils';
import PlantReportTabs, {
  formalCompanyTitle,
  plantShortLabel,
  usePlants,
} from './PlantReportTabs';
import './AccountingDashboard.css';
import './AccountingFormal.css';

interface AccountLine { code: string; name: string; balance: number; }
interface Neraca {
  books_opened: boolean;
  as_of_date: string | null;
  current_assets: AccountLine[];
  fixed_assets: AccountLine[];
  total_assets: number;
  current_liabilities: AccountLine[];
  long_term_liabilities: AccountLine[];
  total_liabilities: number;
  equity: AccountLine[];
  current_earnings: number;
  total_equity: number;
  total_liabilities_equity: number;
  balanced: boolean;
  difference: number;
}

const today = () => new Date().toISOString().slice(0, 10);
const firstOfYear = () => `${new Date().getFullYear()}-01-01`;
interface MonthlyBalance { key: string; label: string; asOfDate: string; data: Neraca; }

const monthEnds = (startDate: string, endDate: string) => {
  const start = new Date(`${startDate}T00:00:00`);
  const end = new Date(`${endDate}T00:00:00`);
  const cursor = new Date(start.getFullYear(), start.getMonth(), 1);
  const result: { key: string; label: string; asOfDate: string }[] = [];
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

const amount = (value: number) => (value === 0 ? '-' : formatNumberDots(value));

const NeracaReport: React.FC = () => {
  const plants = usePlants();
  const [selectedPlantId, setSelectedPlantId] = useState('1');
  const [startDate, setStartDate] = useState(firstOfYear());
  const [endDate, setEndDate] = useState(today());
  const [reports, setReports] = useState<MonthlyBalance[]>([]);
  const [loading, setLoading] = useState(true);

  const selectedPlant = plants.find((p) => String(p.id) === selectedPlantId) || null;

  useEffect(() => {
    if (plants.length && !plants.some((p) => String(p.id) === selectedPlantId)) {
      setSelectedPlantId(String(plants[0].id));
    }
  }, [plants, selectedPlantId]);

  const fetchData = async () => {
    setLoading(true);
    try {
      const periods = monthEnds(startDate, endDate);
      const responses = await Promise.all(
        periods.map((period) =>
          axios.get('/api/accounting/laporan/neraca', {
            params: {
              asOfDate: period.asOfDate,
              ...(selectedPlantId ? { plantId: selectedPlantId } : {}),
            },
          })
        )
      );
      setReports(responses.map((res, index) => ({ ...periods[index], data: res.data })));
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [startDate, endDate, selectedPlantId]);

  const allAccounts = (selector: (data: Neraca) => AccountLine[]) => {
    const map = new Map<string, AccountLine>();
    reports.forEach(({ data }) => selector(data).forEach((line) => map.set(line.code, line)));
    return Array.from(map.values()).sort((a, b) => a.code.localeCompare(b.code));
  };

  const renderRows = (selector: (data: Neraca) => AccountLine[]) =>
    allAccounts(selector).map((line, index) => (
      <tr key={line.code}>
        <td className="formal-no">{index + 1}</td>
        <td>{line.name}</td>
        {reports.map(({ data, key }) => (
          <td className="formal-number" key={key}>
            {amount(selector(data).find((item) => item.code === line.code)?.balance || 0)}
          </td>
        ))}
      </tr>
    ));

  const valueCells = (selector: (data: Neraca) => number) =>
    reports.map(({ data, key }) => (
      <td className="formal-number" key={key}>{amount(selector(data))}</td>
    ));

  const tableHeader = () => (
    <thead>
      <tr>
        <th className="formal-no">NO</th>
        <th className="formal-description">KETERANGAN</th>
        {reports.map((report) => <th key={report.key}>{report.label}</th>)}
      </tr>
    </thead>
  );

  const exportCSV = () => {
    if (!reports.length) return;
    const plantTag = plantShortLabel(selectedPlant?.code) || 'SEMUA';
    const lines: string[] = [
      `Laporan Neraca - ${plantTag}`,
      `Periode,${startDate} s/d ${endDate}`,
      '',
      ['Uraian', ...reports.map((r) => r.label)].join(','),
      ['Total Aset', ...reports.map((r) => r.data.total_assets)].join(','),
      ['Total Kewajiban', ...reports.map((r) => r.data.total_liabilities)].join(','),
      ['Total Ekuitas', ...reports.map((r) => r.data.total_equity)].join(','),
      ['Total Kewajiban + Ekuitas', ...reports.map((r) => r.data.total_liabilities_equity)].join(','),
    ];
    const blob = new Blob(['\ufeff' + lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `neraca_${plantTag}_${startDate}_${endDate}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div>
      <div className="section-header">
        <div>
          <h2>Laporan Neraca</h2>
          <p className="section-desc">Posisi keuangan bulanan {startDate} s/d {endDate}</p>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <button className="btn-secondary" onClick={exportCSV}>Export CSV</button>
          <button className="btn-secondary" onClick={() => window.print()}>Cetak</button>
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

      {loading || !reports.length ? (
        <div className="loading">Memuat laporan...</div>
      ) : !reports[0].data.books_opened ? (
        <div className="warn-banner">Buku belum dibuka. Silakan lakukan Pembukaan Buku terlebih dahulu agar laporan akurat.</div>
      ) : (
        <>
          <div className={reports.every((report) => report.data.balanced) ? 'ok-banner' : 'warn-banner'}>
            {reports.every((report) => report.data.balanced)
              ? `Neraca ${selectedPlant ? plantShortLabel(selectedPlant.code) : 'SEMUA'} seimbang: Total Aktiva = Total Pasiva ✓`
              : `Ada periode yang tidak seimbang. Selisih terakhir: ${formatCurrency(reports[reports.length - 1].data.difference)}`}
          </div>
          <div className="formal-report-sheet">
            <div className="formal-report-company">
              CV. FLAMBOYANT PLASTIK
              {selectedPlant && (
                <span className={`formal-plant-tag formal-plant-tag-${selectedPlant.code}`}>
                  {' '}({plantShortLabel(selectedPlant.code)})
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
                    <tr className="formal-main-heading"><td colSpan={reports.length + 2}>AKTIVA</td></tr>
                    <tr className="formal-group-row"><td>I</td><td colSpan={reports.length + 1}>AKTIVA LANCAR</td></tr>
                    {renderRows((d) => d.current_assets)}
                    <tr className="formal-highlight-row">
                      <td></td>
                      <td>Jumlah Aktiva Lancar</td>
                      {valueCells((d) => d.current_assets.reduce((s, a) => s + a.balance, 0))}
                    </tr>
                    <tr className="formal-group-row"><td>II</td><td colSpan={reports.length + 1}>AKTIVA TETAP</td></tr>
                    {renderRows((d) => d.fixed_assets)}
                    <tr className="formal-highlight-row">
                      <td></td>
                      <td>Jumlah Aktiva Tetap</td>
                      {valueCells((d) => d.fixed_assets.reduce((s, a) => s + a.balance, 0))}
                    </tr>
                    <tr className="formal-grand-row"><td></td><td>JUMLAH AKTIVA</td>{valueCells((d) => d.total_assets)}</tr>
                  </tbody>
                </table>
              </div>
              <div className="formal-report-scroll">
                <table className="formal-financial-table formal-balance-table">
                  {tableHeader()}
                  <tbody>
                    <tr className="formal-main-heading"><td colSpan={reports.length + 2}>PASIVA</td></tr>
                    <tr className="formal-group-row"><td>III</td><td colSpan={reports.length + 1}>HUTANG JANGKA PENDEK</td></tr>
                    {renderRows((d) => d.current_liabilities)}
                    <tr className="formal-highlight-row">
                      <td></td>
                      <td>Jumlah Hutang Jangka Pendek</td>
                      {valueCells((d) => d.current_liabilities.reduce((s, a) => s + a.balance, 0))}
                    </tr>
                    <tr className="formal-group-row"><td>IV</td><td colSpan={reports.length + 1}>HUTANG JANGKA PANJANG</td></tr>
                    {renderRows((d) => d.long_term_liabilities)}
                    <tr className="formal-highlight-row">
                      <td></td>
                      <td>Jumlah Hutang Jangka Panjang</td>
                      {valueCells((d) => d.long_term_liabilities.reduce((s, a) => s + a.balance, 0))}
                    </tr>
                    <tr className="formal-group-row"><td>V</td><td colSpan={reports.length + 1}>MODAL</td></tr>
                    {renderRows((d) => d.equity)}
                    <tr>
                      <td className="formal-no">{allAccounts((d) => d.equity).length + 1}</td>
                      <td>LABA / RUGI BERJALAN</td>
                      {valueCells((d) => d.current_earnings)}
                    </tr>
                    <tr className="formal-highlight-row"><td></td><td>Jumlah Modal</td>{valueCells((d) => d.total_equity)}</tr>
                    <tr className="formal-grand-row"><td></td><td>JUMLAH PASIVA</td>{valueCells((d) => d.total_liabilities_equity)}</tr>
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
