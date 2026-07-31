import type { Driver, Factory, JadwalLocalData, Schedule } from './types';
import { toDateKey } from './dateUtils';

const STORAGE_KEY = 'flamboyant-jadwal-pengambilan-v1';
const BACKUP_VERSION = 1;

export interface BackupFile {
  app: 'flamboyant-jadwal-pengambilan' | 'rute-jadwal-supplier';
  version: number;
  exportedAt: string;
  data: JadwalLocalData & { suppliers?: unknown };
}

export function uid(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export function normalizeData(raw: Partial<JadwalLocalData> & { suppliers?: unknown }): JadwalLocalData {
  const schedules = Array.isArray(raw.schedules) ? raw.schedules : [];
  return {
    drivers: Array.isArray(raw.drivers) ? raw.drivers : [],
    factories: Array.isArray(raw.factories) ? raw.factories : [],
    schedules: schedules.map((s) => ({
      ...s,
      factoryId: typeof s.factoryId === 'string' ? s.factoryId : '',
    })),
  };
}

/** Cadangan lokal saja — sumber utama sekarang di database server. */
export function loadLocalBackup(): JadwalLocalData {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return normalizeData({});
    return normalizeData(JSON.parse(raw) as Partial<JadwalLocalData>);
  } catch {
    return normalizeData({});
  }
}

export function saveLocalBackup(data: JadwalLocalData): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  } catch {
    // Ignore quota / private mode failures
  }
}

export function clearLocalBackup(): void {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    // ignore
  }
}

/** @deprecated gunakan loadLocalBackup — tetap diekspor untuk kompatibilitas */
export function loadData(): JadwalLocalData {
  return loadLocalBackup();
}

/** @deprecated gunakan saveLocalBackup */
export function saveData(data: JadwalLocalData): void {
  saveLocalBackup(data);
}

export function isValidLocalData(value: unknown): value is JadwalLocalData {
  if (!value || typeof value !== 'object') return false;
  const v = value as JadwalLocalData;
  return Array.isArray(v.drivers) && Array.isArray(v.schedules);
}

export function exportDataToFile(data: JadwalLocalData): void {
  const payload: BackupFile = {
    app: 'flamboyant-jadwal-pengambilan',
    version: BACKUP_VERSION,
    exportedAt: new Date().toISOString(),
    data,
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `jadwal-pengambilan-${toDateKey(new Date()).replace(/-/g, '')}.json`;
  a.click();
  URL.revokeObjectURL(url);
}

export async function importDataFromFile(file: File): Promise<JadwalLocalData> {
  const text = await file.text();
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error('File bukan JSON yang valid.');
  }

  if (parsed && typeof parsed === 'object' && 'data' in parsed) {
    const backup = parsed as BackupFile;
    if (
      backup.app &&
      backup.app !== 'flamboyant-jadwal-pengambilan' &&
      backup.app !== 'rute-jadwal-supplier'
    ) {
      throw new Error('File cadangan bukan dari Jadwal Pengambilan.');
    }
    return normalizeData(backup.data);
  }

  if (isValidLocalData(parsed)) return normalizeData(parsed as JadwalLocalData);
  throw new Error('Struktur data cadangan tidak valid.');
}

export type { Driver, Factory, Schedule };
