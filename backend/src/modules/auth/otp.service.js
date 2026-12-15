import crypto from 'crypto';
import { getPool } from '../../core/config/db.js';
import { getJwtSecret } from '../../core/utils/crypto.js';
import { AppError } from '../../core/errors/AppError.js';
import { runAuthOtpMigration } from '../../scripts/migrate_auth_otp.js';

export const OTP_PURPOSES = Object.freeze({
  REGISTER: 'REGISTER',
  FORGOT_PASSWORD: 'FORGOT_PASSWORD',
  CHANGE_PASSWORD: 'CHANGE_PASSWORD',
});

let otpSchemaEnsured = false;

export async function ensureAuthOtpSchema(poolOrNull = null) {
  if (otpSchemaEnsured) return;
  const pool = poolOrNull || (await getPool());
  await runAuthOtpMigration(pool);
  otpSchemaEnsured = true;
}

function getOtpSettings() {
  const expiresMinutes = Math.max(1, parseInt(process.env.OTP_EXPIRES_MINUTES || '5', 10) || 5);
  const cooldownSeconds = Math.max(
    0,
    parseInt(process.env.OTP_RESEND_COOLDOWN_SECONDS ?? '60', 10)
  );
  const maxAttempts = Math.max(3, parseInt(process.env.OTP_MAX_ATTEMPTS || '5', 10) || 5);
  const windowMaxPerEmail = Math.max(
    3,
    parseInt(process.env.OTP_WINDOW_MAX_REQUESTS || '5', 10) || 5
  );
  const windowMaxPerIp = Math.max(10, windowMaxPerEmail * 3);

  return {
    expiresMinutes,
    cooldownSeconds: Number.isNaN(cooldownSeconds) ? 60 : cooldownSeconds,
    maxAttempts,
    windowMaxPerEmail,
    windowMaxPerIp,
  };
}

export function maskEmail(email) {
  const clean = String(email || '').trim();
  const atIdx = clean.indexOf('@');
  if (atIdx <= 0) return clean;
  const local = clean.slice(0, atIdx);
  const domain = clean.slice(atIdx);
  if (local.length <= 2) {
    return `${local[0] || '*'}***${domain}`;
  }
  return `${local.slice(0, 2)}***${local.slice(-1)}${domain}`;
}

function computeOtpHash(purpose, cleanEmail, otp) {
  return crypto
    .createHmac('sha256', getJwtSecret())
    .update(`OTP:${purpose}:${cleanEmail}:${otp}`)
    .digest('hex');
}

function computeVerifyTokenHash(purpose, cleanEmail, token) {
  return crypto
    .createHmac('sha256', getJwtSecret())
    .update(`VERIFY_TOKEN:${purpose}:${cleanEmail}:${token}`)
    .digest('hex');
}

function timingSafeHexEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) {
    return false;
  }
  try {
    return crypto.timingSafeEqual(Buffer.from(a, 'hex'), Buffer.from(b, 'hex'));
  } catch {
    return false;
  }
}

/**
 * Phát hành mã OTP 6 chữ số mới, kiểm tra cooldown & rate limit, vô hiệu hóa mã cũ cùng mục đích.
 * @param {{
 *   email: string,
 *   userId?: number | null,
 *   purpose: 'REGISTER' | 'FORGOT_PASSWORD' | 'CHANGE_PASSWORD',
 *   payload?: object | null,
 *   ipAddress?: string | null,
 * }} params
 */
export async function issueEmailOtp({
  email,
  userId = null,
  purpose,
  payload = null,
  ipAddress = null,
}) {
  const cleanEmail = String(email || '').trim().toLowerCase();
  if (!cleanEmail) {
    throw new AppError('Địa chỉ email nhận OTP không hợp lệ.', 400);
  }

  const settings = getOtpSettings();
  const pool = await getPool();
  await ensureAuthOtpSchema(pool);

  // Dọn nhẹ các bản ghi OTP quá 24 giờ
  await pool.request().query(`
    DELETE FROM [dbo].[email_otps]
    WHERE [created_at] < DATEADD(HOUR, -24, GETDATE())
  `);

  // 1. Kiểm tra thời gian chờ gửi lại (Cooldown) giữa 2 lần yêu cầu liên tiếp
  if (settings.cooldownSeconds > 0) {
    const latestRes = await pool
      .request()
      .input('email', cleanEmail)
      .input('purpose', purpose)
      .query(`
        SELECT TOP 1 [otp_id], DATEDIFF(SECOND, [created_at], GETDATE()) AS elapsed_sec
        FROM [dbo].[email_otps]
        WHERE [email] = @email AND [purpose] = @purpose
        ORDER BY [created_at] DESC, [otp_id] DESC
      `);

    const latest = latestRes.recordset[0];
    if (latest && latest.elapsed_sec >= 0 && latest.elapsed_sec < settings.cooldownSeconds) {
      const retryAfter = settings.cooldownSeconds - Number(latest.elapsed_sec);
      const err = new AppError(
        `Vui lòng đợi ${retryAfter} giây trước khi yêu cầu gửi lại mã OTP.`,
        429
      );
      err.retryAfterSeconds = retryAfter;
      throw err;
    }
  }

  // 2. Kiểm tra giới hạn chống spam theo email trong cửa sổ 15 phút
  const emailWindowRes = await pool
    .request()
    .input('email', cleanEmail)
    .input('purpose', purpose)
    .query(`
      SELECT COUNT(1) AS cnt
      FROM [dbo].[email_otps]
      WHERE [email] = @email
        AND [purpose] = @purpose
        AND [created_at] >= DATEADD(MINUTE, -15, GETDATE())
    `);

  if (Number(emailWindowRes.recordset[0]?.cnt || 0) >= settings.windowMaxPerEmail) {
    throw new AppError(
      'Bạn đã yêu cầu gửi mã OTP quá nhiều lần liên tiếp. Vui lòng thử lại sau 15 phút.',
      429
    );
  }

  // 3. Kiểm tra giới hạn chống spam theo IP trong cửa sổ 15 phút (nếu có IP)
  const cleanIp = ipAddress ? String(ipAddress).trim().slice(0, 45) : null;
  if (cleanIp) {
    const ipWindowRes = await pool
      .request()
      .input('ip', cleanIp)
      .query(`
        SELECT COUNT(1) AS cnt
        FROM [dbo].[email_otps]
        WHERE [ip_address] = @ip
          AND [created_at] >= DATEADD(MINUTE, -15, GETDATE())
      `);
    if (Number(ipWindowRes.recordset[0]?.cnt || 0) >= settings.windowMaxPerIp) {
      throw new AppError(
        'Phát hiện quá nhiều yêu cầu gửi OTP từ kết nối của bạn. Vui lòng thử lại sau 15 phút.',
        429
      );
    }
  }

  // 4. Vô hiệu hóa các mã OTP cũ chưa sử dụng của cùng (email, purpose)
  await pool
    .request()
    .input('email', cleanEmail)
    .input('purpose', purpose)
    .query(`
      UPDATE [dbo].[email_otps]
      SET [used_at] = GETDATE()
      WHERE [email] = @email AND [purpose] = @purpose AND [used_at] IS NULL
    `);

  // 5. Sinh OTP 6 chữ số bằng CSPRNG & lưu bản băm HMAC-SHA256
  const otp = String(crypto.randomInt(100000, 1000000));
  const otpHash = computeOtpHash(purpose, cleanEmail, otp);
  const payloadJson = payload ? JSON.stringify(payload) : null;

  const insertRes = await pool
    .request()
    .input('email', cleanEmail)
    .input('userId', userId)
    .input('purpose', purpose)
    .input('otpHash', otpHash)
    .input('payloadJson', payloadJson)
    .input('maxAttempts', settings.maxAttempts)
    .input('expiresMinutes', settings.expiresMinutes)
    .input('ipAddress', cleanIp)
    .query(`
      INSERT INTO [dbo].[email_otps] (
        [email], [user_id], [purpose], [otp_hash], [payload_json],
        [attempts], [max_attempts], [expires_at], [ip_address], [created_at]
      )
      OUTPUT INSERTED.[otp_id]
      VALUES (
        @email, @userId, @purpose, @otpHash, @payloadJson,
        0, @maxAttempts, DATEADD(MINUTE, @expiresMinutes, GETDATE()), @ipAddress, GETDATE()
      )
    `);

  const otpId = insertRes.recordset[0]?.otp_id;

  return {
    otpId,
    otp,
    email: cleanEmail,
    maskedEmail: maskEmail(cleanEmail),
    expiresInMinutes: settings.expiresMinutes,
    resendAfterSeconds: settings.cooldownSeconds,
  };
}

/**
 * Thu hồi bản ghi OTP vừa tạo nếu bước gửi email SMTP gặp sự cố để người dùng không bị kẹt cooldown.
 */
export async function rollbackIssuedOtp(otpId) {
  if (!otpId) return;
  try {
    const pool = await getPool();
    await pool
      .request()
      .input('otpId', otpId)
      .query('DELETE FROM [dbo].[email_otps] WHERE [otp_id] = @otpId');
  } catch {
    // ignore cleanup failure
  }
}

/**
 * Xác thực mã OTP 6 chữ số với cơ chế đếm số lần sai chống dò mã (Brute-Force Protection).
 * - Khi `consume = true`: đánh dấu đã dùng ngay lập tức (dùng cho Đăng ký & Đổi mật khẩu).
 * - Khi `issueVerifyToken = true`: cấp `resetToken` một lần hiệu lực 10 phút (dùng cho bước 2 Quên mật khẩu).
 */
export async function verifyEmailOtp({
  email,
  purpose,
  otp,
  consume = true,
  issueVerifyToken = false,
}) {
  const cleanEmail = String(email || '').trim().toLowerCase();
  const cleanOtp = String(otp || '').trim();

  if (!cleanEmail || !/^\d{6}$/.test(cleanOtp)) {
    throw new AppError('Vui lòng nhập mã xác thực OTP gồm đúng 6 chữ số.', 400);
  }

  const pool = await getPool();
  await ensureAuthOtpSchema(pool);

  const res = await pool
    .request()
    .input('email', cleanEmail)
    .input('purpose', purpose)
    .query(`
      SELECT TOP 1
        [otp_id], [email], [user_id], [purpose], [otp_hash], [payload_json],
        [attempts], [max_attempts], [verified_at], [used_at],
        CASE WHEN [expires_at] >= GETDATE() THEN 1 ELSE 0 END AS is_unexpired
      FROM [dbo].[email_otps]
      WHERE [email] = @email AND [purpose] = @purpose AND [used_at] IS NULL
      ORDER BY [created_at] DESC, [otp_id] DESC
    `);

  const record = res.recordset[0];
  if (!record) {
    throw new AppError(
      'Không tìm thấy yêu cầu mã OTP đang hoạt động hoặc mã đã được sử dụng. Vui lòng yêu cầu gửi mã mới.',
      400
    );
  }

  if (!record.is_unexpired) {
    await pool
      .request()
      .input('otpId', record.otp_id)
      .query('UPDATE [dbo].[email_otps] SET [used_at] = GETDATE() WHERE [otp_id] = @otpId');
    throw new AppError(
      'Mã xác thực OTP đã hết hạn hiệu lực. Vui lòng bấm "Gửi lại mã" để nhận mã mới.',
      400
    );
  }

  if (record.attempts >= record.max_attempts) {
    await pool
      .request()
      .input('otpId', record.otp_id)
      .query('UPDATE [dbo].[email_otps] SET [used_at] = GETDATE() WHERE [otp_id] = @otpId');
    throw new AppError(
      'Mã OTP đã bị hủy do nhập sai quá số lần quy định. Vui lòng yêu cầu gửi mã mới.',
      429
    );
  }

  const expectedHash = computeOtpHash(purpose, cleanEmail, cleanOtp);
  const matched = timingSafeHexEqual(expectedHash, record.otp_hash);

  if (!matched) {
    const nextAttempts = Number(record.attempts || 0) + 1;
    const exhausted = nextAttempts >= Number(record.max_attempts || 5);

    await pool
      .request()
      .input('otpId', record.otp_id)
      .input('attempts', nextAttempts)
      .input('exhausted', exhausted ? 1 : 0)
      .query(`
        UPDATE [dbo].[email_otps]
        SET [attempts] = @attempts,
            [used_at] = CASE WHEN @exhausted = 1 THEN GETDATE() ELSE [used_at] END
        WHERE [otp_id] = @otpId
      `);

    if (exhausted) {
      throw new AppError(
        `Bạn đã nhập sai mã OTP ${nextAttempts} lần liên tiếp. Mã này đã bị hủy để bảo mật, vui lòng yêu cầu gửi mã mới.`,
        429
      );
    }

    const remaining = Number(record.max_attempts || 5) - nextAttempts;
    throw new AppError(
      `Mã xác thực OTP không chính xác (còn ${remaining} lần thử). Vui lòng kiểm tra lại hộp thư.`,
      400
    );
  }

  let parsedPayload = null;
  if (record.payload_json) {
    try {
      parsedPayload = JSON.parse(record.payload_json);
    } catch {
      parsedPayload = null;
    }
  }

  if (issueVerifyToken) {
    const verifyToken = crypto.randomBytes(32).toString('hex');
    const verifyTokenHash = computeVerifyTokenHash(purpose, cleanEmail, verifyToken);

    await pool
      .request()
      .input('otpId', record.otp_id)
      .input('verifyTokenHash', verifyTokenHash)
      .query(`
        UPDATE [dbo].[email_otps]
        SET [verified_at] = GETDATE(),
            [verify_token_hash] = @verifyTokenHash,
            [expires_at] = DATEADD(MINUTE, 10, GETDATE())
        WHERE [otp_id] = @otpId AND [used_at] IS NULL
      `);

    return {
      otpId: record.otp_id,
      userId: record.user_id,
      email: cleanEmail,
      payload: parsedPayload,
      verifyToken,
    };
  }

  if (consume) {
    const consumeRes = await pool
      .request()
      .input('otpId', record.otp_id)
      .query(`
        UPDATE [dbo].[email_otps]
        SET [verified_at] = GETDATE(),
            [used_at] = GETDATE()
        WHERE [otp_id] = @otpId AND [used_at] IS NULL
      `);

    if (!consumeRes.rowsAffected || consumeRes.rowsAffected[0] !== 1) {
      throw new AppError('Mã xác thực OTP này đã được sử dụng. Vui lòng không gửi lại yêu cầu.', 400);
    }
  }

  return {
    otpId: record.otp_id,
    userId: record.user_id,
    email: cleanEmail,
    payload: parsedPayload,
  };
}

/**
 * Đánh dấu đã sử dụng bản ghi OTP theo otpId (dùng sau khi transaction đăng ký hoàn tất khi verify với consume=false).
 */
export async function markOtpConsumed(otpId) {
  if (!otpId) return false;
  const pool = await getPool();
  const res = await pool
    .request()
    .input('otpId', otpId)
    .query(`
      UPDATE [dbo].[email_otps]
      SET [verified_at] = COALESCE([verified_at], GETDATE()),
          [used_at] = GETDATE()
      WHERE [otp_id] = @otpId AND [used_at] IS NULL
    `);
  return Boolean(res.rowsAffected && res.rowsAffected[0] === 1);
}

/**
 * Tiêu thụ `resetToken` ở Bước 3 Đặt lại mật khẩu (chỉ dùng được duy nhất 1 lần trong 10 phút).
 */
export async function consumeOtpVerifyToken({ email, purpose, verifyToken }) {
  const cleanEmail = String(email || '').trim().toLowerCase();
  const cleanToken = String(verifyToken || '').trim();

  if (!cleanEmail || !cleanToken) {
    throw new AppError('Phiên xác thực đặt lại mật khẩu không hợp lệ. Vui lòng thực hiện lại.', 400);
  }

  const pool = await getPool();
  await ensureAuthOtpSchema(pool);

  const res = await pool
    .request()
    .input('email', cleanEmail)
    .input('purpose', purpose)
    .query(`
      SELECT TOP 1
        [otp_id], [user_id], [verify_token_hash],
        CASE WHEN [expires_at] >= GETDATE() THEN 1 ELSE 0 END AS is_unexpired
      FROM [dbo].[email_otps]
      WHERE [email] = @email
        AND [purpose] = @purpose
        AND [used_at] IS NULL
        AND [verified_at] IS NOT NULL
        AND [verify_token_hash] IS NOT NULL
      ORDER BY [verified_at] DESC, [otp_id] DESC
    `);

  const record = res.recordset[0];
  if (!record) {
    throw new AppError(
      'Phiên xác thực OTP không tồn tại hoặc đã được sử dụng. Vui lòng yêu cầu mã OTP mới.',
      400
    );
  }

  if (!record.is_unexpired) {
    await pool
      .request()
      .input('otpId', record.otp_id)
      .query('UPDATE [dbo].[email_otps] SET [used_at] = GETDATE() WHERE [otp_id] = @otpId');
    throw new AppError(
      'Phiên đặt lại mật khẩu đã hết hạn (quá 10 phút). Vui lòng yêu cầu mã OTP mới.',
      400
    );
  }

  const expectedHash = computeVerifyTokenHash(purpose, cleanEmail, cleanToken);
  if (!timingSafeHexEqual(expectedHash, record.verify_token_hash)) {
    throw new AppError('Mã phiên đặt lại mật khẩu không hợp lệ.', 400);
  }

  const consumeRes = await pool
    .request()
    .input('otpId', record.otp_id)
    .query(`
      UPDATE [dbo].[email_otps]
      SET [used_at] = GETDATE()
      WHERE [otp_id] = @otpId AND [used_at] IS NULL
    `);

  if (!consumeRes.rowsAffected || consumeRes.rowsAffected[0] !== 1) {
    throw new AppError('Phiên đặt lại mật khẩu này đã được sử dụng.', 400);
  }

  return {
    otpId: record.otp_id,
    userId: record.user_id,
    email: cleanEmail,
  };
}
