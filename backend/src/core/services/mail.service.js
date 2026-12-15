import nodemailer from 'nodemailer';
import { AppError } from '../errors/AppError.js';

let cachedTransporter = null;
let cachedConfigKey = '';

/** Hook nội bộ phục vụ bộ kiểm thử tự động khi chạy ở chế độ MAIL_MODE=log */
const capturedMailLog = [];

export function getCapturedMailsForTest() {
  return capturedMailLog;
}

export function clearCapturedMailsForTest() {
  capturedMailLog.length = 0;
}

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function resolveMailConfig() {
  const mode = (process.env.MAIL_MODE || 'smtp').trim().toLowerCase();
  const host = (process.env.SMTP_HOST || 'smtp.gmail.com').trim();
  const port = parseInt(process.env.SMTP_PORT || '587', 10);
  const secure =
    String(process.env.SMTP_SECURE || '').trim().toLowerCase() === 'true' || port === 465;
  const user = (process.env.SMTP_USER || '').trim();
  // Google App Password thường hiển thị dạng 4 cụm 4 ký tự cách nhau bởi dấu cách -> tự loại bỏ khoảng trắng
  const pass = (process.env.SMTP_PASS || '').replace(/\s+/g, '');

  const rawFrom = (process.env.MAIL_FROM || '').trim();
  const from =
    rawFrom && !rawFrom.includes('no-reply@sportlink.vn') && !rawFrom.includes('your_gmail@gmail.com')
      ? rawFrom
      : user
        ? `"SportLink" <${user}>`
        : '"SportLink" <no-reply@sportlink.vn>';

  return { mode, host, port, secure, user, pass, from };
}

function getSmtpTransporter(cfg) {
  const key = `${cfg.host}:${cfg.port}:${cfg.secure}:${cfg.user}:${cfg.pass}`;
  if (!cachedTransporter || cachedConfigKey !== key) {
    const createTransport = nodemailer.createTransport || nodemailer.default?.createTransport;
    cachedTransporter = createTransport({
      host: cfg.host,
      port: cfg.port,
      secure: cfg.secure,
      auth: {
        user: cfg.user,
        pass: cfg.pass,
      },
    });
    cachedConfigKey = key;
  }
  return cachedTransporter;
}

function buildOtpHtmlLayout({ badgeText, heading, fullName, introHtml, otp, expiresMinutes, footerNote }) {
  const safeName = escapeHtml(fullName || 'bạn');
  const safeOtp = escapeHtml(otp);

  return `
  <div style="margin:0;padding:24px 12px;background-color:#f1f5f9;font-family:'Segoe UI',Roboto,Arial,sans-serif;color:#0f172a;">
    <div style="max-width:540px;margin:0 auto;background:#ffffff;border-radius:20px;overflow:hidden;border:1px solid #e2e8f0;box-shadow:0 12px 32px rgba(15,23,42,0.08);">
      <div style="background:linear-gradient(135deg,#031533 0%,#0c2f68 60%,#0284c7 100%);padding:26px 32px;text-align:center;">
        <div style="font-size:26px;font-weight:900;letter-spacing:-0.5px;color:#ffffff;">
          Sport<span style="color:#38bdf8;">Link</span>
        </div>
        <div style="display:inline-block;margin-top:8px;padding:4px 12px;border-radius:999px;background:rgba(56,189,248,0.18);border:1px solid rgba(56,189,248,0.4);color:#e0f2fe;font-size:12px;font-weight:700;">
          ${escapeHtml(badgeText)}
        </div>
      </div>

      <div style="padding:28px 32px;">
        <h2 style="margin:0 0 12px;font-size:20px;font-weight:800;color:#0f172a;">${escapeHtml(heading)}</h2>
        <p style="margin:0 0 12px;font-size:14px;line-height:1.6;color:#334155;">
          Xin chào <strong>${safeName}</strong>,
        </p>
        <p style="margin:0 0 20px;font-size:14px;line-height:1.6;color:#475569;">
          ${introHtml}
        </p>

        <div style="margin:22px 0;padding:20px;border-radius:16px;background:#f8fafc;border:2px dashed #3b82f6;text-align:center;">
          <div style="font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:1px;color:#64748b;margin-bottom:8px;">
            Mã xác thực OTP của bạn
          </div>
          <div style="font-family:'Courier New',Consolas,monospace;font-size:34px;font-weight:900;letter-spacing:10px;color:#0c2f68;padding-left:10px;">
            ${safeOtp}
          </div>
          <div style="margin-top:10px;font-size:12px;color:#dc2626;font-weight:600;">
            Mã có hiệu lực trong vòng ${Number(expiresMinutes)} phút
          </div>
        </div>

        <div style="padding:12px 16px;border-radius:12px;background:#fffbeb;border:1px solid #fde68a;font-size:12.5px;line-height:1.55;color:#92400e;">
          <strong>Lưu ý bảo mật:</strong> Tuyệt đối không chia sẻ mã OTP này cho bất kỳ ai, kể cả nhân viên SportLink. ${escapeHtml(footerNote)}
        </div>
      </div>

      <div style="padding:16px 32px;background:#f8fafc;border-top:1px solid #e2e8f0;text-align:center;font-size:12px;color:#94a3b8;">
        © ${new Date().getFullYear()} SportLink — Hệ thống Quản lý &amp; Đặt sân Thể thao Trực tuyến
      </div>
    </div>
  </div>`;
}

async function dispatchEmail({ to, subject, text, html, meta = {} }) {
  const cfg = resolveMailConfig();

  if (cfg.mode === 'log') {
    const entry = {
      to,
      subject,
      text,
      meta,
      sentAt: new Date().toISOString(),
    };
    capturedMailLog.push(entry);
    if (capturedMailLog.length > 50) {
      capturedMailLog.shift();
    }
    console.log(
      `\n📧 [MAIL_MODE=log] To: ${to} | Subject: ${subject}${meta.otp ? ` | OTP: ${meta.otp}` : ''}\n`
    );
    return { delivered: true, mode: 'log' };
  }

  if (!cfg.user || !cfg.pass) {
    throw new AppError(
      'Hệ thống chưa cấu hình tài khoản Gmail SMTP (thiếu SMTP_USER hoặc SMTP_PASS trong file backend/.env). Vui lòng điền Gmail và Mật khẩu ứng dụng 16 ký tự (Google App Password).',
      503
    );
  }

  try {
    const transporter = getSmtpTransporter(cfg);
    await transporter.sendMail({
      from: cfg.from,
      to,
      subject,
      text,
      html,
    });
    return { delivered: true, mode: 'smtp' };
  } catch (err) {
    console.error('[MAIL SERVICE ERROR]', err);
    if (err && (err.code === 'EAUTH' || err.responseCode === 535)) {
      throw new AppError(
        'Xác thực Gmail SMTP thất bại. Vui lòng kiểm tra lại địa chỉ SMTP_USER và Mật khẩu ứng dụng 16 ký tự (Google App Password) trong cấu hình server.',
        502
      );
    }
    throw new AppError(
      'Không thể gửi email xác thực vào lúc này. Vui lòng kiểm tra lại địa chỉ email hoặc thử lại sau ít phút.',
      502
    );
  }
}

/**
 * Gửi email chứa mã OTP 6 chữ số khi đăng ký tài khoản mới.
 */
export async function sendRegistrationOtpEmail({ to, fullName, otp, expiresMinutes = 5 }) {
  const subject = `[SportLink] Mã OTP ${otp} xác thực đăng ký tài khoản`;
  const text = `Xin chào ${fullName || 'bạn'}, mã OTP xác thực đăng ký tài khoản SportLink của bạn là: ${otp} (hiệu lực trong ${expiresMinutes} phút). Tuyệt đối không chia sẻ mã này cho bất kỳ ai.`;
  const html = buildOtpHtmlLayout({
    badgeText: 'Xác thực Đăng ký Tài khoản',
    heading: 'Xác minh địa chỉ Email của bạn',
    fullName,
    introHtml:
      'Cảm ơn bạn đã đăng ký tài khoản Người chơi trên <strong>SportLink</strong>. Vui lòng nhập mã OTP gồm 6 chữ số bên dưới để kích hoạt tài khoản:',
    otp,
    expiresMinutes,
    footerNote: 'Nếu bạn không thực hiện đăng ký này, vui lòng bỏ qua email.',
  });

  return dispatchEmail({
    to,
    subject,
    text,
    html,
    meta: { purpose: 'REGISTER', otp },
  });
}

/**
 * Gửi email chứa mã OTP 6 chữ số khi người dùng yêu cầu Quên mật khẩu.
 */
export async function sendForgotPasswordOtpEmail({ to, fullName, otp, expiresMinutes = 5 }) {
  const subject = `[SportLink] Mã OTP ${otp} khôi phục mật khẩu tài khoản`;
  const text = `Xin chào ${fullName || 'bạn'}, mã OTP khôi phục mật khẩu SportLink của bạn là: ${otp} (hiệu lực trong ${expiresMinutes} phút). Nếu bạn không yêu cầu đặt lại mật khẩu, hãy bỏ qua email này.`;
  const html = buildOtpHtmlLayout({
    badgeText: 'Khôi phục Mật khẩu',
    heading: 'Yêu cầu đặt lại mật khẩu tài khoản',
    fullName,
    introHtml:
      'Hệ thống vừa nhận được yêu cầu khôi phục mật khẩu cho tài khoản <strong>SportLink</strong> liên kết với địa chỉ email này. Nhập mã OTP bên dưới để tiếp tục đặt mật khẩu mới:',
    otp,
    expiresMinutes,
    footerNote: 'Nếu không phải bạn yêu cầu, tài khoản của bạn vẫn an toàn — vui lòng bỏ qua email này.',
  });

  return dispatchEmail({
    to,
    subject,
    text,
    html,
    meta: { purpose: 'FORGOT_PASSWORD', otp },
  });
}

/**
 * Gửi email chứa mã OTP 6 chữ số khi người dùng đổi/đặt lại mật khẩu trong trang Hồ sơ cá nhân.
 */
export async function sendChangePasswordOtpEmail({ to, fullName, otp, expiresMinutes = 5 }) {
  const subject = `[SportLink] Mã OTP ${otp} xác nhận đặt lại mật khẩu`;
  const text = `Xin chào ${fullName || 'bạn'}, mã OTP xác nhận đổi mật khẩu tài khoản SportLink của bạn là: ${otp} (hiệu lực trong ${expiresMinutes} phút).`;
  const html = buildOtpHtmlLayout({
    badgeText: 'Bảo mật Hồ sơ Cá nhân',
    heading: 'Xác nhận thay đổi mật khẩu đăng nhập',
    fullName,
    introHtml:
      'Bạn đang thực hiện thao tác đặt lại mật khẩu trong trang Hồ sơ cá nhân <strong>SportLink</strong>. Vui lòng nhập mã xác thực OTP 6 chữ số dưới đây để hoàn tất:',
    otp,
    expiresMinutes,
    footerNote: 'Nếu bạn không thực hiện thao tác này, hãy đổi mật khẩu ngay để bảo vệ tài khoản.',
  });

  return dispatchEmail({
    to,
    subject,
    text,
    html,
    meta: { purpose: 'CHANGE_PASSWORD', otp },
  });
}

/**
 * Gửi email cảnh báo / xác nhận bảo mật sau khi mật khẩu đã được đặt lại hoặc thay đổi thành công.
 * Không ném lỗi làm gián đoạn luồng chính nếu mật khẩu trong DB đã được cập nhật xong.
 */
export async function sendPasswordChangedNoticeEmailSafe({ to, fullName, actionLabel = 'Đặt lại mật khẩu' }) {
  if (!to) return;
  try {
    const timeStr = new Date().toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' });
    const subject = '[SportLink] Thông báo bảo mật: Mật khẩu của bạn vừa được cập nhật';
    const text = `Xin chào ${fullName || 'bạn'}, mật khẩu tài khoản SportLink của bạn vừa được cập nhật thành công vào lúc ${timeStr} (${actionLabel}).`;
    const html = `
    <div style="margin:0;padding:24px 12px;background-color:#f1f5f9;font-family:'Segoe UI',Roboto,Arial,sans-serif;color:#0f172a;">
      <div style="max-width:540px;margin:0 auto;background:#ffffff;border-radius:20px;overflow:hidden;border:1px solid #e2e8f0;">
        <div style="background:linear-gradient(135deg,#031533 0%,#0c2f68 60%,#059669 100%);padding:24px 32px;text-align:center;color:#ffffff;">
          <div style="font-size:24px;font-weight:900;">Sport<span style="color:#38bdf8;">Link</span></div>
          <div style="margin-top:6px;font-size:12px;color:#d1fae5;font-weight:700;">Xác nhận Bảo mật Tài khoản</div>
        </div>
        <div style="padding:26px 32px;font-size:14px;line-height:1.6;color:#334155;">
          <h3 style="margin:0 0 12px;font-size:18px;color:#0f172a;">Mật khẩu đã được thay đổi thành công</h3>
          <p>Xin chào <strong>${escapeHtml(fullName || 'bạn')}</strong>,</p>
          <p>Mật khẩu đăng nhập tài khoản <strong>SportLink</strong> của bạn vừa được cập nhật thành công.</p>
          <ul style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:12px;padding:14px 18px 14px 34px;margin:16px 0;color:#475569;font-size:13px;">
            <li><strong>Hình thức:</strong> ${escapeHtml(actionLabel)}</li>
            <li><strong>Thời điểm:</strong> ${escapeHtml(timeStr)}</li>
            <li><strong>Tài khoản:</strong> ${escapeHtml(to)}</li>
          </ul>
          <p style="font-size:12.5px;color:#b91c1c;background:#fef2f2;border:1px solid #fecaca;padding:12px 14px;border-radius:12px;">
            Nếu bạn không thực hiện thay đổi này, vui lòng sử dụng ngay chức năng <strong>Quên mật khẩu</strong> trên SportLink để khôi phục quyền kiểm soát tài khoản.
          </p>
        </div>
      </div>
    </div>`;

    await dispatchEmail({
      to,
      subject,
      text,
      html,
      meta: { purpose: 'PASSWORD_CHANGED_NOTICE' },
    });
  } catch (err) {
    console.warn('[MAIL NOTICE WARNING] Không gửi được email thông báo sau đổi mật khẩu:', err.message);
  }
}
