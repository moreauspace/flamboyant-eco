import axios from 'axios';
import { useCallback, useEffect, useState } from 'react';
import {
  clearLocalBackup,
  loadLocalBackup,
  saveLocalBackup,
  uid,
} from './storage';
import type { Driver, Factory, JadwalLocalData, Schedule } from './types';

const emptyData = (): JadwalLocalData => ({
  drivers: [],
  factories: [],
  schedules: [],
});

const hasAnyData = (data: JadwalLocalData) =>
  data.drivers.length > 0 || data.factories.length > 0 || data.schedules.length > 0;

export function useJadwalData() {
  const [data, setData] = useState<JadwalLocalData>(emptyData);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const syncFromServer = useCallback(async () => {
    const response = await axios.get('/api/purchasing/jadwal-pengambilan');
    const serverData = (response.data.data || emptyData()) as JadwalLocalData;
    setData(serverData);
    saveLocalBackup(serverData);
    return serverData;
  }, []);

  useEffect(() => {
    let cancelled = false;

    (async () => {
      try {
        setLoading(true);
        setError(null);
        const response = await axios.get('/api/purchasing/jadwal-pengambilan');
        if (cancelled) return;

        let serverData = (response.data.data || emptyData()) as JadwalLocalData;

        // Migrasi sekali: jika DB kosong tapi localStorage masih punya data, upload ke server
        if (!hasAnyData(serverData)) {
          const local = loadLocalBackup();
          if (hasAnyData(local)) {
            try {
              const migrateRes = await axios.put('/api/purchasing/jadwal-pengambilan', local);
              serverData = (migrateRes.data.data || local) as JadwalLocalData;
              clearLocalBackup();
            } catch (migrateErr: any) {
              // Tetap tampilkan data lokal, tapi jangan anggap migrasi sukses
              if (cancelled) return;
              setData(local);
              saveLocalBackup(local);
              const detail = migrateErr?.response?.data?.detail;
              setError(
                detail
                  ? `Gagal sinkron driver ke server: ${detail}`
                  : migrateErr?.response?.data?.error ||
                      'Gagal menyimpan driver ke server. Menampilkan cadangan lokal.',
              );
              setLoading(false);
              return;
            }
          }
        }

        if (cancelled) return;
        setData(serverData);
        saveLocalBackup(serverData);
      } catch (err: any) {
        if (cancelled) return;
        console.error('Error loading jadwal pengambilan:', err);
        // Fallback baca cache lokal agar UI tetap bisa dipakai offline sementara
        const local = loadLocalBackup();
        setData(local);
        setError(
          err?.response?.data?.detail
            ? `${err?.response?.data?.error || 'Gagal memuat jadwal'}: ${err.response.data.detail}`
            : err?.response?.data?.error ||
                'Gagal memuat jadwal dari server. Menampilkan cadangan lokal.',
        );
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!loading) {
      saveLocalBackup(data);
    }
  }, [data, loading]);

  const addDriver = useCallback(async (input: Omit<Driver, 'id' | 'createdAt'>) => {
    const response = await axios.post('/api/purchasing/jadwal-pengambilan/drivers', input);
    const driver = response.data.data as Driver;
    setData((prev) => ({ ...prev, drivers: [...prev.drivers, driver] }));
    return driver;
  }, []);

  const updateDriver = useCallback(async (id: string, input: Omit<Driver, 'id' | 'createdAt'>) => {
    const response = await axios.put(`/api/purchasing/jadwal-pengambilan/drivers/${id}`, input);
    const driver = (response.data.data || { id, ...input }) as Driver;
    setData((prev) => ({
      ...prev,
      drivers: prev.drivers.map((d) => (d.id === id ? { ...d, ...driver } : d)),
    }));
  }, []);

  const deleteDriver = useCallback(async (id: string) => {
    await axios.delete(`/api/purchasing/jadwal-pengambilan/drivers/${id}`);
    setData((prev) => ({
      ...prev,
      drivers: prev.drivers.filter((d) => d.id !== id),
      schedules: prev.schedules.filter((sc) => sc.driverId !== id),
    }));
  }, []);

  const addFactory = useCallback(async (input: Omit<Factory, 'id' | 'createdAt'>) => {
    const response = await axios.post('/api/purchasing/jadwal-pengambilan/factories', input);
    const factory = response.data.data as Factory;
    setData((prev) => ({ ...prev, factories: [...prev.factories, factory] }));
    return factory;
  }, []);

  const updateFactory = useCallback(async (id: string, input: Omit<Factory, 'id' | 'createdAt'>) => {
    const response = await axios.put(`/api/purchasing/jadwal-pengambilan/factories/${id}`, input);
    const factory = (response.data.data || { id, ...input }) as Factory;
    setData((prev) => ({
      ...prev,
      factories: prev.factories.map((f) => (f.id === id ? { ...f, ...factory } : f)),
    }));
  }, []);

  const deleteFactory = useCallback(async (id: string) => {
    await axios.delete(`/api/purchasing/jadwal-pengambilan/factories/${id}`);
    setData((prev) => ({
      ...prev,
      factories: prev.factories.filter((f) => f.id !== id),
      schedules: prev.schedules.filter((sc) => sc.factoryId !== id),
    }));
  }, []);

  const addSchedule = useCallback(async (input: Omit<Schedule, 'id' | 'createdAt'>) => {
    const response = await axios.post('/api/purchasing/jadwal-pengambilan/schedules', input);
    const schedule = response.data.data as Schedule;
    setData((prev) => ({ ...prev, schedules: [...prev.schedules, schedule] }));
    return schedule;
  }, []);

  const updateSchedule = useCallback(async (id: string, input: Omit<Schedule, 'id' | 'createdAt'>) => {
    const response = await axios.put(`/api/purchasing/jadwal-pengambilan/schedules/${id}`, input);
    const schedule = (response.data.data || { id, ...input }) as Schedule;
    setData((prev) => ({
      ...prev,
      schedules: prev.schedules.map((s) => (s.id === id ? { ...s, ...schedule } : s)),
    }));
  }, []);

  const deleteSchedule = useCallback(async (id: string) => {
    await axios.delete(`/api/purchasing/jadwal-pengambilan/schedules/${id}`);
    setData((prev) => ({
      ...prev,
      schedules: prev.schedules.filter((s) => s.id !== id),
    }));
  }, []);

  const replaceData = useCallback(async (next: JadwalLocalData) => {
    const response = await axios.put('/api/purchasing/jadwal-pengambilan', next);
    const saved = (response.data.data || next) as JadwalLocalData;
    setData(saved);
    saveLocalBackup(saved);
  }, []);

  return {
    data,
    loading,
    error,
    syncFromServer,
    addDriver,
    updateDriver,
    deleteDriver,
    addFactory,
    updateFactory,
    deleteFactory,
    addSchedule,
    updateSchedule,
    deleteSchedule,
    replaceData,
  };
}

export { uid };
