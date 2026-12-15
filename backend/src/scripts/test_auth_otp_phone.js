/**
 * ============================================================================
 * SPORTLINK — AUTOMATED TEST SUITE: EMAIL OTP & REAL VIETNAM PHONE VALIDATION
 * Chạy: npm run test:auth:otp
 * Kiểm thử toàn diện:
 *   1. Ràng buộc số điện thoại di động Việt Nam thật (Viettel, MobiFone, VinaPhone,
 *      Vietnamobile, Gmobile, Wintel, Itelecom), chuẩn hóa +84 -> 0, chặn máy bàn,
 *      đầu số ảo, số lặp, chuỗi tiến/lùi và số mẫu.
 *   2. Luồng Đăng ký 2 bước qua Email OTP: chặn gọi thẳng register không OTP,
 *      không lộ OTP trong response, Cooldown 60s (429), khóa sau 5 lần nhập sai (429),
 *      kích hoạt tài khoản PLAYER (email_verified=1), chống trùng SĐT khác định dạng (+84).
 *   3. Luồng Quên mật khẩu -> Verify OTP -> Đặt lại mật khẩu qua Email OTP + email cảnh báo.
 *   4. Luồng Đặt lại / Đổi mật khẩu trong Hồ sơ cá nhân qua Email OTP + email cảnh báo.
 * ============================================================================
 */

process.env.MAIL_MODE = 'log';
if (!process.env.JWT_SECRET) {
  process.env.JWT_SECRET = 'sportlink_test_jwt_secret_otp_2026';
}

import { getPool } from '../core/config/db.js';
import { validateRealVietnamPhone, normalizeVietnamPhone } from '../core/utils/phoneValidator.js';
import {
  getCapturedMailsForTest,
  clearCapturedMailsForTest,
} from '../core/services/mail.service.js';
import { runAuthOtpMigration } from './migrate_auth_otp.js';
import * as authService from '../modules/auth/auth.service.js';

let passed = 0;
let failed = 0;

function report(name, ok, detail = '') {
  if (ok) {
    passed++;
    console.log(`  ✅ [PASS] ${name}${detail ? ` -> ${detail}` : ''}`);
  } else {
    failed++;
    console.error(`  ❌ [FAIL] ${name}${detail ? ` -> ${detail}` : ''}`);
  }
}

async function expectErrorStatus(fn, expectedStatuses) {
  const allowed = Array.isArray(expectedStatuses) ? expectedStatuses : [expectedStatuses];
  try {
    await fn();
    return { matched: false, detail: `Mong đợi HTTP ${allowed.join('/')} nhưng lại thành công` };
  } catch (err) {
    const ok = allowed.includes(err.statusCode);
    return {
      matched: ok,
      err,
      detail: ok
        ? `HTTP ${err.statusCode}: ${err.message}`
        : `Mong đợi HTTP ${allowed.join('/')}, nhận ${err.statusCode}: ${err.message}`,
    };
  }
}

function makeUniqueValidPhone(prefix = '098') {
  for (let attempt = 0; attempt < 200; attempt++) {
    const rand7 = String(Math.floor(1000000 + Math.random() * 8999999));
    const candidate = `${prefix}${rand7}`;
    if (validateRealVietnamPhone(candidate).valid) {
      return candidate;
    }
  }
  return '0983746291';
}

function getLatestOtpFor(email, purpose) {
  const clean = email.toLowerCase();
  const mails = getCapturedMailsForTest();
  for (let i = mails.length - 1; i >= 0; i--) {
    const m = mails[i];
    if (String(m.to || '').toLowerCase() === clean && m.meta?.purpose === purpose) {
      return m.meta.otp;
    }
  }
  return null;
}

function runUnitPhoneValidationTests() {
  console.log('\n--- [1] Unit Tests: Bộ kiểm tra Số điện thoại Di động Việt Nam thật ---');

  const validSamples = [
    { raw: '0983746291', norm: '0983746291', carrier: 'Viettel' },
    { raw: '+84 903 746 291', norm: '0903746291', carrier: 'MobiFone' },
    { raw: '84913746291', norm: '0913746291', carrier: 'VinaPhone' },
    { raw: '032-847-1926', norm: '0328471926', carrier: 'Viettel' },
    { raw: '056.482.7193', norm: '0564827193', carrier: 'Vietnamobile' },
    { raw: '0994827193', norm: '0994827193', carrier: 'Gmobile' },
    { raw: '0559827193', norm: '0559827193', carrier: 'Wintel' },
    { raw: '0874827193', norm: '0874827193', carrier: 'Itelecom' },
  ];

  for (const s of validSamples) {
    const res = validateRealVietnamPhone(s.raw);
    report(
      `Chấp nhận SĐT thật "${s.raw}" (${s.carrier})`,
      res.valid === true && res.normalized === s.norm && res.carrier === s.carrier,
      `normalized=${res.normalized}, carrier=${res.carrier}`
    );
  }

  const invalidSamples = [
    { raw: '', reason: 'Rỗng (bắt buộc nhập khi đăng ký)' },
    { raw: '098765431', reason: 'Thiếu chữ số (9 số)' },
    { raw: '09876543129', reason: 'Thừa chữ số (11 số)' },
    { raw: '02838123456', reason: 'Số máy bàn cố định (028...)' },
    { raw: '0123847291', reason: 'Đầu số cũ không còn hoạt động (012...)' },
    { raw: '0413847291', reason: 'Đầu số không tồn tại (041...)' },
    { raw: '0953847291', reason: 'Đầu số đã thu hồi (095...)' },
    { raw: '0554827193', reason: 'Dải số con chưa cấp phát của 055 (chỉ cấp 0559...)' },
    { raw: '0900000000', reason: 'Số ảo lặp chữ số (0900000000)' },
    { raw: '0988888888', reason: 'Số ảo lặp chữ số (0988888888)' },
    { raw: '0912345678', reason: 'Số mẫu tiến dần liên tiếp (0912345678)' },
    { raw: '0987654321', reason: 'Số mẫu lùi dần liên tiếp (0987654321)' },
    { raw: '0909090909', reason: 'Số lặp cặp đơn điệu (0909090909)' },
    { raw: '098abc1234', reason: 'Chứa ký tự chữ cái' },
  ];

  for (const s of invalidSamples) {
    const res = validateRealVietnamPhone(s.raw);
    report(`Từ chối SĐT không hợp lệ "${s.raw}" — ${s.reason}`, res.valid === false, res.message || '');
  }

  report(
    'Chuẩn hóa +840983746291 về 0983746291',
    normalizeVietnamPhone('+840983746291') === '0983746291'
  );
}

async function runIntegrationTests() {
  console.log('\n--- [2] Integration Tests: Đăng ký, Quên mật khẩu & Đặt lại mật khẩu qua Email OTP ---');

  const pool = await getPool();
  await runAuthOtpMigration(pool);

  const runTs = Date.now();
  const testEmail = `otp.test.${runTs}@sportlink.vn`;
  const testEmail2 = `otp.dup.${runTs}@sportlink.vn`;
  const realPhone = makeUniqueValidPhone('097');
  let createdUserId = null;

  try {
    clearCapturedMailsForTest();

    // 2.1 Chặn gọi thẳng register() không qua OTP
    const directRegBlock = await expectErrorStatus(
      () =>
        authService.register({
          fullName: 'Người Chơi Bỏ Qua OTP',
          email: testEmail,
          phone: realPhone,
          password: 'Password@123',
        }),
      400
    );
    report('Chặn gọi thẳng POST /api/auth/register khi chưa có mã OTP (400)', directRegBlock.matched, directRegBlock.detail);

    // 2.2 Chặn requestRegisterOtp với SĐT giả hoặc rỗng
    const fakePhoneBlock = await expectErrorStatus(
      () =>
        authService.requestRegisterOtp({
          fullName: 'Người Chơi SĐT Giả',
          email: testEmail,
          phone: '0912345678',
          password: 'Password@123',
        }),
      400
    );
    report('Chặn yêu cầu OTP đăng ký khi nhập SĐT mẫu/giả 0912345678 (400)', fakePhoneBlock.matched, fakePhoneBlock.detail);

    const emptyPhoneBlock = await expectErrorStatus(
      () =>
        authService.requestRegisterOtp({
          fullName: 'Người Chơi Thiếu SĐT',
          email: testEmail,
          phone: '',
          password: 'Password@123',
        }),
      400
    );
    report('Chặn yêu cầu OTP đăng ký khi bỏ trống SĐT (400)', emptyPhoneBlock.matched, emptyPhoneBlock.detail);

    // 2.3 Yêu cầu OTP đăng ký hợp lệ (truyền dạng +84 để kiểm tra tự chuẩn hóa)
    process.env.OTP_RESEND_COOLDOWN_SECONDS = '60';
    const intlPhoneInput = `+84 ${realPhone.slice(1, 4)} ${realPhone.slice(4, 7)} ${realPhone.slice(7)}`;
    const reqRegRes = await authService.requestRegisterOtp({
      fullName: 'Nguyễn Cầu Thủ OTP',
      email: testEmail,
      phone: intlPhoneInput,
      password: 'Password@123',
    });

    const firstRegOtp = getLatestOtpFor(testEmail, 'REGISTER');
    report(
      'Gửi OTP đăng ký thành công, chuẩn hóa +84 về 0xxx & KHÔNG lộ OTP trong response',
      Boolean(firstRegOtp) &&
        /^\d{6}$/.test(firstRegOtp) &&
        reqRegRes.phone === realPhone &&
        reqRegRes.carrier === 'Viettel' &&
        !('otp' in reqRegRes) &&
        !('sandboxOtp' in reqRegRes),
      `maskedEmail=${reqRegRes.maskedEmail}, phone=${reqRegRes.phone}, carrier=${reqRegRes.carrier}`
    );

    // 2.4 Kiểm tra chặn gửi lại trong thời gian Cooldown 60s (HTTP 429)
    const cooldownBlock = await expectErrorStatus(
      () =>
        authService.requestRegisterOtp({
          fullName: 'Nguyễn Cầu Thủ OTP',
          email: testEmail,
          phone: realPhone,
          password: 'Password@123',
        }),
      429
    );
    report('Chặn spam gửi lại OTP đăng ký trong vòng 60 giây Cooldown (429)', cooldownBlock.matched, cooldownBlock.detail);

    // 2.5 Kiểm tra Brute-force: nhập sai 5 lần liên tiếp -> khóa mã OTP
    for (let i = 1; i <= 4; i++) {
      await expectErrorStatus(
        () => authService.verifyRegisterOtp({ email: testEmail, otp: '000000' }),
        400
      );
    }
    const fifthAttempt = await expectErrorStatus(
      () => authService.verifyRegisterOtp({ email: testEmail, otp: '000000' }),
      429
    );
    report('Nhập sai OTP 5 lần liên tiếp tự động hủy mã & khóa chống dò mã (429)', fifthAttempt.matched, fifthAttempt.detail);

    const useAfterLock = await expectErrorStatus(
      () => authService.verifyRegisterOtp({ email: testEmail, otp: firstRegOtp }),
      400
    );
    report('Mã OTP đã bị khóa không thể dùng lại kể cả khi nhập đúng mã cũ (400)', useAfterLock.matched);

    // 2.6 Cho phép phát hành mã mới (tắt cooldown trong test) và hoàn tất đăng ký
    process.env.OTP_RESEND_COOLDOWN_SECONDS = '0';
    await authService.requestRegisterOtp({
      fullName: 'Nguyễn Cầu Thủ OTP',
      email: testEmail,
      phone: realPhone,
      password: 'Password@123',
    });
    const validRegOtp = getLatestOtpFor(testEmail, 'REGISTER');

    const regSuccess = await authService.verifyRegisterOtp({
      email: testEmail,
      otp: validRegOtp,
    });
    createdUserId = Number(regSuccess.user.id);

    report(
      'Xác thực OTP đăng ký thành công -> tạo user PLAYER (emailVerified=true, SĐT chuẩn hóa) & cấp JWT',
      Boolean(regSuccess.token) &&
        createdUserId > 0 &&
        regSuccess.user.role === 'player' &&
        regSuccess.user.emailVerified === true &&
        regSuccess.user.phone === realPhone
    );

    // Chặn dùng lại mã OTP đăng ký lần 2 (Replay Attack)
    const replayRegBlock = await expectErrorStatus(
      () => authService.verifyRegisterOtp({ email: testEmail, otp: validRegOtp }),
      400
    );
    report('Chặn tái sử dụng (Replay) mã OTP đăng ký đã tiêu thụ', replayRegBlock.matched);

    // 2.7 Chặn tài khoản khác đăng ký trùng cùng SĐT dù nhập dưới dạng +84
    const dupPhoneIntlBlock = await expectErrorStatus(
      () =>
        authService.requestRegisterOtp({
          fullName: 'Người Dùng Trùng SĐT',
          email: testEmail2,
          phone: `+84${realPhone.slice(1)}`,
          password: 'Password@123',
        }),
      409
    );
    report('Chặn đăng ký trùng SĐT thật dù cố tình nhập khác định dạng (+84 vs 0) (409)', dupPhoneIntlBlock.matched, dupPhoneIntlBlock.detail);

    // 2.8 Luồng Quên mật khẩu -> Verify OTP -> Đặt lại mật khẩu
    const forgotRes = await authService.forgotPassword({
      identifier: `+84${realPhone.slice(1)}`, // Tìm bằng SĐT dạng +84 -> gửi về Email đã đăng ký
    });
    const forgotOtp = getLatestOtpFor(testEmail, 'FORGOT_PASSWORD');

    const notifsCheck = await authService.getUserNotifications(createdUserId);
    const leakedInNotif = (notifsCheck.notifications || []).some((n) =>
      String(n.content || '').includes(forgotOtp)
    );

    report(
      'Quên mật khẩu gửi OTP qua Email, KHÔNG trả sandboxOtp và KHÔNG lưu OTP vào in-app notifications',
      Boolean(forgotOtp) &&
        !('sandboxOtp' in forgotRes) &&
        !('otp' in forgotRes) &&
        leakedInNotif === false
    );

    const verifyResetRes = await authService.verifyResetOtp({
      identifier: testEmail,
      otp: forgotOtp,
    });
    report(
      'Xác thực OTP Quên mật khẩu cấp resetToken một lần thành công',
      verifyResetRes.valid === true && typeof verifyResetRes.resetToken === 'string' && verifyResetRes.resetToken.length >= 32
    );

    const mailCountBeforeReset = getCapturedMailsForTest().length;
    const resetRes = await authService.resetPassword({
      identifier: testEmail,
      resetToken: verifyResetRes.resetToken,
      newPassword: 'ResetPassword@456',
    });
    const noticeAfterReset = getCapturedMailsForTest()
      .slice(mailCountBeforeReset)
      .some((m) => m.meta?.purpose === 'PASSWORD_CHANGED_NOTICE');

    report(
      'Đặt lại mật khẩu mới bằng resetToken thành công & gửi email cảnh báo bảo mật',
      resetRes.success === true && noticeAfterReset === true
    );

    const replayResetTokenBlock = await expectErrorStatus(
      () =>
        authService.resetPassword({
          identifier: testEmail,
          resetToken: verifyResetRes.resetToken,
          newPassword: 'AnotherPassword@789',
        }),
      400
    );
    report('Chặn dùng lại resetToken lần thứ 2 (400)', replayResetTokenBlock.matched);

    const loginAfterReset = await authService.login({
      email: `+84${realPhone.slice(1)}`,
      password: 'ResetPassword@456',
    });
    report(
      'Đăng nhập lại bằng SĐT (+84) và mật khẩu mới sau khôi phục thành công',
      Boolean(loginAfterReset.token) && Number(loginAfterReset.user.id) === createdUserId
    );

    // 2.9 Luồng Đặt lại / Đổi mật khẩu trong Hồ sơ cá nhân (yêu cầu Email OTP)
    const changeNoOtpBlock = await expectErrorStatus(
      () =>
        authService.changePassword(createdUserId, {
          currentPassword: 'ResetPassword@456',
          newPassword: 'ProfilePassword@789',
        }),
      400
    );
    report('Chặn đổi mật khẩu trong Hồ sơ nếu không nhập mã Email OTP (400)', changeNoOtpBlock.matched);

    await authService.requestChangePasswordOtp(createdUserId);
    const changeOtp = getLatestOtpFor(testEmail, 'CHANGE_PASSWORD');

    const mailCountBeforeChange = getCapturedMailsForTest().length;
    const changeRes = await authService.changePassword(createdUserId, {
      currentPassword: 'ResetPassword@456',
      newPassword: 'ProfilePassword@789',
      otp: changeOtp,
    });
    const noticeAfterChange = getCapturedMailsForTest()
      .slice(mailCountBeforeChange)
      .some((m) => m.meta?.purpose === 'PASSWORD_CHANGED_NOTICE');

    report(
      'Đặt lại mật khẩu trong Hồ sơ với Email OTP thành công & gửi email xác nhận',
      changeRes.success === true && noticeAfterChange === true
    );

    const loginFinal = await authService.login({
      email: testEmail,
      password: 'ProfilePassword@789',
    });
    report(
      'Đăng nhập thành công bằng mật khẩu vừa đổi trong Hồ sơ',
      Boolean(loginFinal.token) && Number(loginFinal.user.id) === createdUserId
    );
  } finally {
    process.env.OTP_RESEND_COOLDOWN_SECONDS = '60';
    await pool
      .request()
      .input('e1', testEmail)
      .input('e2', testEmail2)
      .input('uid', createdUserId || -1)
      .query(`
        IF EXISTS (SELECT * FROM sys.tables WHERE name = 'email_otps')
          DELETE FROM [dbo].[email_otps] WHERE [email] IN (@e1, @e2) OR [user_id] = @uid;
        IF EXISTS (SELECT * FROM sys.tables WHERE name = 'notifications')
          DELETE FROM [dbo].[notifications] WHERE [user_id] = @uid;
        IF EXISTS (SELECT * FROM sys.tables WHERE name = 'customers')
          DELETE FROM [dbo].[customers] WHERE [email] IN (@e1, @e2) OR [user_id] = @uid;
        DELETE FROM [dbo].[users] WHERE [email] IN (@e1, @e2) OR [user_id] = @uid;
      `);
  }
}

async function main() {
  console.log('======================================================================');
  console.log('🔐 BẮT ĐẦU KIỂM THỬ EMAIL OTP & RÀNG BUỘC SỐ ĐIỆN THOẠI THẬT');
  console.log('======================================================================');

  runUnitPhoneValidationTests();
  await runIntegrationTests();

  console.log('\n======================================================================');
  console.log(`📊 KẾT QUẢ KIỂM THỬ OTP & SĐT THẬT: ${passed} PASSED / ${failed} FAILED`);
  console.log('======================================================================');
  process.exit(failed === 0 ? 0 : 1);
}

main().catch((err) => {
  console.error('❌ Lỗi nghiêm trọng khi chạy test OTP & SĐT thật:', err);
  process.exit(1);
});
