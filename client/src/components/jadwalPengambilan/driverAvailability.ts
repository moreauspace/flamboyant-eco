import type { Driver, JadwalSupplier, Schedule } from './types';
import { addDays, toDateKey } from './dateUtils';

export type DriverStatus = 'available' | 'busy';

export interface DriverAssignment {
  scheduleId: string;
  time: string;
  supplierName: string;
}

export interface DriverAvailability {
  driver: Driver;
  status: DriverStatus;
  assignments: DriverAssignment[];
}

export interface DayDriverAvailability {
  date: string;
  label: 'Hari ini' | 'Besok' | 'Lusa';
  horizon: 'today' | 'H-1' | 'H-2';
  available: DriverAvailability[];
  busy: DriverAvailability[];
}

export function getDriverAvailabilityForDate(
  drivers: Driver[],
  schedules: Schedule[],
  suppliers: JadwalSupplier[],
  dateKey: string,
): DriverAvailability[] {
  const supplierMap = new Map(
    suppliers.map((s) => {
      const name = String(s.name || '').trim();
      const address = String(s.address || '').trim();
      const label = name && address ? `${name} ${address}` : name || address || 'Supplier';
      return [s.id, label] as const;
    }),
  );
  const daySchedules = schedules.filter((s) => s.date === dateKey);

  return drivers.map((driver) => {
    const assignments = daySchedules
      .filter((s) => s.driverId === driver.id)
      .sort((a, b) => (a.time || '').localeCompare(b.time || ''))
      .map((s) => ({
        scheduleId: s.id,
        time: s.time || '—',
        supplierName: supplierMap.get(s.supplierId) ?? 'Supplier dihapus',
      }));

    return {
      driver,
      status: assignments.length > 0 ? ('busy' as const) : ('available' as const),
      assignments,
    };
  });
}

export function getUpcomingDriverAvailability(
  drivers: Driver[],
  schedules: Schedule[],
  suppliers: JadwalSupplier[],
  from: Date = new Date(),
): DayDriverAvailability[] {
  const days: {
    label: DayDriverAvailability['label'];
    horizon: DayDriverAvailability['horizon'];
    offset: number;
  }[] = [
    { label: 'Hari ini', horizon: 'today', offset: 0 },
    { label: 'Besok', horizon: 'H-1', offset: 1 },
    { label: 'Lusa', horizon: 'H-2', offset: 2 },
  ];

  return days.map(({ label, horizon, offset }) => {
    const date = toDateKey(addDays(from, offset));
    const list = getDriverAvailabilityForDate(drivers, schedules, suppliers, date);
    return {
      date,
      label,
      horizon,
      available: list.filter((d) => d.status === 'available'),
      busy: list.filter((d) => d.status === 'busy'),
    };
  });
}

export type ReminderHorizon = 'H-1' | 'H-2';

export interface ReminderItem {
  horizon: ReminderHorizon;
  date: string;
  schedule: Schedule;
  supplierName: string;
  driverName: string;
}

export function getUpcomingReminders(
  schedules: Schedule[],
  suppliers: JadwalSupplier[],
  drivers: Driver[],
  from: Date = new Date(),
): ReminderItem[] {
  const supplierMap = new Map(
    suppliers.map((s) => {
      const name = String(s.name || '').trim();
      const address = String(s.address || '').trim();
      const label = name && address ? `${name} ${address}` : name || address || 'Supplier';
      return [s.id, label] as const;
    }),
  );
  const driverMap = new Map(drivers.map((d) => [d.id, d.name]));
  const horizons: { horizon: ReminderHorizon; date: string }[] = [
    { horizon: 'H-1', date: toDateKey(addDays(from, 1)) },
    { horizon: 'H-2', date: toDateKey(addDays(from, 2)) },
  ];

  const items: ReminderItem[] = [];
  for (const { horizon, date } of horizons) {
    const daySchedules = schedules
      .filter((s) => s.date === date)
      .sort((a, b) => (a.time || '').localeCompare(b.time || ''));
    for (const schedule of daySchedules) {
      items.push({
        horizon,
        date,
        schedule,
        supplierName: supplierMap.get(schedule.supplierId) ?? 'Supplier dihapus',
        driverName: driverMap.get(schedule.driverId) ?? 'Sopir dihapus',
      });
    }
  }
  return items;
}

export function groupReminders(items: ReminderItem[]) {
  return {
    'H-1': items.filter((i) => i.horizon === 'H-1'),
    'H-2': items.filter((i) => i.horizon === 'H-2'),
  };
}
