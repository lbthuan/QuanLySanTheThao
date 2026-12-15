import { useState, useEffect } from 'react';
import { useSearchParams, Link, useNavigate } from 'react-router';
import { fetchCourts, type CourtItem } from './court.api';
import { getAllSportsApi } from '../sports/sport.api';
import { formatCurrency } from '../../shared/utils/format';
import { getCourtImage } from '../../shared/utils/media';
import {
  getCourtAvailabilityApi,
  getBookingQuoteApi,
  type CourtAvailabilityResponse,
  type BookingQuoteResponse,
} from '../booking/booking.api';
import OpenOpponentMatchesSection from '../booking/OpenOpponentMatchesSection';
import { useBookingCartStore } from '../../shared/stores/bookingCartStore';
import { useAuthStore } from '../../shared/stores/authStore';
import {
  isPastBookingSlot,
  getLocalTodayIso,
  getInitialBookingTimes,
  BOOKING_START_TIMES,
  BOOKING_END_TIMES,
  timeToMinutes,
} from '../../shared/utils/bookingTime';
import AppIcon from '../../shared/components/AppIcon';
import { AlertTriangle, ArrowLeft, ArrowRight, Building2, Check, Clock, CreditCard, Goal, HelpCircle, Landmark, MapPin, RotateCcw, ShoppingCart, Star, Wrench, X } from 'lucide-react';
import { flyToCart } from '../../shared/utils/flyToCart';

// Số sân hiển thị trên mỗi trang danh sách sân
const COURT_PAGE_SIZE = 24;

export default function CourtListPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const { user } = useAuthStore();

  const [keyword, setKeyword] = useState(searchParams.get('keyword') || '');
  const [selectedSport, setSelectedSport] = useState(searchParams.get('sport_id') || 'ALL');
  const [sports, setSports] = useState<{ id: number; name: string }[]>([]);
  const [courts, setCourts] = useState<CourtItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [currentPage, setCurrentPage] = useState(1);

  // Hướng dẫn thao tác đặt sân (mở từ nút dấu hỏi ở tiêu đề)
  const [showGuide, setShowGuide] = useState(false);

  // Modal đặt sân nhanh
  const [bookingCourt, setBookingCourt] = useState<CourtItem | null>(null);
  const [bookingDate, setBookingDate] = useState(() => getLocalTodayIso());
  const [bookingStartTime, setBookingStartTime] = useState(() => getInitialBookingTimes(getLocalTodayIso()).startTime);
  const [bookingEndTime, setBookingEndTime] = useState(() => getInitialBookingTimes(getLocalTodayIso()).endTime);
  const [courtAvailability, setCourtAvailability] = useState<CourtAvailabilityResponse | null>(null);
  const [bookingQuote, setBookingQuote] = useState<BookingQuoteResponse | null>(null);

  // Báo giá chỉ dùng khi khớp đúng sân/ngày/khung giờ đang chọn (tránh hiển thị giá của lần chọn trước)
  const bookingQuoteKey = bookingCourt
    ? `${bookingCourt.court_id}|${bookingDate}|${bookingStartTime}|${bookingEndTime}`
    : '';
  const [appliedQuoteKey, setAppliedQuoteKey] = useState('');
  const activeQuote: BookingQuoteResponse | null =
    bookingQuote && appliedQuoteKey === bookingQuoteKey ? bookingQuote : null;
  const [bookingErrorMsg, setBookingErrorMsg] = useState<string | null>(null);


  // Mở modal đặt sân và tự động chọn khung giờ tương lai gần nhất
  function handleOpenBooking(court: CourtItem) {
    if ((court.status || 'ACTIVE').toUpperCase() === 'MAINTENANCE') {
      alert(`Sân "${court.court_name}" hiện đang trong trạng thái Bảo trì và tạm ngừng nhận đặt lịch.`);
      return;
    }
    const initial = getInitialBookingTimes(getLocalTodayIso());
    setBookingCourt(court);
    setBookingDate(initial.bookingDate);
    setBookingStartTime(initial.startTime);
    setBookingEndTime(initial.endTime);
    setBookingErrorMsg(null);
  }

  function handleQuickDuration(hours: number) {
    const startMin = timeToMinutes(bookingStartTime);
    const newEndMin = Math.min(23 * 60, startMin + Math.round(hours * 60));
    if (newEndMin <= startMin) return;
    const endH = Math.floor(newEndMin / 60);
    const endM = newEndMin % 60;
    setBookingEndTime(`${String(endH).padStart(2, '0')}:${String(endM).padStart(2, '0')}`);
    setBookingErrorMsg(null);
  }

  function handleAddToBookingCart(source?: HTMLElement | null) {
    if (!bookingCourt) return;

    // Giỏ đặt sân gắn với tài khoản: khách chưa đăng nhập thì không thêm được
    if (!user) {
      setBookingErrorMsg('Vui lòng đăng nhập để thêm khung giờ vào giỏ đặt sân.');
      return;
    }
    if (isPastBookingSlot(bookingDate, bookingStartTime)) {
      setBookingErrorMsg(
        `Khung giờ ${bookingStartTime} ngày ${bookingDate} đã ở trong quá khứ. Vui lòng chọn khung giờ trong tương lai.`
      );
      return;
    }
    if (timeToMinutes(bookingEndTime) <= timeToMinutes(bookingStartTime)) {
      setBookingErrorMsg('Giờ kết thúc phải lớn hơn giờ bắt đầu.');
      return;
    }
    if (activeQuote && !activeQuote.isAvailable) {
      setBookingErrorMsg(activeQuote.conflictReason || 'Khung giờ này đã bận hoặc sân đang bảo trì.');
      return;
    }

    if (!activeQuote) {
      setBookingErrorMsg('Chưa lấy được báo giá cho khung giờ này. Vui lòng chờ một chút rồi thử lại.');
      return;
    }

    const estimatedPrice = activeQuote.totalPrice;

    const res = useBookingCartStore.getState().addItem({
      courtId: bookingCourt.court_id,
      courtName: bookingCourt.court_name,
      facilityId: bookingCourt.facility_id,
      facilityName: bookingCourt.facility_name || 'Cơ sở SportLink',
      sportName: bookingCourt.sport_name || 'Bóng đá',
      bookingDate,
      startTime: bookingStartTime,
      endTime: bookingEndTime,
      basePricePerHour: bookingCourt.price_per_hour || 200000,
      estimatedPrice,
    });

    if (!res.added) {
      setBookingErrorMsg(res.message);
      return;
    }

    setBookingErrorMsg(null);
    flyToCart(source);
    setBookingCourt(null);
  }

  useEffect(() => {
    if (!bookingCourt) {
      setCourtAvailability(null);
      setBookingQuote(null);
      return;
    }
    let cancelled = false;

    getCourtAvailabilityApi(bookingCourt.court_id, bookingDate)
      .then((avail) => {
        if (!cancelled) setCourtAvailability(avail);
      })
      .catch(() => {
        if (!cancelled) setCourtAvailability(null);
      });

    if (timeToMinutes(bookingEndTime) <= timeToMinutes(bookingStartTime)) {
      setBookingQuote(null);
      return () => {
        cancelled = true;
      };
    }

    getBookingQuoteApi({
      courtId: bookingCourt.court_id,
      bookingDate,
      startTime: bookingStartTime,
      endTime: bookingEndTime,
    })
      .then((q) => {
        if (!cancelled) {
          setBookingQuote(q);
          setAppliedQuoteKey(
            `${bookingCourt.court_id}|${bookingDate}|${bookingStartTime}|${bookingEndTime}`
          );
        }
      })
      .catch(() => {
        if (!cancelled) setBookingQuote(null);
      });
    return () => {
      cancelled = true;
    };
  }, [bookingCourt, bookingDate, bookingStartTime, bookingEndTime]);

  // Khi đổi ngày đặt sân: tự động chỉnh giờ nếu khung giờ hiện tại bị rơi vào quá khứ
  function handleBookingDateChange(newDate: string) {
    setBookingDate(newDate);
    setBookingErrorMsg(null);
    if (isPastBookingSlot(newDate, bookingStartTime)) {
      const nextTimes = getInitialBookingTimes(newDate);
      setBookingStartTime(nextTimes.startTime);
      setBookingEndTime(nextTimes.endTime);
    }
  }

  // Khi đổi giờ bắt đầu: tự động tăng giờ kết thúc nếu giờ kết thúc <= giờ bắt đầu
  function handleBookingStartTimeChange(newStart: string) {
    setBookingStartTime(newStart);
    setBookingErrorMsg(null);
    const startMin = timeToMinutes(newStart);
    const endMin = timeToMinutes(bookingEndTime);
    if (endMin <= startMin) {
      const newEndMin = Math.min(23 * 60, startMin + 90);
      const endH = Math.floor(newEndMin / 60);
      const endM = newEndMin % 60;
      setBookingEndTime(`${String(endH).padStart(2, '0')}:${String(endM).padStart(2, '0')}`);
    }
  }

  // Tải danh mục thể thao
  useEffect(() => {
    getAllSportsApi()
      .then((data) => {
        if (Array.isArray(data)) {
          setSports(data.map((s) => ({ id: s.sport_id, name: s.sport_name })));
        }
      })
      .catch(() => {});
  }, []);

  // Tải danh sách sân theo bộ lọc
  useEffect(() => {
    setLoading(true);
    setCurrentPage(1);
    const params: { keyword?: string; sport_id?: string } = {};
    if (keyword.trim()) params.keyword = keyword.trim();
    if (selectedSport !== 'ALL') params.sport_id = selectedSport;

    fetchCourts(params)
      .then((data) => {
        if (Array.isArray(data)) {
          setCourts(data);
        }
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [keyword, selectedSport]);

  // Xử lý tìm kiếm
  function handleFilterSubmit(e: React.FormEvent) {
    e.preventDefault();
    const newParams: Record<string, string> = {};
    if (keyword.trim()) newParams.keyword = keyword.trim();
    if (selectedSport !== 'ALL') newParams.sport_id = selectedSport;
    setSearchParams(newParams);
  }

  // Phân trang: 24 sân mỗi trang
  const totalPages = Math.max(1, Math.ceil(courts.length / COURT_PAGE_SIZE));
  const safePage = Math.min(currentPage, totalPages);
  const startIndex = (safePage - 1) * COURT_PAGE_SIZE;
  const pagedCourts = courts.slice(startIndex, startIndex + COURT_PAGE_SIZE);
  const pageNumbers = Array.from({ length: totalPages }, (_, i) => i + 1).filter(
    (p) => p === 1 || p === totalPages || Math.abs(p - safePage) <= 1
  );

  function handleChangePage(page: number) {
    const next = Math.min(Math.max(1, page), totalPages);
    if (next === safePage) return;
    setCurrentPage(next);
    if (typeof window !== 'undefined') window.scrollTo({ top: 0, behavior: 'smooth' });
  }



  return (
    <div className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 py-8">
      {/* Tiêu đề & Breadcrumb */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-6 border-b border-gray-200">
        <div>
          <div className="flex items-center gap-2 text-xs text-gray-500 mb-1">
            <Link to="/" className="hover:text-blue-600">
              Trang chủ
            </Link>
            <span>/</span>
            <span className="text-gray-900 font-semibold">Danh sách sân thể thao</span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-gray-900">
            Khám phá & Đặt sân thể thao
          </h1>
          <p className="text-sm text-gray-500 mt-1">
            Tìm kiếm sân bóng đá, cầu lông, pickleball, tennis và các sân thể thao chất lượng quanh bạn
          </p>
        </div>

        <div className="flex items-center gap-2.5 self-start sm:self-auto">
          <button
            type="button"
            onClick={() => setShowGuide(true)}
            title="Hướng dẫn đặt sân"
            aria-label="Hướng dẫn đặt sân"
            className="h-10 w-10 shrink-0 rounded-full bg-gray-100 hover:bg-gray-200 border border-gray-300 text-gray-700 flex items-center justify-center transition cursor-pointer"
          >
            <HelpCircle className="h-5 w-5 shrink-0" aria-hidden="true" />
          </button>
          <Link
            to="/"
            className="text-xs font-bold text-blue-600 hover:text-blue-800 bg-blue-50 px-4 py-2 rounded-xl border border-blue-200"
          >
            <AppIcon icon={ArrowLeft} /> Quay lại Trang chủ
          </Link>
        </div>
      </div>

      {/* Thanh bộ lọc tìm kiếm */}
      <form
        onSubmit={handleFilterSubmit}
        className="mt-6 bg-white p-4 rounded-2xl border border-gray-200 shadow-xs flex flex-col md:flex-row items-center gap-3"
      >
        <div className="flex-1 w-full flex items-center gap-2 px-3 py-2 bg-gray-50 rounded-xl border border-gray-200">
          <svg className="w-5 h-5 text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
          </svg>
          <input
            type="text"
            value={keyword}
            onChange={(e) => setKeyword(e.target.value)}
            placeholder="Tìm theo tên sân, cơ sở, địa chỉ..."
            className="w-full text-sm bg-transparent focus:outline-none text-gray-800"
          />
        </div>

        <div className="w-full md:w-56 px-3 py-2 bg-gray-50 rounded-xl border border-gray-200 flex items-center gap-2">
          <span className="text-sm"><AppIcon icon={Goal} /></span>
          <select
            value={selectedSport}
            onChange={(e) => setSelectedSport(e.target.value)}
            className="w-full text-sm font-semibold bg-transparent focus:outline-none text-gray-700 cursor-pointer"
          >
            <option value="ALL">Tất cả môn thể thao</option>
            {sports.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </div>

        <button
          type="submit"
          className="w-full md:w-auto bg-[#1d63ed] hover:bg-blue-700 text-white font-bold text-sm px-6 py-2.5 rounded-xl transition shadow-xs shrink-0"
        >
          Lọc sân
        </button>
      </form>

      {/* Danh sách các sân thể thao */}
      <div className="mt-8">
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-lg font-bold text-gray-900">
            Danh sách sân ({courts.length})
          </h2>
          {totalPages > 1 && (
            <span className="text-xs font-bold text-gray-500 bg-white border border-gray-200 rounded-full px-3 py-1">
              Trang {safePage}/{totalPages}
            </span>
          )}
        </div>

        {loading ? (
          <div className="text-center py-20 text-gray-400 font-medium">Đang tải danh sách sân...</div>
        ) : courts.length === 0 ? (
          <div className="text-center py-16 bg-white rounded-2xl border border-gray-200 p-8">
            <span className="text-4xl"><AppIcon icon={Landmark} /></span>
            <p className="mt-3 text-base font-bold text-gray-800">Không tìm thấy sân phù hợp</p>
            <p className="text-sm text-gray-500 mt-1">
              Thử tìm kiếm với từ khóa khác hoặc đặt lại bộ lọc môn thể thao.
            </p>
            <button
              onClick={() => {
                setKeyword('');
                setSelectedSport('ALL');
              }}
              className="mt-4 px-4 py-2 bg-blue-50 text-blue-600 font-bold text-xs rounded-xl hover:bg-blue-100"
            >
              Xem tất cả sân
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
            {pagedCourts.map((court) => {
              const facId = court.facility_id || 3;
              const facilityUrl = `/facilities/${facId}?courtId=${court.court_id}#court-${court.court_id}`;
              return (
                <div
                  key={court.court_id}
                  onClick={() => navigate(facilityUrl)}
                  className="bg-white rounded-2xl border border-gray-200/90 shadow-xs hover:shadow-xl hover:border-black/30 hover:-translate-y-1 transition-all duration-300 overflow-hidden flex flex-col justify-between group cursor-pointer"
                  title={`Xem cụm sân mẹ & định vị sân: ${court.court_name}`}
                >
                  <div>
                    {/* Ảnh sân */}
                    <div className="relative h-44 w-full bg-gray-100 overflow-hidden">
                      <img
                        src={getCourtImage(court)}
                        alt={court.court_name}
                        onError={(e) => {
                          e.currentTarget.src = '/nenHomePage.png';
                        }}
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                      />
                      <span className="absolute top-3 left-3 px-2.5 py-1 rounded-full text-xs font-bold bg-white/90 backdrop-blur-xs text-blue-700 shadow-xs">
                        {court.sport_name || 'Bóng đá'}
                      </span>
                      {(court.status || 'ACTIVE').toUpperCase() === 'MAINTENANCE' ? (
                        <span className="absolute top-3 right-3 px-2.5 py-1 rounded-full text-xs font-bold bg-amber-100 text-amber-800 border border-amber-300 shadow-xs">
                          <AppIcon icon={Wrench} /> Đang bảo trì
                        </span>
                      ) : (
                        <span className="absolute top-3 right-3 px-2.5 py-1 rounded-full text-xs font-bold bg-black text-white shadow-xs">
                          {court.status || 'ACTIVE'}
                        </span>
                      )}
                    </div>

                    {/* Chi tiết sân */}
                    <div className="p-5">
                      <h3 className="font-extrabold text-base text-gray-900 group-hover:text-blue-600 transition-colors line-clamp-1">
                        {court.court_name}
                      </h3>
                      <p className="text-xs font-bold text-blue-600 mt-1 flex items-center gap-1">
                        <span><AppIcon icon={Building2} /></span>
                        <span className="hover:underline">{court.facility_name || 'Xem cụm sân mẹ'} <AppIcon icon={ArrowRight} /></span>
                      </p>
                      <p className="text-xs text-gray-600 mt-1.5 flex items-center gap-1.5">
                        <span><AppIcon icon={MapPin} /></span>
                        <span className="truncate">{court.address || court.facility_address || 'TP. Hồ Chí Minh'}</span>
                      </p>

                      <div className="mt-3 pt-3 border-t border-gray-100 flex items-center justify-between text-xs text-gray-500">
                        <span>Sức chứa: {court.capacity || 10} người</span>
                        <span className="font-bold text-amber-500"><AppIcon icon={Star} /> 4.8</span>
                      </div>
                    </div>
                  </div>

                  {/* Footer thẻ: Giá & Nút đặt sân */}
                  <div className="px-5 pb-5 pt-2 flex items-center justify-between border-t border-gray-50">
                    <div>
                      <span className="text-[11px] text-gray-400 block">Giá từ</span>
                      <span className="text-base font-extrabold text-black">
                        {court.price_per_hour
                          ? `${formatCurrency(court.price_per_hour)}${
                              court.max_price_per_hour && court.max_price_per_hour > court.price_per_hour
                                ? ` – ${formatCurrency(court.max_price_per_hour)}`
                                : ""
                            }/h`
                          : "Liên hệ"}
                      </span>
                    </div>

                    {(court.status || 'ACTIVE').toUpperCase() === 'MAINTENANCE' ? (
                      <button
                        type="button"
                        disabled
                        onClick={(e) => e.stopPropagation()}
                        className="bg-amber-100 text-amber-800 border border-amber-300 font-bold text-xs px-4 py-2.5 rounded-xl cursor-not-allowed"
                      >
                        <AppIcon icon={Wrench} /> Đang bảo trì
                      </button>
                    ) : (
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          handleOpenBooking(court);
                        }}
                        className="bg-black hover:bg-gray-800 text-white font-bold text-xs px-4 py-2.5 rounded-xl transition shadow-xs active:scale-95 cursor-pointer"
                      >
                        Đặt ngay
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Phân trang: 24 sân mỗi trang */}
        {!loading && courts.length > 0 && totalPages > 1 && (
          <div className="mt-8 flex flex-col sm:flex-row items-center justify-between gap-3 bg-white border border-gray-200 rounded-2xl px-4 py-3 shadow-xs">
            <p className="text-xs font-medium text-gray-500">
              Hiển thị{' '}
              <strong className="text-gray-900">
                {startIndex + 1}-{Math.min(startIndex + COURT_PAGE_SIZE, courts.length)}
              </strong>{' '}
              trên <strong className="text-gray-900">{courts.length}</strong> sân
            </p>

            <div className="flex items-center gap-1.5 flex-wrap justify-center">
              <button
                type="button"
                disabled={safePage === 1}
                onClick={() => handleChangePage(safePage - 1)}
                className="px-3 py-2 rounded-xl text-xs font-bold border border-gray-200 text-gray-700 bg-white hover:bg-gray-50 transition disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
              >
                <AppIcon icon={ArrowLeft} /> Trước
              </button>

              {pageNumbers.map((page, idx) => {
                const prev = pageNumbers[idx - 1];
                const showGap = prev !== undefined && page - prev > 1;
                return (
                  <span key={page} className="flex items-center gap-1.5">
                    {showGap && <span className="px-0.5 text-xs text-gray-400">…</span>}
                    <button
                      type="button"
                      onClick={() => handleChangePage(page)}
                      aria-current={page === safePage ? 'page' : undefined}
                      className={`min-w-9 h-9 px-2.5 rounded-xl text-xs font-bold border transition cursor-pointer ${
                        page === safePage
                          ? 'bg-[#1d63ed] text-white border-[#1d63ed] shadow-xs'
                          : 'bg-white text-gray-700 border-gray-200 hover:bg-gray-50'
                      }`}
                    >
                      {page}
                    </button>
                  </span>
                );
              })}

              <button
                type="button"
                disabled={safePage === totalPages}
                onClick={() => handleChangePage(safePage + 1)}
                className="px-3 py-2 rounded-xl text-xs font-bold border border-gray-200 text-gray-700 bg-white hover:bg-gray-50 transition disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
              >
                Sau <AppIcon icon={ArrowRight} />
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Modal đặt sân */}
      {bookingCourt && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs"
          onClick={() => setBookingCourt(null)}
        >
          <div
            className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl border border-gray-100 max-h-[calc(100dvh-2rem)] overflow-y-auto overscroll-contain"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-3 border-b border-gray-100">
              <div>
                <span className="text-[11px] font-bold text-blue-600 uppercase">Đặt sân thể thao</span>
                <h3 className="text-lg font-bold text-gray-900 mt-0.5">{bookingCourt.court_name}</h3>
              </div>
              <button
                onClick={() => setBookingCourt(null)}
                className="text-gray-400 hover:text-gray-600 text-lg"
              >
                <AppIcon icon={X} />
              </button>
            </div>

            <div className="mt-4 space-y-3.5 text-sm">
              <div className="bg-gray-50 p-3 rounded-xl flex items-center justify-between">
                <div>
                  <p className="text-xs text-gray-500">Môn thể thao</p>
                  <p className="font-bold text-gray-800">{bookingCourt.sport_name || 'Bóng đá'}</p>
                </div>
                <div className="text-right">
                  <p className="text-xs text-gray-500">Giá tham khảo</p>
                  <p className="font-bold text-blue-600">
                    {bookingCourt.price_per_hour
                      ? bookingCourt.max_price_per_hour &&
                        bookingCourt.max_price_per_hour > bookingCourt.price_per_hour
                        ? `${formatCurrency(bookingCourt.price_per_hour)} - ${formatCurrency(bookingCourt.max_price_per_hour)}/h`
                        : `${formatCurrency(bookingCourt.price_per_hour)}/h`
                      : "Liên hệ"}
                  </p>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-gray-700 mb-1">Ngày đặt sân</label>
                <input
                  type="date"
                  value={bookingDate}
                  min={getLocalTodayIso()}
                  onChange={(e) => handleBookingDateChange(e.target.value)}
                  className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm font-medium focus:ring-2 focus:ring-blue-500 focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-gray-700 mb-1">Giờ bắt đầu</label>
                  <select
                    value={bookingStartTime}
                    onChange={(e) => handleBookingStartTimeChange(e.target.value)}
                    className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm font-medium focus:ring-2 focus:ring-blue-500 focus:outline-none"
                  >
                    {BOOKING_START_TIMES.map((t) => {
                      const isPast = isPastBookingSlot(bookingDate, t);
                      return (
                        <option
                          key={t}
                          value={t}
                          disabled={isPast}
                          className={isPast ? 'text-gray-300 bg-gray-50' : 'text-gray-900'}
                        >
                          {t} {isPast ? '(Đã qua)' : ''}
                        </option>
                      );
                    })}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-gray-700 mb-1">Giờ kết thúc</label>
                  <select
                    value={bookingEndTime}
                    onChange={(e) => setBookingEndTime(e.target.value)}
                    className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm font-medium focus:ring-2 focus:ring-blue-500 focus:outline-none"
                  >
                    {BOOKING_END_TIMES.filter((t) => timeToMinutes(t) > timeToMinutes(bookingStartTime)).map(
                      (t) => (
                        <option key={t} value={t}>
                          {t}
                        </option>
                      )
                    )}
                  </select>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                <span className="text-[11px] font-bold text-gray-600">Chọn nhanh thời lượng:</span>
                <div className="flex items-center gap-1.5">
                  {[
                    { label: '1 giờ', hours: 1 },
                    { label: '1.5 giờ', hours: 1.5 },
                    { label: '2 giờ', hours: 2 },
                    { label: '3 giờ', hours: 3 },
                  ].map((d) => {
                    const curHours =
                      (timeToMinutes(bookingEndTime) - timeToMinutes(bookingStartTime)) / 60;
                    const active = Math.abs(curHours - d.hours) < 0.05;
                    return (
                      <button
                        key={d.label}
                        type="button"
                        onClick={() => handleQuickDuration(d.hours)}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition cursor-pointer ${
                          active
                            ? 'bg-blue-600 text-white border-blue-600'
                            : 'bg-gray-50 text-gray-700 border-gray-200 hover:bg-gray-100'
                        }`}
                      >
                        {d.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Hiển thị khung giờ đã có người đặt & kèo đang tìm đối thủ */}
              {courtAvailability &&
                (courtAvailability.bookedSlots.length > 0 ||
                  (courtAvailability.openOpponentMatches?.length || 0) > 0 ||
                  courtAvailability.maintenanceSlots.length > 0) && (
                  <div className="p-3 rounded-xl bg-gray-50 border border-gray-200 text-xs space-y-1.5">
                    {courtAvailability.bookedSlots.length > 0 && (
                      <div>
                        <span className="font-bold text-gray-700 block mb-1">
                          <AppIcon icon={MapPin} /> Khung giờ đã có người đặt ({bookingDate}):
                        </span>
                        <div className="flex flex-wrap gap-1.5">
                          {courtAvailability.bookedSlots.map((slot) => (
                            <span
                              key={slot.bookingId}
                              className="px-2 py-0.5 rounded-lg bg-red-50 text-red-700 border border-red-200 font-semibold text-[11px]"
                            >
                              {slot.startTime} - {slot.endTime}
                            </span>
                          ))}
                        </div>
                      </div>
                    )}

                    <OpenOpponentMatchesSection
                      matches={courtAvailability.openOpponentMatches || []}
                      bookingDate={bookingDate}
                      selectedStartTime={bookingStartTime}
                      selectedEndTime={bookingEndTime}
                      currentUserId={user?.id}
                      onSelectMatch={(match) => {
                        setBookingCourt(null);
                        const isHost = user && Number(user.id) === Number(match.hostId);
                        navigate(
                          isHost
                            ? `/matches?matchId=${match.matchId}`
                            : `/matches?matchId=${match.matchId}&action=join`
                        );
                      }}
                    />

                    {courtAvailability.maintenanceSlots.length > 0 && (
                      <div>
                        <span className="font-bold text-amber-800 block mb-1">
                          <AppIcon icon={Wrench} /> Khung giờ khóa bảo trì ({bookingDate}):
                        </span>
                        <div className="flex flex-wrap gap-1.5">
                          {courtAvailability.maintenanceSlots.map((m) => (
                            <span
                              key={m.maintenanceId}
                              className="px-2 py-0.5 rounded-lg bg-amber-50 text-amber-800 border border-amber-300 font-semibold text-[11px]"
                            >
                              {m.startTime} - {m.endTime} ({m.reason})
                            </span>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}

              <div className="p-3 rounded-xl bg-blue-50/70 border border-blue-200 text-xs space-y-1.5">
                {activeQuote && activeQuote.durationMinutes > 0 && (
                  <div className="flex justify-between">
                    <span className="text-gray-600">Đơn giá áp dụng:</span>
                    <span className="font-bold text-gray-900">
                      {formatCurrency(Math.round(activeQuote.totalPrice / (activeQuote.durationMinutes / 60)))}/h
                      {' · '}
                      {activeQuote.dayType === 'HOLIDAY'
                        ? 'Ngày lễ'
                        : activeQuote.dayType === 'WEEKEND'
                          ? 'Cuối tuần'
                          : 'Ngày thường'}
                    </span>
                  </div>
                )}

                {activeQuote?.slotBreakdown && activeQuote.slotBreakdown.length > 0 && (
                  <div className="pb-1.5 border-b border-blue-200/70 space-y-1 max-h-24 overflow-y-auto">
                    <span className="text-[10px] font-bold text-blue-800 uppercase tracking-wider block">
                      Chi tiết giá tự động theo khung 30 phút:
                    </span>
                    <div className="grid grid-cols-2 gap-1">
                      {activeQuote.slotBreakdown.map((sb) => (
                        <div
                          key={sb.slot}
                          className={`px-2 py-0.5 rounded border text-[10px] flex items-center justify-between ${
                            sb.isPeak
                              ? 'bg-amber-50 border-amber-200 text-amber-900'
                              : 'bg-white border-blue-100 text-gray-700'
                          }`}
                        >
                          <span className="font-semibold">
                            {sb.slot} {sb.isPeak ? '' : ''}
                          </span>
                          <span className="font-bold">{formatCurrency(sb.slotPrice)}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
                <div className="flex justify-between">
                  <span className="text-gray-600">Tổng tiền tự động:</span>
                  <strong className="text-sm font-black text-blue-700">
                    {activeQuote ? formatCurrency(activeQuote.totalPrice) : 'Đang tính giá...'}
                  </strong>
                </div>
                {activeQuote && !activeQuote.isAvailable && activeQuote.conflictReason && (
                  <p className="text-[11px] font-bold text-red-600">
                    <AppIcon icon={AlertTriangle} /> {activeQuote.conflictReason}
                  </p>
                )}
              </div>

              {/* Ghi chú: khung giờ được thêm vào Giỏ đặt sân trước khi thanh toán */}
              <div className="p-3.5 rounded-2xl bg-blue-50 border border-blue-200 text-xs text-blue-900 space-y-1">
                <p className="font-bold"><AppIcon icon={ShoppingCart} /> Thêm vào giỏ để giữ nhiều khung giờ</p>
                <p className="text-[11px] text-blue-800 leading-relaxed">
                  Khung giờ sẽ nằm trong <strong>Giỏ đặt sân</strong> ở thanh trên cùng. Mở giỏ để chọn cọc 30%
                  hoặc trả 100% và hoàn tất đặt sân.
                </p>
              </div>

              {isPastBookingSlot(bookingDate, bookingStartTime) && (
                <div className="p-3 bg-amber-50 border border-amber-300 rounded-xl text-amber-800 text-xs flex items-center gap-2">
                  <span><AppIcon icon={Clock} /></span>
                  <span>
                    Khung giờ <strong>{bookingStartTime}</strong> ngày <strong>{bookingDate}</strong> đã ở trong quá khứ. Vui lòng chọn khung giờ trong tương lai.
                  </span>
                </div>
              )}

              {bookingErrorMsg && (
                <div className="p-3 bg-red-50 border border-red-200 rounded-xl text-red-600 text-xs">
                  <AppIcon icon={AlertTriangle} /> {bookingErrorMsg}
                  {!user && (
                    <Link to="/login" className="ml-1 font-bold underline hover:text-red-700">
                      Đăng nhập ngay
                    </Link>
                  )}
                </div>
              )}

            </div>

            <div className="mt-6 flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-gray-100">
              <button
                type="button"
                onClick={() => setBookingCourt(null)}
                className="px-3.5 py-2 text-xs font-bold text-gray-600 hover:bg-gray-100 rounded-xl cursor-pointer"
              >
                Đóng
              </button>

              <button
                type="button"
                disabled={
                  isPastBookingSlot(bookingDate, bookingStartTime) ||
                  (activeQuote ? !activeQuote.isAvailable : false)
                }
                onClick={(e) => handleAddToBookingCart(e.currentTarget)}
                className="px-5 py-2.5 rounded-xl text-xs font-bold bg-black text-white hover:bg-gray-800 transition shadow-md disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer inline-flex items-center gap-2"
              >
                <AppIcon icon={ShoppingCart} /> Thêm vào giỏ đặt sân
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Hướng dẫn thao tác đặt sân (mở từ nút dấu hỏi ở tiêu đề) */}
      {showGuide && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-900/60 backdrop-blur-sm"
          onClick={() => setShowGuide(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Hướng dẫn đặt sân"
            className="bg-white w-full max-w-2xl max-h-[92vh] overflow-y-auto rounded-3xl shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="relative">
              <img
                src="/dat-san-guide.jpg"
                alt="Minh họa sân bóng, lịch đặt sân và thanh toán"
                className="w-full h-36 sm:h-48 object-cover"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-slate-900/85 via-slate-900/20 to-transparent" />
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                aria-label="Đóng hướng dẫn"
                className="absolute top-3 right-3 h-8 w-8 rounded-full bg-white/90 hover:bg-white text-slate-700 flex items-center justify-center shadow-md transition cursor-pointer"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
              <div className="absolute bottom-3 left-4 right-4 text-white">
                <h3 className="text-lg sm:text-xl font-black">
                  Hướng dẫn đặt sân
                </h3>
                <p className="text-[11px] sm:text-xs text-slate-200">
                  5 bước từ chọn sân đến nhận sân
                </p>
              </div>
            </div>

            <div className="p-4 sm:p-5 space-y-4">
              {/* Sơ đồ luồng */}
              <div className="flex flex-wrap items-center justify-center gap-1.5 rounded-2xl bg-slate-50 border border-slate-200 p-3 text-[10px] sm:text-[11px] font-bold text-slate-700">
                <span className="px-2 py-1 rounded-lg bg-blue-100 text-blue-800">
                  Chọn sân
                </span>
                <ArrowRight className="h-3 w-3 text-slate-400" aria-hidden="true" />
                <span className="px-2 py-1 rounded-lg bg-blue-100 text-blue-800">
                  Chọn giờ
                </span>
                <ArrowRight className="h-3 w-3 text-slate-400" aria-hidden="true" />
                <span className="px-2 py-1 rounded-lg bg-indigo-100 text-indigo-800">
                  Giỏ đặt sân
                </span>
                <ArrowRight className="h-3 w-3 text-slate-400" aria-hidden="true" />
                <span className="px-2 py-1 rounded-lg bg-emerald-100 text-emerald-800">
                  Thanh toán cọc
                </span>
                <ArrowRight className="h-3 w-3 text-slate-400" aria-hidden="true" />
                <span className="px-2 py-1 rounded-lg bg-emerald-600 text-white">
                  Nhận sân
                </span>
              </div>

              <ol className="space-y-2.5">
                <li className="flex gap-3 p-3 rounded-2xl border border-slate-200 bg-white">
                  <span className="h-9 w-9 shrink-0 rounded-xl bg-blue-100 text-blue-700 flex items-center justify-center">
                    <Landmark className="h-4 w-4" aria-hidden="true" />
                  </span>
                  <div>
                    <strong className="block text-xs sm:text-sm text-slate-900">
                      Chọn sân và khung giờ
                    </strong>
                    <p className="text-[11px] sm:text-xs text-slate-600 mt-0.5 leading-relaxed">
                      Bấm vào sân bạn muốn đặt. Chọn ngày, giờ bắt đầu và giờ
                      kết thúc. Hệ thống báo giá ngay bên dưới.
                    </p>
                  </div>
                </li>
                <li className="flex gap-3 p-3 rounded-2xl border border-slate-200 bg-white">
                  <span className="h-9 w-9 shrink-0 rounded-xl bg-indigo-100 text-indigo-700 flex items-center justify-center">
                    <ShoppingCart className="h-4 w-4" aria-hidden="true" />
                  </span>
                  <div>
                    <strong className="block text-xs sm:text-sm text-slate-900">
                      Thêm vào giỏ đặt sân
                    </strong>
                    <p className="text-[11px] sm:text-xs text-slate-600 mt-0.5 leading-relaxed">
                      Bấm <strong>Thêm vào giỏ đặt sân</strong>. Bạn có thể thêm
                      nhiều khung giờ hoặc nhiều sân trong cùng một lần.
                    </p>
                  </div>
                </li>
                <li className="flex gap-3 p-3 rounded-2xl border border-slate-200 bg-white">
                  <span className="h-9 w-9 shrink-0 rounded-xl bg-emerald-100 text-emerald-700 flex items-center justify-center">
                    <CreditCard className="h-4 w-4" aria-hidden="true" />
                  </span>
                  <div>
                    <strong className="block text-xs sm:text-sm text-slate-900">
                      Thanh toán cọc để giữ sân
                    </strong>
                    <p className="text-[11px] sm:text-xs text-slate-600 mt-0.5 leading-relaxed">
                      Mở giỏ và bấm thanh toán. Trả <strong>30%</strong> hoặc{" "}
                      <strong>100%</strong> trong 10 phút giữ chỗ. Trả xong đơn
                      chuyển <strong>Đã xác nhận</strong>. Quá 10 phút, khung
                      giờ tự mở lại.
                    </p>
                  </div>
                </li>
                <li className="flex gap-3 p-3 rounded-2xl border border-slate-200 bg-white">
                  <span className="h-9 w-9 shrink-0 rounded-xl bg-emerald-100 text-emerald-700 flex items-center justify-center">
                    <Check className="h-4 w-4" aria-hidden="true" />
                  </span>
                  <div>
                    <strong className="block text-xs sm:text-sm text-slate-900">
                      Nhận sân
                    </strong>
                    <p className="text-[11px] sm:text-xs text-slate-600 mt-0.5 leading-relaxed">
                      Vào <strong>Lịch đặt sân</strong> để xem mã đơn{" "}
                      <strong>#SPL-...</strong> và biên lai. Đưa mã này cho chủ
                      sân khi đến.
                    </p>
                  </div>
                </li>
                <li className="flex gap-3 p-3 rounded-2xl border border-slate-200 bg-white">
                  <span className="h-9 w-9 shrink-0 rounded-xl bg-rose-100 text-rose-700 flex items-center justify-center">
                    <RotateCcw className="h-4 w-4" aria-hidden="true" />
                  </span>
                  <div>
                    <strong className="block text-xs sm:text-sm text-slate-900">
                      Hủy và hoàn tiền
                    </strong>
                    <p className="text-[11px] sm:text-xs text-slate-600 mt-0.5 leading-relaxed">
                      Hủy trước giờ đá từ 2 giờ: hoàn 100%. Hủy sát giờ dưới 2
                      giờ: hoàn 70%. Tiền hoàn về trong biên lai của đơn.
                    </p>
                  </div>
                </li>
              </ol>

              <div className="flex items-center justify-between gap-3 pt-1">
                <p className="text-[11px] text-slate-500">
                  Mọi thao tác thanh toán đều có hộp thoại xác nhận trước khi
                  gửi.
                </p>
                <button
                  type="button"
                  onClick={() => setShowGuide(false)}
                  className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-extrabold transition cursor-pointer"
                >
                  Đã hiểu
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
