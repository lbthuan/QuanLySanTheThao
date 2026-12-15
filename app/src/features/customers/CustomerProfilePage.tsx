import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import {
  fetchCustomerHistoryApi,
  type CustomerBookingHistoryItem,
  type CustomerHistoryResponse,
  type CustomerSegment,
} from './customer.api';
import { reputationApi, type UserReputationData } from '../reputation/reputationApi';
import { ViolationReportModal } from '../reputation/ViolationReportModal';
import { useAuthStore } from '../../shared/stores/authStore';
import { getAllSportsApi, type SportItem } from '../sports/sport.api';
import { AlertTriangle, Ban, CalendarDays, Check, ChevronLeft, ClipboardList, Flag, Mail, Phone, Star, User, type LucideIcon } from 'lucide-react';
import { formatCurrency } from '../../shared/utils/format';
import AppIcon from '../../shared/components/AppIcon';
import { ArrowRight } from 'lucide-react';

const SEGMENT_LABEL: Record<CustomerSegment, { label: string; cls: string }> = {
  VIP: { label: 'Khách VIP / Thân thiết', cls: 'bg-purple-50 text-purple-700 border-purple-200' },
  REGULAR: { label: 'Khách quen', cls: 'bg-blue-50 text-blue-700 border-blue-200' },
  NEW: { label: 'Khách mới', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  WARNING: { label: 'Cần lưu ý', cls: 'bg-amber-50 text-amber-700 border-amber-200' },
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
  'NO-SHOW': { label: 'Bỏ kèo (No-show)', cls: 'bg-slate-200 text-slate-700' },
};

const TIER_LABEL: Record<string, string> = {
  EXCELLENT: 'Rất uy tín',
  GOOD: 'Uy tín tốt',
  WARNING: 'Cần cải thiện',
  RESTRICTED: 'Đang bị hạn chế',
};

const GENDER_LABEL: Record<string, string> = { MALE: 'Nam', FEMALE: 'Nữ', OTHER: 'Khác' };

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

function isUpcoming(b: CustomerBookingHistoryItem): boolean {
  const now = new Date();
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(
    now.getDate()
  ).padStart(2, '0')}`;
  if (b.bookingDate > today) return true;
  if (b.bookingDate < today) return false;
  return ['HOLD', 'PENDING', 'CONFIRMED', 'CHECKED-IN', 'PLAYING'].includes(b.status);
}

/**
 * Hồ sơ khách hàng dành cho Chủ sân / Nhân viên: thông tin cá nhân & môn yêu thích
 * do người chơi cung cấp, lịch sắp tới, lịch sử đặt sân và báo cáo vi phạm.
 */
export default function CustomerProfilePage() {
  const { customerId } = useParams();
  const navigate = useNavigate();
  const { user } = useAuthStore();
  const isStaff = (user?.role || '').toLowerCase() === 'staff';
  const listPath = isStaff ? '/staff/players' : '/owner/players';

  const id = Number(customerId);

  const [data, setData] = useState<CustomerHistoryResponse | null>(null);
  const [reputation, setReputation] = useState<UserReputationData | null>(null);
  const [sports, setSports] = useState<SportItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showReport, setShowReport] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'INFO' | 'UPCOMING' | 'HISTORY' | 'REPUTATION'>('INFO');

  useEffect(() => {
    getAllSportsApi()
      .then((list) => setSports(Array.isArray(list) ? list : []))
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!id) {
      setError('Mã khách hàng không hợp lệ.');
      setLoading(false);
      return;
    }

    let cancelled = false;
    setLoading(true);
    setError(null);
    setReputation(null);

    fetchCustomerHistoryApi(id)
      .then((res) => {
        if (cancelled) return;
        setData(res);
        const linkedUserId = res?.customer?.userId;
        if (linkedUserId) {
          reputationApi
            .getUserReputation(linkedUserId)
            .then((rep) => {
              if (!cancelled) setReputation(rep);
            })
            .catch(() => {});
        }
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        const e = err as { response?: { data?: { message?: string } } };
        setData(null);
        setError(
          e.response?.data?.message ||
            'Không thể tải hồ sơ khách hàng này. Khách có thể không còn đơn đặt sân tại cơ sở của bạn.'
        );
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [id]);

  if (loading) {
    return (
      <div className="flex-1 flex items-center justify-center p-12 text-sm text-slate-500">
        Đang tải hồ sơ khách hàng...
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="flex-1 flex flex-col gap-4">
        <button
          type="button"
          onClick={() => navigate(listPath)}
          className="self-start inline-flex items-center gap-1 text-xs font-semibold text-slate-500 hover:text-blue-600 cursor-pointer"
        >
          <ChevronLeft className="w-3.5 h-3.5" />
          Quay lại danh sách khách hàng
        </button>
        <div className="flex items-center gap-2 bg-rose-50 border border-rose-200 text-rose-700 rounded-2xl px-4 py-6 text-sm">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          {error || 'Không tìm thấy khách hàng.'}
        </div>
      </div>
    );
  }

  const customer = data.customer;
  const segment = SEGMENT_LABEL[customer.segment] || SEGMENT_LABEL.NEW;
  const avatarUrl = reputation?.user?.avatar_url || customer.avatarUrl || null;
  const tier = reputation?.user?.reputation_tier || null;
  const restrictedUntil = reputation?.user?.restricted_until || null;
  const canReport = Boolean(customer.userId);

  const upcomingBookings = data.bookings.filter(isUpcoming);
  const completedBookings = data.bookings.filter((b) => b.status === 'COMPLETED');

  const favoriteSportNames = (customer.favoriteSports || []).map(
    (sid) => sports.find((s) => s.sport_id === sid)?.sport_name || `Môn #${sid}`
  );

  // Chỉ hiển thị những thông tin người chơi đã cung cấp, bỏ qua các trường còn trống
  const personalFields: { label: string; value: string }[] = [
    customer.gender
      ? { label: 'Giới tính', value: GENDER_LABEL[customer.gender] || customer.gender }
      : null,
    customer.dateOfBirth
      ? { label: 'Ngày sinh', value: formatDateVi(customer.dateOfBirth) }
      : null,
    customer.address ? { label: 'Địa chỉ khu vực thường chơi', value: customer.address } : null,
  ].filter(Boolean) as { label: string; value: string }[];

  const tabs: { key: typeof activeTab; label: string; icon: LucideIcon }[] = [
    { key: 'INFO', label: 'Thông tin cá nhân & Môn yêu thích', icon: User },
    { key: 'UPCOMING', label: `Lịch sắp tới (${upcomingBookings.length})`, icon: CalendarDays },
    { key: 'HISTORY', label: `Lịch sử đặt sân (${data.bookings.length})`, icon: ClipboardList },
    { key: 'REPUTATION', label: 'Điểm uy tín', icon: Star },
  ];

  function renderBookingRow(b: CustomerBookingHistoryItem) {
    const badge = BOOKING_STATUS_BADGE[b.status] || {
      label: b.status,
      cls: 'bg-slate-100 text-slate-700',
    };
    return (
      <tr key={b.bookingId} className="hover:bg-slate-50/70">
        <td className="p-3 font-bold text-slate-700">#{b.bookingId}</td>
        <td className="p-3">
          <div className="font-semibold text-slate-800">{b.courtName}</div>
          <div className="text-[11px] text-slate-400">
            {b.facilityName || b.sportName || ''}
          </div>
        </td>
        <td className="p-3">
          <div className="font-semibold text-blue-600">{formatDateVi(b.bookingDate)}</div>
          <div className="text-[11px] text-slate-500">
            {b.startTime} - {b.endTime}
          </div>
        </td>
        <td className="p-3 text-right font-bold text-slate-800">{formatCurrency(b.totalPrice)}</td>
        <td className="p-3 text-right text-slate-600">{formatCurrency(b.paidAmount)}</td>
        <td className="p-3 text-center">
          <span className={`inline-block px-2 py-0.5 rounded-full text-[11px] font-bold ${badge.cls}`}>
            {badge.label}
          </span>
        </td>
      </tr>
    );
  }

  return (
    <div className="flex-1 flex flex-col gap-3">
      {toast && (
        <div className="fixed top-5 right-5 z-50 flex items-center gap-2 bg-emerald-600 text-white px-4 py-3 rounded-2xl shadow-xl text-sm font-medium">
          <Check className="w-4 h-4" />
          {toast}
        </div>
      )}

      <button
        type="button"
        onClick={() => navigate(listPath)}
        className="self-start inline-flex items-center gap-1 text-xs font-semibold text-slate-500 hover:text-blue-600 cursor-pointer"
      >
        <ChevronLeft className="w-3.5 h-3.5" />
        Quay lại danh sách khách hàng
      </button>

      {/* Thẻ hồ sơ (giống trang hồ sơ cá nhân của người chơi) */}
      <div className="bg-white rounded-2xl shadow-sm border border-slate-200/80 overflow-hidden">
        <div className="h-20 bg-[#0b3b8c]" />
        <div className="px-5 pb-4">
          <div className="flex flex-col md:flex-row md:items-start justify-between gap-4">
            <div className="flex items-start gap-4 -mt-10">
              {avatarUrl ? (
                <img
                  src={getAvatarUrl(avatarUrl)}
                  alt={customer.fullName}
                  className="w-24 h-24 rounded-full object-cover border-4 border-white shadow-md bg-white"
                />
              ) : (
                <div className="w-24 h-24 rounded-full bg-[#0b3b8c] text-white text-3xl font-bold flex items-center justify-center border-4 border-white shadow-md">
                  {(customer.fullName || 'K')[0].toUpperCase()}
                </div>
              )}
              <div className="pt-11 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h1 className="text-xl md:text-2xl font-extrabold text-slate-900">
                    {customer.fullName}
                  </h1>
                  <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-blue-50 text-blue-700 border border-blue-200 uppercase">
                    {customer.userId ? 'PLAYER' : 'GUEST'}
                  </span>
                  <span className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${segment.cls}`}>
                    {segment.label}
                  </span>
                  {customer.status === 'LOCKED' && (
                    <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-rose-50 text-rose-700 border border-rose-200">
                      ĐÃ KHÓA
                    </span>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs md:text-sm text-slate-600">
                  {customer.email && (
                    <span className="inline-flex items-center gap-1.5">
                      <Mail className="w-3.5 h-3.5 text-slate-400" />
                      {customer.email}
                    </span>
                  )}
                  {customer.phone && (
                    <span className="inline-flex items-center gap-1.5">
                      <Phone className="w-3.5 h-3.5 text-slate-400" />
                      <strong className="text-slate-800">{customer.phone}</strong>
                    </span>
                  )}
                </div>
                {restrictedUntil && (
                  <p className="inline-flex items-center gap-1.5 text-xs font-semibold text-rose-600">
                    <Ban className="w-3.5 h-3.5" />
                    Đang bị hạn chế đặt sân đến {formatDateVi(restrictedUntil)}
                  </p>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 md:pt-3">
              <button
                type="button"
                disabled={!canReport}
                onClick={() => setShowReport(true)}
                title={
                  customer.userId
                    ? 'Gửi báo cáo vi phạm cho người chơi này'
                    : 'Khách vãng lai chưa có tài khoản nên chưa thể gửi báo cáo vi phạm'
                }
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:bg-slate-300 disabled:cursor-not-allowed text-white text-xs font-bold cursor-pointer"
              >
                <Flag className="w-3.5 h-3.5" />
                Báo cáo vi phạm
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Chỉ số tổng hợp */}
      <div className="grid grid-cols-2 xl:grid-cols-4 gap-2.5">
        <div className="bg-white rounded-xl px-3.5 py-2.5 border border-slate-200/80">
          <p className="text-[11px] font-medium text-slate-500">Tổng số lượt đặt sân</p>
          <p className="text-lg font-bold text-slate-800">
            {data.bookings.length}
            <span className="ml-1 text-[11px] font-normal text-slate-400">lượt</span>
          </p>
        </div>
        <div className="bg-white rounded-xl px-3.5 py-2.5 border border-slate-200/80">
          <p className="text-[11px] font-medium text-slate-500">Lịch thi đấu sắp tới</p>
          <p className="text-lg font-bold text-blue-600">
            {upcomingBookings.length}
            <span className="ml-1 text-[11px] font-normal text-slate-400">trận</span>
          </p>
        </div>
        <div className="bg-white rounded-xl px-3.5 py-2.5 border border-slate-200/80">
          <p className="text-[11px] font-medium text-slate-500">Trận đã hoàn thành</p>
          <p className="text-lg font-bold text-emerald-600">
            {completedBookings.length}
            <span className="ml-1 text-[11px] font-normal text-slate-400">trận</span>
          </p>
        </div>
        <div className="bg-white rounded-xl px-3.5 py-2.5 border border-slate-200/80">
          <p className="text-[11px] font-medium text-slate-500">Tổng chi tiêu đặt sân</p>
          <p className="text-lg font-bold text-indigo-600">{formatCurrency(customer.totalSpent)}</p>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap items-center gap-2">
        {tabs.map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => setActiveTab(t.key)}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold border transition-colors cursor-pointer ${
              activeTab === t.key
                ? 'bg-blue-600 border-blue-600 text-white shadow-sm'
                : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
            }`}
          >
            <t.icon className="w-3.5 h-3.5" />
            {t.label}
          </button>
        ))}
      </div>

      <div className="bg-white rounded-2xl p-4 border border-slate-200/80 shadow-sm">
        {activeTab === 'INFO' && (
          <div className="space-y-4">
            <h2 className="text-base font-bold text-slate-900">Thông tin cá nhân</h2>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-x-4 gap-y-3 text-xs">
              <div>
                <p className="text-slate-500">Họ và tên</p>
                <p className="font-semibold text-slate-800 mt-0.5">{customer.fullName}</p>
              </div>
              {customer.phone && (
                <div>
                  <p className="text-slate-500">Số điện thoại liên hệ</p>
                  <p className="font-semibold text-slate-800 mt-0.5">{customer.phone}</p>
                </div>
              )}
              {personalFields.map((f) => (
                <div key={f.label} className={f.label === 'Địa chỉ khu vực thường chơi' ? 'md:col-span-2' : ''}>
                  <p className="text-slate-500">{f.label}</p>
                  <p className="font-semibold text-slate-800 mt-0.5">{f.value}</p>
                </div>
              ))}
            </div>

            {favoriteSportNames.length > 0 && (
              <div>
                <p className="text-xs font-semibold text-slate-700 mb-2">
                  Các môn thể thao yêu thích
                </p>
                <div className="flex flex-wrap gap-2">
                  {favoriteSportNames.map((name) => (
                    <span
                      key={name}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-blue-50 text-blue-700 border border-blue-200"
                    >
                      <Check className="w-3 h-3" />
                      {name}
                    </span>
                  ))}
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-x-4 gap-y-3 text-xs pt-3.5 border-t border-slate-100">
              <div>
                <p className="text-slate-500">Mã khách hàng</p>
                <p className="font-semibold text-slate-800 mt-0.5">#{customer.id}</p>
              </div>
              <div>
                <p className="text-slate-500">Khách từ</p>
                <p className="font-semibold text-slate-800 mt-0.5">
                  {formatDateVi(customer.createdAt)}
                </p>
              </div>
              <div>
                <p className="text-slate-500">Điểm uy tín</p>
                <p className="inline-flex items-center gap-1 font-semibold text-amber-600 mt-0.5">
                  <Star className="w-3.5 h-3.5" />
                  {customer.reputationScore.toFixed(1)}/5
                  {tier ? ` • ${TIER_LABEL[tier] || tier}` : ''}
                </p>
              </div>
              <div>
                <p className="text-slate-500">Hủy / Bỏ kèo</p>
                <p className="font-semibold text-rose-600 mt-0.5">
                  {customer.cancelledBookings} / {customer.noShowCount}
                </p>
              </div>
            </div>
          </div>
        )}

        {activeTab === 'UPCOMING' && (
          <div>
            <h2 className="text-base font-bold text-slate-900 mb-3">
              Lịch sắp tới ({upcomingBookings.length})
            </h2>
            {upcomingBookings.length === 0 ? (
              <p className="text-xs text-slate-500">Khách hàng không có lịch đặt sân sắp tới.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-xs min-w-[640px]">
                  <thead>
                    <tr className="bg-slate-50 text-slate-600 border-b border-slate-200">
                      <th className="p-3 text-left font-bold">Mã đơn</th>
                      <th className="p-3 text-left font-bold">Sân</th>
                      <th className="p-3 text-left font-bold">Ngày & giờ</th>
                      <th className="p-3 text-right font-bold">Tổng tiền</th>
                      <th className="p-3 text-right font-bold">Đã trả</th>
                      <th className="p-3 text-center font-bold">Trạng thái</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {upcomingBookings.map(renderBookingRow)}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {activeTab === 'HISTORY' && (
          <div>
            <h2 className="text-base font-bold text-slate-900 mb-3">
              Lịch sử đặt sân tại cơ sở của bạn ({data.bookings.length})
            </h2>
            {data.bookings.length === 0 ? (
              <p className="text-xs text-slate-500">Khách hàng chưa có đơn đặt sân nào.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-xs min-w-[640px]">
                  <thead>
                    <tr className="bg-slate-50 text-slate-600 border-b border-slate-200">
                      <th className="p-3 text-left font-bold">Mã đơn</th>
                      <th className="p-3 text-left font-bold">Sân</th>
                      <th className="p-3 text-left font-bold">Ngày & giờ</th>
                      <th className="p-3 text-right font-bold">Tổng tiền</th>
                      <th className="p-3 text-right font-bold">Đã trả</th>
                      <th className="p-3 text-center font-bold">Trạng thái</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {data.bookings.map(renderBookingRow)}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {activeTab === 'REPUTATION' && (
          <div>
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-base font-bold text-slate-900">Điểm uy tín & Lịch sử</h2>
              <span className="inline-flex items-center gap-1 text-xs font-bold text-amber-600">
                <Star className="w-3.5 h-3.5" />
                {customer.reputationScore.toFixed(1)}/5
                {tier ? ` • ${TIER_LABEL[tier] || tier}` : ''}
              </span>
            </div>
            {!reputation || reputation.history.length === 0 ? (
              <p className="text-xs text-slate-500">Chưa có biến động điểm uy tín nào.</p>
            ) : (
              <ul className="space-y-2">
                {reputation.history.map((h) => (
                  <li
                    key={h.history_id}
                    className="flex items-start justify-between gap-3 border-b border-slate-100 pb-2 last:border-0 last:pb-0"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-slate-700">
                        {h.description || h.reason_code}
                      </p>
                      <p className="text-[11px] text-slate-400">
                        {new Date(h.created_at).toLocaleString('vi-VN')}
                      </p>
                    </div>
                    <span
                      className={`shrink-0 text-xs font-bold ${
                        Number(h.delta) >= 0 ? 'text-emerald-600' : 'text-rose-600'
                      }`}
                    >
                      {Number(h.delta) > 0 ? '+' : ''}
                      {Number(h.delta).toFixed(1)} <AppIcon icon={ArrowRight} /> {Number(h.score_after).toFixed(1)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>

      {customer.userId && (
        <ViolationReportModal
          isOpen={showReport}
          onClose={() => setShowReport(false)}
          reportedUserId={customer.userId}
          reportedUserName={customer.fullName}
          referenceType="CUSTOMER"
          referenceId={customer.id}
          onSuccess={() => {
            setToast(`Đã gửi báo cáo vi phạm cho ${customer.fullName}.`);
            setTimeout(() => setToast(null), 4000);
          }}
        />
      )}
    </div>
  );
}
