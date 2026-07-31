import React, { useMemo, useState } from 'react';
import Modal from './Modal';
import { getDriverAvailabilityForDate } from './driverAvailability';
import { toDateKey } from './dateUtils';
import type { Driver, Factory, JadwalSupplier, Schedule } from './types';

interface MastersPanelProps {
  view: 'drivers' | 'factories';
  suppliers: JadwalSupplier[];
  drivers: Driver[];
  factories: Factory[];
  schedules: Schedule[];
  onAddDriver: (data: Omit<Driver, 'id' | 'createdAt'>) => void | Promise<unknown>;
  onUpdateDriver: (id: string, data: Omit<Driver, 'id' | 'createdAt'>) => void | Promise<unknown>;
  onDeleteDriver: (id: string) => void | Promise<unknown>;
  onAddFactory: (data: Omit<Factory, 'id' | 'createdAt'>) => void | Promise<unknown>;
  onUpdateFactory: (id: string, data: Omit<Factory, 'id' | 'createdAt'>) => void | Promise<unknown>;
  onDeleteFactory: (id: string) => void | Promise<unknown>;
}

type DriverForm = Omit<Driver, 'id' | 'createdAt'>;
type FactoryForm = Omit<Factory, 'id' | 'createdAt'>;

const emptyDriver: DriverForm = { name: '', phone: '', vehicle: '', plateNumber: '' };
const emptyFactory: FactoryForm = { name: '', address: '', phone: '', contactPerson: '' };

const MastersPanel: React.FC<MastersPanelProps> = ({
  view,
  suppliers,
  drivers,
  factories,
  schedules,
  onAddDriver,
  onUpdateDriver,
  onDeleteDriver,
  onAddFactory,
  onUpdateFactory,
  onDeleteFactory,
}) => {
  const [formOpen, setFormOpen] = useState(false);
  const [editingDriver, setEditingDriver] = useState<Driver | null>(null);
  const [editingFactory, setEditingFactory] = useState<Factory | null>(null);
  const [deletingDriver, setDeletingDriver] = useState<Driver | null>(null);
  const [deletingFactory, setDeletingFactory] = useState<Factory | null>(null);
  const [driverForm, setDriverForm] = useState<DriverForm>(emptyDriver);
  const [factoryForm, setFactoryForm] = useState<FactoryForm>(emptyFactory);
  const [query, setQuery] = useState('');

  const todayKey = toDateKey(new Date());
  const availability = useMemo(
    () => getDriverAvailabilityForDate(drivers, schedules, suppliers, todayKey),
    [drivers, schedules, suppliers, todayKey],
  );
  const statusMap = useMemo(
    () => new Map(availability.map((a) => [a.driver.id, a])),
    [availability],
  );

  const filteredDrivers = useMemo(() => {
    const key = query.trim().toLowerCase();
    return drivers
      .filter((d) => {
        if (!key) return true;
        return (
          d.name.toLowerCase().includes(key) ||
          d.phone.toLowerCase().includes(key) ||
          d.vehicle.toLowerCase().includes(key) ||
          d.plateNumber.toLowerCase().includes(key)
        );
      })
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [drivers, query]);

  const filteredFactories = useMemo(() => {
    const key = query.trim().toLowerCase();
    return factories
      .filter((f) => {
        if (!key) return true;
        return (
          f.name.toLowerCase().includes(key) ||
          f.address.toLowerCase().includes(key) ||
          f.phone.toLowerCase().includes(key) ||
          f.contactPerson.toLowerCase().includes(key)
        );
      })
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [factories, query]);

  if (view === 'drivers') {
    return (
      <div className="jp-page-enter">
        <div className="jp-page-head">
          <div>
            <h1 className="jp-page-title">Sopir</h1>
            <p className="jp-page-subtitle">Kelola sopir untuk jadwal pengambilan.</p>
          </div>
          <button
            type="button"
            className="jp-btn jp-btn-primary"
            onClick={() => {
              setEditingDriver(null);
              setDriverForm(emptyDriver);
              setFormOpen(true);
            }}
          >
            + Tambah sopir
          </button>
        </div>
        <div className="jp-list-controls">
          <input
            className="jp-list-search"
            placeholder="Cari sopir…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        {filteredDrivers.length === 0 ? (
          <div className="jp-empty-state">
            <h3>Belum ada sopir</h3>
            <p>Tambahkan sopir untuk mulai membuat jadwal pengambilan.</p>
          </div>
        ) : (
          <div className="jp-entity-grid">
            {filteredDrivers.map((d) => {
              const status = statusMap.get(d.id);
              const busy = status?.status === 'busy';
              return (
                <article key={d.id} className="jp-entity-card">
                  <div className="jp-entity-icon">🚚</div>
                  <div className="jp-entity-name">{d.name}</div>
                  <div className="jp-entity-detail">
                    {d.phone && <span>📞 {d.phone}</span>}
                    {d.vehicle && <span>🚐 {d.vehicle}</span>}
                    {d.plateNumber && <span>🔢 {d.plateNumber}</span>}
                  </div>
                  <span className={`jp-entity-badge${busy ? ' busy' : ''}`}>
                    {busy ? `Bertugas hari ini (${status!.assignments.length})` : 'Tersedia hari ini'}
                  </span>
                  <div className="jp-entity-actions">
                    <button
                      type="button"
                      className="jp-btn jp-btn-primary jp-btn-sm"
                      onClick={() => {
                        setEditingDriver(d);
                        setDriverForm({
                          name: d.name,
                          phone: d.phone,
                          vehicle: d.vehicle,
                          plateNumber: d.plateNumber,
                        });
                        setFormOpen(true);
                      }}
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      className="jp-btn jp-btn-danger jp-btn-sm"
                      onClick={() => setDeletingDriver(d)}
                    >
                      Hapus
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        )}

        {formOpen && (
          <Modal title={editingDriver ? 'Edit sopir' : 'Tambah sopir'} onClose={() => setFormOpen(false)}>
            <form
              className="jp-form-stack"
              onSubmit={async (e) => {
                e.preventDefault();
                if (!driverForm.name.trim()) return;
                try {
                  if (editingDriver) await onUpdateDriver(editingDriver.id, driverForm);
                  else await onAddDriver(driverForm);
                  setFormOpen(false);
                } catch (err: any) {
                  alert(err?.response?.data?.error || 'Gagal menyimpan driver');
                }
              }}
            >
              <div className="jp-field">
                <label>Nama *</label>
                <input
                  value={driverForm.name}
                  onChange={(e) => setDriverForm({ ...driverForm, name: e.target.value })}
                  required
                />
              </div>
              <div className="jp-field">
                <label>Telepon</label>
                <input
                  value={driverForm.phone}
                  onChange={(e) => setDriverForm({ ...driverForm, phone: e.target.value })}
                />
              </div>
              <div className="jp-field">
                <label>Kendaraan</label>
                <input
                  value={driverForm.vehicle}
                  onChange={(e) => setDriverForm({ ...driverForm, vehicle: e.target.value })}
                />
              </div>
              <div className="jp-field">
                <label>Plat nomor</label>
                <input
                  value={driverForm.plateNumber}
                  onChange={(e) => setDriverForm({ ...driverForm, plateNumber: e.target.value })}
                />
              </div>
              <div className="jp-modal-actions">
                <button type="button" className="jp-btn jp-btn-ghost" onClick={() => setFormOpen(false)}>
                  Batal
                </button>
                <button type="submit" className="jp-btn jp-btn-primary">
                  Simpan
                </button>
              </div>
            </form>
          </Modal>
        )}

        {deletingDriver && (
          <Modal title="Hapus sopir?" onClose={() => setDeletingDriver(null)}>
            <p className="jp-confirm-text">
              Sopir <strong>{deletingDriver.name}</strong> akan dihapus. Jadwal terkait ikut terhapus.
            </p>
            <div className="jp-modal-actions">
              <button type="button" className="jp-btn jp-btn-ghost" onClick={() => setDeletingDriver(null)}>
                Batal
              </button>
              <button
                type="button"
                className="jp-btn jp-btn-danger"
                onClick={async () => {
                  try {
                    await onDeleteDriver(deletingDriver.id);
                    setDeletingDriver(null);
                  } catch (err: any) {
                    alert(err?.response?.data?.error || 'Gagal menghapus driver');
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
  }

  return (
    <div className="jp-page-enter">
      <div className="jp-page-head">
        <div>
          <h1 className="jp-page-title">Pabrik</h1>
          <p className="jp-page-subtitle">Kelola pabrik tujuan pengambilan.</p>
        </div>
        <button
          type="button"
          className="jp-btn jp-btn-primary"
          onClick={() => {
            setEditingFactory(null);
            setFactoryForm(emptyFactory);
            setFormOpen(true);
          }}
        >
          + Tambah pabrik
        </button>
      </div>
      <div className="jp-list-controls">
        <input
          className="jp-list-search"
          placeholder="Cari pabrik…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>
      {filteredFactories.length === 0 ? (
        <div className="jp-empty-state">
          <h3>Belum ada pabrik</h3>
          <p>Tambahkan pabrik tujuan untuk jadwal pengambilan.</p>
        </div>
      ) : (
        <div className="jp-entity-grid">
          {filteredFactories.map((f) => (
            <article key={f.id} className="jp-entity-card">
              <div className="jp-entity-icon">🏭</div>
              <div className="jp-entity-name">{f.name}</div>
              <div className="jp-entity-detail">
                {f.address && <span>📍 {f.address}</span>}
                {f.phone && <span>📞 {f.phone}</span>}
                {f.contactPerson && <span>👤 {f.contactPerson}</span>}
              </div>
              <div className="jp-entity-actions">
                <button
                  type="button"
                  className="jp-btn jp-btn-primary jp-btn-sm"
                  onClick={() => {
                    setEditingFactory(f);
                    setFactoryForm({
                      name: f.name,
                      address: f.address,
                      phone: f.phone,
                      contactPerson: f.contactPerson,
                    });
                    setFormOpen(true);
                  }}
                >
                  Edit
                </button>
                <button
                  type="button"
                  className="jp-btn jp-btn-danger jp-btn-sm"
                  onClick={() => setDeletingFactory(f)}
                >
                  Hapus
                </button>
              </div>
            </article>
          ))}
        </div>
      )}

      {formOpen && (
        <Modal
          title={editingFactory ? 'Edit pabrik' : 'Tambah pabrik'}
          onClose={() => setFormOpen(false)}
        >
          <form
            className="jp-form-stack"
            onSubmit={async (e) => {
              e.preventDefault();
              if (!factoryForm.name.trim()) return;
              try {
                if (editingFactory) await onUpdateFactory(editingFactory.id, factoryForm);
                else await onAddFactory(factoryForm);
                setFormOpen(false);
              } catch (err: any) {
                alert(err?.response?.data?.error || 'Gagal menyimpan pabrik');
              }
            }}
          >
            <div className="jp-field">
              <label>Nama *</label>
              <input
                value={factoryForm.name}
                onChange={(e) => setFactoryForm({ ...factoryForm, name: e.target.value })}
                required
              />
            </div>
            <div className="jp-field">
              <label>Alamat</label>
              <input
                value={factoryForm.address}
                onChange={(e) => setFactoryForm({ ...factoryForm, address: e.target.value })}
              />
            </div>
            <div className="jp-field">
              <label>Telepon</label>
              <input
                value={factoryForm.phone}
                onChange={(e) => setFactoryForm({ ...factoryForm, phone: e.target.value })}
              />
            </div>
            <div className="jp-field">
              <label>Kontak person</label>
              <input
                value={factoryForm.contactPerson}
                onChange={(e) => setFactoryForm({ ...factoryForm, contactPerson: e.target.value })}
              />
            </div>
            <div className="jp-modal-actions">
              <button type="button" className="jp-btn jp-btn-ghost" onClick={() => setFormOpen(false)}>
                Batal
              </button>
              <button type="submit" className="jp-btn jp-btn-primary">
                Simpan
              </button>
            </div>
          </form>
        </Modal>
      )}

      {deletingFactory && (
        <Modal title="Hapus pabrik?" onClose={() => setDeletingFactory(null)}>
          <p className="jp-confirm-text">
            Pabrik <strong>{deletingFactory.name}</strong> akan dihapus. Jadwal terkait ikut terhapus.
          </p>
          <div className="jp-modal-actions">
            <button type="button" className="jp-btn jp-btn-ghost" onClick={() => setDeletingFactory(null)}>
              Batal
            </button>
            <button
              type="button"
              className="jp-btn jp-btn-danger"
              onClick={async () => {
                try {
                  await onDeleteFactory(deletingFactory.id);
                  setDeletingFactory(null);
                } catch (err: any) {
                  alert(err?.response?.data?.error || 'Gagal menghapus pabrik');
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

export default MastersPanel;
