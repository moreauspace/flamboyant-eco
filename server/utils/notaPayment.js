const computeNotaPayment = (
  totalAmount,
  dpAwal,
  sisaDp,
  paymentPaidAmount,
  potonganKualitas = 0
) => {
  const gross = Math.max(0, Number(totalAmount) || 0);
  const potongan = Math.max(0, Number(potonganKualitas) || 0);
  const afterPotongan = Math.max(0, gross - potongan);
  const dpUsed = dpAwal > 0 ? Math.max(0, dpAwal - sisaDp) : 0;
  const nominalTotal = Math.max(0, afterPotongan - dpUsed);
  const paidAmount = Math.max(0, Number(paymentPaidAmount) || 0);
  const sisaTagihan = Math.max(0, nominalTotal - paidAmount);

  let paymentStatus = 'unpaid';
  if (nominalTotal <= 0 || paidAmount >= nominalTotal) {
    paymentStatus = 'paid';
  } else if (paidAmount > 0) {
    paymentStatus = 'partial';
  }

  return {
    dp_used: dpUsed,
    potongan_kualitas: potongan,
    pendapatan_bersih: afterPotongan,
    nominal_total: nominalTotal,
    nominal: sisaTagihan,
    payment_paid_amount: paidAmount,
    payment_status: paymentStatus,
  };
};

module.exports = { computeNotaPayment };
