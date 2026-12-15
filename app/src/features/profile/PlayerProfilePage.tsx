import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { useAuthStore } from '../../shared/stores/authStore';
import { reputationApi, type UserReputationData } from '../reputation/reputationApi';
import { getMyBookingsApi, type PlayerBookingItem } from '../booking/booking.api';
import {
  getProfile,
  updateProfileApi,
  uploadAvatarApi,
  requestChangePasswordOtpApi,
  changePasswordApi,
} from '../auth/auth.api';
import { getAllSportsApi, type SportItem } from '../sports/sport.api';
import {
  AlertTriangle,
  ArrowRight,
  Ban,
  CalendarDays,
  Camera,
  Check,
  KeyRound,
  Mail,
  MailCheck,
  Plus,
  RefreshCw,
  Star,
} from 'lucide-react';
import { formatCurrency } from '../../shared/utils/format';
import { validateRealVietnamPhone } from '../../shared/utils/phoneValidator';
import OtpInput from '../../shared/components/OtpInput';
import AppIcon from '../../shared/components/AppIcon';
import ImageCropModal from '../../shared/components/ImageCropModal';

const GENDER_LABEL: Record<string, string> = { MALE: 'Nam', FEMALE: 'Nữ', OTHER: 'Khác' };

const TIER_INFO: Record<string, { label: string; cls: string }> = {
  EXCELLENT: { label: 'Rất uy tín', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  GOOD: { label: 'Uy tín tốt', cls: 'bg-blue-50 text-blue-700 border-blue-200' },
  WARNING: { label: 'Cần cải thiện', cls: 'bg-amber-50 text-amber-700 border-amber-200' },
  RESTRICTED: { label: 'Đang bị hạn chế', cls: 'bg-rose-50 text-rose-700 border-rose-200' },
};

const BOOKING_STATUS_BADGE: Record<string, { label: string; cls: string }> = {
  COMPLETED: { label: 'Hoàn thành', cls: 'bg-emerald-50 text-emerald-700' },
  CONFIRMED: { label: 'Đã xác nhận', cls: 'bg-blue-50 text-blue-700' },
  'CHECKED-IN': { label: 'Đã check-in', cls: 'bg-cyan-50 text-cyan-700' },
  PLAYING: { label: 'Đang chơi', cls: 'bg-emerald-50 text-emerald-700' },
  HOLD: { label: 'Đang giữ chỗ', cls: 'bg-amber-50 text-amber-700' },
  PENDING: { label: 'Chờ xác nhận', cls: 'bg-amber-50 text-amber-700' },
  EXPIRED: { label: 'Hết hạn giữ chỗ', cls: 'bg-slate-100 text-slate-600' },
  CANCELLED: { label: 'Đã hủy', cls: 'bg-rose-50 text-rose-700' },
  'NO-SHOW': { label: 'Bỏ kèo', cls: 'bg-slate-200 text-slate-700' },
};

function getAvatarUrl(url?: string | null): string {
  if (!url) return '';
  if (url.startsWith('http://') || url.startsWith('https://') || url.startsWith('data:')) return url;
  const backendBase = (import.meta.env.VITE_API_URL || 'http://localhost:3000/api').replace(
    /\/api\/?$/,
    ''
  );
  return `${backendBase}${url.startsWith('/') ? '' : '/'}${url}`;
}

function formatDateVi(iso: string | null | undefined): string {
  if (!iso) return '—';
  const [y, m, d] = iso.slice(0, 10).split('-');
  return `${d}/${m}/${y}`;
}

/**
 * Hồ sơ cá nhân của người chơi: thông tin tài khoản, bảo mật đặt lại mật khẩu qua Email OTP,
 * điểm uy tín, lịch sử biến động điểm và các đơn đặt sân gần đây.
 */
export default function PlayerProfilePage() {
  const { user, updateUserInfo } = useAuthStore();

  const [reputation, setReputation] = useState<UserReputationData | null>(null);
  const [bookings, setBookings] = useState<PlayerBookingItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [avatarError, setAvatarError] = useState(false);
  const avatarInputRef = useRef<HTMLInputElement>(null);
  const [cropImageSrc, setCropImageSrc] = useState<string | null>(null);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [sports, setSports] = useState<SportItem[]>([]);
  const [saving, setSaving] = useState(false);
  const [saveMsg, setSaveMsg] = useState<string | null>(null);
  const [saveErr, setSaveErr] = useState<string | null>(null);
  const [savedPhoneOnServer, setSavedPhoneOnServer] = useState('');
  const [form, setForm] = useState({
    fullName: '',
    phone: '',
    gender: '',
    dateOfBirth: '',
    address: '',
    favoriteSports: [] as number[],
  });

  // Trạng thái đặt lại mật khẩu qua Email OTP trong Hồ sơ
  const [hasPassword, setHasPassword] = useState(true);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [showPwd, setShowPwd] = useState(false);
  const [pwdOtp, setPwdOtp] = useState('');
  const [pwdOtpSent, setPwdOtpSent] = useState(false);
  const [pwdMaskedEmail, setPwdMaskedEmail] = useState('');
  const [pwdExpiresMin, setPwdExpiresMin] = useState(5);
  const [pwdCooldown, setPwdCooldown] = useState(0);
  const [sendingPwdOtp, setSendingPwdOtp] = useState(false);
  const [savingPwd, setSavingPwd] = useState(false);
  const [pwdMsg, setPwdMsg] = useState<string | null>(null);
  const [pwdErr, setPwdErr] = useState<string | null>(null);

  useEffect(() => {
    if (pwdCooldown <= 0) return;
    const timer = window.setInterval(() => {
      setPwdCooldown((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [pwdCooldown]);

  useEffect(() => {
    if (!user) {
      setLoading(false);
      return;
    }

    let cancelled = false;
    setLoading(true);

    Promise.allSettled([reputationApi.getMyReputation(1, 20), getMyBookingsApi()])
      .then(([repRes, bookingRes]) => {
        if (cancelled) return;
        if (repRes.status === 'fulfilled') setReputation(repRes.value);
        if (bookingRes.status === 'fulfilled') setBookings(bookingRes.value || []);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [user]);

  useEffect(() => {
    getAllSportsApi()
      .then((list) => setSports(Array.isArray(list) ? list : []))
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    getProfile()
      .then((p) => {
        if (cancelled || !p) return;
        setHasPassword(p.hasPassword !== false);
        setSavedPhoneOnServer(p.phone || '');
        setForm({
          fullName: p.fullName || user.fullName || '',
          phone: p.phone || '',
          gender: p.gender || '',
          dateOfBirth: p.dateOfBirth || '',
          address: p.address || '',
          favoriteSports: Array.isArray(p.favoriteSports) ? p.favoriteSports : [],
        });
        updateUserInfo({
          phone: p.phone || undefined,
          gender: p.gender || null,
          dateOfBirth: p.dateOfBirth || null,
          address: p.address || null,
          favoriteSports: Array.isArray(p.favoriteSports) ? p.favoriteSports : [],
        });
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [user?.id]);

  const phoneValidation = validateRealVietnamPhone(form.phone, {
    required: Boolean(savedPhoneOnServer),
  });

  async function handleSaveProfile(e: React.FormEvent) {
    e.preventDefault();
    setSaveMsg(null);
    setSaveErr(null);

    if (form.phone.trim() || savedPhoneOnServer) {
      const check = validateRealVietnamPhone(form.phone, { required: true });
      if (!check.valid) {
        setSaveErr(
          check.message || 'Vui lòng nhập số điện thoại di động Việt Nam thật gồm 10 chữ số.'
        );
        return;
      }
    }

    setSaving(true);
    try {
      const normalizedPhone = form.phone.trim()
        ? validateRealVietnamPhone(form.phone, { required: true }).normalized
        : null;

      const res = await updateProfileApi({
        fullName: form.fullName.trim() || undefined,
        phone: normalizedPhone,
        gender: form.gender || null,
        dateOfBirth: form.dateOfBirth || null,
        address: form.address.trim() || null,
        favoriteSports: form.favoriteSports,
      });
      const updated = res?.data;
      if (updated) {
        setSavedPhoneOnServer(updated.phone || '');
        setForm((prev) => ({ ...prev, phone: updated.phone || '' }));
        updateUserInfo({
          fullName: updated.fullName || form.fullName,
          phone: updated.phone || undefined,
          gender: updated.gender || null,
          dateOfBirth: updated.dateOfBirth || null,
          address: updated.address || null,
          favoriteSports: Array.isArray(updated.favoriteSports) ? updated.favoriteSports : [],
        });
      }
      setSaveMsg(res?.message || 'Cập nhật hồ sơ thành công.');
      setTimeout(() => setSaveMsg(null), 4000);
    } catch (err: unknown) {
      const e = err as { response?: { data?: { message?: string } } };
      setSaveErr(e.response?.data?.message || 'Không thể cập nhật hồ sơ.');
    } finally {
      setSaving(false);
    }
  }

  async function handleSendChangePasswordOtp() {
    setPwdErr(null);
    setPwdMsg(null);

    if (hasPassword && !currentPassword) {
      setPwdErr('Vui lòng nhập mật khẩu hiện tại trước khi yêu cầu mã OTP.');
      return;
    }
    if (!newPassword || newPassword.length < 6) {
      setPwdErr('Mật khẩu mới phải có tối thiểu 6 ký tự.');
      return;
    }
    if (newPassword !== confirmNewPassword) {
      setPwdErr('Mật khẩu xác nhận không khớp.');
      return;
    }
    if (hasPassword && currentPassword === newPassword) {
      setPwdErr('Mật khẩu mới phải khác với mật khẩu hiện tại.');
      return;
    }

    setSendingPwdOtp(true);
    try {
      const res = await requestChangePasswordOtpApi();
      setPwdOtpSent(true);
      setPwdOtp('');
      setPwdMaskedEmail(res.data.maskedEmail || user?.email || '');
      setPwdExpiresMin(res.data.expiresInMinutes || 5);
      setPwdCooldown(res.data.resendAfterSeconds ?? 60);
      setPwdMsg(res.message);
    } catch (err: unknown) {
      const e = err as { response?: { data?: { message?: string } } };
      setPwdErr(e.response?.data?.message || 'Không thể gửi mã OTP lúc này.');
    } finally {
      setSendingPwdOtp(false);
    }
  }

  async function handleConfirmChangePassword(e: React.FormEvent) {
    e.preventDefault();
    setPwdErr(null);
    setPwdMsg(null);

    if (hasPassword && !currentPassword) {
      setPwdErr('Vui lòng nhập mật khẩu hiện tại.');
      return;
    }
    if (!newPassword || newPassword.length < 6) {
      setPwdErr('Mật khẩu mới phải có tối thiểu 6 ký tự.');
      return;
    }
    if (newPassword !== confirmNewPassword) {
      setPwdErr('Mật khẩu xác nhận không khớp.');
      return;
    }
    if (!/^\d{6}$/.test(pwdOtp.trim())) {
      setPwdErr('Vui lòng nhập mã xác thực OTP gồm đúng 6 chữ số đã gửi về email.');
      return;
    }

    setSavingPwd(true);
    try {
      const res = await changePasswordApi({
        currentPassword: hasPassword ? currentPassword : '',
        newPassword,
        otp: pwdOtp.trim(),
      });
      setHasPassword(true);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmNewPassword('');
      setPwdOtp('');
      setPwdOtpSent(false);
      setPwdMsg(res.message || 'Đặt lại mật khẩu thành công!');
      setTimeout(() => setPwdMsg(null), 6000);
    } catch (err: unknown) {
      const e = err as { response?: { data?: { message?: string } } };
      setPwdErr(
        e.response?.data?.message || 'Không thể đặt lại mật khẩu. Vui lòng kiểm tra lại mã OTP.'
      );
    } finally {
      setSavingPwd(false);
    }
  }

  function toggleFavoriteSport(sportId: number) {
    setForm((prev) => ({
      ...prev,
      favoriteSports: prev.favoriteSports.includes(sportId)
        ? prev.favoriteSports.filter((x) => x !== sportId)
        : [...prev.favoriteSports, sportId],
    }));
  }

  function handleAvatarFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setSaveErr('Vui lòng chọn tệp hình ảnh hợp lệ (JPG, PNG, WebP...).');
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setSaveErr('Kích thước ảnh không được vượt quá 10MB.');
      return;
    }
    setSaveErr(null);
    const objectUrl = URL.createObjectURL(file);
    setCropImageSrc(objectUrl);
  }

  function handleCloseCropModal() {
    if (cropImageSrc) {
      URL.revokeObjectURL(cropImageSrc);
    }
    setCropImageSrc(null);
  }

  async function handleConfirmCropAvatar(croppedFile: File) {
    setUploadingAvatar(true);
    setSaveErr(null);
    setSaveMsg(null);
    try {
      const res = await uploadAvatarApi(croppedFile);
      const newAvatarUrl = res?.data?.avatarUrl;
      if (newAvatarUrl) {
        updateUserInfo({ avatarUrl: newAvatarUrl });
        setReputation((prev) =>
          prev
            ? {
                ...prev,
                user: { ...prev.user, avatar_url: newAvatarUrl },
              }
            : prev
        );
        setAvatarError(false);
      }
      handleCloseCropModal();
      setSaveMsg(res?.message || 'Cập nhật ảnh đại diện thành công!');
      setTimeout(() => setSaveMsg(null), 4000);
    } catch (err: unknown) {
      const e = err as { response?: { data?: { message?: string } } };
      setSaveErr(e.response?.data?.message || 'Không thể tải lên ảnh đại diện.');
    } finally {
      setUploadingAvatar(false);
    }
  }

  if (!user) {
    return (
      <div className="max-w-[1100px] mx-auto px-4 sm:px-6 lg:px-8 py-16 text-center space-y-3">
        <p className="text-base font-bold text-gray-800">Bạn cần đăng nhập để xem hồ sơ cá nhân</p>
        <Link
          to="/login"
          className="inline-block px-4 py-2 rounded-xl bg-[#0c2f68] text-white text-sm font-bold"
        >
          Đăng nhập ngay
        </Link>
      </div>
    );
  }

  const profileUser = reputation?.user;
  const displayName = profileUser?.full_name || user.fullName || 'Người chơi SportLink';
  const avatarUrl = user.avatarUrl || reputation?.user?.avatar_url || null;
  const score = Number(profileUser?.reputation_score ?? 5);
  const tier = profileUser?.reputation_tier || null;
  const tierInfo = tier ? TIER_INFO[tier] : null;
  const restrictedUntil = profileUser?.restricted_until || null;

  const totalBookings = bookings.length;
  const completedBookings = bookings.filter((b) => b.status === 'COMPLETED').length;
  const activeBookings = bookings.filter((b) =>
    ['HOLD', 'PENDING', 'CONFIRMED', 'CHECKED-IN', 'PLAYING'].includes(b.status)
  ).length;
  const totalPaid = bookings
    .filter((b) => b.status !== 'CANCELLED')
    .reduce((sum, b) => sum + Number(b.paid_amount || 0), 0);

  const recentBookings = [...bookings]
    .sort((a, b) => (b.booking_date || '').localeCompare(a.booking_date || ''))
    .slice(0, 5);

  return (
    <div className="max-w-[1100px] mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-5">
      {/* Thẻ hồ sơ */}
      <div className="bg-white rounded-3xl p-6 shadow-sm border border-gray-200/80 flex flex-col md:flex-row md:items-start justify-between gap-5">
        <div className="flex items-start gap-4">
          <div className="flex flex-col items-center gap-1.5 shrink-0">
            <div
              onClick={() => avatarInputRef.current?.click()}
              title="Bấm để đổi ảnh đại diện"
              className="relative group cursor-pointer"
            >
              {avatarUrl && !avatarError ? (
                <img
                  src={getAvatarUrl(avatarUrl)}
                  alt={displayName}
                  onError={() => setAvatarError(true)}
                  className="w-20 h-20 rounded-2xl object-cover border border-gray-200 group-hover:brightness-90 transition"
                />
              ) : (
                <div className="w-20 h-20 rounded-2xl bg-[#0c2f68] text-white text-3xl font-bold flex items-center justify-center group-hover:brightness-90 transition">
                  {displayName.trim().charAt(0).toUpperCase()}
                </div>
              )}
              <div className="absolute inset-0 rounded-2xl bg-black/35 opacity-0 group-hover:opacity-100 transition flex items-center justify-center">
                <Camera className="w-5 h-5 text-white" />
              </div>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  avatarInputRef.current?.click();
                }}
                aria-label="Đổi ảnh đại diện"
                className="absolute -bottom-1.5 -right-1.5 w-7 h-7 rounded-full bg-blue-600 hover:bg-blue-700 text-white border-2 border-white shadow-md flex items-center justify-center cursor-pointer transition"
              >
                <Camera className="w-3.5 h-3.5" />
              </button>
            </div>
            <button
              type="button"
              onClick={() => avatarInputRef.current?.click()}
              className="text-[11px] font-bold text-blue-600 hover:text-blue-700 hover:underline cursor-pointer"
            >
              Đổi ảnh
            </button>
            <input
              ref={avatarInputRef}
              type="file"
              accept="image/*"
              onChange={handleAvatarFileChange}
              className="hidden"
            />
          </div>
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl md:text-2xl font-extrabold text-gray-900">{displayName}</h1>
              <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-blue-50 text-blue-700 border border-blue-200">
                {(user.role || 'player').toUpperCase()}
              </span>
              {tierInfo && (
                <span
                  className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${tierInfo.cls}`}
                >
                  {tierInfo.label}
                </span>
              )}
            </div>
            <p className="inline-flex items-center gap-1.5 text-xs md:text-sm text-gray-600">
              <Mail className="w-3.5 h-3.5 text-gray-400" />
              {user.email}
            </p>
            <p className="text-xs text-gray-500">
              Điểm uy tín:{' '}
              <strong className="inline-flex items-center gap-1 text-amber-600">
                <Star className="w-3.5 h-3.5" />
                {score.toFixed(1)}/5
              </strong>{' '}
              • Hạng thành viên:{' '}
              <strong className="text-gray-700">
                {totalBookings >= 8
                  ? 'Kim cương'
                  : totalBookings >= 4
                    ? 'Vàng'
                    : totalBookings >= 2
                      ? 'Bạc'
                      : 'Đồng'}
              </strong>
            </p>
            {restrictedUntil && (
              <p className="inline-flex items-center gap-1.5 text-xs font-semibold text-rose-600">
                <Ban className="w-3.5 h-3.5" />
                Tài khoản đang bị hạn chế đặt sân đến {formatDateVi(restrictedUntil)}
              </p>
            )}
          </div>
        </div>

        <Link
          to="/bookings"
          className="self-start inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold"
        >
          <CalendarDays className="w-4 h-4" />
          Lịch đặt của tôi
        </Link>
      </div>

      {/* Chỉ số cá nhân */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <div className="bg-white rounded-2xl p-4 border border-gray-200/80">
          <p className="text-[11px] text-gray-500">Tổng lượt đặt sân</p>
          <p className="text-lg font-bold text-gray-800">{totalBookings} đơn</p>
        </div>
        <div className="bg-white rounded-2xl p-4 border border-gray-200/80">
          <p className="text-[11px] text-emerald-700">Đã hoàn thành</p>
          <p className="text-lg font-bold text-emerald-700">{completedBookings} đơn</p>
        </div>
        <div className="bg-white rounded-2xl p-4 border border-gray-200/80">
          <p className="text-[11px] text-blue-700">Đang giữ / sắp tới</p>
          <p className="text-lg font-bold text-blue-700">{activeBookings} đơn</p>
        </div>
        <div className="bg-white rounded-2xl p-4 border border-gray-200/80">
          <p className="text-[11px] text-amber-700">Tổng đã thanh toán</p>
          <p className="text-lg font-bold text-amber-700">{formatCurrency(totalPaid)}</p>
        </div>
      </div>

      {/* Cập nhật hồ sơ người chơi */}
      <form
        onSubmit={handleSaveProfile}
        className="bg-white rounded-3xl p-5 border border-gray-200/80 shadow-sm space-y-4"
      >
        <div>
          <h2 className="text-sm font-bold text-gray-900">Cập nhật Hồ sơ Người chơi</h2>
          <p className="text-[11px] text-gray-500 mt-0.5">
            Thông tin Họ tên và Số điện thoại thật được tự động điền sẵn khi bạn đặt sân hoặc tham
            gia cáp kèo.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <label className="block">
            <span className="text-xs font-semibold text-gray-700">Họ và tên</span>
            <input
              type="text"
              value={form.fullName}
              onChange={(e) => setForm({ ...form, fullName: e.target.value })}
              placeholder="Để trống nếu giữ nguyên tên hiện tại"
              className="mt-1 w-full rounded-xl border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </label>

          <label className="block">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-gray-700">Số điện thoại liên hệ</span>
              {form.phone.trim() ? (
                phoneValidation.valid && phoneValidation.carrier ? (
                  <span className="px-2 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-[10px] font-bold text-emerald-700">
                    {phoneValidation.carrier}
                  </span>
                ) : null
              ) : (
                <span className="px-2 py-0.5 rounded-full bg-amber-50 border border-amber-200 text-[10px] font-bold text-amber-700">
                  Chưa bổ sung SĐT thật
                </span>
              )}
            </div>
            <input
              type="tel"
              value={form.phone}
              onChange={(e) => setForm({ ...form, phone: e.target.value })}
              placeholder="Ví dụ: 0987654312"
              className="mt-1 w-full rounded-xl border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </label>

          <label className="block">
            <span className="text-xs font-semibold text-gray-700">Giới tính</span>
            <select
              value={form.gender}
              onChange={(e) => setForm({ ...form, gender: e.target.value })}
              className="mt-1 w-full rounded-xl border border-gray-300 px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
            >
              <option value="">Chưa chọn</option>
              <option value="MALE">{GENDER_LABEL.MALE}</option>
              <option value="FEMALE">{GENDER_LABEL.FEMALE}</option>
              <option value="OTHER">{GENDER_LABEL.OTHER}</option>
            </select>
          </label>

          <label className="block">
            <span className="text-xs font-semibold text-gray-700">Ngày sinh</span>
            <input
              type="date"
              value={form.dateOfBirth}
              onChange={(e) => setForm({ ...form, dateOfBirth: e.target.value })}
              className="mt-1 w-full rounded-xl border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </label>

          <label className="block md:col-span-2">
            <span className="text-xs font-semibold text-gray-700">Địa chỉ khu vực thường chơi</span>
            <input
              type="text"
              value={form.address}
              onChange={(e) => setForm({ ...form, address: e.target.value })}
              placeholder="Ví dụ: Phường Hiệp Phú, TP. Thủ Đức, TP.HCM"
              className="mt-1 w-full rounded-xl border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </label>
        </div>

        <div>
          <p className="text-xs font-semibold text-gray-700 mb-2">Các môn thể thao yêu thích</p>
          <div className="flex flex-wrap gap-2">
            {sports.length === 0 ? (
              <span className="text-xs text-gray-400">Đang tải danh mục môn thể thao...</span>
            ) : (
              sports.map((s) => {
                const active = form.favoriteSports.includes(s.sport_id);
                return (
                  <button
                    key={s.sport_id}
                    type="button"
                    onClick={() => toggleFavoriteSport(s.sport_id)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition-colors cursor-pointer ${
                      active
                        ? 'bg-blue-600 border-blue-600 text-white'
                        : 'bg-white border-gray-300 text-gray-600 hover:bg-gray-50'
                    }`}
                  >
                    {active ? (
                      <Check className="inline-block w-3 h-3 align-[-0.1em]" />
                    ) : (
                      <Plus className="inline-block w-3 h-3 align-[-0.1em]" />
                    )}{' '}
                    {s.sport_name}
                  </button>
                );
              })
            )}
          </div>
        </div>

        {saveErr && (
          <p className="inline-flex items-center gap-1.5 text-xs text-rose-600">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
            {saveErr}
          </p>
        )}
        {saveMsg && (
          <p className="inline-flex items-center gap-1.5 text-xs text-emerald-600">
            <Check className="w-3.5 h-3.5 shrink-0" />
            {saveMsg}
          </p>
        )}

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={saving}
            className="px-4 py-2.5 rounded-xl bg-[#0c2f68] hover:bg-[#0a2554] disabled:opacity-50 text-white text-xs font-bold cursor-pointer"
          >
            {saving ? 'Đang lưu...' : 'Lưu hồ sơ'}
          </button>
        </div>
      </form>

      {/* Bảo mật & Đặt lại mật khẩu qua Email OTP */}
      <form
        onSubmit={handleConfirmChangePassword}
        className="bg-white rounded-3xl p-5 border border-gray-200/80 shadow-sm space-y-4"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h2 className="inline-flex items-center gap-2 text-sm font-bold text-gray-900">
              <KeyRound className="w-4 h-4 text-blue-600" />
              <span>Bảo mật &amp; Đặt lại mật khẩu (Xác thực Email OTP)</span>
            </h2>
            <p className="text-[11px] text-gray-500 mt-0.5">
              Để đảm bảo an toàn, mọi thao tác đặt lại mật khẩu đều yêu cầu mã OTP 6 chữ số gửi về
              hộp thư <strong>{user.email}</strong>.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowPwd(!showPwd)}
            className="self-start sm:self-auto text-xs font-semibold text-blue-600 hover:underline cursor-pointer"
          >
            {showPwd ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
          </button>
        </div>

        <div
          className={`grid grid-cols-1 ${
            hasPassword ? 'md:grid-cols-3' : 'md:grid-cols-2'
          } gap-3`}
        >
          {hasPassword && (
            <label className="block">
              <span className="text-xs font-semibold text-gray-700">Mật khẩu hiện tại *</span>
              <input
                type={showPwd ? 'text' : 'password'}
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                placeholder="Nhập mật khẩu đang dùng"
                className="mt-1 w-full rounded-xl border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </label>
          )}

          <label className="block">
            <span className="text-xs font-semibold text-gray-700">Mật khẩu mới *</span>
            <input
              type={showPwd ? 'text' : 'password'}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="Tối thiểu 6 ký tự"
              className="mt-1 w-full rounded-xl border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </label>

          <label className="block">
            <span className="text-xs font-semibold text-gray-700">Xác nhận mật khẩu mới *</span>
            <input
              type={showPwd ? 'text' : 'password'}
              value={confirmNewPassword}
              onChange={(e) => setConfirmNewPassword(e.target.value)}
              placeholder="Nhập lại mật khẩu mới"
              className="mt-1 w-full rounded-xl border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </label>
        </div>

        {pwdOtpSent && (
          <div className="p-4 rounded-2xl bg-blue-50/60 border border-blue-200 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
              <span className="inline-flex items-center gap-1.5 font-bold text-blue-800">
                <MailCheck className="w-4 h-4 shrink-0" />
                <span>
                  Nhập mã OTP đã gửi tới {pwdMaskedEmail || user.email} (hạn {pwdExpiresMin} phút)
                </span>
              </span>
              <button
                type="button"
                disabled={pwdCooldown > 0 || sendingPwdOtp}
                onClick={handleSendChangePasswordOtp}
                className="inline-flex items-center gap-1 font-bold text-blue-600 hover:text-blue-700 disabled:text-gray-400 cursor-pointer disabled:cursor-not-allowed"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${sendingPwdOtp ? 'animate-spin' : ''}`} />
                <span>
                  {pwdCooldown > 0
                    ? `Gửi lại sau ${pwdCooldown}s`
                    : sendingPwdOtp
                      ? 'Đang gửi...'
                      : 'Gửi lại mã OTP'}
                </span>
              </button>
            </div>

            <div className="max-w-sm">
              <OtpInput value={pwdOtp} onChange={setPwdOtp} disabled={savingPwd} autoFocus />
            </div>
          </div>
        )}

        {pwdErr && (
          <p className="inline-flex items-center gap-1.5 text-xs text-rose-600">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
            {pwdErr}
          </p>
        )}
        {pwdMsg && (
          <p className="inline-flex items-center gap-1.5 text-xs text-emerald-600">
            <Check className="w-3.5 h-3.5 shrink-0" />
            {pwdMsg}
          </p>
        )}

        <div className="flex flex-wrap items-center justify-end gap-2.5">
          {!pwdOtpSent ? (
            <button
              type="button"
              disabled={sendingPwdOtp}
              onClick={handleSendChangePasswordOtp}
              className="px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-bold cursor-pointer"
            >
              {sendingPwdOtp ? 'Đang gửi mã OTP...' : 'Nhận mã OTP qua Email'}
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={() => {
                  setPwdOtpSent(false);
                  setPwdOtp('');
                  setPwdErr(null);
                }}
                className="px-3.5 py-2.5 rounded-xl border border-gray-300 hover:bg-gray-50 text-gray-700 text-xs font-semibold cursor-pointer"
              >
                Hủy
              </button>
              <button
                type="submit"
                disabled={savingPwd || pwdOtp.trim().length < 6}
                className="px-4 py-2.5 rounded-xl bg-[#0c2f68] hover:bg-[#0a2554] disabled:opacity-50 text-white text-xs font-bold cursor-pointer"
              >
                {savingPwd ? 'Đang xác thực & lưu...' : 'Xác nhận đặt lại mật khẩu'}
              </button>
            </>
          )}
        </div>
      </form>

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
        {/* Lịch sử điểm uy tín */}
        <div className="bg-white rounded-3xl p-5 border border-gray-200/80 shadow-sm">
          <h2 className="text-sm font-bold text-gray-900 mb-3">Biến động điểm uy tín</h2>
          {loading ? (
            <p className="text-xs text-gray-500">Đang tải...</p>
          ) : !reputation || reputation.history.length === 0 ? (
            <p className="text-xs text-gray-500">Chưa có biến động điểm uy tín nào.</p>
          ) : (
            <ul className="space-y-2">
              {reputation.history.map((h) => (
                <li
                  key={h.history_id}
                  className="flex items-start justify-between gap-3 border-b border-gray-100 pb-2 last:border-0 last:pb-0"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-gray-700">
                      {h.description || h.reason_code}
                    </p>
                    <p className="text-[11px] text-gray-400">
                      {new Date(h.created_at).toLocaleString('vi-VN')}
                    </p>
                  </div>
                  <span
                    className={`shrink-0 text-xs font-bold ${
                      Number(h.delta) >= 0 ? 'text-emerald-600' : 'text-rose-600'
                    }`}
                  >
                    {Number(h.delta) > 0 ? '+' : ''}
                    {Number(h.delta).toFixed(1)} <AppIcon icon={ArrowRight} />{' '}
                    {Number(h.score_after).toFixed(1)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* Đơn gần đây */}
        <div className="xl:col-span-2 bg-white rounded-3xl p-5 border border-gray-200/80 shadow-sm">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-sm font-bold text-gray-900">Đơn đặt sân gần đây</h2>
            <Link to="/bookings" className="text-xs font-bold text-blue-600 hover:underline">
              Xem tất cả <AppIcon icon={ArrowRight} />
            </Link>
          </div>
          {loading ? (
            <p className="text-xs text-gray-500">Đang tải...</p>
          ) : recentBookings.length === 0 ? (
            <div className="text-xs text-gray-500 space-y-2">
              <p>Bạn chưa có đơn đặt sân nào.</p>
              <Link to="/courts" className="inline-block font-bold text-blue-600 hover:underline">
                Tìm sân để đặt ngay <AppIcon icon={ArrowRight} />
              </Link>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-xs min-w-[560px]">
                <thead>
                  <tr className="bg-gray-50 text-gray-600 border-b border-gray-200">
                    <th className="p-2.5 text-left font-bold">Mã đơn</th>
                    <th className="p-2.5 text-left font-bold">Sân</th>
                    <th className="p-2.5 text-left font-bold">Ngày &amp; giờ</th>
                    <th className="p-2.5 text-right font-bold">Tổng tiền</th>
                    <th className="p-2.5 text-center font-bold">Trạng thái</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {recentBookings.map((b) => {
                    const badge = BOOKING_STATUS_BADGE[b.status] || {
                      label: b.status,
                      cls: 'bg-slate-100 text-slate-700',
                    };
                    return (
                      <tr key={b.booking_id} className="hover:bg-gray-50/70">
                        <td className="p-2.5 font-bold text-gray-700">#{b.booking_id}</td>
                        <td className="p-2.5">
                          <div className="font-semibold text-gray-800">{b.court_name}</div>
                          <div className="text-[11px] text-gray-400">
                            {b.facility_name || b.sport_name || ''}
                          </div>
                        </td>
                        <td className="p-2.5">
                          <div className="font-semibold text-blue-600">
                            {formatDateVi(b.booking_date)}
                          </div>
                          <div className="text-[11px] text-gray-500">
                            {b.start_time} - {b.end_time}
                          </div>
                        </td>
                        <td className="p-2.5 text-right font-bold text-gray-800">
                          {formatCurrency(b.total_price)}
                        </td>
                        <td className="p-2.5 text-center">
                          <span
                            className={`inline-block px-2 py-0.5 rounded-full text-[11px] font-bold ${badge.cls}`}
                          >
                            {badge.label}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {cropImageSrc && (
        <ImageCropModal
          isOpen={Boolean(cropImageSrc)}
          imageSrc={cropImageSrc}
          onClose={handleCloseCropModal}
          onConfirmCrop={handleConfirmCropAvatar}
          isProcessing={uploadingAvatar}
          initialAspect={1}
          initialShape="round"
        />
      )}
    </div>
  );
}
