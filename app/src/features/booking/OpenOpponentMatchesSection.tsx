import { ArrowRight, Star, Swords } from 'lucide-react';
import { formatCurrency } from '../../shared/utils/format';
import { timeToMinutes } from '../../shared/utils/bookingTime';
import type { OpenOpponentMatchSlot } from './booking.api';

function formatCostSplitVi(type?: string): string {
  switch ((type || '').toUpperCase()) {
    case '70_30':
      return 'Thua 70% - Thắng 30%';
    case '50_50':
      return 'Chia đôi 50 - 50';
    case 'HOST_FREE':
      return 'Chủ kèo bao sân';
    default:
      return 'Chia đều';
  }
}

interface OpenOpponentMatchesSectionProps {
  matches: OpenOpponentMatchSlot[];
  bookingDate: string;
  selectedStartTime: string;
  selectedEndTime: string;
  currentUserId?: number | null;
  onSelectMatch: (match: OpenOpponentMatchSlot) => void;
}

/**
 * Hiển thị danh sách kèo đang tìm đối thủ (FIND_OPPONENT) tại sân & ngày đang đặt,
 * đặt ngay dưới thông báo "Khung giờ đã có người đặt" trong modal Đặt sân trực tuyến.
 */
export default function OpenOpponentMatchesSection({
  matches,
  bookingDate,
  selectedStartTime,
  selectedEndTime,
  currentUserId,
  onSelectMatch,
}: OpenOpponentMatchesSectionProps) {
  if (!matches || matches.length === 0) return null;

  const selStart = timeToMinutes(selectedStartTime);
  const selEnd = timeToMinutes(selectedEndTime);

  return (
    <div className="pt-2.5 mt-2 border-t border-gray-200 space-y-2">
      <div className="flex items-center justify-between gap-2">
        <span className="font-bold text-amber-900 inline-flex items-center gap-1.5">
          <Swords className="w-3.5 h-3.5 text-amber-600 shrink-0" />
          Kèo đang tìm đối thủ tại sân này ({bookingDate}):
        </span>
        <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[10px] font-extrabold shrink-0">
          {matches.length} kèo mở
        </span>
      </div>

      <div className="space-y-2">
        {matches.map((m) => {
          const isOverlapping =
            timeToMinutes(m.startTime) < selEnd && timeToMinutes(m.endTime) > selStart;
          const isHost =
            currentUserId != null && Number(currentUserId) === Number(m.hostId);

          return (
            <div
              key={m.matchId}
              className={`rounded-xl p-2.5 border transition space-y-2 ${
                isOverlapping
                  ? 'bg-amber-50/90 border-amber-300 shadow-xs'
                  : 'bg-white border-amber-200/80'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center flex-wrap gap-1.5">
                    <span className="px-2 py-0.5 rounded-md bg-amber-100 text-amber-900 font-extrabold text-[11px]">
                      {m.startTime} - {m.endTime}
                    </span>
                    <span className="px-1.5 py-0.5 rounded-md bg-emerald-50 text-emerald-700 border border-emerald-200 font-bold text-[10px]">
                      Đang tìm đối thủ
                    </span>
                    {isOverlapping && (
                      <span className="px-1.5 py-0.5 rounded-md bg-orange-100 text-orange-800 font-bold text-[10px]">
                        Khớp khung giờ
                      </span>
                    )}
                  </div>
                  <p className="font-extrabold text-gray-900 text-xs mt-1 leading-snug">
                    {m.title}
                  </p>
                </div>
                <span className="text-[10px] font-bold text-gray-400 shrink-0">
                  #M-{m.matchId}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] text-gray-600">
                <span className="inline-flex items-center gap-1">
                  Chủ kèo: <strong className="text-gray-800">{m.hostName}</strong>
                  <span className="inline-flex items-center gap-0.5 text-amber-600 font-bold">
                    (<Star className="w-3 h-3 fill-amber-400 text-amber-400" />
                    {m.hostReputation})
                  </span>
                </span>
                <span>· {m.level}</span>
              </div>

              <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-amber-200/60">
                <div className="text-[11px] text-gray-600 min-w-0">
                  <span className="font-semibold text-gray-700">
                    {formatCostSplitVi(m.costSplitType)}
                  </span>
                  {m.estimatedCostPerPerson > 0 && (
                    <span className="ml-1 font-extrabold text-emerald-700">
                      (~{formatCurrency(m.estimatedCostPerPerson)}/suất)
                    </span>
                  )}
                </div>

                {isHost ? (
                  <button
                    type="button"
                    onClick={() => onSelectMatch(m)}
                    className="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-bold inline-flex items-center gap-1 shrink-0 cursor-pointer transition"
                  >
                    Kèo của bạn <ArrowRight className="w-3 h-3" />
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => onSelectMatch(m)}
                    className="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-extrabold inline-flex items-center gap-1 shadow-xs shrink-0 cursor-pointer transition"
                  >
                    <Swords className="w-3.5 h-3.5" />
                    Nhận kèo ngay
                    <ArrowRight className="w-3 h-3" />
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
