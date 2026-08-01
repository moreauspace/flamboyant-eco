import React, { useEffect, useState } from 'react';
import axios from 'axios';
import {
  DAY_LABELS,
  getWeekMonday,
  getWeekSunday,
  getWeekSaturday,
  formatWeekRange,
  nextWeekMonday,
  prevWeekMonday,
  nextAttendanceStatus,
  attendanceLabel,
  attendanceTitle,
  attendanceToPayUnits,
  isHolidayDate,
  AttendanceStatus,
  parseDateLocal,
} from '../utils/weekUtils';
import { formatCurrency, formatDaysPresent } from '../utils/accountingUtils';
import './AccountingDashboard.css';

interface Plant {
  id: number;
  code: string;
  name: string;
}

interface DayAttendance {
  date: string;
  status: AttendanceStatus;
  attendance_id: number | null;
}

interface EmployeeRow {
  id: number;
  name: string;
  position: string;
  plant_id: number;
  plant_name: string;
  plant_code: string;
  daily_salary: number;
  days: DayAttendance[];
  days_present: number;
  days_expected: number;
}

const AttendancePresensi: React.FC = () => {
  const [plants, setPlants] = useState<Plant[]>([]);
  const [weekStart, setWeekStart] = useState(getWeekMonday());
  const [weekEnd, setWeekEnd] = useState(getWeekSunday(getWeekMonday()));
  const [weekDates, setWeekDates] = useState<string[]>([]);
  const [rows, setRows] = useState<EmployeeRow[]>([]);
  const [selectedPlantId, setSelectedPlantId] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetchPlants();
  }, []);

  useEffect(() => {
    fetchWeek();
  }, [weekStart, selectedPlantId]);

  const fetchPlants = async () => {
    try {
      const response = await axios.get('/api/accounting/plants');
      setPlants(response.data.data);
    } catch (error) {
      console.error('Error fetching plants:', error);
    }
  };

  const fetchWeek = async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const params = new URLSearchParams({ weekStart });
      if (selectedPlantId) params.append('plantId', selectedPlantId);
      const response = await axios.get(`/api/accounting/attendance/week?${params.toString()}`);
      setWeekStart(response.data.week_start);
      setWeekEnd(response.data.week_end);
      setWeekDates(response.data.week_dates);
      setRows(response.data.data);
    } catch (error) {
      console.error('Error fetching attendance:', error);
    } finally {
      if (!silent) setLoading(false);
    }
  };

  const updateLocalCell = (employeeId: number, date: string, status: AttendanceStatus) => {
    setRows((prev) =>
      prev.map((row) => {
        if (row.id !== employeeId) return row;
        const days = row.days.map((d) => (d.date === date ? { ...d, status } : d));
        const days_present = days.reduce((sum, d) => sum + attendanceToPayUnits(d.status, d.date), 0);
        return { ...row, days, days_present };
      })
    );
  };

  const updateLocalColumn = (date: string, status: AttendanceStatus) => {
    setRows((prev) =>
      prev.map((row) => {
        const days = row.days.map((d) => (d.date === date ? { ...d, status } : d));
        const days_present = days.reduce((sum, d) => sum + attendanceToPayUnits(d.status, d.date), 0);
        return { ...row, days, days_present };
      })
    );
  };

  const handleCellClick = async (employeeId: number, date: string, current: AttendanceStatus) => {
    const next = nextAttendanceStatus(current);
    updateLocalCell(employeeId, date, next);
    try {
      await axios.put('/api/accounting/attendance', {
        employee_id: employeeId,
        date,
        status: next,
      });
    } catch (error: any) {
      updateLocalCell(employeeId, date, current);
      alert(error.response?.data?.error || 'Error menyimpan presensi');
    }
  };

  const handleMarkColumn = async (date: string, status: string) => {
    const previousRows = rows;
    updateLocalColumn(date, status as AttendanceStatus);
    try {
      await axios.post('/api/accounting/attendance/mark-column', {
        date,
        status,
        plantId: selectedPlantId || undefined,
      });
    } catch (error: any) {
      setRows(previousRows);
      alert(error.response?.data?.error || 'Error update presensi');
    }
  };

  const dayColClass = (date: string) => {
    const day = parseDateLocal(date).getDay();
    if (day === 6) return 'sat-col';
    if (day === 0) return 'sun-col';
    return '';
  };

  const formatDayHeader = (date: string, label: string) => {
    const d = parseDateLocal(date);
    const isSaturday = d.getDay() === 6;
    const holiday = isHolidayDate(date);
    return (
      <div className="att-day-header">
        <span>{label}</span>
        <small>{d.getDate()}/{d.getMonth() + 1}</small>
        {isSaturday && <small className="pay-day-badge">Gaji</small>}
        {holiday && <small className="holiday-badge">1,5×</small>}
      </div>
    );
  };

  const cellClass = (status: AttendanceStatus) => {
    if (status === 'present') return 'att-cell present';
    if (status === 'absent') return 'att-cell absent';
    if (status === 'half_day') return 'att-cell half';
    if (status === 'leave') return 'att-cell leave';
    return 'att-cell empty';
  };

  return (
    <div className="dashboard">
      <div className="dashboard-content">
        <div className="section-header">
          <div>
            <h2>Presensi Kehadiran</h2>
            <p className="section-desc">Periode Senin–Minggu · Kerja Minggu = 1,5× gaji · Dibayar Sabtu · Klik sel untuk ubah status</p>
          </div>
        </div>

        <div className="week-nav">
          <button type="button" className="btn-secondary" onClick={() => setWeekStart(prevWeekMonday(weekStart))}>
            ← Minggu Sebelumnya
          </button>
          <div className="week-nav-label">
            <strong>{formatWeekRange(weekStart)}</strong>
            <span>Pembayaran: {parseDateLocal(getWeekSaturday(weekStart)).toLocaleDateString('id-ID', { weekday: 'long', day: 'numeric', month: 'long' })}</span>
          </div>
          <button type="button" className="btn-secondary" onClick={() => setWeekStart(nextWeekMonday(weekStart))}>
            Minggu Berikutnya →
          </button>
        </div>

        <div className="plant-tabs">
          <button className={`plant-tab ${selectedPlantId === '' ? 'active' : ''}`} onClick={() => setSelectedPlantId('')}>
            Semua Pabrik
          </button>
          {plants.map((plant) => (
            <button
              key={plant.id}
              className={`plant-tab ${selectedPlantId === plant.id.toString() ? 'active' : ''} plant-tab-${plant.code}`}
              onClick={() => setSelectedPlantId(plant.id.toString())}
            >
              {plant.name}
            </button>
          ))}
        </div>

        <div className="att-legend">
          <span><i className="att-dot present" /> H = Hadir</span>
          <span><i className="att-dot absent" /> A = Alpa</span>
          <span><i className="att-dot half" /> ½ = Setengah Hari</span>
          <span><i className="att-dot empty" /> — = Belum diisi</span>
          <span><i className="att-dot holiday" /> Minggu/libur = 1,5× gaji pokok</span>
        </div>

        <div className="table-container att-table-wrap">
          <table className="att-table">
            <thead>
              <tr>
                <th className="att-sticky-col">No</th>
                <th className="att-sticky-col name-col">Nama</th>
                <th>Jabatan</th>
                <th>Pabrik</th>
                {weekDates.map((date, i) => (
                  <th key={date} className={dayColClass(date)}>
                    {formatDayHeader(date, DAY_LABELS[i] || DAY_LABELS[i % 7])}
                    <button type="button" className="att-col-btn" onClick={() => handleMarkColumn(date, 'present')} title="Hadir semua">
                      ✓
                    </button>
                  </th>
                ))}
                <th>Hadir</th>
                <th>Gaji/Hari</th>
              </tr>
            </thead>
            <tbody>
              {loading && rows.length === 0 ? (
                <tr><td colSpan={13} className="empty-state">Memuat presensi...</td></tr>
              ) : rows.length === 0 ? (
                <tr><td colSpan={13} className="empty-state">Belum ada karyawan aktif. Tambahkan di Daftar Karyawan.</td></tr>
              ) : (
                rows.map((row, index) => (
                  <tr key={row.id}>
                    <td className="att-sticky-col">{index + 1}</td>
                    <td className="att-sticky-col name-col"><strong>{row.name}</strong></td>
                    <td>{row.position}</td>
                    <td>
                      <span className={`plant-badge plant-badge-${row.plant_code}`}>
                        {row.plant_code === 'gilingan' ? 'Gilingan' : (row.plant_name || '-')}
                      </span>
                    </td>
                    {row.days.map((day) => (
                      <td key={day.date} className={dayColClass(day.date)}>
                        <button
                          type="button"
                          className={cellClass(day.status)}
                          title={attendanceTitle(day.status, day.date)}
                          onClick={() => handleCellClick(row.id, day.date, day.status)}
                        >
                          {attendanceLabel(day.status)}
                        </button>
                      </td>
                    ))}
                    <td><strong>{formatDaysPresent(row.days_present)}/{row.days_expected || 7}</strong></td>
                    <td>{formatCurrency(row.daily_salary)}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};

export default AttendancePresensi;
