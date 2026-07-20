import { useCallback, useEffect, useState } from 'react';
import { loadData, saveData, uid } from './storage';
import type { Driver, Factory, JadwalLocalData, Schedule } from './types';

export function useJadwalData() {
  const [data, setData] = useState<JadwalLocalData>(() => loadData());

  useEffect(() => {
    saveData(data);
  }, [data]);

  const addDriver = useCallback((input: Omit<Driver, 'id' | 'createdAt'>) => {
    const driver: Driver = { ...input, id: uid(), createdAt: new Date().toISOString() };
    setData((prev) => ({ ...prev, drivers: [...prev.drivers, driver] }));
    return driver;
  }, []);

  const updateDriver = useCallback((id: string, input: Omit<Driver, 'id' | 'createdAt'>) => {
    setData((prev) => ({
      ...prev,
      drivers: prev.drivers.map((d) => (d.id === id ? { ...d, ...input } : d)),
    }));
  }, []);

  const deleteDriver = useCallback((id: string) => {
    setData((prev) => ({
      ...prev,
      drivers: prev.drivers.filter((d) => d.id !== id),
      schedules: prev.schedules.filter((sc) => sc.driverId !== id),
    }));
  }, []);

  const addFactory = useCallback((input: Omit<Factory, 'id' | 'createdAt'>) => {
    const factory: Factory = { ...input, id: uid(), createdAt: new Date().toISOString() };
    setData((prev) => ({ ...prev, factories: [...prev.factories, factory] }));
    return factory;
  }, []);

  const updateFactory = useCallback((id: string, input: Omit<Factory, 'id' | 'createdAt'>) => {
    setData((prev) => ({
      ...prev,
      factories: prev.factories.map((f) => (f.id === id ? { ...f, ...input } : f)),
    }));
  }, []);

  const deleteFactory = useCallback((id: string) => {
    setData((prev) => ({
      ...prev,
      factories: prev.factories.filter((f) => f.id !== id),
      schedules: prev.schedules.filter((sc) => sc.factoryId !== id),
    }));
  }, []);

  const addSchedule = useCallback((input: Omit<Schedule, 'id' | 'createdAt'>) => {
    const schedule: Schedule = { ...input, id: uid(), createdAt: new Date().toISOString() };
    setData((prev) => ({ ...prev, schedules: [...prev.schedules, schedule] }));
    return schedule;
  }, []);

  const updateSchedule = useCallback((id: string, input: Omit<Schedule, 'id' | 'createdAt'>) => {
    setData((prev) => ({
      ...prev,
      schedules: prev.schedules.map((s) => (s.id === id ? { ...s, ...input } : s)),
    }));
  }, []);

  const deleteSchedule = useCallback((id: string) => {
    setData((prev) => ({
      ...prev,
      schedules: prev.schedules.filter((s) => s.id !== id),
    }));
  }, []);

  const replaceData = useCallback((next: JadwalLocalData) => {
    setData(next);
    saveData(next);
  }, []);

  return {
    data,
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
