import { useEffect, useState } from 'react';
import {
  Percent,
  CheckCircle2,
  Wallet,
  Scale,
  AlertCircle,
  Search,
  RefreshCw,
  Building2,
  Banknote,
  X,
} from 'lucide-react';
import {
  getOwnerFacilitiesApi,
  updateFacilityDepositRateApi,
  type FacilityItem,
} from '../facilities/facility.api';
import {
  getBookingReconciliationApi,
  settleRemainingBalanceApi,
  type BookingReconciliationItem,
  type BookingReconciliationResponse,
} from './booking.api';
import { formatCurrency } from '../../shared/utils/format';

const DEPOSIT_PRESETS = [0, 20, 30, 50, 100];

function getReconciliationBadge(state: BookingReconciliationItem['reconciliationState']) {
  switch (state) {
    case 'RECONCILED_PAID':
      return (
        <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-100 text-emerald-800">
          Đã tất toán · Khớp 100%
        </span>
      );
    case 'DEPOSIT_PAID_PENDING_BALANCE':
      return (
        <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-amber-100 text-amber-800">
          Đã cọc · Chờ thu phần còn lại
        </span>
      );
    case 'UNPAID':
      return (
        <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-slate-100 text-slate-700">
          Chưa thanh toán
        </span>
      );
    case 'REFUNDED':
      return (
        <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-purple-100 text-purple-800">
          Đã hoàn tiền
        </span>
      );
    case 'DISCREPANCY':
      return (
        <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-red-100 text-red-700">
          Cần kiểm tra lệch số dư
        </span>
      );
    default:
      return (
        <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-gray-100 text-gray-500">
          Đã hủy / Hết hạn
        </span>
      );
  }
}

export default function OwnerSettingsReconciliationPage() {
  const [activeTab, setActiveTab] = useState<'reconciliation' | 'deposit'>('reconciliation');
  const [facilities, setFacilities] = useState<FacilityItem[]>([]);
  const [rateDrafts, setRateDrafts] = useState<Record<number, number>>({});
  const [savingFacilityId, setSavingFacilityId] = useState<number | null>(null);

  const [reconciliation, setReconciliation] = useState<BookingReconciliationResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [stateFilter, setStateFilter] = useState<string>('ALL');
  const [facilityFilter, setFacilityFilter] = useState<string>('ALL');
  const [keyword, setKeyword] = useState('');
  const [toast, setToast] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Modal thu phần còn lại tại quầy
  const [settleTarget, setSettleTarget] = useState<BookingReconciliationItem | null>(null);
  const [settleForm, setSettleForm] = useState({
    amount: 0,
    paymentMethod: 'CASH' as 'CASH' | 'BANK_TRANSFER' | 'VIETQR' | 'MOMO' | 'VNPAY',
    note: '',
    markCompleted: false,
  });
  const [settling, setSettling] = useState(false);

  function showToast(type: 'success' | 'error', text: string) {
    setToast({ type, text });
    setTimeout(() => setToast(null), 4000);
  }

  async function loadAll() {
    setLoading(true);
    try {
      const [facs, recon] = await Promise.all([
        getOwnerFacilitiesApi(),
        getBookingReconciliationApi({
          facilityId: facilityFilter !== 'ALL' ? facilityFilter : undefined,
          reconciliationState: stateFilter !== 'ALL' ? stateFilter : undefined,
          keyword: keyword.trim() || undefined,
        }),
      ]);
      setFacilities(facs);
      const drafts: Record<number, number> = {};
      facs.forEach((f) => {
        drafts[f.facility_id] = Number(f.deposit_rate ?? 30);
      });
      setRateDrafts(drafts);
      setReconciliation(recon);
    } catch (err: unknown) {
      const eObj = err as { response?: { data?: { message?: string } } };
      showToast('error', eObj.response?.data?.message || 'Không thể tải dữ liệu đối soát & cài đặt cọc.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadAll();
  }, [stateFilter, facilityFilter]);

  async function handleSaveDepositRate(facilityId: number) {
    const rate = Number(rateDrafts[facilityId]);
    if (Number.isNaN(rate) || rate < 0 || rate > 100) {
      showToast('error', 'Tỷ lệ đặt cọc phải nằm trong khoảng 0% đến 100%.');
      return;
    }
    setSavingFacilityId(facilityId);
    try {
      await updateFacilityDepositRateApi(facilityId, rate);
      showToast('success', `Đã lưu tỷ lệ đặt cọc ${rate}% cho cơ sở!`);
      await loadAll();
    } catch (err: unknown) {
      const eObj = err as { response?: { data?: { message?: string } } };
      showToast('error', eObj.response?.data?.message || 'Không thể lưu tỷ lệ cọc.');
    } finally {
      setSavingFacilityId(null);
    }
  }

  function openSettleModal(item: BookingReconciliationItem) {
    setSettleTarget(item);
    setSettleForm({
      amount: item.outstandingBalance,
      paymentMethod: 'CASH',
      note: `Thu phần còn lại đơn ${item.bookingCode} tại quầy`,
      markCompleted: ['CHECKED-IN', 'PLAYING'].includes(item.bookingStatus),
    });
  }

  async function handleSubmitSettle(e: React.FormEvent) {
    e.preventDefault();
    if (!settleTarget) return;
    setSettling(true);
    try {
      const res = await settleRemainingBalanceApi(settleTarget.bookingId, settleForm);
      showToast('success', res.message || 'Đã thu tiền phần còn lại & đối soát thành công!');
      setSettleTarget(null);
      await loadAll();
    } catch (err: unknown) {
      const eObj = err as { response?: { data?: { message?: string } } };
      showToast('error', eObj.response?.data?.message || 'Không thể xác nhận thu tiền.');
    } finally {
      setSettling(false);
    }
  }

  const summary = reconciliation?.summary;
  const items = reconciliation?.items || [];

  return (
    <div className="space-y-6">
      {toast && (
        <div
          className={`fixed bottom-5 right-5 z-50 px-4 py-3 rounded-2xl shadow-xl text-sm font-semibold text-white flex items-center gap-2 ${
            toast.type === 'success' ? 'bg-emerald-600' : 'bg-red-600'
          }`}
        >
          <span>{toast.text}</span>
          <button type="button" onClick={() => setToast(null)} className="cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Header */}
      <div className="bg-white rounded-3xl border border-gray-200/80 p-6 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-blue-50 text-blue-700 text-xs font-bold mb-2">
            <Scale className="w-3.5 h-3.5" />
            <span>WBS 5.2.5 (S4-16) · Quản lý Tiền cọc, Tất toán & Đối soát</span>
          </div>
          <h1 className="text-2xl font-extrabold text-gray-900">
            Cài đặt Tỷ lệ Cọc & Đối soát Thanh toán
          </h1>
          <p className="text-sm text-gray-500 mt-1">
            Thiết lập tỷ lệ cọc trực tuyến theo từng cơ sở, thu phần tiền còn lại tại quầy và đối soát 100% giữa đơn đặt sân với giao dịch.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setActiveTab('reconciliation')}
            className={`px-4 py-2.5 rounded-xl text-sm font-bold flex items-center gap-1.5 transition cursor-pointer ${
              activeTab === 'reconciliation'
                ? 'bg-blue-600 text-white shadow-xs'
                : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
            }`}
          >
            <Scale className="w-4 h-4" />
            Đối soát & Thu phần còn lại
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('deposit')}
            className={`px-4 py-2.5 rounded-xl text-sm font-bold flex items-center gap-1.5 transition cursor-pointer ${
              activeTab === 'deposit'
                ? 'bg-blue-600 text-white shadow-xs'
                : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
            }`}
          >
            <Percent className="w-4 h-4" />
            Cấu hình tỷ lệ cọc ({facilities.length})
          </button>
        </div>
      </div>

      {/* ================= TAB 1: CẤU HÌNH TỶ LỆ CỌC ================= */}
      {activeTab === 'deposit' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {facilities.map((fac) => {
            const currentDraft = rateDrafts[fac.facility_id] ?? Number(fac.deposit_rate ?? 30);
            return (
              <div
                key={fac.facility_id}
                className="bg-white rounded-3xl border border-gray-200 p-6 shadow-xs space-y-4"
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <Building2 className="w-4 h-4 text-blue-600" />
                      <h3 className="text-base font-extrabold text-gray-900">{fac.name}</h3>
                    </div>
                    <p className="text-xs text-gray-500 mt-1">{fac.address}</p>
                  </div>
                  <span className="px-3 py-1 rounded-full text-xs font-extrabold bg-blue-50 text-blue-700 border border-blue-200">
                    Đang áp dụng: {Number(fac.deposit_rate ?? 30)}%
                  </span>
                </div>

                <div className="space-y-2.5">
                  <label className="block text-xs font-bold text-gray-700">
                    Chọn tỷ lệ đặt cọc online khi người chơi đặt sân (% tổng tiền sân):
                  </label>
                  <div className="flex flex-wrap gap-2">
                    {DEPOSIT_PRESETS.map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() =>
                          setRateDrafts((prev) => ({ ...prev, [fac.facility_id]: preset }))
                        }
                        className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition cursor-pointer ${
                          currentDraft === preset
                            ? 'bg-blue-600 text-white border-blue-600'
                            : 'bg-gray-50 text-gray-700 border-gray-200 hover:bg-gray-100'
                        }`}
                      >
                        {preset === 0
                          ? '0% (Không cọc)'
                          : preset === 100
                            ? '100% (Trả đủ)'
                            : `${preset}%`}
                      </button>
                    ))}
                  </div>

                  <div className="flex items-center gap-3 pt-1">
                    <div className="relative flex-1">
                      <input
                        type="number"
                        min={0}
                        max={100}
                        step={5}
                        value={currentDraft}
                        onChange={(e) =>
                          setRateDrafts((prev) => ({
                            ...prev,
                            [fac.facility_id]: Number(e.target.value),
                          }))
                        }
                        className="w-full px-3.5 py-2 pr-10 text-sm font-bold border border-gray-200 rounded-xl"
                      />
                      <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs font-bold text-gray-400">
                        %
                      </span>
                    </div>
                    <button
                      type="button"
                      disabled={savingFacilityId === fac.facility_id}
                      onClick={() => handleSaveDepositRate(fac.facility_id)}
                      className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold disabled:opacity-50 cursor-pointer"
                    >
                      {savingFacilityId === fac.facility_id ? 'Đang lưu...' : 'Lưu tỷ lệ cọc'}
                    </button>
                  </div>
                  <p className="text-[11px] text-gray-500">
                    Ví dụ đơn đặt sân 400.000đ: khách cọc online{' '}
                    <strong>{formatCurrency(Math.round(400000 * (currentDraft / 100)))}</strong>, phần còn lại thanh toán online hoặc tại quầy{' '}
                    <strong>{formatCurrency(Math.round(400000 * (1 - currentDraft / 100)))}</strong>.
                  </p>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* ================= TAB 2: ĐỐI SOÁT TIỀN CỌC & THU PHẦN CÒN LẠI ================= */}
      {activeTab === 'reconciliation' && (
        <div className="space-y-5">
          {/* 4 Thẻ KPI */}
          {summary && (
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="bg-white rounded-2xl border border-gray-200 p-4 shadow-xs">
                <div className="text-xs font-semibold text-gray-500">Tổng giá trị đơn hiệu lực</div>
                <div className="text-xl font-black text-gray-900 mt-1">
                  {formatCurrency(summary.totalBookingValue)}
                </div>
                <div className="text-[11px] text-gray-500 mt-1">{summary.totalBookings} đơn đặt sân</div>
              </div>
              <div className="bg-white rounded-2xl border border-emerald-200 p-4 shadow-xs">
                <div className="text-xs font-semibold text-emerald-700">Thực thu ròng (Cọc + Tất toán)</div>
                <div className="text-xl font-black text-emerald-700 mt-1">
                  {formatCurrency(summary.totalNetCollected)}
                </div>
                <div className="text-[11px] text-emerald-600 mt-1">
                  Cọc: {formatCurrency(summary.totalDepositCollected)} · Phần còn lại: {formatCurrency(summary.totalRemainingCollected)}
                </div>
              </div>
              <div className="bg-white rounded-2xl border border-amber-200 p-4 shadow-xs">
                <div className="text-xs font-semibold text-amber-700">Công nợ còn phải thu</div>
                <div className="text-xl font-black text-amber-700 mt-1">
                  {formatCurrency(summary.totalOutstanding)}
                </div>
                <div className="text-[11px] text-amber-700/80 mt-1">
                  {summary.depositPendingBalanceCount} đơn đã cọc · {summary.unpaidCount} đơn chưa trả
                </div>
              </div>
              <div className="bg-white rounded-2xl border border-blue-200 p-4 shadow-xs">
                <div className="text-xs font-semibold text-blue-700">Trạng thái đối soát</div>
                <div className="text-xl font-black text-blue-700 mt-1 flex items-center gap-1.5">
                  {summary.discrepancyCount === 0 ? (
                    <>
                      <CheckCircle2 className="w-5 h-5 text-emerald-600" />
                      <span>Khớp 100%</span>
                    </>
                  ) : (
                    <>
                      <AlertCircle className="w-5 h-5 text-red-600" />
                      <span>{summary.discrepancyCount} đơn lệch</span>
                    </>
                  )}
                </div>
                <div className="text-[11px] text-gray-500 mt-1">
                  {summary.reconciledPaidCount} đơn đã tất toán hoàn chỉnh
                </div>
              </div>
            </div>
          )}

          {/* Bộ lọc */}
          <div className="bg-white rounded-2xl border border-gray-200 p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={keyword}
                  onChange={(e) => setKeyword(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && loadAll()}
                  placeholder="Tìm mã đơn #SPL-, tên khách, SĐT..."
                  className="pl-9 pr-3 py-2 text-xs border border-gray-200 rounded-xl w-60"
                />
              </div>
              <select
                value={facilityFilter}
                onChange={(e) => setFacilityFilter(e.target.value)}
                className="px-3 py-2 text-xs border border-gray-200 rounded-xl bg-white"
              >
                <option value="ALL">Tất cả cơ sở</option>
                {facilities.map((f) => (
                  <option key={f.facility_id} value={String(f.facility_id)}>
                    {f.name} (Cọc {Number(f.deposit_rate ?? 30)}%)
                  </option>
                ))}
              </select>
              <select
                value={stateFilter}
                onChange={(e) => setStateFilter(e.target.value)}
                className="px-3 py-2 text-xs border border-gray-200 rounded-xl bg-white"
              >
                <option value="ALL">Tất cả trạng thái đối soát</option>
                <option value="DEPOSIT_PAID_PENDING_BALANCE">Đã cọc · Chờ thu phần còn lại</option>
                <option value="RECONCILED_PAID">Đã tất toán · Khớp 100%</option>
                <option value="UNPAID">Chưa thanh toán</option>
                <option value="REFUNDED">Đã hoàn tiền</option>
              </select>
            </div>
            <button
              type="button"
              onClick={loadAll}
              className="px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" /> Làm mới đối soát
            </button>
          </div>

          {/* Bảng đối soát */}
          <div className="bg-white rounded-3xl border border-gray-200 shadow-xs overflow-hidden">
            {loading ? (
              <div className="p-10 text-center text-sm text-gray-500">Đang tổng hợp dữ liệu đối soát...</div>
            ) : items.length === 0 ? (
              <div className="p-10 text-center text-sm text-gray-500">Không có đơn đặt sân nào khớp bộ lọc.</div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="bg-gray-50 text-gray-500 uppercase">
                    <tr>
                      <th className="py-3 px-4 text-left">Đơn & Khách hàng</th>
                      <th className="py-3 px-4 text-left">Sân & Lịch</th>
                      <th className="py-3 px-4 text-right">Tổng tiền</th>
                      <th className="py-3 px-4 text-right">Tỷ lệ cọc</th>
                      <th className="py-3 px-4 text-right">Đã thu (Cọc / Còn lại)</th>
                      <th className="py-3 px-4 text-right">Còn phải thu</th>
                      <th className="py-3 px-4 text-center">Đối soát</th>
                      <th className="py-3 px-4 text-right">Thao tác</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {items.map((item) => (
                      <tr key={item.bookingId} className="hover:bg-blue-50/20">
                        <td className="py-3 px-4">
                          <div className="font-extrabold text-gray-900">{item.bookingCode}</div>
                          <div className="text-gray-600">{item.playerName}</div>
                          {item.playerPhone && <div className="text-[11px] text-gray-400">{item.playerPhone}</div>}
                        </td>
                        <td className="py-3 px-4">
                          <div className="font-bold text-gray-800">{item.courtName}</div>
                          <div className="text-[11px] text-gray-500">
                            {item.bookingDate} · {item.startTime}-{item.endTime}
                          </div>
                        </td>
                        <td className="py-3 px-4 text-right font-bold text-gray-900">
                          {formatCurrency(item.totalPrice)}
                        </td>
                        <td className="py-3 px-4 text-right">
                          <span className="font-bold text-blue-700">{item.depositRate}%</span>
                          <div className="text-[10px] text-gray-400">
                            ({formatCurrency(item.expectedDeposit)})
                          </div>
                        </td>
                        <td className="py-3 px-4 text-right">
                          <div className="font-bold text-emerald-700">
                            {formatCurrency(item.netCollected)}
                          </div>
                          <div className="text-[10px] text-gray-500">
                            {item.transactionCount} giao dịch
                          </div>
                        </td>
                        <td className="py-3 px-4 text-right font-extrabold">
                          <span className={item.outstandingBalance > 0 ? 'text-amber-700' : 'text-emerald-600'}>
                            {formatCurrency(item.outstandingBalance)}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-center">
                          {getReconciliationBadge(item.reconciliationState)}
                        </td>
                        <td className="py-3 px-4 text-right">
                          {item.outstandingBalance > 0 &&
                          !['CANCELLED', 'EXPIRED', 'NO-SHOW'].includes(item.bookingStatus) ? (
                            <button
                              type="button"
                              onClick={() => openSettleModal(item)}
                              className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Banknote className="w-3.5 h-3.5" />
                              Thu phần còn lại
                            </button>
                          ) : (
                            <span className="text-[11px] text-gray-400">—</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Modal Thu phần tiền còn lại tại quầy (S4-16) */}
      {settleTarget && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-md w-full p-6 shadow-2xl border border-gray-100">
            <div className="flex items-center justify-between pb-3 border-b border-gray-100">
              <h2 className="text-base font-extrabold text-gray-900 flex items-center gap-2">
                <Wallet className="w-5 h-5 text-emerald-600" />
                Thu phần còn lại đơn {settleTarget.bookingCode}
              </h2>
              <button type="button" onClick={() => setSettleTarget(null)} className="p-1.5 rounded-xl hover:bg-gray-100 cursor-pointer">
                <X className="w-4 h-4 text-gray-500" />
              </button>
            </div>
            <form onSubmit={handleSubmitSettle} className="space-y-4 mt-4">
              <div className="bg-slate-50 rounded-2xl p-3.5 text-xs space-y-1">
                <div className="flex justify-between">
                  <span className="text-gray-500">Tổng giá trị đơn:</span>
                  <strong className="text-gray-900">{formatCurrency(settleTarget.totalPrice)}</strong>
                </div>
                <div className="flex justify-between">
                  <span className="text-gray-500">Đã cọc / thanh toán trước:</span>
                  <strong className="text-emerald-700">{formatCurrency(settleTarget.netCollected)}</strong>
                </div>
                <div className="flex justify-between pt-1 border-t border-slate-200">
                  <span className="font-bold text-gray-700">Số tiền còn lại cần thu:</span>
                  <strong className="text-amber-700 text-sm">
                    {formatCurrency(settleTarget.outstandingBalance)}
                  </strong>
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">Số tiền thu đợt này (VNĐ) *</label>
                <input
                  type="number"
                  min={1000}
                  max={settleTarget.outstandingBalance}
                  required
                  value={settleForm.amount}
                  onChange={(e) => setSettleForm({ ...settleForm, amount: Number(e.target.value) })}
                  className="w-full px-3.5 py-2.5 text-sm font-extrabold border border-gray-200 rounded-xl"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">Phương thức thu tại quầy</label>
                <select
                  value={settleForm.paymentMethod}
                  onChange={(e) =>
                    setSettleForm({
                      ...settleForm,
                      paymentMethod: e.target.value as typeof settleForm.paymentMethod,
                    })
                  }
                  className="w-full px-3 py-2.5 text-sm border border-gray-200 rounded-xl bg-white"
                >
                  <option value="CASH">Tiền mặt tại quầy (CASH)</option>
                  <option value="BANK_TRANSFER">Chuyển khoản ngân hàng</option>
                  <option value="VIETQR">Quét mã VietQR tại quầy</option>
                  <option value="MOMO">Ví MoMo</option>
                  <option value="VNPAY">VNPay</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">Ghi chú đối soát</label>
                <input
                  type="text"
                  value={settleForm.note}
                  onChange={(e) => setSettleForm({ ...settleForm, note: e.target.value })}
                  className="w-full px-3.5 py-2 text-xs border border-gray-200 rounded-xl"
                />
              </div>

              <label className="flex items-center gap-2 text-xs text-gray-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={settleForm.markCompleted}
                  onChange={(e) => setSettleForm({ ...settleForm, markCompleted: e.target.checked })}
                  className="rounded border-gray-300"
                />
                <span>Đồng thời chuyển trạng thái đơn sang Hoàn thành (COMPLETED)</span>
              </label>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setSettleTarget(null)}
                  className="px-4 py-2 rounded-xl bg-gray-100 text-gray-700 text-xs font-bold cursor-pointer"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  disabled={settling}
                  className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold disabled:opacity-50 cursor-pointer"
                >
                  {settling ? 'Đang ghi nhận...' : 'Xác nhận thu & Đối soát'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
