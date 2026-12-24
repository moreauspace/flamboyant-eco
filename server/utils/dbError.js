const d1LimitMessage = (err) => {
  const msg = String(err?.message || err || '');
  if (/daily row read limit/i.test(msg)) {
    return 'Database Cloudflare mencapai batas baca harian. Coba lagi setelah pukul 07.00 WIB.';
  }
  if (/daily row write limit/i.test(msg)) {
    return 'Database Cloudflare mencapai batas tulis harian. Coba lagi setelah pukul 07.00 WIB.';
  }
  return null;
};

const publicDbError = (err, fallback) => d1LimitMessage(err) || fallback;

module.exports = { d1LimitMessage, publicDbError };
