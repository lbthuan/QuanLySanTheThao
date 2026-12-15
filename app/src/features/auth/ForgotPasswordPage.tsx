import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import {
  forgotPasswordApi,
  verifyResetOtpApi,
  resetPasswordApi,
  type ForgotPasswordResponse,
} from './auth.api';
import OtpInput from '../../shared/components/OtpInput';
import AppIcon from '../../shared/components/AppIcon';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Check,
  KeyRound,
  MailCheck,
  RefreshCw,
} from 'lucide-react';

export default function ForgotPasswordPage() {
  const navigate = useNavigate();

  // 1: Nhập tài khoản -> 2: Xác thực OTP -> 3: Đặt mật khẩu mới -> 4: Hoàn tất
  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [identifier, setIdentifier] = useState('');
  const [otp, setOtp] = useState('');
  const [resetToken, setResetToken] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const [otpInfo, setOtpInfo] = useState<ForgotPasswordResponse | null>(null);
  const [resendCooldown, setResendCooldown] = useState(0);
  const [loading, setLoading] = useState(false);
  const [resending, setResending] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [successMessage, setSuccessMessage] = useState('');

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const timer = window.setInterval(() => {
      setResendCooldown((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [resendCooldown]);

  const passwordStrength = (() => {
    if (!newPassword) return { level: 0, label: '', color: 'bg-slate-200' };
    let score = 0;
    if (newPassword.length >= 6) score++;
    if (newPassword.length >= 8) score++;
    if (/[A-Z]/.test(newPassword) || /[0-9]/.test(newPassword)) score++;
    if (/[^A-Za-z0-9]/.test(newPassword)) score++;
    if (score <= 1) return { level: 1, label: 'Yếu', color: 'bg-red-500' };
    if (score === 2) return { level: 2, label: 'Khá', color: 'bg-amber-500' };
    if (score === 3) return { level: 3, label: 'Mạnh', color: 'bg-blue-500' };
    return { level: 4, label: 'Rất mạnh', color: 'bg-emerald-500' };
  })();

  async function handleRequestOtp(e: React.FormEvent) {
    e.preventDefault();
    setErrorMessage('');
    setSuccessMessage('');

    const cleanId = identifier.trim();
    if (!cleanId) {
      setErrorMessage('Vui lòng nhập Email hoặc Số điện thoại đã đăng ký tài khoản.');
      return;
    }

    setLoading(true);
    try {
      const res = await forgotPasswordApi(cleanId);
      setOtpInfo(res.data);
      setOtp('');
      setResetToken('');
      setResendCooldown(res.data.resendAfterSeconds ?? 60);
      setSuccessMessage(res.message);
      setStep(2);
    } catch (err: unknown) {
      const errorObj = err as { response?: { data?: { message?: string } }; message?: string };
      setErrorMessage(
        errorObj.response?.data?.message ||
          'Không tìm thấy tài khoản khớp với Email hoặc Số điện thoại này.'
      );
    } finally {
      setLoading(false);
    }
  }

  async function handleResendOtp() {
    if (resendCooldown > 0 || resending) return;
    setErrorMessage('');
    setSuccessMessage('');
    setResending(true);

    try {
      const res = await forgotPasswordApi(identifier.trim());
      setOtpInfo(res.data);
      setOtp('');
      setResendCooldown(res.data.resendAfterSeconds ?? 60);
      setSuccessMessage('Đã gửi lại mã OTP khôi phục mới tới email của bạn.');
    } catch (err: unknown) {
      const errorObj = err as { response?: { data?: { message?: string } }; message?: string };
      setErrorMessage(
        errorObj.response?.data?.message || 'Không thể gửi lại mã OTP lúc này.'
      );
    } finally {
      setResending(false);
    }
  }

  async function handleVerifyOtp(e: React.FormEvent) {
    e.preventDefault();
    setErrorMessage('');
    setSuccessMessage('');

    const cleanOtp = otp.trim();
    if (!/^\d{6}$/.test(cleanOtp)) {
      setErrorMessage('Vui lòng nhập đầy đủ mã xác thực OTP gồm 6 chữ số.');
      return;
    }

    setLoading(true);
    try {
      const res = await verifyResetOtpApi({
        identifier: identifier.trim(),
        otp: cleanOtp,
      });
      setResetToken(res.data.resetToken);
      setSuccessMessage(res.message);
      setStep(3);
    } catch (err: unknown) {
      const errorObj = err as { response?: { data?: { message?: string } }; message?: string };
      setErrorMessage(
        errorObj.response?.data?.message || 'Mã OTP không chính xác hoặc đã hết hạn.'
      );
    } finally {
      setLoading(false);
    }
  }

  async function handleResetPassword(e: React.FormEvent) {
    e.preventDefault();
    setErrorMessage('');
    setSuccessMessage('');

    if (!newPassword || newPassword.length < 6) {
      setErrorMessage('Mật khẩu mới phải có tối thiểu 6 ký tự.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setErrorMessage('Mật khẩu xác nhận không khớp.');
      return;
    }

    setLoading(true);
    try {
      const res = await resetPasswordApi({
        identifier: identifier.trim(),
        resetToken,
        newPassword,
      });
      setSuccessMessage(res.message);
      setStep(4);
    } catch (err: unknown) {
      const errorObj = err as { response?: { data?: { message?: string } }; message?: string };
      setErrorMessage(
        errorObj.response?.data?.message ||
          'Phiên đặt lại mật khẩu đã hết hạn. Vui lòng yêu cầu lại mã OTP.'
      );
    } finally {
      setLoading(false);
    }
  }

  return (
    <div
      className="relative min-h-screen w-full flex flex-col lg:flex-row items-center justify-between overflow-x-hidden font-sans"
      style={{
        backgroundImage: `url('/nen.png')`,
        backgroundSize: 'cover',
        backgroundPosition: 'center',
      }}
    >
      <div className="absolute inset-0 bg-gradient-to-r from-[#031533]/92 via-[#06204c]/80 to-[#0c2a59]/65 pointer-events-none" />

      <div className="absolute inset-y-0 right-0 w-full lg:w-[48%] xl:w-[45%] pointer-events-none hidden lg:block overflow-hidden">
        <svg
          className="w-full h-full object-cover"
          viewBox="0 0 500 900"
          fill="none"
          preserveAspectRatio="none"
        >
          <path
            d="M150 0 C 80 300, 30 600, 0 900 L500 900 L500 0 Z"
            fill="#f4f7fb"
            className="opacity-95"
          />
        </svg>
      </div>

      {/* Cột trái */}
      <div className="relative z-10 w-full lg:w-[52%] xl:w-[55%] flex flex-col justify-between p-8 sm:p-12 lg:p-16 min-h-[auto] lg:min-h-screen">
        <Link to="/" className="flex items-center gap-3 w-fit">
          <img
            src="/logo/logo.png"
            alt="SportLink Logo"
            className="h-10 w-auto object-contain filter drop-shadow-md"
          />
          <span className="text-2xl sm:text-3xl font-black tracking-tight text-white drop-shadow">
            Sport<span className="text-cyan-400">Link</span>
          </span>
        </Link>

        <div className="my-8 lg:my-auto max-w-xl">
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-400/20 border border-amber-300/40 text-amber-300 text-xs font-bold mb-4">
            <span>
              <AppIcon icon={KeyRound} />
            </span>
            <span>Trung tâm Bảo mật Tài khoản SportLink</span>
          </span>
          <h1 className="text-3xl sm:text-4xl lg:text-5xl font-black text-white leading-[1.2] tracking-tight drop-shadow-lg">
            Khôi phục mật khẩu
            <br />
            Qua <span className="text-cyan-400 italic">Email OTP</span>
          </h1>
          <p className="mt-5 text-sm sm:text-base text-slate-200/90 font-medium leading-relaxed">
            Mã xác thực 6 chữ số được gửi trực tiếp về hộp thư Gmail/Email đã đăng ký của bạn,
            đảm bảo an toàn tuyệt đối trước khi thiết lập mật khẩu mới.
          </p>
        </div>

        <div className="text-xs text-slate-300">
          Bảo mật đa lớp với HMAC-SHA256 OTP, Bcrypt (12 Salt Rounds) &amp; Cảnh báo Email.
        </div>
      </div>

      {/* Cột phải: Thẻ Khôi phục mật khẩu 3 bước */}
      <div className="relative z-10 w-full lg:w-[48%] xl:w-[45%] flex items-center justify-center p-4 sm:p-8 lg:p-12">
        <div className="w-full max-w-[460px] bg-white rounded-[32px] p-7 sm:p-9 shadow-[0_25px_60px_-15px_rgba(0,0,0,0.25)] border border-slate-100">
          {/* Stepper 3 bước */}
          <div className="flex items-center justify-between mb-6 px-1">
            {[
              { num: 1, title: 'Tài khoản' },
              { num: 2, title: 'Xác thực OTP' },
              { num: 3, title: 'Mật khẩu mới' },
            ].map((s) => {
              const done = step > s.num;
              const active = step === s.num;
              return (
                <div key={s.num} className="flex items-center gap-2">
                  <div
                    className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-extrabold transition-all ${
                      done
                        ? 'bg-emerald-500 text-white'
                        : active
                          ? 'bg-blue-600 text-white shadow-md shadow-blue-500/30'
                          : 'bg-slate-100 text-slate-400'
                    }`}
                  >
                    {done ? <Check className="w-3.5 h-3.5" /> : s.num}
                  </div>
                  <span
                    className={`text-xs font-bold ${
                      done || active ? 'text-slate-800' : 'text-slate-400'
                    }`}
                  >
                    {s.title}
                  </span>
                </div>
              );
            })}
          </div>

          <div className="text-center mb-6">
            <h2 className="text-2xl font-black text-slate-900">
              {step === 1
                ? 'Quên mật khẩu?'
                : step === 2
                  ? 'Nhập mã xác thực OTP'
                  : step === 3
                    ? 'Đặt lại mật khẩu mới'
                    : 'Đặt lại thành công!'}
            </h2>
            <p className="text-xs sm:text-sm text-slate-400 mt-1">
              {step === 1
                ? 'Nhập Email hoặc Số điện thoại để nhận mã OTP 6 chữ số qua hộp thư'
                : step === 2
                  ? `Mã xác thực đã được gửi tới ${otpInfo?.maskedEmail || identifier}`
                  : step === 3
                    ? `Thiết lập mật khẩu mới cho tài khoản ${otpInfo?.fullName || identifier}`
                    : 'Mật khẩu mới của bạn đã được kích hoạt an toàn'}
            </p>
          </div>

          {errorMessage && (
            <div className="mb-4 p-3.5 rounded-2xl bg-red-50 border border-red-200 text-red-700 text-xs sm:text-sm flex items-start gap-2">
              <span>
                <AppIcon icon={AlertTriangle} />
              </span>
              <span className="flex-1 font-medium">{errorMessage}</span>
            </div>
          )}

          {step === 1 && (
            <form onSubmit={handleRequestOtp} className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  Email hoặc Số điện thoại đã đăng ký *
                </label>
                <input
                  type="text"
                  value={identifier}
                  onChange={(e) => setIdentifier(e.target.value)}
                  placeholder="Ví dụ: ban@gmail.com hoặc 0987654312"
                  required
                  className="w-full px-4 py-3.5 bg-white border border-slate-200 rounded-2xl text-slate-800 text-sm focus:outline-none focus:border-blue-500 focus:ring-4 focus:ring-blue-100"
                />
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full py-3.5 px-4 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-2xl shadow-lg shadow-blue-600/30 transition-all text-sm cursor-pointer disabled:opacity-60"
              >
                {loading ? 'Đang kiểm tra & gửi email OTP...' : 'Gửi mã OTP về Email'}
              </button>
            </form>
          )}

          {step === 2 && (
            <form onSubmit={handleVerifyOtp} className="space-y-4">
              <div className="p-3.5 rounded-2xl bg-blue-50/80 border border-blue-200 text-xs text-slate-700 space-y-1">
                <div className="flex items-center gap-2 font-bold text-blue-800">
                  <MailCheck className="w-4 h-4 shrink-0" />
                  <span>Kiểm tra hộp thư {otpInfo?.maskedEmail}</span>
                </div>
                <p className="text-[11px] text-slate-600 leading-relaxed">
                  Mã OTP có hiệu lực trong{' '}
                  <strong>{otpInfo?.expiresInMinutes ?? 5} phút</strong>. Nếu chưa nhận được,
                  hãy kiểm tra thêm thư mục <strong>Spam / Quảng cáo</strong>.
                </p>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-2 text-center">
                  Mã xác thực OTP (6 chữ số) *
                </label>
                <OtpInput value={otp} onChange={setOtp} disabled={loading} autoFocus />
              </div>

              <div className="flex items-center justify-between text-xs pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setStep(1);
                    setErrorMessage('');
                  }}
                  className="inline-flex items-center gap-1 text-slate-500 hover:text-slate-800 font-semibold cursor-pointer"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>Đổi tài khoản khác</span>
                </button>

                <button
                  type="button"
                  disabled={resendCooldown > 0 || resending}
                  onClick={handleResendOtp}
                  className="inline-flex items-center gap-1.5 font-bold text-blue-600 hover:text-blue-700 disabled:text-slate-400 cursor-pointer disabled:cursor-not-allowed"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${resending ? 'animate-spin' : ''}`} />
                  <span>
                    {resendCooldown > 0
                      ? `Gửi lại sau ${resendCooldown}s`
                      : resending
                        ? 'Đang gửi...'
                        : 'Gửi lại mã OTP'}
                  </span>
                </button>
              </div>

              <button
                type="submit"
                disabled={loading || otp.trim().length < 6}
                className="w-full py-3.5 px-4 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-2xl shadow-lg shadow-blue-600/30 transition-all text-sm cursor-pointer disabled:opacity-60"
              >
                {loading ? 'Đang xác thực mã OTP...' : 'Xác thực OTP & Tiếp tục'}
              </button>
            </form>
          )}

          {step === 3 && (
            <form onSubmit={handleResetPassword} className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Mật khẩu mới *
                </label>
                <input
                  type={showPassword ? 'text' : 'password'}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="Tối thiểu 6 ký tự"
                  required
                  className="w-full px-4 py-3 bg-white border border-slate-200 rounded-2xl text-slate-800 text-sm focus:outline-none focus:border-blue-500"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Xác nhận mật khẩu mới *
                </label>
                <input
                  type={showPassword ? 'text' : 'password'}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Nhập lại mật khẩu mới"
                  required
                  className="w-full px-4 py-3 bg-white border border-slate-200 rounded-2xl text-slate-800 text-sm focus:outline-none focus:border-blue-500"
                />
              </div>

              <div className="flex items-center justify-between text-xs">
                {newPassword ? (
                  <div className="flex items-center gap-2 flex-1 mr-4">
                    <div className="flex-1 h-1.5 bg-slate-100 rounded-full overflow-hidden flex gap-0.5">
                      {[1, 2, 3, 4].map((s) => (
                        <div
                          key={s}
                          className={`flex-1 h-full transition-all ${
                            s <= passwordStrength.level ? passwordStrength.color : 'bg-slate-200'
                          }`}
                        />
                      ))}
                    </div>
                    <span className="text-[11px] font-semibold text-slate-600">
                      {passwordStrength.label}
                    </span>
                  </div>
                ) : (
                  <span className="text-[11px] text-slate-400">Tối thiểu 6 ký tự</span>
                )}

                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="text-blue-600 font-semibold hover:underline cursor-pointer shrink-0"
                >
                  {showPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                </button>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full py-3.5 px-4 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-2xl shadow-lg shadow-blue-600/30 transition-all text-sm cursor-pointer disabled:opacity-60"
              >
                {loading ? 'Đang cập nhật mật khẩu...' : 'Xác nhận đặt lại mật khẩu'}
              </button>
            </form>
          )}

          {step === 4 && (
            <div className="text-center space-y-4 py-3">
              <div className="w-16 h-16 rounded-full bg-emerald-100 text-emerald-600 flex items-center justify-center mx-auto text-3xl font-bold">
                <AppIcon icon={Check} />
              </div>
              <p className="text-sm text-slate-700 font-semibold leading-relaxed">
                {successMessage || 'Mật khẩu tài khoản của bạn đã được đặt lại thành công!'}
              </p>
              <p className="text-xs text-slate-500">
                Hệ thống cũng đã gửi email thông báo xác nhận bảo mật tới hộp thư của bạn.
              </p>
              <button
                type="button"
                onClick={() => navigate('/login')}
                className="w-full py-3.5 px-4 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-2xl shadow-lg shadow-blue-600/30 transition-all text-sm cursor-pointer"
              >
                Đi tới trang Đăng nhập ngay <AppIcon icon={ArrowRight} />
              </button>
            </div>
          )}

          <div className="mt-6 pt-4 border-t border-slate-100 text-center text-xs text-slate-500">
            Nhớ lại mật khẩu?{' '}
            <Link to="/login" className="font-bold text-blue-600 hover:underline ml-1">
              Quay lại Đăng nhập
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
