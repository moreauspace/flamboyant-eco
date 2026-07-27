import React, { useEffect, useState } from 'react';
import axios from 'axios';
import { formatCurrency } from '../utils/accountingUtils';
import PlantReportTabs, { plantShortLabel, usePlants } from './PlantReportTabs';
import './AccountingDashboard.css';
import './AccountingFormal.css';

interface TrialRow {
  code: string;
  name: string;
  debit_balance: number;
  credit_balance: number;
}
interface TrialBalance {
  books_opened: boolean;
  data: TrialRow[];
  total_debit: number;
  total_credit: number;
  balanced: boolean;
}

const today = () => new Date().toISOString().slice(0, 10);

const NeracaSaldoReport: React.FC = () => {
  const plants = usePlants();
  const [selectedPlantId, setSelectedPlantId] = useState('1');
  const [asOfDate, setAsOfDate] = useState(today());
  const [data, setData] = useState<TrialBalance | null>(null);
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
      const res = await axios.get('/api/accounting/laporan/neraca-saldo', {
        params: {
          asOfDate,
          ...(selectedPlantId ? { plantId: selectedPlantId } : {}),
        },
      });
      setData(res.data);
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [asOfDate, selectedPlantId]);

  return (
    <div>
      <div className="section-header">
        <div>
          <h2>Neraca Saldo (Trial Balance)</h2>
          <p className="section-desc">
            Saldo semua akun per {asOfDate}
            {selectedPlant ? ` · ${plantShortLabel(selectedPlant.code)}` : ''}
          </p>
        </div>
        <button className="btn-secondary" onClick={() => window.print()}>Cetak</button>
      </div>

      <PlantReportTabs
        plants={plants}
        selectedPlantId={selectedPlantId}
        onSelect={setSelectedPlantId}
        allowAll={false}
      />

      <div className="filters">
        <div className="filter-group">
          <label>Per Tanggal</label>
          <input type="date" value={asOfDate} onChange={(e) => setAsOfDate(e.target.value)} />
        </div>
      </div>

      {loading || !data ? (
        <div className="loading">Memuat...</div>
      ) : (
        <>
          <div className={data.balanced ? 'ok-banner' : 'warn-banner'}>
            {data.balanced ? 'Total Debit = Total Kredit ✓' : 'Neraca saldo tidak seimbang!'}
          </div>
          <div className="table-container">
            <table>
              <thead>
                <tr>
                  <th>Kode</th>
                  <th>Akun</th>
                  <th className="text-right">Debit</th>
                  <th className="text-right">Kredit</th>
                </tr>
              </thead>
              <tbody>
                {data.data.length === 0 ? (
                  <tr><td colSpan={4} className="empty-state">Belum ada transaksi</td></tr>
                ) : (
                  data.data.map((r) => (
                    <tr key={r.code}>
                      <td>{r.code}</td>
                      <td>{r.name}</td>
                      <td className="text-right">{r.debit_balance ? formatCurrency(r.debit_balance) : '-'}</td>
                      <td className="text-right">{r.credit_balance ? formatCurrency(r.credit_balance) : '-'}</td>
                    </tr>
                  ))
                )}
                <tr className="report-grand-row">
                  <td colSpan={2}>TOTAL</td>
                  <td className="text-right">{formatCurrency(data.total_debit)}</td>
                  <td className="text-right">{formatCurrency(data.total_credit)}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
};

export default NeracaSaldoReport;
