import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import axios from 'axios';
import MastersPanel from './MastersPanel';
import Modal from './Modal';
import {
  formatLongDate,
  formatMonthYear,
  formatShortDate,
  getCalendarDays,
  isSameDay,
  isSameMonth,
  parseDateKey,
  toDateKey,
} from './dateUtils';
import {
  getDriverAvailabilityForDate,
  getUpcomingDriverAvailability,
  getUpcomingReminders,
  groupReminders,
  type ReminderItem,
} from './driverAvailability';
import { useJadwalData } from './useJadwalData';
import type { JadwalSupplier, JadwalView, Schedule } from './types';
import SearchableSelect from '../SearchableSelect';
import './JadwalPengambilan.css';

const WEEKDAYS = ['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'];

const formatSupplierLabel = (supplier: { name: string; address?: string } | null | undefined): string => {
  if (!supplier) return 'Supplier';
  const name = String(supplier.name || '').trim();
  const address = String(supplier.address || '').trim();
  if (name && address) return `${name} ${address}`;
  return name || address || 'Supplier';
};

const DISMISS_KEY = 'flamboyant-jadwal-reminder-dismissed';

function readDismissed(): Record<string, string[]> {
  try {
    return JSON.parse(localStorage.getItem(DISMISS_KEY) ?? '{}') as Record<string, string[]>;
  } catch {
    return {};
  }
}

function writeDismissed(map: Record<string, string[]>) {
  localStorage.setItem(DISMISS_KEY, JSON.stringify(map));
}

const JadwalPengambilan: React.FC = () => {
  const {
    data,
    loading,
    error,
    addDriver,
    updateDriver,
    deleteDriver,
    addFactory,
    updateFactory,
    deleteFactory,
    addSchedule,
    updateSchedule,
    deleteSchedule,
  } = useJadwalData();

  const [view, setView] = useState<JadwalView>('calendar');
  const [month, setMonth] = useState(() => new Date());
  const [selectedDate, setSelectedDate] = useState<Date | null>(() => new Date());
  const [suppliers, setSuppliers] = useState<JadwalSupplier[]>([]);
  const [scheduleForm, setScheduleForm] = useState<{ open: boolean; editing: Schedule | null }>({
    open: false,
    editing: null,
  });
  const [deletingSchedule, setDeletingSchedule] = useState<Schedule | null>(null);
  const [dismissedHorizons, setDismissedHorizons] = useState<Record<string, string[]>>(() =>
    readDismissed(),
  );
  const [availabilityDismissed, setAvailabilityDismissed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const response = await axios.get('/api/purchasing/suppliers');
        const rows = response.data.data || [];
        if (cancelled) return;
        setSuppliers(
          rows.map(
            (s: {
              id: number;
              supplier_name: string;
              address?: string | null;
              phone?: string | null;
              information?: string | null;
            }) => ({
              id: String(s.id),
              name: s.supplier_name,
              address: s.address || '',
              phone: s.phone || '',
              product: s.information || '',
            }),
          ),
        );
      } catch (err) {
        console.error('Error fetching suppliers for jadwal:', err);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const selectedKey = selectedDate ? toDateKey(selectedDate) : null;

  const daySchedules = useMemo(
    () => (selectedKey ? data.schedules.filter((s) => s.date === selectedKey) : []),
    [data.schedules, selectedKey],
  );

  const monthSchedules = useMemo(() => {
    const y = month.getFullYear();
    const m = month.getMonth();
    return data.schedules.filter((s) => {
      const [yy, mm] = s.date.split('-').map(Number);
      return yy === y && mm === m + 1;
    });
  }, [data.schedules, month]);

  const allReminders = useMemo(
    () => getUpcomingReminders(data.schedules, suppliers, data.drivers),
    [data.schedules, suppliers, data.drivers],
  );

  const grouped = useMemo(() => {
    const today = toDateKey(new Date());
    const dismissed = dismissedHorizons[today] || [];
    const filtered = allReminders.filter((item) => !dismissed.includes(item.horizon));
    return groupReminders(filtered);
  }, [allReminders, dismissedHorizons]);

  const driverAvailabilityDays = useMemo(
    () => getUpcomingDriverAvailability(data.drivers, data.schedules, suppliers),
    [data.drivers, data.schedules, suppliers],
  );

  const openDate = (dateKey: string) => {
    const d = parseDateKey(dateKey);
    setView('calendar');
    setSelectedDate(d);
    setMonth(d);
  };

  const dismissHorizon = (horizon: 'H-1' | 'H-2') => {
    const today = toDateKey(new Date());
    const next = {
      ...dismissedHorizons,
      [today]: [...(dismissedHorizons[today] || []).filter((h) => h !== horizon), horizon],
    };
    setDismissedHorizons(next);
    writeDismissed(next);
  };

  const calendarDays = getCalendarDays(month);
  const supplierMap = useMemo(() => new Map(suppliers.map((s) => [s.id, s])), [suppliers]);
  const driverMap = useMemo(() => new Map(data.drivers.map((d) => [d.id, d])), [data.drivers]);
  const factoryMap = useMemo(() => new Map(data.factories.map((f) => [f.id, f])), [data.factories]);

  const schedulesByDate = useMemo(() => {
    return data.schedules.reduce<Record<string, Schedule[]>>((acc, sc) => {
      (acc[sc.date] ??= []).push(sc);
      return acc;
    }, {});
  }, [data.schedules]);

  return (
    <div className="jp-root">
      <div className="jp-header">
        <div className="jp-brand">
          <span className="jp-brand-mark">Jadwal Pengambilan</span>
          <span className="jp-brand-tag">Purchasing</span>
        </div>
        <nav className="jp-nav" aria-label="Navigasi jadwal">
          {(
            [
              ['calendar', 'Kalender'],
              ['drivers', 'Sopir'],
              ['factories', 'Pabrik'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              className={`jp-nav-btn${view === id ? ' active' : ''}`}
              onClick={() => setView(id)}
            >
              {label}
            </button>
          ))}
        </nav>
      </div>

      <div className="jp-main">
        {loading && (
          <div className="jp-loading-banner">Memuat jadwal dari server…</div>
        )}
        {error && !loading && (
          <div className="jp-error-banner">{error}</div>
        )}
        {(grouped['H-1'].length > 0 || grouped['H-2'].length > 0) && (
          <section className="jp-reminder-section">
            <div className="jp-reminder-section-head">
              <h2>🔔 Pengingat pengambilan</h2>
            </div>
            <div className="jp-reminder-grid">
              <ReminderCard
                label="Besok"
                badge="H-1"
                items={grouped['H-1']}
                tone="urgent"
                onDismiss={() => dismissHorizon('H-1')}
                onSelectDate={openDate}
              />
              <ReminderCard
                label="Lusa"
                badge="H-2"
                items={grouped['H-2']}
                tone="soon"
                onDismiss={() => dismissHorizon('H-2')}
                onSelectDate={openDate}
              />
            </div>
          </section>
        )}

        {!availabilityDismissed && data.drivers.length > 0 && (
          <section className="jp-availability-section">
            <div className="jp-availability-section-head">
              <h2>👤 Ketersediaan sopir</h2>
              <button
                type="button"
                className="jp-icon-btn jp-reminder-dismiss"
                onClick={() => setAvailabilityDismissed(true)}
                aria-label="Tutup"
              >
                ×
              </button>
            </div>
            <div className="jp-availability-grid">
              {driverAvailabilityDays.map((day) => (
                <article key={day.date} className="jp-availability-card">
                  <button
                    type="button"
                    className="jp-availability-card-head"
                    onClick={() => openDate(day.date)}
                  >
                    <div>
                      <div className="jp-availability-day-label">{day.label}</div>
                      <div className="jp-availability-date">
                        {formatShortDate(parseDateKey(day.date))}
                      </div>
                    </div>
                    <div className="jp-availability-counts">
                      <span className="jp-avail-pill ok">{day.available.length} siap</span>
                      <span className="jp-avail-pill busy">{day.busy.length} bertugas</span>
                    </div>
                  </button>
                  <div className="jp-availability-columns">
                    <div className="jp-availability-col">
                      <div className="jp-availability-col-title ok">Tersedia</div>
                      {day.available.length === 0 ? (
                        <p className="jp-availability-empty">Tidak ada sopir kosong</p>
                      ) : (
                        <ul className="jp-availability-list">
                          {day.available.map((item) => (
                            <li key={item.driver.id}>
                              <strong>{item.driver.name}</strong>
                              {item.driver.plateNumber && <span>{item.driver.plateNumber}</span>}
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                    <div className="jp-availability-col">
                      <div className="jp-availability-col-title busy">Bertugas</div>
                      {day.busy.length === 0 ? (
                        <p className="jp-availability-empty">Semua sopir tersedia</p>
                      ) : (
                        <ul className="jp-availability-list">
                          {day.busy.map((item) => (
                            <li key={item.driver.id}>
                              <strong>{item.driver.name}</strong>
                              {item.assignments.map((a) => (
                                <span key={a.scheduleId}>
                                  {a.time} · {a.supplierName}
                                </span>
                              ))}
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  </div>
                </article>
              ))}
            </div>
          </section>
        )}

        {view === 'calendar' && (
          <div className="jp-page-enter">
            <div className="jp-page-head">
              <div>
                <h1 className="jp-page-title">Kalender pengambilan</h1>
                <p className="jp-page-subtitle">
                  Pilih tanggal untuk melihat dan mengatur supplier yang harus diambil.
                </p>
                <div className="jp-stats-row">
                  <span className="jp-stat">
                    Bulan ini: <strong>{monthSchedules.length}</strong> jadwal
                  </span>
                  <span className="jp-stat">
                    <strong>{suppliers.length}</strong> supplier
                  </span>
                  <span className="jp-stat">
                    <strong>{data.drivers.length}</strong> sopir
                  </span>
                  <span className="jp-stat">
                    <strong>{data.factories.length}</strong> pabrik
                  </span>
                </div>
              </div>
            </div>

            <div className={`jp-workspace${selectedDate ? ' with-panel' : ''}`}>
              <div className="jp-calendar-wrap">
                <div className="jp-calendar-toolbar">
                  <h2 className="jp-month-label">{formatMonthYear(month)}</h2>
                  <div className="jp-month-nav">
                    <button
                      type="button"
                      className="jp-icon-btn"
                      onClick={() =>
                        setMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1))
                      }
                      aria-label="Bulan sebelumnya"
                    >
                      ‹
                    </button>
                    <button
                      type="button"
                      className="jp-btn jp-btn-primary jp-btn-sm"
                      onClick={() => {
                        const now = new Date();
                        setMonth(now);
                        setSelectedDate(now);
                      }}
                    >
                      Hari ini
                    </button>
                    <button
                      type="button"
                      className="jp-icon-btn"
                      onClick={() =>
                        setMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1))
                      }
                      aria-label="Bulan berikutnya"
                    >
                      ›
                    </button>
                  </div>
                </div>

                <div className="jp-calendar-grid">
                  {WEEKDAYS.map((d) => (
                    <div key={d} className="jp-weekday">
                      {d}
                    </div>
                  ))}
                  {calendarDays.map((day) => {
                    const key = toDateKey(day);
                    const dayItems = schedulesByDate[key] ?? [];
                    const inMonth = isSameMonth(day, month);
                    const selected = selectedDate ? isSameDay(day, selectedDate) : false;
                    const today = isSameDay(day, new Date());
                    const visible = dayItems.slice(0, 2);
                    const extra = dayItems.length - visible.length;

                    return (
                      <button
                        key={key}
                        type="button"
                        className={[
                          'jp-day-cell',
                          !inMonth && 'empty',
                          selected && 'selected',
                          today && 'today',
                          dayItems.length > 0 && 'has-items',
                        ]
                          .filter(Boolean)
                          .join(' ')}
                        onClick={() => {
                          setSelectedDate(day);
                          setMonth(day);
                        }}
                      >
                        <span className="jp-day-num">{day.getDate()}</span>
                        {inMonth && (
                          <div className="jp-day-pills">
                            {visible.map((sc) => (
                              <div key={sc.id} className="jp-day-pill">
                                {sc.time ? `${sc.time} · ` : ''}
                                {formatSupplierLabel(supplierMap.get(sc.supplierId))}
                              </div>
                            ))}
                            {extra > 0 && <div className="jp-day-more">+{extra} lagi</div>}
                          </div>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>

              {selectedDate && selectedKey && (
                <aside className="jp-panel">
                  <div className="jp-panel-head">
                    <div>
                      <div className="jp-panel-date">{formatLongDate(selectedDate)}</div>
                      <div className="jp-panel-count">
                        {daySchedules.length === 0
                          ? 'Belum ada pengambilan'
                          : `${daySchedules.length} pengambilan terjadwal`}
                      </div>
                    </div>
                    <button
                      type="button"
                      className="jp-icon-btn"
                      onClick={() => setSelectedDate(null)}
                      aria-label="Tutup panel"
                    >
                      ×
                    </button>
                  </div>

                  {daySchedules.length === 0 ? (
                    <div className="jp-empty-inline">
                      <p>Belum ada supplier yang dijadwalkan pada tanggal ini.</p>
                    </div>
                  ) : (
                    <div className="jp-schedule-list">
                      {[...daySchedules]
                        .sort((a, b) => (a.time || '').localeCompare(b.time || ''))
                        .map((sc) => {
                          const supplier = supplierMap.get(sc.supplierId);
                          const driver = driverMap.get(sc.driverId);
                          const factory = factoryMap.get(sc.factoryId);
                          return (
                            <article key={sc.id} className="jp-schedule-card">
                              {sc.time && <div className="jp-schedule-time">{sc.time}</div>}
                              <div className="jp-schedule-supplier">
                                {formatSupplierLabel(supplier) || 'Supplier dihapus'}
                              </div>
                              <div className="jp-schedule-meta">
                                {factory && <span>Pabrik: {factory.name}</span>}
                                {supplier?.address && <span>{supplier.address}</span>}
                                <span>Sopir: {driver?.name ?? '—'}</span>
                                {driver?.plateNumber && (
                                  <span>Kendaraan: {driver.plateNumber}</span>
                                )}
                              </div>
                              {sc.notes && <div className="jp-schedule-notes">{sc.notes}</div>}
                              <div className="jp-schedule-actions">
                                <button
                                  type="button"
                                  className="jp-btn jp-btn-primary jp-btn-sm"
                                  onClick={() => setScheduleForm({ open: true, editing: sc })}
                                >
                                  Edit
                                </button>
                                <button
                                  type="button"
                                  className="jp-btn jp-btn-danger jp-btn-sm"
                                  onClick={() => setDeletingSchedule(sc)}
                                >
                                  Hapus
                                </button>
                              </div>
                            </article>
                          );
                        })}
                    </div>
                  )}

                  <div style={{ marginTop: '1.25rem' }}>
                    <button
                      type="button"
                      className="jp-btn jp-btn-primary"
                      style={{ width: '100%' }}
                      onClick={() => setScheduleForm({ open: true, editing: null })}
                    >
                      + Tambah pengambilan
                    </button>
                  </div>
                </aside>
              )}
            </div>
          </div>
        )}

        {(view === 'drivers' || view === 'factories') && (
          <MastersPanel
            view={view}
            suppliers={suppliers}
            drivers={data.drivers}
            factories={data.factories}
            schedules={data.schedules}
            onAddDriver={addDriver}
            onUpdateDriver={updateDriver}
            onDeleteDriver={deleteDriver}
            onAddFactory={addFactory}
            onUpdateFactory={updateFactory}
            onDeleteFactory={deleteFactory}
          />
        )}
      </div>

      {scheduleForm.open && selectedKey && (
        <ScheduleFormModal
          date={selectedKey}
          suppliers={suppliers}
          drivers={data.drivers}
          factories={data.factories}
          schedules={data.schedules}
          initial={scheduleForm.editing}
          onClose={() => setScheduleForm({ open: false, editing: null })}
          onOpenMaster={(section) => {
            setScheduleForm({ open: false, editing: null });
            setView(section);
          }}
          onSubmit={async (payload) => {
            try {
              if (scheduleForm.editing) await updateSchedule(scheduleForm.editing.id, payload);
              else await addSchedule(payload);
              setScheduleForm({ open: false, editing: null });
            } catch (err: any) {
              alert(err?.response?.data?.error || 'Gagal menyimpan jadwal');
            }
          }}
        />
      )}

      {deletingSchedule && (
        <Modal title="Hapus jadwal?" onClose={() => setDeletingSchedule(null)}>
          <p className="jp-confirm-text">Jadwal pengambilan ini akan dihapus permanen.</p>
          <div className="jp-modal-actions">
            <button
              type="button"
              className="jp-btn jp-btn-ghost"
              onClick={() => setDeletingSchedule(null)}
            >
              Batal
            </button>
            <button
              type="button"
              className="jp-btn jp-btn-danger"
              onClick={async () => {
                try {
                  await deleteSchedule(deletingSchedule.id);
                  setDeletingSchedule(null);
                } catch (err: any) {
                  alert(err?.response?.data?.error || 'Gagal menghapus jadwal');
                }
              }}
            >
              Hapus
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
};

function ReminderCard({
  label,
  badge,
  items,
  tone,
  onDismiss,
  onSelectDate,
}: {
  label: string;
  badge: string;
  items: ReminderItem[];
  tone: 'urgent' | 'soon';
  onDismiss: () => void;
  onSelectDate: (date: string) => void;
}) {
  if (items.length === 0) return null;
  return (
    <div className={`jp-reminder-card jp-reminder-${tone}`}>
      <div className="jp-reminder-card-head">
        <div className="jp-reminder-badge-row">
          <span className={`jp-reminder-badge ${tone}`}>{badge}</span>
          <span className="jp-reminder-label">{label}</span>
        </div>
        <button type="button" className="jp-icon-btn jp-reminder-dismiss" onClick={onDismiss}>
          ×
        </button>
      </div>
      <p className="jp-reminder-date">{formatLongDate(parseDateKey(items[0].date))}</p>
      <ul className="jp-reminder-list">
        {items.map((item) => (
          <li key={item.schedule.id}>
            <button
              type="button"
              className="jp-reminder-item"
              onClick={() => onSelectDate(item.date)}
            >
              <span className="jp-reminder-time">{item.schedule.time || '—'}</span>
              <span className="jp-reminder-main">
                <strong>{item.supplierName}</strong>
                <span>Sopir: {item.driverName}</span>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

function ScheduleFormModal({
  date,
  suppliers,
  drivers,
  factories,
  schedules,
  initial,
  onSubmit,
  onClose,
  onOpenMaster,
}: {
  date: string;
  suppliers: JadwalSupplier[];
  drivers: ReturnType<typeof useJadwalData>['data']['drivers'];
  factories: ReturnType<typeof useJadwalData>['data']['factories'];
  schedules: Schedule[];
  initial?: Schedule | null;
  onSubmit: (data: Omit<Schedule, 'id' | 'createdAt'>) => void | Promise<unknown>;
  onClose: () => void;
  onOpenMaster: (section: 'drivers' | 'factories') => void;
}) {
  const [supplierId, setSupplierId] = useState(initial?.supplierId ?? '');
  const [driverId, setDriverId] = useState(initial?.driverId ?? '');
  const [factoryId, setFactoryId] = useState(initial?.factoryId ?? '');
  const [time, setTime] = useState(initial?.time ?? '08:00');
  const [notes, setNotes] = useState(initial?.notes ?? '');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const availability = useMemo(
    () => getDriverAvailabilityForDate(drivers, schedules, suppliers, date),
    [drivers, schedules, suppliers, date],
  );
  const availabilityMap = useMemo(
    () => new Map(availability.map((a) => [a.driver.id, a])),
    [availability],
  );

  const sortedDrivers = useMemo(() => {
    return [...drivers].sort((a, b) => {
      const aBusy = availabilityMap.get(a.id)?.status === 'busy' ? 1 : 0;
      const bBusy = availabilityMap.get(b.id)?.status === 'busy' ? 1 : 0;
      if (aBusy !== bBusy) return aBusy - bBusy;
      return a.name.localeCompare(b.name);
    });
  }, [drivers, availabilityMap]);

  const canSubmit = suppliers.length > 0 && drivers.length > 0;

  return (
    <Modal title={initial ? 'Edit pengambilan' : 'Tambah pengambilan'} onClose={onClose}>
      {!canSubmit ? (
        <>
          <p className="jp-confirm-text">
            Data belum lengkap. Pastikan ada supplier di Daftar Supplier, lalu tambahkan sopir di
            menu Jadwal.
          </p>
          <div className="jp-missing-actions">
            {suppliers.length === 0 && (
              <Link to="/purchasing/suppliers" className="jp-btn jp-btn-ghost jp-btn-sm" onClick={onClose}>
                Buka Daftar Supplier
              </Link>
            )}
            {drivers.length === 0 && (
              <button
                type="button"
                className="jp-btn jp-btn-ghost jp-btn-sm"
                onClick={() => onOpenMaster('drivers')}
              >
                Buka Sopir
              </button>
            )}
          </div>
          <div className="jp-modal-actions">
            <button type="button" className="jp-btn jp-btn-primary" onClick={onClose}>
              Mengerti
            </button>
          </div>
        </>
      ) : (
        <form
          className="jp-form-stack"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!supplierId || !driverId) {
              setError('Pilih supplier dan sopir terlebih dahulu.');
              return;
            }
            try {
              setSaving(true);
              setError('');
              await onSubmit({ date, supplierId, driverId, factoryId, time, notes });
            } catch (err: any) {
              setError(err?.response?.data?.error || 'Gagal menyimpan jadwal');
            } finally {
              setSaving(false);
            }
          }}
        >
          <div className="jp-field">
            <label htmlFor="jp-sc-factory">Pabrik tujuan (opsional)</label>
            <SearchableSelect
              id="jp-sc-factory"
              value={factoryId}
              onChange={setFactoryId}
              placeholder="Tanpa pabrik…"
              searchPlaceholder="Cari pabrik…"
              options={factories.map((f) => ({
                value: String(f.id),
                label: f.name,
              }))}
            />
          </div>
          <div className="jp-field">
            <label htmlFor="jp-sc-supplier">Supplier</label>
            <SearchableSelect
              id="jp-sc-supplier"
              value={supplierId}
              onChange={setSupplierId}
              required
              placeholder="Pilih supplier…"
              searchPlaceholder="Cari supplier…"
              options={suppliers.map((s) => ({
                value: String(s.id),
                label: formatSupplierLabel(s),
              }))}
            />
          </div>
          <div className="jp-field">
            <label htmlFor="jp-sc-driver">Sopir</label>
            <SearchableSelect
              id="jp-sc-driver"
              value={driverId}
              onChange={setDriverId}
              required
              placeholder="Pilih sopir…"
              searchPlaceholder="Cari sopir…"
              options={sortedDrivers.map((d) => {
                const info = availabilityMap.get(d.id);
                const isBusy =
                  info?.status === 'busy' &&
                  info.assignments.some((a) => a.scheduleId !== initial?.id);
                const duty = isBusy
                  ? info!
                      .assignments.filter((a) => a.scheduleId !== initial?.id)
                      .map((a) => `${a.time} ${a.supplierName}`)
                      .join(', ')
                  : '';
                return {
                  value: String(d.id),
                  label: isBusy
                    ? `${d.name} — Bertugas (${duty})`
                    : `${d.name} — Tersedia${d.plateNumber ? ` · ${d.plateNumber}` : ''}`,
                };
              })}
            />
          </div>
          <div className="jp-field">
            <label htmlFor="jp-sc-time">Waktu ambil</label>
            <input
              id="jp-sc-time"
              type="time"
              value={time}
              onChange={(e) => setTime(e.target.value)}
            />
          </div>
          <div className="jp-field">
            <label htmlFor="jp-sc-notes">Catatan</label>
            <textarea
              id="jp-sc-notes"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Opsional…"
            />
          </div>
          {error && <p style={{ color: 'var(--jp-danger)', fontSize: '0.85rem' }}>{error}</p>}
          <div className="jp-modal-actions">
            <button type="button" className="jp-btn jp-btn-ghost" onClick={onClose}>
              Batal
            </button>
            <button type="submit" className="jp-btn jp-btn-primary" disabled={saving}>
              {saving ? 'Menyimpan…' : initial ? 'Simpan' : 'Tambah'}
            </button>
          </div>
        </form>
      )}
    </Modal>
  );
}

export default JadwalPengambilan;
