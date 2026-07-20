export type JadwalView = 'calendar' | 'drivers' | 'factories';

export interface JadwalSupplier {
  id: string;
  name: string;
  address: string;
  phone: string;
  product: string;
}

export interface Driver {
  id: string;
  name: string;
  phone: string;
  vehicle: string;
  plateNumber: string;
  createdAt: string;
}

export interface Factory {
  id: string;
  name: string;
  address: string;
  phone: string;
  contactPerson: string;
  createdAt: string;
}

export interface Schedule {
  id: string;
  date: string;
  supplierId: string;
  driverId: string;
  factoryId: string;
  time: string;
  notes: string;
  createdAt: string;
}

export interface JadwalLocalData {
  drivers: Driver[];
  factories: Factory[];
  schedules: Schedule[];
}
