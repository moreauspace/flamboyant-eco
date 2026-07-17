const nodemailer = require('nodemailer');
const { Resend } = require('resend');

const DEFAULT_OTP_EMAIL = 'admflamboyantplastik@gmail.com';

function getOtpEmailTo() {
  return process.env.OTP_EMAIL_TO || DEFAULT_OTP_EMAIL;
}

function getSmtpConfig() {
  const user = process.env.SMTP_USER || DEFAULT_OTP_EMAIL;
  const pass = (process.env.SMTP_PASS || '').replace(/\s+/g, '');
  const host = process.env.SMTP_HOST || 'smtp.gmail.com';
  const port = process.env.SMTP_PORT ? Number(process.env.SMTP_PORT) : 587;

  return {
    host,
    port,
    secure: port === 465,
    user,
    pass,
    from: process.env.SMTP_FROM || `"CV. Flamboyant Plastik" <${user}>`,
    otpTo: getOtpEmailTo(),
  };
}

function isEmailConfigured() {
  if (process.env.RESEND_API_KEY) return true;
  const { user, pass } = getSmtpConfig();
  return Boolean(user && pass);
}

function buildOtpContent({ username, otp, expiresMinutes }) {
  const text = [
    'CV. Flamboyant Plastik — Reset Password',
    '',
    `Username: ${username}`,
    `Kode OTP: ${otp}`,
    '',
    `Kode berlaku ${expiresMinutes} menit.`,
    'Jika Anda tidak meminta reset password, abaikan email ini.',
  ].join('\n');

  const html = `
    <div style="font-family: Arial, sans-serif; max-width: 480px; color: #1a1a1a;">
      <h2 style="color: #1e3a5f; margin-bottom: 8px;">CV. Flamboyant Plastik</h2>
      <p style="margin: 0 0 16px;">Permintaan reset password</p>
      <p><strong>Username:</strong> ${username}</p>
      <p style="font-size: 28px; letter-spacing: 6px; font-weight: bold; color: #1e3a5f; margin: 24px 0;">
        ${otp}
      </p>
      <p style="color: #555;">Kode berlaku <strong>${expiresMinutes} menit</strong>.</p>
      <p style="color: #888; font-size: 13px;">Jika Anda tidak meminta reset password, abaikan email ini.</p>
    </div>
  `;

  return { text, html, subject: `OTP Reset Password - ${username}` };
}

async function sendViaResend({ username, otp, expiresMinutes }) {
  const apiKey = process.env.RESEND_API_KEY;
  const to = getOtpEmailTo();
  const from =
    process.env.RESEND_FROM ||
    'CV. Flamboyant Plastik <onboarding@resend.dev>';
  const { text, html, subject } = buildOtpContent({ username, otp, expiresMinutes });

  const resend = new Resend(apiKey);
  const { data, error } = await resend.emails.send({
    from,
    to: [to],
    subject,
    text,
    html,
  });

  if (error) {
    const err = new Error(error.message || 'Gagal kirim via Resend');
    err.code = 'RESEND_ERROR';
    throw err;
  }

  return { messageId: data?.id, to, provider: 'resend' };
}

async function sendViaSmtp({ username, otp, expiresMinutes }) {
  const { host, port, secure, user, pass, from, otpTo } = getSmtpConfig();
  if (!user || !pass) {
    const err = new Error(
      'Email belum dikonfigurasi. Isi RESEND_API_KEY di .env (disarankan) atau SMTP_PASS'
    );
    err.code = 'EMAIL_NOT_CONFIGURED';
    throw err;
  }

  const transporter = nodemailer.createTransport({
    host,
    port,
    secure,
    auth: { user, pass },
  });

  const { text, html, subject } = buildOtpContent({ username, otp, expiresMinutes });
  const info = await transporter.sendMail({
    from,
    to: otpTo,
    subject,
    text,
    html,
  });

  return { messageId: info.messageId, to: otpTo, provider: 'smtp' };
}

/**
 * Kirim OTP reset password ke email admin.
 * Prioritas: Resend API → SMTP Gmail
 */
async function sendPasswordResetOtpEmail({ username, otp, expiresMinutes = 10 }) {
  if (process.env.RESEND_API_KEY) {
    return sendViaResend({ username, otp, expiresMinutes });
  }
  return sendViaSmtp({ username, otp, expiresMinutes });
}

module.exports = {
  sendPasswordResetOtpEmail,
  isEmailConfigured,
  getSmtpConfig,
  getOtpEmailTo,
};
