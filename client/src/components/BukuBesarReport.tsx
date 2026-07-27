import React, { useEffect, useState } from 'react';
import axios from 'axios';
import { formatCurrency } from '../utils/accountingUtils';
import PlantReportTabs, { plantShortLabel, usePlants } from './PlantReportTabs';
import './AccountingDashboard.css';
import './AccountingFormal.css';

interface Account { id: number; code: string; name: string; }
interface LedgerRow {
  entry_no: string;
  entry_date: string;
  description: string;
  debit: number;
  credit: number;
  balance: number;
  memo: string;
}

const firstOfYear = () => `${new Date().getFullYear()}-01-01`;
const today = () => new Date().toISOString().slice(0, 10);

const BukuBesarReport: React.FC = () => {
  const plants = usePlants();
  const [selectedPlantId, setSelectedPlantId] = useState('1');
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [accountId, setAccountId] = useState('');
  const [startDate, setStartDate] = useState(firstOfYear());
  const [endDate, setEndDate] = useState(today());
  const [openingBalance, setOpeningBalance] = useState(0);
  const [endingBalance, setEndingBalance] = useState(0);
  const [rows, setRows] = useState<LedgerRow[]>([]);
  const [loading, setLoading] = useState(false);
  const selectedPlant = plants.find((p) => String(p.id) === selectedPlantId) || null;

  useEffect(() => {
    if (plants.length && !plants.some((p) => String(p.id) === selectedPlantId)) {
      setSelectedPlantId(String(plants[0].id));
    }
  }, [plants, selectedPlantId]);

  useEffect(() => {
    axios.get('/api/accounting/coa').then((res) => {
      const list = res.data.data || [];
      setAccounts(list);
      if (list.length && !accountId) setAccountId(String(list[0].id));
    }).catch(console.error);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const fetchLedger = async () => {
    if (!accountId) return;
    setLoading(true);
    try {
      const params = new URLSearchParams({ accountId, startDate, endDate });
      if (selectedPlantId) params.append('plantId', selectedPlantId);
      const res = await axios.get(`/api/accounting/laporan/buku-besar?${params}`);
      setRows(res.data.data || []);
      setOpeningBalance(res.data.opening_balance || 0);
      setEndingBalance(res.data.ending_balance || 0);
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchLedger();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accountId, startDate, endDate, selectedPlantId]);

  return (
    <div>
      <div className="section-header">
        <div>
          <h2>Buku Besar</h2>
          <p className="section-desc">
            Mutasi per akun dengan saldo berjalan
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
          <label>Akun</label>
          <select value={accountId} onChange={(e) => setAccountId(e.target.value)}>
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>{a.code} - {a.name}</option>
            ))}
          </select>
        </div>
        <div className="filter-group">
          <label>Dari Tanggal</label>
          <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
        </div>
        <div className="filter-group">
          <label>Sampai Tanggal</label>
          <input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} />
        </div>
      </div>

      {loading ? (
        <div className="loading">Memuat buku besar...</div>
      ) : (
        <div className="table-container">
          <table>
            <thead>
              <tr>
                <th>Tanggal</th>
                <th>No. Jurnal</th>
                <th>Keterangan</th>
                <th className="text-right">Debit</th>
                <th className="text-right">Kredit</th>
                <th className="text-right">Saldo</th>
              </tr>
            </thead>
            <tbody>
              <tr className="report-total-row">
                <td colSpan={5}>Saldo Awal Periode</td>
                <td className="text-right">{formatCurrency(openingBalance)}</td>
              </tr>
              {rows.map((r, i) => (
                <tr key={i}>
                  <td>{r.entry_date}</td>
                  <td>{r.entry_no}</td>
                  <td>{r.description}{r.memo ? ` — ${r.memo}` : ''}</td>
                  <td className="text-right">{r.debit ? formatCurrency(r.debit) : '-'}</td>
                  <td className="text-right">{r.credit ? formatCurrency(r.credit) : '-'}</td>
                  <td className="text-right">{formatCurrency(r.balance)}</td>
                </tr>
              ))}
              <tr className="report-grand-row">
                <td colSpan={5}>Saldo Akhir</td>
                <td className="text-right">{formatCurrency(endingBalance)}</td>
              </tr>
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};

export default BukuBesarReport;
