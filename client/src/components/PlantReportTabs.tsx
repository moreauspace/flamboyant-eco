import React, { useEffect, useState } from 'react';
import axios from 'axios';
import './AccountingDashboard.css';

export interface Plant {
  id: number;
  code: string;
  name: string;
}

export const plantShortLabel = (code?: string | null) => {
  if (!code) return '';
  if (code === 'gilingan') return 'GIL';
  if (code === 'pet') return 'PET';
  return String(code).toUpperCase();
};

export const formalCompanyTitle = (plant?: Plant | null) => {
  const short = plantShortLabel(plant?.code);
  return short ? `CV. FLAMBOYANT PLASTIK (${short})` : 'CV. FLAMBOYANT PLASTIK';
};

export const usePlants = () => {
  const [plants, setPlants] = useState<Plant[]>([]);
  useEffect(() => {
    axios.get('/api/accounting/plants')
      .then((res) => {
        const list = (res.data?.data || res.data || []) as Plant[];
        // Untuk akuntansi: cukup tampilkan Gilingan saja.
        const filtered = list.filter((p) => {
          const code = String(p.code || '').toLowerCase();
          return code === 'gilingan' || String(p.id) === '1';
        });
        setPlants(filtered);
      })
      .catch(console.error);
  }, []);
  return plants;
};

interface Props {
  plants: Plant[];
  selectedPlantId: string;
  onSelect: (plantId: string) => void;
  allowAll?: boolean;
}

const PlantReportTabs: React.FC<Props> = ({
  plants,
  selectedPlantId,
  onSelect,
  allowAll = true,
}) => (
  <div className="plant-tabs" style={{ marginBottom: 16 }}>
    {allowAll && (
      <button
        type="button"
        className={`plant-tab ${selectedPlantId === '' ? 'active' : ''}`}
        onClick={() => onSelect('')}
      >
        Semua Pabrik
      </button>
    )}
    {plants.map((plant) => (
      <button
        key={plant.id}
        type="button"
        className={`plant-tab ${selectedPlantId === String(plant.id) ? 'active' : ''} plant-tab-${plant.code}`}
        onClick={() => onSelect(String(plant.id))}
      >
        {plant.code === 'gilingan' ? 'Gilingan' : plant.code === 'pet' ? 'PET' : plant.name}
      </button>
    ))}
  </div>
);

export default PlantReportTabs;
