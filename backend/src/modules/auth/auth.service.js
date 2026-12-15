const bcrypt = (await import('bcrypt').catch(() => import('bcryptjs'))).default;
import jwt from 'jsonwebtoken';
import { getPool } from '../../core/config/db.js';
import { getJwtSecret } from '../../core/utils/crypto.js';
import { AppError } from '../../core/errors/AppError.js';
import {
  assertRealVietnamPhone,
  normalizeVietnamPhone,
} from '../../core/utils/phoneValidator.js';
import {
  sendRegistrationOtpEmail,
  sendForgotPasswordOtpEmail,
  sendChangePasswordOtpEmail,
  sendPasswordChangedNoticeEmailSafe,
} from '../../core/services/mail.service.js';
import {
  OTP_PURPOSES,
  ensureAuthOtpSchema,
  issueEmailOtp,
  rollbackIssuedOtp,
  verifyEmailOtp,
  markOtpConsumed,
  consumeOtpVerifyToken,
} from './otp.service.js';

const SALT_ROUNDS = 12;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

let profileColumnsEnsured = false;

/**
 * Tự động đảm bảo các cột mở rộng Sprint 3 & bảng OTP cho bảng users
 */
async function ensureUserProfileColumns(pool) {
  if (!profileColumnsEnsured) {
    try {
      await pool.request().query(`
        IF COL_LENGTH('dbo.users', 'gender') IS NULL
          ALTER TABLE [dbo].[users] ADD [gender] NVARCHAR(20) NULL;
        IF COL_LENGTH('dbo.users', 'dob') IS NULL
          ALTER TABLE [dbo].[users] ADD [dob] DATE NULL;
        IF COL_LENGTH('dbo.users', 'date_of_birth') IS NULL
          ALTER TABLE [dbo].[users] ADD [date_of_birth] DATE NULL;
        IF COL_LENGTH('dbo.users', 'address') IS NULL
          ALTER TABLE [dbo].[users] ADD [address] NVARCHAR(255) NULL;
        IF COL_LENGTH('dbo.users', 'bio') IS NULL
          ALTER TABLE [dbo].[users] ADD [bio] NVARCHAR(500) NULL;
        IF COL_LENGTH('dbo.users', 'favorite_sports') IS NULL
          ALTER TABLE [dbo].[users] ADD [favorite_sports] NVARCHAR(255) NULL;
        IF COL_LENGTH('dbo.users', 'reset_otp') IS NULL
          ALTER TABLE [dbo].[users] ADD [reset_otp] VARCHAR(10) NULL;
        IF COL_LENGTH('dbo.users', 'reset_otp_expires') IS NULL
          ALTER TABLE [dbo].[users] ADD [reset_otp_expires] DATETIME NULL;
      `);
      profileColumnsEnsured = true;
    } catch {
      // ignore if concurrent DDL
    }
  }
  await ensureAuthOtpSchema(pool);
}

/**
 * Ghi thông báo in-app an toàn cho người dùng (không dùng để gửi OTP nhạy cảm).
 */
async function createAuthNotificationSafe(pool, userId, title, content) {
  if (!userId) return;
  try {
    await pool
      .request()
      .input('userId', userId)
      .input('title', title)
      .input('content', content)
      .query(`
        IF EXISTS (SELECT * FROM sys.tables WHERE name = 'notifications')
        BEGIN
          INSERT INTO notifications (user_id, title, content, is_read, created_at)
          VALUES (@userId, @title, @content, 0, GETDATE())
        END
      `);
  } catch {
    // ignore notification error
  }
}

/**
 * Kiểm tra xem Email hoặc Số điện thoại đã chuẩn hóa có đang thuộc về user nào trong hệ thống không.
 */
async function assertUniqueEmailAndPhone(pool, cleanEmail, normalizedPhone) {
  const existingUser = await pool
    .request()
    .input('email', cleanEmail)
    .input('phone', normalizedPhone)
    .query(`
      SELECT user_id, email, phone
      FROM users
      WHERE LOWER(email) = @email OR (phone IS NOT NULL AND phone = @phone)
    `);

  if (existingUser.recordset.length > 0) {
    const conflict = existingUser.recordset[0];
    if ((conflict.email || '').toLowerCase() === cleanEmail) {
      throw new AppError('Địa chỉ email này đã được đăng ký tài khoản.', 409);
    }
    throw new AppError('Số điện thoại này đã được đăng ký tài khoản.', 409);
  }
}

/**
 * Bước 1 Đăng ký: Kiểm tra thông tin & ràng buộc SĐT di động Việt Nam thật, sau đó gửi mã OTP 6 chữ số về Email.
 * @param {{ fullName: string, email: string, password: string, phone: string }} data
 * @param {{ ipAddress?: string | null }} context
 */
export async function requestRegisterOtp(data = {}, context = {}) {
  const { fullName, email, password, phone } = data;

  if (!fullName || !String(fullName).trim()) {
    throw new AppError('Họ và tên không được để trống.', 400);
  }
  if (!email || !String(email).trim()) {
    throw new AppError('Địa chỉ email không được để trống.', 400);
  }

  const cleanEmail = String(email).trim().toLowerCase();
  if (!EMAIL_REGEX.test(cleanEmail)) {
    throw new AppError('Định dạng địa chỉ email không hợp lệ.', 400);
  }

  // Ràng buộc bắt buộc số điện thoại di động Việt Nam thật (Phương án A)
  const { phone: normalizedPhone, carrier } = assertRealVietnamPhone(phone, { required: true });

  if (!password || String(password).length < 6) {
    throw new AppError('Mật khẩu phải có tối thiểu 6 ký tự.', 400);
  }

  const pool = await getPool();
  await ensureUserProfileColumns(pool);
  await assertUniqueEmailAndPhone(pool, cleanEmail, normalizedPhone);

  const cleanFullName = String(fullName).trim();
  const passwordHash = await bcrypt.hash(String(password), SALT_ROUNDS);

  const issued = await issueEmailOtp({
    email: cleanEmail,
    purpose: OTP_PURPOSES.REGISTER,
    payload: {
      fullName: cleanFullName,
      phone: normalizedPhone,
      passwordHash,
    },
    ipAddress: context.ipAddress || null,
  });

  try {
    await sendRegistrationOtpEmail({
      to: cleanEmail,
      fullName: cleanFullName,
      otp: issued.otp,
      expiresMinutes: issued.expiresInMinutes,
    });
  } catch (mailErr) {
    await rollbackIssuedOtp(issued.otpId);
    throw mailErr;
  }

  return {
    email: cleanEmail,
    maskedEmail: issued.maskedEmail,
    phone: normalizedPhone,
    carrier,
    expiresInMinutes: issued.expiresInMinutes,
    resendAfterSeconds: issued.resendAfterSeconds,
    message: `Đã gửi mã xác thực OTP 6 chữ số tới email ${issued.maskedEmail}. Vui lòng kiểm tra hộp thư đến (hoặc mục Spam).`,
  };
}

/**
 * Bước 2 Đăng ký: Xác thực mã OTP từ Email, khởi tạo tài khoản PLAYER (email_verified = 1) và đồng bộ CRM.
 * @param {{ email: string, otp: string }} data
 */
export async function verifyRegisterOtp(data = {}) {
  const cleanEmail = String(data.email || '').trim().toLowerCase();
  const cleanOtp = String(data.otp || '').trim();

  if (!cleanEmail || !EMAIL_REGEX.test(cleanEmail)) {
    throw new AppError('Địa chỉ email xác thực không hợp lệ.', 400);
  }
  if (!cleanOtp) {
    throw new AppError('Vui lòng nhập mã xác thực OTP gồm 6 chữ số.', 400);
  }

  const pool = await getPool();
  await ensureUserProfileColumns(pool);

  const verified = await verifyEmailOtp({
    email: cleanEmail,
    purpose: OTP_PURPOSES.REGISTER,
    otp: cleanOtp,
    consume: false,
  });

  const payload = verified.payload;
  if (!payload || !payload.fullName || !payload.phone || !payload.passwordHash) {
    throw new AppError(
      'Dữ liệu phiên đăng ký không hợp lệ hoặc đã hết hạn. Vui lòng thực hiện đăng ký lại.',
      400
    );
  }

  // Kiểm tra lại ràng buộc SĐT thật và chống trùng lặp ngay trước khi INSERT
  const { phone: normalizedPhone } = assertRealVietnamPhone(payload.phone, { required: true });
  await assertUniqueEmailAndPhone(pool, cleanEmail, normalizedPhone);

  const consumed = await markOtpConsumed(verified.otpId);
  if (!consumed) {
    throw new AppError('Mã xác thực OTP này đã được sử dụng.', 400);
  }

  // Mọi yêu cầu đăng ký công khai luôn ép cứng role = 'PLAYER' (bỏ qua mọi trường role từ client)
  const result = await pool
    .request()
    .input('fullName', payload.fullName)
    .input('phone', normalizedPhone)
    .input('email', cleanEmail)
    .input('password', payload.passwordHash)
    .input('role', 'PLAYER')
    .query(`
      INSERT INTO users (
        full_name, phone, email, password_hash, role,
        reputation_score, status, email_verified, created_at
      )
      OUTPUT
        INSERTED.user_id, INSERTED.full_name, INSERTED.phone, INSERTED.email,
        INSERTED.role, INSERTED.reputation_score, INSERTED.email_verified, INSERTED.created_at
      VALUES (@fullName, @phone, @email, @password, @role, 5.0, 'ACTIVE', 1, GETDATE())
    `);

  const created = result.recordset[0];

  // Đồng bộ sang bảng customers (CRM) để Chủ sân quản lý lịch sử khách hàng
  try {
    await pool
      .request()
      .input('userId', created.user_id)
      .input('fullName', created.full_name)
      .input('phone', created.phone)
      .input('email', created.email)
      .query(`
        IF EXISTS (SELECT * FROM sys.tables WHERE name = 'customers')
        BEGIN
          IF EXISTS (SELECT 1 FROM customers WHERE phone = @phone)
            UPDATE customers SET user_id = @userId, full_name = @fullName, email = @email, updated_at = GETDATE() WHERE phone = @phone;
          ELSE
            INSERT INTO customers (user_id, full_name, phone, email, reputation_score, status, created_at, updated_at)
            VALUES (@userId, @fullName, @phone, @email, 5.0, 'ACTIVE', GETDATE(), GETDATE());
        END
      `);
  } catch {
    // ignore customer sync error
  }

  await createAuthNotificationSafe(
    pool,
    created.user_id,
    'Chào mừng bạn đến với SportLink!',
    `Tài khoản người chơi "${created.full_name}" đã được xác thực email và kích hoạt thành công với 5.0★ điểm uy tín.`
  );

  const normalizedRole = (created.role || 'PLAYER').toLowerCase();
  const token = jwt.sign(
    {
      id: created.user_id,
      role: normalizedRole,
      email: created.email,
      fullName: created.full_name,
    },
    getJwtSecret(),
    { expiresIn: process.env.JWT_EXPIRES_IN || '7d' }
  );

  const userObj = {
    id: created.user_id,
    fullName: created.full_name,
    phone: created.phone,
    email: created.email,
    role: normalizedRole,
    emailVerified: Boolean(created.email_verified),
    reputationScore: Number(created.reputation_score ?? 5.0),
    avatarUrl: null,
    createdAt: created.created_at,
  };

  return {
    token,
    user: userObj,
    ...userObj,
  };
}

/**
 * Endpoint `POST /api/auth/register`: bắt buộc phải đi qua xác thực OTP Email.
 * Nếu có truyền kèm `otp` thì hoàn tất bước xác thực; nếu chưa có `otp` thì từ chối 400.
 */
export async function register(data = {}) {
  if (!data || !data.otp) {
    throw new AppError(
      'Vui lòng yêu cầu gửi mã OTP về email và nhập mã OTP 6 chữ số để hoàn tất đăng ký tài khoản.',
      400
    );
  }
  return verifyRegisterOtp(data);
}

/**
 * Tra cứu người dùng theo Email hoặc Số điện thoại (tự chuẩn hóa +84 -> 0).
 */
async function findUserByIdentifier(pool, rawIdentifier) {
  const cleanInput = String(rawIdentifier || '').trim();
  const normalizedPhone = normalizeVietnamPhone(cleanInput);
  const phoneLookup = /^0\d{9}$/.test(normalizedPhone) ? normalizedPhone : '';

  const result = await pool
    .request()
    .input('identifier', cleanInput)
    .input('phoneLookup', phoneLookup)
    .query(`
      SELECT
        user_id, full_name, phone, email, password_hash, role,
        avatar_url, reputation_score, status, email_verified, created_at
      FROM users
      WHERE LOWER(email) = LOWER(@identifier)
         OR (phone IS NOT NULL AND (phone = @identifier OR (@phoneLookup <> '' AND phone = @phoneLookup)))
    `);

  return result.recordset[0] || null;
}

/**
 * Đăng nhập bằng Email hoặc Số điện thoại.
 * @param {{ email: string, password: string }} data
 */
export async function login(data) {
  const { email, password } = data;

  if (!email || !String(email).trim()) {
    throw new AppError('Vui lòng nhập email hoặc số điện thoại.', 400);
  }
  if (!password) {
    throw new AppError('Vui lòng nhập mật khẩu.', 400);
  }

  const pool = await getPool();
  await ensureUserProfileColumns(pool);

  const user = await findUserByIdentifier(pool, email);
  if (!user) {
    throw new AppError('Sai mật khẩu hoặc không có tài khoản.', 401);
  }

  const isMatch = await bcrypt.compare(password, user.password_hash);
  if (!isMatch) {
    throw new AppError('Sai mật khẩu hoặc không có tài khoản.', 401);
  }

  const userStatus = (user.status || 'ACTIVE').toUpperCase();
  if (userStatus === 'LOCKED') {
    throw new AppError('Tài khoản của bạn đã bị khóa. Vui lòng liên hệ chủ sân để được hỗ trợ.', 403);
  }
  if (userStatus === 'INACTIVE') {
    throw new AppError('Tài khoản này đã ngừng hoạt động trong hệ thống.', 403);
  }

  const normalizedRole = (user.role || 'PLAYER').toLowerCase();

  const token = jwt.sign(
    {
      id: user.user_id,
      role: normalizedRole,
      email: user.email,
      fullName: user.full_name,
    },
    getJwtSecret(),
    { expiresIn: process.env.JWT_EXPIRES_IN || '7d' }
  );

  return {
    token,
    user: {
      id: user.user_id,
      fullName: user.full_name,
      phone: user.phone || '',
      email: user.email,
      role: normalizedRole,
      emailVerified: Boolean(user.email_verified ?? true),
      needsPhoneUpdate: !user.phone,
      reputationScore: Number(user.reputation_score ?? 5.0),
      avatarUrl: user.avatar_url || null,
      createdAt: user.created_at,
    },
  };
}

/**
 * Đăng nhập và xác thực qua Google OAuth 2.0 (Google Identity Services).
 * Không tự sinh số điện thoại giả — để phone = NULL để người chơi cập nhật SĐT thật trong hồ sơ.
 * @param {string} credential - ID Token JWT do Google cấp
 */
export async function googleLogin(credential) {
  if (!credential) {
    throw new AppError('Mã xác thực Google (credential) không được để trống.', 400);
  }

  let payload = null;
  try {
    const res = await fetch(
      `https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(credential)}`
    );
    if (!res.ok) {
      throw new AppError('Token Google không hợp lệ hoặc đã hết hạn.', 401);
    }
    payload = await res.json();
  } catch (err) {
    if (err instanceof AppError) throw err;
    throw new AppError('Không thể xác thực token Google. Vui lòng thử lại.', 401);
  }

  if (!payload || !payload.email || String(payload.email_verified) !== 'true') {
    throw new AppError('Token Google không hợp lệ hoặc email chưa được xác minh.', 401);
  }

  const googleEmail = payload.email.trim().toLowerCase();
  const googleName = payload.name || payload.email.split('@')[0];
  const googleSub = payload.sub || Date.now().toString();
  const googlePicture = payload.picture || null;

  const pool = await getPool();
  await ensureUserProfileColumns(pool);

  const result = await pool
    .request()
    .input('email', googleEmail)
    .query(
      'SELECT user_id, full_name, phone, email, role, avatar_url, reputation_score, status, created_at FROM users WHERE LOWER(email) = @email'
    );

  let user = result.recordset[0];

  if (!user) {
    const placeholderPassword = `GOOGLE_AUTH_${googleSub}`;

    const insertResult = await pool
      .request()
      .input('fullName', googleName)
      .input('email', googleEmail)
      .input('password', placeholderPassword)
      .input('avatarUrl', googlePicture)
      .query(`
        INSERT INTO users (full_name, phone, email, password_hash, role, avatar_url, reputation_score, email_verified, created_at)
        OUTPUT INSERTED.user_id, INSERTED.full_name, INSERTED.phone, INSERTED.email, INSERTED.role, INSERTED.avatar_url, INSERTED.reputation_score, INSERTED.status, INSERTED.created_at
        VALUES (@fullName, NULL, @email, @password, 'PLAYER', @avatarUrl, 5.0, 1, GETDATE())
      `);
    user = insertResult.recordset[0];
  } else if (!user.avatar_url && googlePicture) {
    try {
      await pool
        .request()
        .input('userId', user.user_id)
        .input('avatarUrl', googlePicture)
        .query('UPDATE users SET avatar_url = @avatarUrl, email_verified = 1 WHERE user_id = @userId');
      user.avatar_url = googlePicture;
    } catch {
      // ignore
    }
  }

  const googleUserStatus = (user.status || 'ACTIVE').toUpperCase();
  if (googleUserStatus === 'LOCKED') {
    throw new AppError('Tài khoản của bạn đã bị khóa. Vui lòng liên hệ chủ sân để được hỗ trợ.', 403);
  }
  if (googleUserStatus === 'INACTIVE') {
    throw new AppError('Tài khoản này đã ngừng hoạt động trong hệ thống.', 403);
  }

  const normalizedRole = (user.role || 'PLAYER').toLowerCase();

  const token = jwt.sign(
    {
      id: user.user_id,
      role: normalizedRole,
      email: user.email,
      fullName: user.full_name,
    },
    getJwtSecret(),
    { expiresIn: process.env.JWT_EXPIRES_IN || '7d' }
  );

  return {
    token,
    user: {
      id: user.user_id,
      fullName: user.full_name,
      phone: user.phone || '',
      email: user.email,
      role: normalizedRole,
      emailVerified: true,
      needsPhoneUpdate: !user.phone,
      reputationScore: Number(user.reputation_score ?? 5.0),
      avatarUrl: user.avatar_url || googlePicture || null,
      createdAt: user.created_at,
    },
  };
}

/**
 * [4.1 - S3-01] Bước 1 Quên mật khẩu:
 * Tìm tài khoản theo Email hoặc SĐT, sinh mã OTP bảo mật (HMAC-SHA256) và gửi về Email qua Gmail SMTP.
 */
export async function forgotPassword(data = {}, context = {}) {
  const identifier = String(data.identifier || data.email || data.phone || '').trim();
  if (!identifier) {
    throw new AppError('Vui lòng nhập Email hoặc Số điện thoại đã đăng ký.', 400);
  }

  const pool = await getPool();
  await ensureUserProfileColumns(pool);

  const user = await findUserByIdentifier(pool, identifier);
  if (!user) {
    throw new AppError('Không tìm thấy tài khoản nào khớp với Email hoặc Số điện thoại này.', 404);
  }

  const status = (user.status || 'ACTIVE').toUpperCase();
  if (status === 'LOCKED' || status === 'INACTIVE') {
    throw new AppError('Tài khoản này đang bị khóa hoặc ngừng hoạt động.', 403);
  }

  if (!user.email) {
    throw new AppError('Tài khoản này chưa có địa chỉ email để nhận mã khôi phục.', 400);
  }

  const issued = await issueEmailOtp({
    email: user.email,
    userId: user.user_id,
    purpose: OTP_PURPOSES.FORGOT_PASSWORD,
    ipAddress: context.ipAddress || null,
  });

  try {
    await sendForgotPasswordOtpEmail({
      to: user.email,
      fullName: user.full_name,
      otp: issued.otp,
      expiresMinutes: issued.expiresInMinutes,
    });
  } catch (mailErr) {
    await rollbackIssuedOtp(issued.otpId);
    throw mailErr;
  }

  return {
    identifier,
    maskedEmail: issued.maskedEmail,
    fullName: user.full_name,
    expiresInMinutes: issued.expiresInMinutes,
    resendAfterSeconds: issued.resendAfterSeconds,
    message: `Đã gửi mã xác thực OTP 6 chữ số tới email ${issued.maskedEmail}.`,
  };
}

/**
 * [4.1 - S3-01] Bước 2 Quên mật khẩu:
 * Kiểm tra mã OTP và cấp `resetToken` dùng 1 lần (hiệu lực 10 phút) để chuyển sang bước đặt mật khẩu mới.
 */
export async function verifyResetOtp(data = {}) {
  const identifier = String(data.identifier || data.email || '').trim();
  const otp = String(data.otp || '').trim();

  if (!identifier || !otp) {
    throw new AppError('Vui lòng nhập đầy đủ thông tin tài khoản và mã xác thực OTP.', 400);
  }

  const pool = await getPool();
  await ensureUserProfileColumns(pool);

  const user = await findUserByIdentifier(pool, identifier);
  if (!user) {
    throw new AppError('Không tìm thấy tài khoản người dùng.', 404);
  }

  const verified = await verifyEmailOtp({
    email: user.email,
    purpose: OTP_PURPOSES.FORGOT_PASSWORD,
    otp,
    consume: false,
    issueVerifyToken: true,
  });

  return {
    valid: true,
    resetToken: verified.verifyToken,
    expiresInMinutes: 10,
    message: 'Xác thực mã OTP thành công. Vui lòng thiết lập mật khẩu mới.',
  };
}

/**
 * [4.1 - S3-01] Bước 3 Đặt lại mật khẩu mới sau khi xác thực OTP thành công.
 * Gửi email thông báo xác nhận bảo mật sau khi đổi mật khẩu.
 */
export async function resetPassword(data = {}) {
  const identifier = String(data.identifier || data.email || '').trim();
  const resetToken = String(data.resetToken || '').trim();
  const otp = String(data.otp || '').trim();
  const newPassword = data.newPassword || data.password || '';

  if (!identifier || (!resetToken && !otp)) {
    throw new AppError('Thiếu thông tin tài khoản hoặc phiên xác thực OTP.', 400);
  }
  if (!newPassword || String(newPassword).length < 6) {
    throw new AppError('Mật khẩu mới phải có tối thiểu 6 ký tự.', 400);
  }

  const pool = await getPool();
  await ensureUserProfileColumns(pool);

  const user = await findUserByIdentifier(pool, identifier);
  if (!user) {
    throw new AppError('Không tìm thấy tài khoản người dùng.', 404);
  }

  if (resetToken) {
    await consumeOtpVerifyToken({
      email: user.email,
      purpose: OTP_PURPOSES.FORGOT_PASSWORD,
      verifyToken: resetToken,
    });
  } else {
    await verifyEmailOtp({
      email: user.email,
      purpose: OTP_PURPOSES.FORGOT_PASSWORD,
      otp,
      consume: true,
    });
  }

  const hashedPassword = await bcrypt.hash(String(newPassword), SALT_ROUNDS);

  await pool
    .request()
    .input('userId', user.user_id)
    .input('password', hashedPassword)
    .query(`
      UPDATE users
      SET password_hash = @password,
          email_verified = 1,
          reset_otp = NULL,
          reset_otp_expires = NULL
      WHERE user_id = @userId
    `);

  await createAuthNotificationSafe(
    pool,
    user.user_id,
    'Mật khẩu đã được đặt lại thành công',
    'Mật khẩu tài khoản SportLink của bạn vừa được thay đổi thông qua quy trình xác thực Email OTP.'
  );

  await sendPasswordChangedNoticeEmailSafe({
    to: user.email,
    fullName: user.full_name,
    actionLabel: 'Khôi phục mật khẩu qua Email OTP',
  });

  return {
    success: true,
    message: 'Đặt lại mật khẩu mới thành công! Bạn có thể đăng nhập bằng mật khẩu mới.',
  };
}

/**
 * [4.1 - S3-02] Lấy thông tin hồ sơ người chơi theo user_id kèm thống kê hoạt động đặt sân.
 * @param {number} userId
 */
export async function getUserById(userId) {
  const pool = await getPool();
  await ensureUserProfileColumns(pool);

  const result = await pool
    .request()
    .input('id', userId)
    .query(`
      SELECT user_id, full_name, phone, email, password_hash, role, avatar_url, reputation_score,
             status, gender, dob, address, bio, favorite_sports, email_verified, created_at,
             CONVERT(VARCHAR(10), date_of_birth, 23) AS date_of_birth
      FROM users
      WHERE user_id = @id
    `);

  const user = result.recordset[0];
  if (!user) return null;

  let stats = {
    totalBookings: 0,
    upcomingBookings: 0,
    completedBookings: 0,
    cancelledBookings: 0,
    totalSpent: 0,
    memberTier: 'Thành viên Đồng',
  };

  try {
    const statRes = await pool
      .request()
      .input('uid', userId)
      .query(`
        SELECT
          COUNT(CASE WHEN status <> 'CANCELLED' THEN 1 END) AS total_bookings,
          COUNT(CASE WHEN status IN ('PENDING', 'CONFIRMED', 'CHECKED-IN', 'PLAYING') AND booking_date >= CAST(GETDATE() AS DATE) THEN 1 END) AS upcoming_bookings,
          COUNT(CASE WHEN status = 'COMPLETED' THEN 1 END) AS completed_bookings,
          COUNT(CASE WHEN status = 'CANCELLED' THEN 1 END) AS cancelled_bookings,
          ISNULL(SUM(CASE WHEN status IN ('CONFIRMED', 'CHECKED-IN', 'PLAYING', 'COMPLETED') THEN total_price ELSE 0 END), 0) AS total_spent
        FROM bookings
        WHERE user_id = @uid
      `);

    const row = statRes.recordset[0];
    if (row) {
      const totalSpent = Number(row.total_spent || 0);
      const memberTier =
        totalSpent >= 5000000
          ? 'Hạng Kim Cương'
          : totalSpent >= 2000000
            ? 'Hạng Vàng'
            : totalSpent >= 500000
              ? 'Hạng Bạc'
              : 'Thành viên Thân thiết';

      stats = {
        totalBookings: Number(row.total_bookings || 0),
        upcomingBookings: Number(row.upcoming_bookings || 0),
        completedBookings: Number(row.completed_bookings || 0),
        cancelledBookings: Number(row.cancelled_bookings || 0),
        totalSpent,
        memberTier,
      };
    }
  } catch {
    // ignore if bookings table not ready
  }

  let dobStr = null;
  if (user.dob) {
    const dob = new Date(user.dob);
    const pad = (n) => String(n).padStart(2, '0');
    dobStr = `${dob.getFullYear()}-${pad(dob.getMonth() + 1)}-${pad(dob.getDate())}`;
  }

  return {
    id: user.user_id,
    fullName: user.full_name,
    phone: user.phone || '',
    email: user.email,
    role: (user.role || 'PLAYER').toLowerCase(),
    emailVerified: Boolean(user.email_verified ?? true),
    hasPassword: !String(user.password_hash || '').startsWith('GOOGLE_AUTH_'),
    avatarUrl: user.avatar_url || null,
    reputationScore: Number(user.reputation_score ?? 5.0),
    status: user.status || 'ACTIVE',
    gender: user.gender || '',
    dob: dobStr,
    dateOfBirth: user.date_of_birth || dobStr,
    address: user.address || '',
    bio: user.bio || '',
    favoriteSports: String(user.favorite_sports || '')
      .split(',')
      .map((v) => Number(String(v).trim()))
      .filter((v) => Number.isFinite(v) && v > 0),
    createdAt: user.created_at,
    stats,
  };
}

/**
 * [4.1 - S3-02] Cập nhật thông tin hồ sơ cá nhân người chơi & đồng bộ sang bảng customers.
 * Áp dụng cùng bộ kiểm tra số điện thoại di động Việt Nam thật.
 */
export async function updateProfile(userId, data = {}) {
  const pool = await getPool();
  await ensureUserProfileColumns(pool);

  const current = await getUserById(userId);
  if (!current) {
    throw new AppError('Không tìm thấy tài khoản người dùng.', 404);
  }

  const cleanStr = (v) => {
    if (v === undefined || v === null) return null;
    const s = String(v).trim();
    return s === '' || s.toLowerCase() === 'null' ? null : s;
  };

  const incomingFullName = cleanStr(data.fullName);
  const fullName = incomingFullName || cleanStr(current.fullName);
  if (!fullName) {
    throw new AppError('Họ và tên không được để trống.', 400);
  }

  let phone = cleanStr(current.phone);
  if (data.phone !== undefined) {
    const rawIncomingPhone = cleanStr(data.phone);
    if (rawIncomingPhone) {
      const checked = assertRealVietnamPhone(rawIncomingPhone, { required: true });
      phone = checked.phone;
    } else if (current.phone) {
      throw new AppError('Số điện thoại liên hệ không được để trống.', 400);
    } else {
      phone = null;
    }
  }

  // Kiểm tra trùng số điện thoại (đã chuẩn hóa) với người dùng khác
  if (phone && phone !== current.phone) {
    const dupPhone = await pool
      .request()
      .input('phone', phone)
      .input('userId', userId)
      .query('SELECT user_id FROM users WHERE phone = @phone AND user_id <> @userId');
    if (dupPhone.recordset.length > 0) {
      throw new AppError('Số điện thoại này đã được sử dụng bởi một tài khoản khác.', 409);
    }
  }

  const gender = data.gender !== undefined ? cleanStr(data.gender) : cleanStr(current.gender);
  const dobInput = data.dateOfBirth !== undefined ? data.dateOfBirth : data.dob;
  const rawDob = cleanStr(dobInput);
  const dob = rawDob ? rawDob.slice(0, 10) : null;
  if (dob && !/^\d{4}-\d{2}-\d{2}$/.test(dob)) {
    throw new AppError('Ngày sinh không hợp lệ (định dạng YYYY-MM-DD).', 400);
  }
  const address = data.address !== undefined ? cleanStr(data.address) : cleanStr(current.address);
  const bio = data.bio !== undefined ? cleanStr(data.bio) : cleanStr(current.bio);

  // Môn yêu thích: chuẩn hóa về danh sách sport_id (nhận cả id lẫn tên môn)
  let favValues;
  if (Array.isArray(data.favoriteSports)) {
    favValues = data.favoriteSports;
  } else if (typeof data.favoriteSports === 'string') {
    favValues = data.favoriteSports.split(',');
  } else {
    favValues = current.favoriteSports || [];
  }

  const favTokens = favValues.map((v) => String(v).trim()).filter(Boolean);
  let favSportIds = favTokens;
  if (favTokens.some((t) => !/^\d+$/.test(t))) {
    const sportsRes = await pool.request().query('SELECT sport_id, sport_name FROM sports');
    const byName = new Map(
      sportsRes.recordset.map((r) => [
        String(r.sport_name || '').trim().toLowerCase(),
        Number(r.sport_id),
      ])
    );
    favSportIds = favTokens
      .map((t) => (/^\d+$/.test(t) ? Number(t) : byName.get(t.toLowerCase())))
      .filter((v) => Number.isFinite(v) && v > 0);
  }
  const favSportsStr = [...new Set(favSportIds.map((v) => String(v)))].join(',');

  await pool
    .request()
    .input('userId', userId)
    .input('fullName', fullName)
    .input('phone', phone)
    .input('gender', gender || null)
    .input('dob', dob)
    .input('address', address || null)
    .input('bio', bio || null)
    .input('favoriteSports', favSportsStr || null)
    .query(`
      UPDATE users
      SET full_name = @fullName,
          phone = @phone,
          gender = @gender,
          dob = @dob,
          date_of_birth = CASE WHEN @dob IS NULL THEN NULL ELSE CAST(@dob AS DATE) END,
          address = @address,
          bio = @bio,
          favorite_sports = @favoriteSports
      WHERE user_id = @userId
    `);

  // Đồng bộ Họ tên & SĐT sang bảng customers (CRM)
  if (phone) {
    try {
      await pool
        .request()
        .input('userId', userId)
        .input('fullName', fullName)
        .input('phone', phone)
        .input('email', current.email)
        .query(`
          IF EXISTS (SELECT * FROM sys.tables WHERE name = 'customers')
          BEGIN
            IF EXISTS (SELECT 1 FROM customers WHERE user_id = @userId)
            BEGIN
              UPDATE customers
              SET full_name = @fullName,
                  phone = CASE WHEN NOT EXISTS (SELECT 1 FROM customers WHERE phone = @phone AND user_id <> @userId) THEN @phone ELSE phone END,
                  updated_at = GETDATE()
              WHERE user_id = @userId;
            END
            ELSE IF NOT EXISTS (SELECT 1 FROM customers WHERE phone = @phone)
            BEGIN
              INSERT INTO customers (user_id, full_name, phone, email, reputation_score, status, created_at, updated_at)
              VALUES (@userId, @fullName, @phone, @email, 5.0, 'ACTIVE', GETDATE(), GETDATE());
            END
          END
        `);
    } catch {
      // ignore customer sync conflict
    }
  }

  return getUserById(userId);
}

/**
 * [4.1 - S3-02] Gửi mã OTP 6 chữ số về Email để xác nhận đặt lại / đổi mật khẩu trong trang Hồ sơ.
 */
export async function requestChangePasswordOtp(userId, context = {}) {
  const pool = await getPool();
  await ensureUserProfileColumns(pool);

  const res = await pool
    .request()
    .input('userId', userId)
    .query('SELECT user_id, full_name, email, status FROM users WHERE user_id = @userId');

  const user = res.recordset[0];
  if (!user) {
    throw new AppError('Không tìm thấy tài khoản người dùng.', 404);
  }

  const status = (user.status || 'ACTIVE').toUpperCase();
  if (status === 'LOCKED' || status === 'INACTIVE') {
    throw new AppError('Tài khoản này đang bị khóa hoặc ngừng hoạt động.', 403);
  }

  if (!user.email) {
    throw new AppError('Tài khoản chưa có địa chỉ email để nhận mã OTP.', 400);
  }

  const issued = await issueEmailOtp({
    email: user.email,
    userId: user.user_id,
    purpose: OTP_PURPOSES.CHANGE_PASSWORD,
    ipAddress: context.ipAddress || null,
  });

  try {
    await sendChangePasswordOtpEmail({
      to: user.email,
      fullName: user.full_name,
      otp: issued.otp,
      expiresMinutes: issued.expiresInMinutes,
    });
  } catch (mailErr) {
    await rollbackIssuedOtp(issued.otpId);
    throw mailErr;
  }

  return {
    maskedEmail: issued.maskedEmail,
    expiresInMinutes: issued.expiresInMinutes,
    resendAfterSeconds: issued.resendAfterSeconds,
    message: `Đã gửi mã xác thực OTP 6 chữ số tới email ${issued.maskedEmail}.`,
  };
}

/**
 * [4.1 - S3-02] Đặt lại / Đổi mật khẩu trong trang Hồ sơ người chơi (bắt buộc xác thực Email OTP).
 */
export async function changePassword(userId, data = {}) {
  const { currentPassword, newPassword, otp } = data;

  if (!newPassword || String(newPassword).length < 6) {
    throw new AppError('Mật khẩu mới phải có tối thiểu 6 ký tự.', 400);
  }
  if (!otp || !String(otp).trim()) {
    throw new AppError(
      'Vui lòng yêu cầu gửi mã OTP về email và nhập mã OTP 6 chữ số để xác nhận đặt lại mật khẩu.',
      400
    );
  }

  const pool = await getPool();
  await ensureUserProfileColumns(pool);

  const res = await pool
    .request()
    .input('userId', userId)
    .query('SELECT user_id, full_name, email, password_hash FROM users WHERE user_id = @userId');

  const user = res.recordset[0];
  if (!user) {
    throw new AppError('Không tìm thấy tài khoản người dùng.', 404);
  }

  const isGooglePlaceholder = String(user.password_hash || '').startsWith('GOOGLE_AUTH_');
  if (!isGooglePlaceholder) {
    if (!currentPassword) {
      throw new AppError('Vui lòng nhập mật khẩu hiện tại.', 400);
    }
    const isMatch = await bcrypt.compare(currentPassword, user.password_hash);
    if (!isMatch) {
      throw new AppError('Mật khẩu hiện tại không chính xác.', 400);
    }
    if (String(currentPassword) === String(newPassword)) {
      throw new AppError('Mật khẩu mới phải khác với mật khẩu hiện tại.', 400);
    }
  }

  await verifyEmailOtp({
    email: user.email,
    purpose: OTP_PURPOSES.CHANGE_PASSWORD,
    otp: String(otp).trim(),
    consume: true,
  });

  const hashedNew = await bcrypt.hash(String(newPassword), SALT_ROUNDS);
  await pool
    .request()
    .input('userId', userId)
    .input('password', hashedNew)
    .query('UPDATE users SET password_hash = @password, email_verified = 1 WHERE user_id = @userId');

  await createAuthNotificationSafe(
    pool,
    userId,
    'Đặt lại mật khẩu tài khoản thành công',
    'Mật khẩu đăng nhập SportLink của bạn vừa được cập nhật thành công thông qua xác thực Email OTP.'
  );

  await sendPasswordChangedNoticeEmailSafe({
    to: user.email,
    fullName: user.full_name,
    actionLabel: 'Đặt lại mật khẩu trong Hồ sơ cá nhân (Email OTP)',
  });

  return {
    success: true,
    message: 'Đặt lại mật khẩu thành công! Email xác nhận bảo mật đã được gửi tới hộp thư của bạn.',
  };
}

/**
 * Cập nhật đường dẫn ảnh đại diện cho người dùng trong cơ sở dữ liệu.
 * @param {number} userId
 * @param {string} avatarUrl
 */
export async function updateAvatar(userId, avatarUrl) {
  const pool = await getPool();
  await pool
    .request()
    .input('userId', userId)
    .input('avatarUrl', avatarUrl)
    .query('UPDATE users SET avatar_url = @avatarUrl WHERE user_id = @userId');

  return { avatarUrl };
}

/**
 * Lấy danh sách thông báo in-app của người dùng (phục vụ S3-14 & S3-15).
 */
export async function getUserNotifications(userId) {
  const pool = await getPool();
  try {
    const res = await pool
      .request()
      .input('userId', userId)
      .query(`
        IF EXISTS (SELECT * FROM sys.tables WHERE name = 'notifications')
        BEGIN
          SELECT TOP 25 notification_id, user_id, title, content, is_read, created_at
          FROM notifications
          WHERE user_id = @userId
          ORDER BY created_at DESC, notification_id DESC
        END
      `);
    const list = res.recordset || [];
    return {
      unreadCount: list.filter((n) => !n.is_read).length,
      notifications: list,
    };
  } catch {
    return { unreadCount: 0, notifications: [] };
  }
}

/**
 * Đánh dấu đã đọc toàn bộ thông báo của người dùng.
 */
export async function markNotificationsRead(userId) {
  const pool = await getPool();
  try {
    await pool
      .request()
      .input('userId', userId)
      .query(`
        IF EXISTS (SELECT * FROM sys.tables WHERE name = 'notifications')
        BEGIN
          UPDATE notifications SET is_read = 1 WHERE user_id = @userId AND is_read = 0
        END
      `);
  } catch {
    // ignore
  }
  return { success: true };
}
