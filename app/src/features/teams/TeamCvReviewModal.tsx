import { useState } from 'react';
import {
  X,
  FileText,
  Star,
  Phone,
  Mail,
  MapPin,
  Calendar,
  Award,
  Clock,
  CheckCircle2,
  XCircle,
  ExternalLink,
  Ruler,
  Scale,
  Shirt,
  UserCheck,
  Ban,
} from 'lucide-react';
import {
  respondTeamJoinRequestApi,
  cancelTeamJoinRequestApi,
  type TeamJoinRequestItem,
} from './team.api';
import { getBackendAssetUrl } from './TeamJoinCvModal';

const GENDER_VI: Record<string, string> = {
  MALE: 'Nam',
  FEMALE: 'Nữ',
  OTHER: 'Khác',
};

function formatDateTimeVi(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function getRequestStatusBadge(status: string) {
  switch (status) {
    case 'APPROVED':
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-200">
          <CheckCircle2 className="w-3 h-3" /> Đã duyệt vào đội
        </span>
      );
    case 'REJECTED':
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-rose-100 text-rose-700 border border-rose-200">
          <XCircle className="w-3 h-3" /> Đã từ chối
        </span>
      );
    case 'CANCELLED':
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-slate-100 text-slate-600 border border-slate-200">
          <Ban className="w-3 h-3" /> Đã hủy đơn
        </span>
      );
    default:
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-amber-100 text-amber-800 border border-amber-200">
          <Clock className="w-3 h-3" /> Chờ Đội trưởng duyệt
        </span>
      );
  }
}

interface TeamCvReviewModalProps {
  request: TeamJoinRequestItem;
  canReview: boolean;
  canCancel?: boolean;
  onClose: () => void;
  onUpdated: (message: string) => void;
}

export default function TeamCvReviewModal({
  request,
  canReview,
  canCancel = false,
  onClose,
  onUpdated,
}: TeamCvReviewModalProps) {
  const [responseNote, setResponseNote] = useState('');
  const [processing, setProcessing] = useState<'APPROVE' | 'REJECT' | 'CANCEL' | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  async function handleRespond(action: 'APPROVE' | 'REJECT') {
    setErrorMsg(null);
    setProcessing(action);
    try {
      const res = await respondTeamJoinRequestApi(request.teamId, request.requestId, {
        action,
        responseNote: responseNote.trim() || undefined,
      });
      onUpdated(
        res.message ||
          (action === 'APPROVE'
            ? `Đã duyệt ${request.applicantName} vào đội!`
            : `Đã từ chối đơn của ${request.applicantName}.`)
      );
    } catch (err: unknown) {
      const eObj = err as {
        isUserCancelled?: boolean;
        response?: { data?: { message?: string } };
      };
      if (eObj.isUserCancelled) return;
      setErrorMsg(eObj.response?.data?.message || 'Không thể xử lý đơn xin gia nhập.');
    } finally {
      setProcessing(null);
    }
  }

  async function handleCancel() {
    setErrorMsg(null);
    setProcessing('CANCEL');
    try {
      const res = await cancelTeamJoinRequestApi(request.teamId, request.requestId);
      onUpdated(res.message || 'Đã hủy đơn xin gia nhập đội.');
    } catch (err: unknown) {
      const eObj = err as {
        isUserCancelled?: boolean;
        response?: { data?: { message?: string } };
      };
      if (eObj.isUserCancelled) return;
      setErrorMsg(eObj.response?.data?.message || 'Không thể hủy đơn xin gia nhập.');
    } finally {
      setProcessing(null);
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/65 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-white rounded-3xl max-w-2xl w-full p-6 shadow-2xl border border-gray-100 my-6 max-h-[92vh] overflow-y-auto space-y-5">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 pb-4 border-b border-gray-100">
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-indigo-50 text-indigo-700 border border-indigo-200">
                <FileText className="w-3 h-3" /> CV Cá Nhân Ứng Viên
              </span>
              {getRequestStatusBadge(request.status)}
            </div>
            <h2 className="text-xl font-extrabold text-gray-900 mt-2">
              Hồ sơ xin gia nhập đội {request.teamName}
            </h2>
            <p className="text-xs text-gray-500 mt-0.5">
              {request.sportName} · Gửi lúc {formatDateTimeVi(request.createdAt)}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl hover:bg-gray-100 text-gray-500 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Thẻ ứng viên */}
        <div className="bg-gradient-to-br from-slate-50 to-blue-50/50 rounded-2xl p-4 border border-slate-200/80 flex flex-col sm:flex-row sm:items-center gap-4">
          {request.applicantAvatar ? (
            <img
              src={getBackendAssetUrl(request.applicantAvatar)}
              alt={request.applicantName}
              className="w-16 h-16 rounded-2xl object-cover border border-white shadow-sm shrink-0"
            />
          ) : (
            <div className="w-16 h-16 rounded-2xl bg-[#0c2f68] text-white text-2xl font-extrabold flex items-center justify-center shadow-sm shrink-0">
              {request.applicantName.trim().charAt(0).toUpperCase()}
            </div>
          )}
          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="text-lg font-extrabold text-gray-900">{request.applicantName}</h3>
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-bold bg-amber-100 text-amber-800">
                <Star className="w-3.5 h-3.5 fill-amber-500 text-amber-500" />
                {request.applicantReputation.toFixed(1)}
              </span>
              {request.applicantGender && (
                <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-white border border-gray-200 text-gray-600">
                  {GENDER_VI[request.applicantGender] || request.applicantGender}
                </span>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-gray-600">
              {request.applicantEmail && (
                <span className="inline-flex items-center gap-1">
                  <Mail className="w-3.5 h-3.5 text-gray-400" /> {request.applicantEmail}
                </span>
              )}
              {request.applicantPhone && (
                <span className="inline-flex items-center gap-1">
                  <Phone className="w-3.5 h-3.5 text-gray-400" /> {request.applicantPhone}
                </span>
              )}
              {request.applicantDob && (
                <span className="inline-flex items-center gap-1">
                  <Calendar className="w-3.5 h-3.5 text-gray-400" /> Sinh: {request.applicantDob}
                </span>
              )}
              {request.applicantAddress && (
                <span className="inline-flex items-center gap-1">
                  <MapPin className="w-3.5 h-3.5 text-gray-400" /> {request.applicantAddress}
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Thông số chuyên môn thể thao */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          <div className="bg-blue-50/70 border border-blue-100 rounded-xl p-3">
            <div className="text-[11px] font-semibold text-blue-600">Vị trí sở trường</div>
            <div className="text-sm font-extrabold text-blue-950 mt-0.5">{request.position}</div>
          </div>
          <div className="bg-indigo-50/70 border border-indigo-100 rounded-xl p-3">
            <div className="text-[11px] font-semibold text-indigo-600">Trình độ</div>
            <div className="text-sm font-extrabold text-indigo-950 mt-0.5">{request.skillLevel}</div>
          </div>
          <div className="bg-slate-50 border border-slate-200/70 rounded-xl p-3">
            <div className="text-[11px] font-semibold text-slate-500 flex items-center gap-1">
              <Shirt className="w-3 h-3" /> Số áo mong muốn
            </div>
            <div className="text-sm font-extrabold text-slate-800 mt-0.5">
              {request.preferredJerseyNumber ? `#${request.preferredJerseyNumber}` : 'Tùy đội sắp xếp'}
            </div>
          </div>
          <div className="bg-slate-50 border border-slate-200/70 rounded-xl p-3">
            <div className="text-[11px] font-semibold text-slate-500 flex items-center gap-1">
              <Ruler className="w-3 h-3" /> Thể hình
            </div>
            <div className="text-sm font-extrabold text-slate-800 mt-0.5 flex items-center gap-1.5">
              {request.heightCm || request.weightKg ? (
                <>
                  {request.heightCm ? <span>{request.heightCm}cm</span> : null}
                  {request.heightCm && request.weightKg ? <span>·</span> : null}
                  {request.weightKg ? (
                    <span className="inline-flex items-center gap-0.5">
                      <Scale className="w-3 h-3 text-slate-400" />
                      {request.weightKg}kg
                    </span>
                  ) : null}
                </>
              ) : (
                'Chưa cung cấp'
              )}
            </div>
          </div>
        </div>

        {/* Nội dung chi tiết CV */}
        <div className="space-y-3">
          <div className="p-3.5 rounded-2xl bg-gray-50 border border-gray-200/70">
            <div className="text-xs font-extrabold text-gray-800 mb-1">Kinh nghiệm thi đấu</div>
            <p className="text-sm text-gray-700 whitespace-pre-line">{request.experience}</p>
          </div>

          <div className="p-3.5 rounded-2xl bg-gray-50 border border-gray-200/70">
            <div className="text-xs font-extrabold text-gray-800 mb-1">
              Giới thiệu bản thân & Lý do xin vào đội
            </div>
            <p className="text-sm text-gray-700 whitespace-pre-line">{request.introduction}</p>
          </div>

          {(request.availability || request.achievements) && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {request.availability && (
                <div className="p-3.5 rounded-2xl bg-emerald-50/50 border border-emerald-100">
                  <div className="text-xs font-extrabold text-emerald-800 flex items-center gap-1 mb-1">
                    <Clock className="w-3.5 h-3.5" /> Lịch rảnh tham gia
                  </div>
                  <p className="text-xs text-gray-700">{request.availability}</p>
                </div>
              )}
              {request.achievements && (
                <div className="p-3.5 rounded-2xl bg-amber-50/50 border border-amber-100">
                  <div className="text-xs font-extrabold text-amber-800 flex items-center gap-1 mb-1">
                    <Award className="w-3.5 h-3.5" /> Thành tích nổi bật
                  </div>
                  <p className="text-xs text-gray-700">{request.achievements}</p>
                </div>
              )}
            </div>
          )}

          {request.cvFileUrl && (
            <div className="p-3.5 rounded-2xl bg-blue-50/70 border border-blue-200 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 min-w-0">
                <FileText className="w-5 h-5 text-blue-600 shrink-0" />
                <div className="min-w-0">
                  <div className="text-xs font-extrabold text-blue-900">Tệp CV đính kèm</div>
                  <div className="text-xs text-blue-700 truncate">
                    {request.cvFileName || 'Tệp CV cá nhân'}
                  </div>
                </div>
              </div>
              <a
                href={getBackendAssetUrl(request.cvFileUrl)}
                target="_blank"
                rel="noopener noreferrer"
                className="px-3 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold inline-flex items-center gap-1 shrink-0"
              >
                Xem / Tải CV <ExternalLink className="w-3.5 h-3.5" />
              </a>
            </div>
          )}
        </div>

        {/* Phản hồi trước đó của Đội trưởng (nếu đã xử lý) */}
        {request.status !== 'PENDING' && (
          <div
            className={`p-4 rounded-2xl border ${
              request.status === 'APPROVED'
                ? 'bg-emerald-50 border-emerald-200'
                : request.status === 'REJECTED'
                  ? 'bg-rose-50 border-rose-200'
                  : 'bg-slate-50 border-slate-200'
            }`}
          >
            <div className="text-xs font-extrabold text-gray-900">
              Kết quả xét duyệt{' '}
              {request.respondedAt ? `· ${formatDateTimeVi(request.respondedAt)}` : ''}
            </div>
            {request.respondedByName && (
              <div className="text-xs text-gray-600 mt-0.5">
                Người xử lý: <strong>{request.respondedByName}</strong>
              </div>
            )}
            {request.responseNote && (
              <p className="text-sm text-gray-800 mt-1.5 italic">"{request.responseNote}"</p>
            )}
          </div>
        )}

        {errorMsg && (
          <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs font-semibold text-red-700">
            {errorMsg}
          </div>
        )}

        {/* Khu vực Đội trưởng xét duyệt */}
        {canReview && request.status === 'PENDING' ? (
          <div className="pt-4 border-t border-gray-100 space-y-3">
            <div>
              <label className="block text-xs font-bold text-gray-700 mb-1">
                Lời nhắn / Lý do gửi tới ứng viên (tùy chọn)
              </label>
              <textarea
                rows={2}
                maxLength={500}
                value={responseNote}
                onChange={(e) => setResponseNote(e.target.value)}
                placeholder="VD: Chào mừng bạn gia nhập đội! Lịch tập tối T5 tại sân Thủ Đức... hoặc lý do từ chối nếu chưa phù hợp."
                className="w-full px-3.5 py-2.5 text-sm border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500/30"
              />
            </div>
            <div className="flex flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                onClick={onClose}
                disabled={processing !== null}
                className="px-4 py-2 rounded-xl bg-gray-100 hover:bg-gray-200 text-gray-700 text-sm font-bold cursor-pointer"
              >
                Đóng
              </button>
              <button
                type="button"
                disabled={processing !== null}
                onClick={() => handleRespond('REJECT')}
                className="px-4 py-2 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-sm font-bold flex items-center gap-1.5 disabled:opacity-60 cursor-pointer"
              >
                <XCircle className="w-4 h-4" />
                {processing === 'REJECT' ? 'Đang từ chối...' : 'Từ chối'}
              </button>
              <button
                type="button"
                disabled={processing !== null}
                onClick={() => handleRespond('APPROVE')}
                className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold flex items-center gap-1.5 disabled:opacity-60 cursor-pointer shadow-xs"
              >
                <UserCheck className="w-4 h-4" />
                {processing === 'APPROVE' ? 'Đang duyệt...' : 'Duyệt vào đội'}
              </button>
            </div>
          </div>
        ) : (
          <div className="flex items-center justify-end gap-2 pt-3 border-t border-gray-100">
            {canCancel && request.status === 'PENDING' && (
              <button
                type="button"
                disabled={processing !== null}
                onClick={handleCancel}
                className="px-4 py-2 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-sm font-bold disabled:opacity-60 cursor-pointer"
              >
                {processing === 'CANCEL' ? 'Đang hủy...' : 'Hủy đơn xin vào đội'}
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="px-5 py-2 rounded-xl bg-gray-100 hover:bg-gray-200 text-gray-700 text-sm font-bold cursor-pointer"
            >
              Đóng
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
