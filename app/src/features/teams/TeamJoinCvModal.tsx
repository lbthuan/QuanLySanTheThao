import { useEffect, useState, useRef } from 'react';
import {
  X,
  FileText,
  Upload,
  Trash2,
  Star,
  User as UserIcon,
  MapPin,
  ShieldCheck,
  Send,
} from 'lucide-react';
import { useAuthStore } from '../../shared/stores/authStore';
import { getProfile } from '../auth/auth.api';
import {
  submitTeamJoinRequestApi,
  type TeamSummary,
  type TeamDetail,
} from './team.api';

const SKILL_LEVELS = ['Mới chơi', 'Phong trào', 'Trung bình', 'Khá', 'Bán chuyên'];

function getPositionSuggestions(sportName?: string): string[] {
  const s = (sportName || '').toLowerCase();
  if (s.includes('bóng đá') || s.includes('futsal')) {
    return ['Thủ môn', 'Hậu vệ', 'Tiền vệ', 'Tiền đạo', 'Đa năng'];
  }
  if (s.includes('cầu lông')) {
    return ['Đánh đơn', 'Đánh đôi nam/nữ', 'Đôi nam nữ', 'Đa năng'];
  }
  if (s.includes('bóng rổ')) {
    return ['Point Guard (PG)', 'Shooting Guard (SG)', 'Small Forward (SF)', 'Power Forward (PF)', 'Center (C)'];
  }
  if (s.includes('bóng chuyền')) {
    return ['Chủ công', 'Phụ công', 'Chuyền hai', 'Đối chuyền', 'Libero'];
  }
  if (s.includes('tennis') || s.includes('pickleball')) {
    return ['Đánh đơn', 'Đánh đôi', 'Lưới / Phòng thủ', 'Đa năng'];
  }
  return ['Tấn công', 'Phòng thủ', 'Hỗ trợ', 'Đa năng'];
}

export function getBackendAssetUrl(url?: string | null): string {
  if (!url) return '';
  if (url.startsWith('http://') || url.startsWith('https://') || url.startsWith('data:')) {
    return url;
  }
  const backendBase = (import.meta.env.VITE_API_URL || 'http://localhost:3000/api').replace(
    /\/api\/?$/,
    ''
  );
  return `${backendBase}${url.startsWith('/') ? '' : '/'}${url}`;
}

interface TeamJoinCvModalProps {
  team: TeamSummary | TeamDetail;
  onClose: () => void;
  onSubmitted: (message: string) => void;
}

export default function TeamJoinCvModal({ team, onClose, onSubmitted }: TeamJoinCvModalProps) {
  const { user } = useAuthStore();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [profilePreview, setProfilePreview] = useState<{
    fullName: string;
    email: string;
    phone: string;
    avatarUrl: string | null;
    reputationScore: number;
    address: string;
    bio: string;
  }>({
    fullName: user?.fullName || '',
    email: user?.email || '',
    phone: user?.phone || '',
    avatarUrl: user?.avatarUrl || null,
    reputationScore: user?.reputationScore ?? 5.0,
    address: user?.address || '',
    bio: '',
  });

  const [form, setForm] = useState({
    contactPhone: user?.phone || '',
    position: '',
    skillLevel: SKILL_LEVELS.includes(team.level) ? team.level : 'Phong trào',
    preferredJerseyNumber: '',
    heightCm: '',
    weightKg: '',
    experience: '',
    availability: '',
    achievements: '',
    introduction: '',
  });
  const [cvFile, setCvFile] = useState<File | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    getProfile()
      .then((p) => {
        if (cancelled || !p) return;
        setProfilePreview({
          fullName: p.fullName || user?.fullName || '',
          email: p.email || user?.email || '',
          phone: p.phone || '',
          avatarUrl: p.avatarUrl || user?.avatarUrl || null,
          reputationScore: Number(p.reputationScore ?? user?.reputationScore ?? 5.0),
          address: p.address || '',
          bio: p.bio || '',
        });
        setForm((prev) => ({
          ...prev,
          contactPhone: prev.contactPhone || p.phone || '',
          introduction: prev.introduction || p.bio || '',
        }));
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [user?.id]);

  const positionSuggestions = getPositionSuggestions(team.sportName);

  function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      setErrorMsg('Tệp CV đính kèm không được vượt quá 5MB.');
      return;
    }
    setErrorMsg(null);
    setCvFile(file);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg(null);

    if (form.position.trim().length < 2) {
      setErrorMsg('Vui lòng nhập vị trí thi đấu / sở trường của bạn (tối thiểu 2 ký tự).');
      return;
    }
    if (form.experience.trim().length < 5) {
      setErrorMsg('Vui lòng mô tả kinh nghiệm thi đấu của bạn (tối thiểu 5 ký tự).');
      return;
    }
    if (form.introduction.trim().length < 5) {
      setErrorMsg('Vui lòng nhập giới thiệu bản thân và lý do xin gia nhập đội (tối thiểu 5 ký tự).');
      return;
    }

    setSubmitting(true);
    try {
      const res = await submitTeamJoinRequestApi(team.teamId, {
        fullName: profilePreview.fullName || user?.fullName,
        contactPhone: form.contactPhone.trim() || undefined,
        position: form.position.trim(),
        skillLevel: form.skillLevel,
        preferredJerseyNumber: form.preferredJerseyNumber.trim() || undefined,
        heightCm: form.heightCm.trim() || undefined,
        weightKg: form.weightKg.trim() || undefined,
        experience: form.experience.trim(),
        availability: form.availability.trim() || undefined,
        achievements: form.achievements.trim() || undefined,
        introduction: form.introduction.trim(),
        cvFile,
      });
      onSubmitted(res.message || `Đã gửi CV xin gia nhập đội "${team.teamName}"!`);
    } catch (err: unknown) {
      const eObj = err as {
        isUserCancelled?: boolean;
        response?: { data?: { message?: string } };
      };
      if (eObj.isUserCancelled) return;
      setErrorMsg(eObj.response?.data?.message || 'Không thể gửi CV xin gia nhập đội.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/65 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-white rounded-3xl max-w-2xl w-full p-6 shadow-2xl border border-gray-100 my-6 max-h-[92vh] overflow-y-auto space-y-5">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 pb-4 border-b border-gray-100">
          <div>
            <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200 mb-1.5">
              <FileText className="w-3.5 h-3.5" />
              Hồ sơ (CV) cá nhân xin gia nhập đội
            </div>
            <h2 className="text-xl font-extrabold text-gray-900">
              Xin vào đội {team.teamName}
            </h2>
            <div className="flex flex-wrap items-center gap-2 text-xs text-gray-500 mt-1">
              <span className="font-semibold text-blue-700">{team.sportName}</span>
              <span>· Trình độ: {team.level}</span>
              <span>· Đội trưởng: <strong className="text-gray-700">{team.captainName}</strong></span>
              {team.homeArea && (
                <span className="inline-flex items-center gap-0.5">
                  · <MapPin className="w-3 h-3" /> {team.homeArea}
                </span>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl hover:bg-gray-100 text-gray-500 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Tóm tắt hồ sơ SportLink tự động đính kèm */}
        <div className="bg-slate-50 border border-slate-200/80 rounded-2xl p-3.5 flex items-center gap-3.5">
          {profilePreview.avatarUrl ? (
            <img
              src={getBackendAssetUrl(profilePreview.avatarUrl)}
              alt={profilePreview.fullName}
              className="w-12 h-12 rounded-xl object-cover border border-slate-200 shrink-0"
            />
          ) : (
            <div className="w-12 h-12 rounded-xl bg-[#0c2f68] text-white font-extrabold text-lg flex items-center justify-center shrink-0">
              {(profilePreview.fullName || 'U').trim().charAt(0).toUpperCase()}
            </div>
          )}
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-sm font-extrabold text-gray-900 truncate">
                {profilePreview.fullName || 'Người chơi SportLink'}
              </span>
              <span className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded-full text-[11px] font-bold bg-amber-100 text-amber-800">
                <Star className="w-3 h-3 fill-amber-500 text-amber-500" />
                {profilePreview.reputationScore.toFixed(1)} Uy tín
              </span>
            </div>
            <div className="text-xs text-gray-500 truncate mt-0.5">
              {profilePreview.email}
              {profilePreview.address ? ` · ${profilePreview.address}` : ''}
            </div>
            <div className="text-[11px] text-blue-700 font-medium mt-1 flex items-center gap-1">
              <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
              Thông tin tài khoản & điểm uy tín sẽ tự động hiển thị trong CV gửi tới Đội trưởng.
            </div>
          </div>
        </div>

        {errorMsg && (
          <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs font-semibold text-red-700">
            {errorMsg}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          {/* Vị trí thi đấu + gợi ý nhanh */}
          <div>
            <label className="block text-xs font-bold text-gray-700 mb-1">
              Vị trí thi đấu / Vai trò sở trường *
            </label>
            <input
              type="text"
              required
              maxLength={100}
              value={form.position}
              onChange={(e) => setForm({ ...form, position: e.target.value })}
              placeholder="Ví dụ: Tiền vệ cánh, Hậu vệ trung tâm, Đánh đôi..."
              className="w-full px-3.5 py-2.5 text-sm border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500/30"
            />
            <div className="flex flex-wrap gap-1.5 mt-2">
              {positionSuggestions.map((pos) => (
                <button
                  key={pos}
                  type="button"
                  onClick={() => setForm({ ...form, position: pos })}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition cursor-pointer ${
                    form.position === pos
                      ? 'bg-blue-600 text-white border-blue-600'
                      : 'bg-gray-50 text-gray-600 border-gray-200 hover:bg-blue-50 hover:text-blue-700'
                  }`}
                >
                  {pos}
                </button>
              ))}
            </div>
          </div>

          {/* Trình độ & SĐT liên hệ */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-gray-700 mb-1">
                Trình độ tự đánh giá *
              </label>
              <select
                value={form.skillLevel}
                onChange={(e) => setForm({ ...form, skillLevel: e.target.value })}
                className="w-full px-3.5 py-2.5 text-sm border border-gray-200 rounded-xl bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/30"
              >
                {SKILL_LEVELS.map((lv) => (
                  <option key={lv} value={lv}>
                    {lv}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-bold text-gray-700 mb-1">
                Số điện thoại liên hệ
              </label>
              <input
                type="tel"
                maxLength={30}
                value={form.contactPhone}
                onChange={(e) => setForm({ ...form, contactPhone: e.target.value })}
                placeholder="09xxxxxxxx"
                className="w-full px-3.5 py-2.5 text-sm border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500/30"
              />
            </div>
          </div>

          {/* Thể hình & Số áo */}
          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-bold text-gray-700 mb-1">Số áo mong muốn</label>
              <input
                type="number"
                min={1}
                max={99}
                value={form.preferredJerseyNumber}
                onChange={(e) => setForm({ ...form, preferredJerseyNumber: e.target.value })}
                placeholder="VD: 10"
                className="w-full px-3 py-2 text-sm border border-gray-200 rounded-xl"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-gray-700 mb-1">Chiều cao (cm)</label>
              <input
                type="number"
                min={100}
                max={250}
                value={form.heightCm}
                onChange={(e) => setForm({ ...form, heightCm: e.target.value })}
                placeholder="VD: 175"
                className="w-full px-3 py-2 text-sm border border-gray-200 rounded-xl"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-gray-700 mb-1">Cân nặng (kg)</label>
              <input
                type="number"
                min={30}
                max={200}
                value={form.weightKg}
                onChange={(e) => setForm({ ...form, weightKg: e.target.value })}
                placeholder="VD: 68"
                className="w-full px-3 py-2 text-sm border border-gray-200 rounded-xl"
              />
            </div>
          </div>

          {/* Kinh nghiệm thi đấu */}
          <div>
            <label className="block text-xs font-bold text-gray-700 mb-1">
              Kinh nghiệm thi đấu *
            </label>
            <textarea
              required
              rows={2}
              maxLength={1000}
              value={form.experience}
              onChange={(e) => setForm({ ...form, experience: e.target.value })}
              placeholder="VD: 3 năm chơi phong trào sân 7, từng thi đấu cho CLB sinh viên, thể lực ổn định..."
              className="w-full px-3.5 py-2.5 text-sm border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500/30"
            />
          </div>

          {/* Lịch rảnh & Thành tích */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-gray-700 mb-1">
                Lịch rảnh có thể tập / thi đấu
              </label>
              <input
                type="text"
                maxLength={300}
                value={form.availability}
                onChange={(e) => setForm({ ...form, availability: e.target.value })}
                placeholder="VD: Tối T3, T5, T7 và cuối tuần"
                className="w-full px-3.5 py-2.5 text-sm border border-gray-200 rounded-xl"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-gray-700 mb-1">
                Thành tích nổi bật (nếu có)
              </label>
              <input
                type="text"
                maxLength={500}
                value={form.achievements}
                onChange={(e) => setForm({ ...form, achievements: e.target.value })}
                placeholder="VD: Á quân giải sinh viên 2025..."
                className="w-full px-3.5 py-2.5 text-sm border border-gray-200 rounded-xl"
              />
            </div>
          </div>

          {/* Giới thiệu bản thân */}
          <div>
            <label className="block text-xs font-bold text-gray-700 mb-1">
              Giới thiệu bản thân & Lý do muốn vào đội *
            </label>
            <textarea
              required
              rows={3}
              maxLength={1000}
              value={form.introduction}
              onChange={(e) => setForm({ ...form, introduction: e.target.value })}
              placeholder="Chia sẻ phong cách chơi bóng, tinh thần đồng đội và mong muốn của bạn khi gia nhập đội..."
              className="w-full px-3.5 py-2.5 text-sm border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500/30"
            />
          </div>

          {/* Đính kèm tệp CV (tùy chọn) */}
          <div>
            <label className="block text-xs font-bold text-gray-700 mb-1">
              Đính kèm tệp CV / Hồ sơ thể thao (tùy chọn · PDF, DOC, DOCX, ảnh ≤ 5MB)
            </label>
            <input
              ref={fileInputRef}
              type="file"
              accept=".pdf,.doc,.docx,.jpg,.jpeg,.png,.webp"
              onChange={handleFileChange}
              className="hidden"
            />
            {cvFile ? (
              <div className="flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl bg-blue-50 border border-blue-200 text-xs">
                <div className="flex items-center gap-2 min-w-0">
                  <FileText className="w-4 h-4 text-blue-600 shrink-0" />
                  <span className="font-semibold text-blue-900 truncate">{cvFile.name}</span>
                  <span className="text-blue-600 shrink-0">
                    ({(cvFile.size / 1024).toFixed(0)} KB)
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setCvFile(null)}
                  className="p-1 rounded-lg hover:bg-blue-100 text-red-600 cursor-pointer"
                  title="Xóa tệp đính kèm"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="w-full py-3 px-4 rounded-xl border-2 border-dashed border-gray-200 hover:border-blue-400 hover:bg-blue-50/40 text-xs font-semibold text-gray-600 flex items-center justify-center gap-2 transition cursor-pointer"
              >
                <Upload className="w-4 h-4 text-blue-600" />
                Chọn tệp CV cá nhân để đính kèm (không bắt buộc)
              </button>
            )}
          </div>

          {/* Actions */}
          <div className="flex items-center justify-between gap-3 pt-3 border-t border-gray-100">
            <span className="text-[11px] text-gray-500 flex items-center gap-1">
              <UserIcon className="w-3.5 h-3.5" />
              Đội trưởng sẽ nhận thông báo và xem xét duyệt CV của bạn.
            </span>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-xl bg-gray-100 hover:bg-gray-200 text-gray-700 text-sm font-bold cursor-pointer"
              >
                Hủy
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold flex items-center gap-1.5 disabled:opacity-60 cursor-pointer shadow-xs"
              >
                <Send className="w-4 h-4" />
                {submitting ? 'Đang gửi CV...' : 'Gửi CV xin vào đội'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
