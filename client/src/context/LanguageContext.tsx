import React, { createContext, useContext, useState, useEffect } from 'react';

type Language = 'id' | 'en';

interface LanguageContextType {
  language: Language;
  setLanguage: (lang: Language) => void;
  t: (key: string) => string;
}

const LanguageContext = createContext<LanguageContextType | undefined>(undefined);

const translations: Record<Language, Record<string, string>> = {
  id: {
    // Common
    'welcome': 'Selamat datang',
    'logout': 'Logout',
    'save': 'Simpan',
    'cancel': 'Batal',
    'edit': 'Edit',
    'delete': 'Hapus',
    'add': 'Tambah',
    'update': 'Update',
    'close': 'Tutup',
    'dashboard': 'Dashboard',
    'stock': 'Stock',
    'message': 'Message',
    'games': 'Games',
    // Purchasing
    'incoming_stock': 'Stok Masuk',
    'supplier_name': 'Nama Supplier',
    'goods_name': 'Nama Barang',
    'weight': 'Berat (kg)',
    'price_per_kg': 'Harga per Kg',
    'total_price': 'Total Harga',
    'code': 'Kode Barang',
    'arrival_date': 'Tanggal Kedatangan',
    'information': 'Keterangan',
    'is_return_goods': 'Barang Return',
    'return_reason': 'Alasan Return',
    'new_goods': 'Barang Baru',
    'return_goods': 'Barang Return',
    'total_incoming': 'Total Stok Masuk',
    'total_weight': 'Total Berat',
    'total_value': 'Total Nilai',
    'this_month': 'Bulan Ini',
    'last_7_days': '7 Hari Terakhir'
  },
  en: {
    // Common
    'welcome': 'Welcome',
    'logout': 'Logout',
    'save': 'Save',
    'cancel': 'Cancel',
    'edit': 'Edit',
    'delete': 'Delete',
    'add': 'Add',
    'update': 'Update',
    'close': 'Close',
    'dashboard': 'Dashboard',
    'stock': 'Stock',
    'message': 'Message',
    'games': 'Games',
    // Purchasing
    'incoming_stock': 'Incoming Stock',
    'supplier_name': 'Supplier Name',
    'goods_name': 'Goods Name',
    'weight': 'Weight (kg)',
    'price_per_kg': 'Price per Kg',
    'total_price': 'Total Price',
    'code': 'Item Code',
    'arrival_date': 'Arrival Date',
    'information': 'Information',
    'is_return_goods': 'Return Goods',
    'return_reason': 'Return Reason',
    'new_goods': 'New Goods',
    'return_goods': 'Return Goods',
    'total_incoming': 'Total Incoming',
    'total_weight': 'Total Weight',
    'total_value': 'Total Value',
    'this_month': 'This Month',
    'last_7_days': 'Last 7 Days'
  }
};

export const useLanguage = () => {
  const context = useContext(LanguageContext);
  if (!context) {
    throw new Error('useLanguage must be used within LanguageProvider');
  }
  return context;
};

export const LanguageProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [language, setLanguageState] = useState<Language>(() => {
    const saved = localStorage.getItem('language');
    return (saved as Language) || 'id';
  });

  useEffect(() => {
    localStorage.setItem('language', language);
  }, [language]);

  const setLanguage = (lang: Language) => {
    setLanguageState(lang);
  };

  const t = (key: string): string => {
    return translations[language][key] || key;
  };

  return (
    <LanguageContext.Provider value={{ language, setLanguage, t }}>
      {children}
    </LanguageContext.Provider>
  );
};

