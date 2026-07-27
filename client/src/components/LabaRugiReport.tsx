import React, { useEffect, useState } from 'react';
import axios from 'axios';
import { formatMonth, formatNumberDots } from '../utils/accountingUtils';
import PlantReportTabs, {
  formalCompanyTitle,
  plantShortLabel,
  usePlants,
} from './PlantReportTabs';
import './AccountingDashboard.css';
import './AccountingFormal.css';

interface AccountLine { code: string; name: string; balance: number; }
interface LabaRugi {
  books_opened: boolean;
  opening_date: string | null;
  operating_revenue: AccountLine[];
  total_operating_revenue: number;
  cogs: AccountLine[];
  total_cogs: number;
  gross_profit: number;
  operating_expenses: AccountLine[];
  total_operating_expense: number;
  operating_profit: number;
  other_revenue: AccountLine[];
  total_other_revenue: number;
  other_expense: AccountLine[];
  total_other_expense: number;
  net_profit: number;
}

const firstOfYear = () => `${new Date().getFullYear()}-01-01`;
const today = () => new Date().toISOString().slice(0, 10);
interface MonthlyReport { key: string; label: string; data: LabaRugi; }

const monthRanges = (startDate: string, endDate: string) => {
  const start = new Date(`${startDate}T00:00:00`);
  const end = new Date(`${endDate}T00:00:00`);
  const cursor = new Date(start.getFullYear(), start.getMonth(), 1);
  const result: { key: string; label: string; start: string; end: string }[] = [];
  while (cursor <= end) {
    const year = cursor.getFullYear();
    const month = cursor.getMonth();
    const key = `${year}-${String(month + 1).padStart(2, '0')}`;
    const monthStart = `${key}-01`;
    const monthEnd = new Date(year, month + 1, 0).toISOString().slice(0, 10);
    result.push({
      key,
      label: formatMonth(key).toUpperCase(),
      start: monthStart < startDate ? startDate : monthStart,
      end: monthEnd > endDate ? endDate : monthEnd,
    });
    cursor.setMonth(cursor.getMonth() + 1);
  }
  return result;
};

const amount = (value: number) => (value === 0 ? '-' : formatNumberDots(value));

const LabaRugiReport: React.FC = () => {
  const plants = usePlants();
  const [selectedPlantId, setSelectedPlantId] = useState('1');
  const [startDate, setStartDate] = useState(firstOfYear());
  const [endDate, setEndDate] = useState(today());
  const [reports, setReports] = useState<MonthlyReport[]>([]);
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
      const ranges = monthRanges(startDate, endDate);
      const responses = await Promise.all(
        ranges.map((range) =>
          axios.get('/api/accounting/laporan/laba-rugi', {
            params: {
              startDate: range.start,
              endDate: range.end,
              ...(selectedPlantId ? { plantId: selectedPlantId } : {}),
            },
          })
        )
      );
      setReports(
        responses.map((res, index) => ({
          key: ranges[index].key,
          label: ranges[index].label,
          data: res.data,
        }))
      );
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

  const allAccounts = (selector: (data: LabaRugi) => AccountLine[]) => {
    const map = new Map<string, AccountLine>();
    reports.forEach(({ data }) => selector(data).forEach((line) => map.set(line.code, line)));
    return Array.from(map.values()).sort((a, b) => a.code.localeCompare(b.code));
  };

  const accountValue = (report: LabaRugi, selector: (data: LabaRugi) => AccountLine[], code: string) =>
    selector(report).find((line) => line.code === code)?.balance || 0;

  const renderAccountRows = (selector: (data: LabaRugi) => AccountLine[]) =>
    allAccounts(selector).map((line, index) => {
      const values = reports.map(({ data }) => accountValue(data, selector, line.code));
      return (
        <tr key={line.code}>
          <td className="formal-no">{index + 1}</td>
          <td>{line.name}</td>
          {values.map((value, valueIndex) => (
            <td className="formal-number" key={valueIndex}>{amount(value)}</td>
          ))}
          <td className="formal-number formal-period-total">
            {amount(values.reduce((sum, value) => sum + value, 0))}
          </td>
        </tr>
      );
    });

  const valueCells = (selector: (data: LabaRugi) => number) => {
    const values = reports.map(({ data }) => selector(data));
    return (
      <>
        {values.map((value, index) => (
          <td className="formal-number" key={index}>{amount(value)}</td>
        ))}
        <td className="formal-number formal-period-total">
          {amount(values.reduce((sum, value) => sum + value, 0))}
        </td>
      </>
    );
  };

  const grossMarginPercentCells = () => {
    const percents = reports.map(({ data }) => {
      const denom = Number(data.total_operating_revenue) || 0;
      if (!denom) return 0;
      const pct = (Number(data.gross_profit) || 0) / denom * 100;
      return pct;
    });

    const totalRevenue = reports.reduce((s, r) => s + (Number(r.data.total_operating_revenue) || 0), 0);
    const totalGross = reports.reduce((s, r) => s + (Number(r.data.gross_profit) || 0), 0);
    const totalPct = totalRevenue ? (totalGross / totalRevenue) * 100 : 0;

    const fmt = (v: number) => (v === 0 ? '-' : `${v.toFixed(2)}%`);

    return (
      <>
        {percents.map((p, index) => (
          <td className="formal-number" key={index}>{fmt(p)}</td>
        ))}
        <td className="formal-number formal-period-total">{fmt(totalPct)}</td>
      </>
    );
  };

  const exportCSV = () => {
    if (!reports.length) return;
    const data = reports.map((report) => report.data);
    const plantTag = plantShortLabel(selectedPlant?.code) || 'SEMUA';
    const lines: string[] = [
      `Laporan Laba Rugi - ${plantTag}`,
      `Periode,${startDate} s/d ${endDate}`,
      '',
      ['Uraian', ...reports.map((r) => r.label), 'TOTAL'].join(','),
      ['Penjualan', ...data.map((d) => d.total_operating_revenue), data.reduce((s, d) => s + d.total_operating_revenue, 0)].join(','),
      ['Harga Pokok Penjualan', ...data.map((d) => d.total_cogs), data.reduce((s, d) => s + d.total_cogs, 0)].join(','),
      ['Laba Kotor', ...data.map((d) => d.gross_profit), data.reduce((s, d) => s + d.gross_profit, 0)].join(','),
      ['Beban Operasional', ...data.map((d) => d.total_operating_expense), data.reduce((s, d) => s + d.total_operating_expense, 0)].join(','),
      ['Pendapatan Lain', ...data.map((d) => d.total_other_revenue), data.reduce((s, d) => s + d.total_other_revenue, 0)].join(','),
      ['Beban Lain', ...data.map((d) => d.total_other_expense), data.reduce((s, d) => s + d.total_other_expense, 0)].join(','),
      ['Laba Bersih', ...data.map((d) => d.net_profit), data.reduce((s, d) => s + d.net_profit, 0)].join(','),
    ];
    const blob = new Blob(['\ufeff' + lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `laba_rugi_${plantTag}_${startDate}_${endDate}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div>
      <div className="section-header">
        <div>
          <h2>Laporan Laba Rugi</h2>
          <p className="section-desc">Periode {startDate} s/d {endDate}</p>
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
        <div className="formal-report-sheet">
          <div className="formal-report-company">
            CV. FLAMBOYANT PLASTIK
            {selectedPlant && (
              <span className={`formal-plant-tag formal-plant-tag-${selectedPlant.code}`}>
                {' '}({plantShortLabel(selectedPlant.code)})
              </span>
            )}
          </div>
          <div className="formal-report-title">LABA - RUGI</div>
          <div className="formal-report-period">
            {formalCompanyTitle(selectedPlant)} · {startDate} s/d {endDate}
          </div>
          <div className="formal-report-scroll">
            <table className="formal-financial-table">
              <thead>
                <tr>
                  <th className="formal-no">NO</th>
                  <th className="formal-description">URAIAN</th>
                  {reports.map((report) => <th key={report.key}>{report.label}</th>)}
                  <th className="formal-total-heading">TOTAL</th>
                </tr>
              </thead>
              <tbody>
                {(() => {
                  const hasOtherRevenue = reports.some((r) => (r.data.other_revenue?.length || 0) > 0);
                  return (
                    <>
                      <tr className="formal-group-row"><td>I</td><td colSpan={reports.length + 2}>PENDAPATAN</td></tr>
                {renderAccountRows((d) => d.operating_revenue)}
                      <tr className="formal-subtotal-row"><td></td><td>Jumlah</td>{valueCells((d) => d.total_operating_revenue)}</tr>

                      <tr className="formal-group-row"><td>II</td><td colSpan={reports.length + 2}>HARGA POKOK</td></tr>
                {renderAccountRows((d) => d.cogs)}
                      <tr className="formal-subtotal-row"><td></td><td>Jumlah</td>{valueCells((d) => d.total_cogs)}</tr>

                      {!hasOtherRevenue ? (
                        <>
                          <tr className="formal-highlight-row"><td>III</td><td>LABA KOTOR</td>{valueCells((d) => d.gross_profit)}</tr>
                          <tr className="formal-highlight-row"><td></td><td>(%)</td>{grossMarginPercentCells()}</tr>
                        </>
                      ) : (
                        <>
                          <tr className="formal-highlight-row"><td></td><td>LABA KOTOR</td>{valueCells((d) => d.gross_profit)}</tr>
                          <tr className="formal-highlight-row"><td></td><td>(%)</td>{grossMarginPercentCells()}</tr>
                        </>
                      )}

                      {hasOtherRevenue && (
                        <>
                          <tr className="formal-group-row"><td>III</td><td colSpan={reports.length + 2}>PENDAPATAN LAIN</td></tr>
                          {renderAccountRows((d) => d.other_revenue)}
                          <tr className="formal-subtotal-row"><td></td><td>Jumlah Pendapatan Lain</td>{valueCells((d) => d.total_other_revenue)}</tr>
                        </>
                      )}

                      <tr className="formal-group-row"><td>{hasOtherRevenue ? 'IV' : 'IV'}</td><td colSpan={reports.length + 2}>BIAYA ADM. DAN UMUM</td></tr>
                      {renderAccountRows((d) => [...d.operating_expenses, ...d.other_expense])}
                      <tr className="formal-subtotal-row">
                        <td></td>
                        <td>Jumlah</td>
                        {valueCells((d) => d.total_operating_expense + d.total_other_expense)}
                      </tr>
                      <tr className="formal-highlight-row"><td></td><td>LABA BERSIH</td>{valueCells((d) => d.net_profit)}</tr>
                    </>
                  );
                })()}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};

export default LabaRugiReport;
