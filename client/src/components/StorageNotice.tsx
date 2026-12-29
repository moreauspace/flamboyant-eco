import React, { useEffect, useState } from 'react';
import './StorageNotice.css';

type StorageKind = 'cloud' | 'local' | 'unknown';

interface HealthDatabase {
  type?: string;
  path?: string;
  host?: string;
}

const CLOUD_URL = 'https://flamboyant.ecomiraicode.workers.dev';

function classify(database?: HealthDatabase): StorageKind {
  const path = String(database?.path || '');
  const host = String(database?.host || '');
  if (path.startsWith('d1:') || database?.type === 'd1') return 'cloud';
  if (database?.type === 'mysql' || database?.type === 'sqlite') return 'local';
  if (host === '127.0.0.1' || host === 'localhost') return 'local';
  return 'unknown';
}

const StorageNotice: React.FC<{ compact?: boolean }> = ({ compact = false }) => {
  const [kind, setKind] = useState<StorageKind>('unknown');

  useEffect(() => {
    let cancelled = false;
    fetch('/api/health')
      .then((res) => res.json())
      .then((data) => {
        if (!cancelled) setKind(classify(data?.database));
      })
      .catch(() => {
        if (!cancelled) setKind('unknown');
      });
    return () => {
      cancelled = true;
    };
  }, []);

  if (kind === 'unknown') return null;

  if (kind === 'cloud') {
    return (
      <div className={`storage-notice storage-notice-cloud${compact ? ' storage-notice-compact' : ''}`}>
        Data tersimpan di Cloudflare
      </div>
    );
  }

  return (
    <div className={`storage-notice storage-notice-local${compact ? ' storage-notice-compact' : ''}`}>
      Data tersimpan di komputer ini, bukan Cloudflare. Untuk simpan ke cloud, buka{' '}
      <a href={CLOUD_URL}>{CLOUD_URL}</a>
    </div>
  );
};

export default StorageNotice;
