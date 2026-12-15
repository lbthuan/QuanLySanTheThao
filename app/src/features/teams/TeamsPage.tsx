import { useEffect, useState, useMemo } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import {
  Users,
  Plus,
  Mail,
  UserPlus,
  Shield,
  Crown,
  Trophy,
  Search,
  Swords,
  LogOut,
  Trash2,
  X,
  TrendingUp,
  MapPin,
  Sparkles,
  FileText,
  ClipboardList,
  Clock,
  CheckCircle2,
  XCircle,
  Eye,
  Star,
  Paperclip,
} from 'lucide-react';
import { useAuthStore } from '../../shared/stores/authStore';
import { getAllSportsApi, type SportItem } from '../sports/sport.api';
import {
  getTeamsApi,
  getTeamDetailApi,
  createTeamApi,
  searchInvitableUsersApi,
  inviteMemberToTeamApi,
  getMyTeamInvitationsApi,
  respondTeamInvitationApi,
  updateTeamMemberRoleApi,
  removeTeamMemberApi,
  getMyTeamJoinRequestsApi,
  getCaptainTeamJoinRequestsApi,
  respondTeamJoinRequestApi,
  cancelTeamJoinRequestApi,
  type TeamSummary,
  type TeamDetail,
  type MyInvitationItem,
  type InvitableUser,
  type TeamJoinRequestItem,
} from './team.api';
import TeamJoinCvModal, { getBackendAssetUrl } from './TeamJoinCvModal';
import TeamCvReviewModal, { getRequestStatusBadge } from './TeamCvReviewModal';

const LEVELS = ['Phong trào', 'Trung bình', 'Khá', 'Bán chuyên'];

type DashboardTab = 'my' | 'explore' | 'requests' | 'invitations';

function getTierBadgeClass(code?: string) {
  switch (code) {
    case 'LEGEND':
      return 'bg-amber-100 text-amber-800 border-amber-300';
    case 'DIAMOND':
      return 'bg-cyan-100 text-cyan-800 border-cyan-300';
    case 'GOLD':
      return 'bg-yellow-100 text-yellow-800 border-yellow-300';
    case 'SILVER':
      return 'bg-slate-100 text-slate-700 border-slate-300';
    default:
      return 'bg-orange-50 text-orange-700 border-orange-200';
  }
}

function getRoleBadge(role: string) {
  if (role === 'CAPTAIN') {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-amber-100 text-amber-800 border border-amber-200">
        <Crown className="w-3 h-3" /> Đội trưởng
      </span>
    );
  }
  if (role === 'VICE_CAPTAIN') {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-blue-100 text-blue-700 border border-blue-200">
        <Shield className="w-3 h-3" /> Đội phó
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-gray-100 text-gray-600 border border-gray-200">
      Thành viên
    </span>
  );
}

function formatDateShortVi(iso?: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
}

function isCancelledErr(err: unknown): boolean {
  return Boolean((err as { isUserCancelled?: boolean })?.isUserCancelled);
}

function extractErrMessage(err: unknown, fallback: string): string {
  const eObj = err as { response?: { data?: { message?: string } }; message?: string };
  return eObj.response?.data?.message || eObj.message || fallback;
}

export default function TeamsPage() {
  const { user, token } = useAuthStore();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  const tabFromUrl = searchParams.get('tab') as DashboardTab | null;
  const initialTab: DashboardTab =
    tabFromUrl && ['my', 'explore', 'requests', 'invitations'].includes(tabFromUrl)
      ? tabFromUrl
      : user
        ? 'my'
        : 'explore';

  const [activeTab, setActiveTab] = useState<DashboardTab>(initialTab);
  const [requestsSubTab, setRequestsSubTab] = useState<'incoming' | 'sent'>('incoming');
  const [incomingStatusFilter, setIncomingStatusFilter] = useState<'PENDING' | 'ALL' | 'APPROVED' | 'REJECTED'>('PENDING');
  const [incomingTeamFilter, setIncomingTeamFilter] = useState<string>('ALL');

  const [sports, setSports] = useState<SportItem[]>([]);
  const [teams, setTeams] = useState<TeamSummary[]>([]);
  const [invitations, setInvitations] = useState<MyInvitationItem[]>([]);
  const [mySentRequests, setMySentRequests] = useState<TeamJoinRequestItem[]>([]);
  const [captainRequests, setCaptainRequests] = useState<TeamJoinRequestItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [sportFilter, setSportFilter] = useState<string>('ALL');
  const [searchText, setSearchText] = useState('');
  const [toast, setToast] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Create team modal
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [createForm, setCreateForm] = useState({
    teamName: '',
    sportId: 1,
    level: 'Phong trào',
    homeArea: 'TP. Thủ Đức, TP.HCM',
    maxMembers: 20,
    description: '',
  });
  const [creating, setCreating] = useState(false);

  // Apply to team (CV modal)
  const [applyTargetTeam, setApplyTargetTeam] = useState<TeamSummary | TeamDetail | null>(null);

  // Review / view CV modal
  const [reviewingRequest, setReviewingRequest] = useState<{
    request: TeamJoinRequestItem;
    canReview: boolean;
    canCancel: boolean;
  } | null>(null);

  // Team detail modal
  const [selectedTeam, setSelectedTeam] = useState<TeamDetail | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);

  // Invite member inside detail modal
  const [inviteSearch, setInviteSearch] = useState('');
  const [inviteCandidates, setInviteCandidates] = useState<InvitableUser[]>([]);
  const [inviteMessage, setInviteMessage] = useState('');
  const [inviting, setInviting] = useState(false);

  function showToast(type: 'success' | 'error', text: string) {
    setToast({ type, text });
    setTimeout(() => setToast(null), 4000);
  }

  async function loadAll() {
    setLoading(true);
    try {
      const [sportList, allTeams] = await Promise.all([
        getAllSportsApi().catch(() => []),
        getTeamsApi(),
      ]);
      setSports(sportList);
      setTeams(allTeams);
      if (sportList.length > 0 && !createForm.sportId) {
        setCreateForm((prev) => ({ ...prev, sportId: sportList[0].sport_id }));
      }
      if (token && user) {
        const [myInvs, sentReqs, capReqs] = await Promise.all([
          getMyTeamInvitationsApi().catch(() => []),
          getMyTeamJoinRequestsApi().catch(() => []),
          getCaptainTeamJoinRequestsApi({ status: 'ALL' }).catch(() => []),
        ]);
        setInvitations(myInvs);
        setMySentRequests(sentReqs);
        setCaptainRequests(capReqs);

        const isCaptainAny = allTeams.some((t) => t.myRole === 'CAPTAIN');
        if (!isCaptainAny && capReqs.length === 0) {
          setRequestsSubTab('sent');
        }
      } else {
        setInvitations([]);
        setMySentRequests([]);
        setCaptainRequests([]);
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Không thể tải danh sách đội bóng.';
      showToast('error', msg);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadAll();
  }, [user?.id, token]);

  useEffect(() => {
    const tabParam = searchParams.get('tab') as DashboardTab | null;
    if (tabParam && ['my', 'explore', 'requests', 'invitations'].includes(tabParam)) {
      setActiveTab(tabParam);
    }
    const teamIdParam = searchParams.get('teamId');
    if (tabParam === 'requests' && teamIdParam && Number(teamIdParam) > 0) {
      setRequestsSubTab('incoming');
      setIncomingTeamFilter(String(Number(teamIdParam)));
    } else if (teamIdParam && Number(teamIdParam) > 0 && tabParam !== 'requests') {
      openTeamDetail(Number(teamIdParam));
    }
  }, [searchParams]);

  async function openTeamDetail(teamId: number) {
    setLoadingDetail(true);
    try {
      const detail = await getTeamDetailApi(teamId);
      setSelectedTeam(detail);
      setInviteSearch('');
      setInviteCandidates([]);
      setInviteMessage('');
    } catch (err: unknown) {
      showToast('error', extractErrMessage(err, 'Không thể tải chi tiết đội bóng.'));
    } finally {
      setLoadingDetail(false);
    }
  }

  useEffect(() => {
    if (!selectedTeam || !token || !inviteSearch.trim()) {
      setInviteCandidates([]);
      return;
    }
    const timer = window.setTimeout(() => {
      searchInvitableUsersApi(inviteSearch.trim(), selectedTeam.teamId)
        .then(setInviteCandidates)
        .catch(() => setInviteCandidates([]));
    }, 250);
    return () => window.clearTimeout(timer);
  }, [inviteSearch, selectedTeam?.teamId, token]);

  const myTeams = useMemo(() => teams.filter((t) => t.isMember), [teams]);
  const myCaptainedTeams = useMemo(() => teams.filter((t) => t.myRole === 'CAPTAIN'), [teams]);

  const pendingIncomingCount = useMemo(
    () => captainRequests.filter((r) => r.status === 'PENDING').length,
    [captainRequests]
  );

  const pendingSentCount = useMemo(
    () => mySentRequests.filter((r) => r.status === 'PENDING').length,
    [mySentRequests]
  );

  const filteredIncomingRequests = useMemo(() => {
    return captainRequests.filter((r) => {
      if (incomingStatusFilter !== 'ALL' && r.status !== incomingStatusFilter) return false;
      if (incomingTeamFilter !== 'ALL' && String(r.teamId) !== incomingTeamFilter) return false;
      return true;
    });
  }, [captainRequests, incomingStatusFilter, incomingTeamFilter]);

  const filteredTeams = useMemo(() => {
    const base = activeTab === 'my' ? myTeams : teams;
    return base.filter((t) => {
      if (sportFilter !== 'ALL' && String(t.sportId) !== sportFilter) return false;
      if (searchText.trim()) {
        const kw = searchText.trim().toLowerCase();
        return (
          t.teamName.toLowerCase().includes(kw) ||
          (t.homeArea || '').toLowerCase().includes(kw) ||
          t.captainName.toLowerCase().includes(kw)
        );
      }
      return true;
    });
  }, [activeTab, myTeams, teams, sportFilter, searchText]);

  const highestElo = useMemo(
    () => (teams.length > 0 ? Math.max(...teams.map((t) => t.points)) : 1000),
    [teams]
  );

  async function handleCreateTeam(e: React.FormEvent) {
    e.preventDefault();
    if (!token) {
      navigate('/login');
      return;
    }
    setCreating(true);
    try {
      const res = await createTeamApi(createForm);
      showToast('success', res.message || 'Tạo đội bóng thành công!');
      setShowCreateModal(false);
      setCreateForm({
        teamName: '',
        sportId: sports[0]?.sport_id || 1,
        level: 'Phong trào',
        homeArea: 'TP. Thủ Đức, TP.HCM',
        maxMembers: 20,
        description: '',
      });
      await loadAll();
      if (res.data?.teamId) {
        setSelectedTeam(res.data);
      }
    } catch (err: unknown) {
      if (isCancelledErr(err)) return;
      showToast('error', extractErrMessage(err, 'Không thể tạo đội bóng.'));
    } finally {
      setCreating(false);
    }
  }

  function handleOpenApplyModal(team: TeamSummary | TeamDetail) {
    if (!token || !user) {
      navigate('/login');
      return;
    }
    setApplyTargetTeam(team);
  }

  async function handleQuickRespondRequest(
    req: TeamJoinRequestItem,
    action: 'APPROVE' | 'REJECT'
  ) {
    try {
      const res = await respondTeamJoinRequestApi(req.teamId, req.requestId, { action });
      showToast(
        'success',
        res.message ||
          (action === 'APPROVE'
            ? `Đã duyệt ${req.applicantName} vào đội!`
            : `Đã từ chối đơn của ${req.applicantName}.`)
      );
      await loadAll();
      if (selectedTeam && selectedTeam.teamId === req.teamId) {
        await openTeamDetail(req.teamId);
      }
    } catch (err: unknown) {
      if (isCancelledErr(err)) return;
      showToast('error', extractErrMessage(err, 'Không thể xử lý đơn xin gia nhập.'));
    }
  }

  async function handleQuickCancelRequest(teamId: number, requestId: number) {
    try {
      const res = await cancelTeamJoinRequestApi(teamId, requestId);
      showToast('success', res.message || 'Đã hủy đơn xin gia nhập đội.');
      await loadAll();
      if (selectedTeam && selectedTeam.teamId === teamId) {
        await openTeamDetail(teamId);
      }
    } catch (err: unknown) {
      if (isCancelledErr(err)) return;
      showToast('error', extractErrMessage(err, 'Không thể hủy đơn xin gia nhập.'));
    }
  }

  async function handleInviteUser(payload: { userId?: number; identifier?: string }) {
    if (!selectedTeam) return;
    setInviting(true);
    try {
      const res = await inviteMemberToTeamApi(selectedTeam.teamId, {
        ...payload,
        message: inviteMessage.trim() || undefined,
      });
      showToast('success', res.message || 'Đã gửi lời mời gia nhập đội!');
      setInviteSearch('');
      setInviteCandidates([]);
      setInviteMessage('');
      await openTeamDetail(selectedTeam.teamId);
    } catch (err: unknown) {
      if (isCancelledErr(err)) return;
      showToast('error', extractErrMessage(err, 'Không thể gửi lời mời.'));
    } finally {
      setInviting(false);
    }
  }

  async function handleRespondInvitation(invId: number, action: 'ACCEPT' | 'REJECT') {
    try {
      const res = await respondTeamInvitationApi(invId, action);
      showToast('success', res.message || 'Đã phản hồi lời mời.');
      await loadAll();
    } catch (err: unknown) {
      if (isCancelledErr(err)) return;
      showToast('error', extractErrMessage(err, 'Không thể xử lý lời mời.'));
    }
  }

  async function handleChangeMemberRole(targetUserId: number, role: 'CAPTAIN' | 'VICE_CAPTAIN' | 'MEMBER') {
    if (!selectedTeam) return;
    try {
      const res = await updateTeamMemberRoleApi(selectedTeam.teamId, targetUserId, role);
      showToast('success', res.message || 'Đã cập nhật vai trò thành viên.');
      setSelectedTeam(res.data);
      await loadAll();
    } catch (err: unknown) {
      if (isCancelledErr(err)) return;
      showToast('error', extractErrMessage(err, 'Không thể đổi vai trò.'));
    }
  }

  async function handleRemoveOrLeave(targetUserId: number, isSelf: boolean) {
    if (!selectedTeam) return;
    try {
      await removeTeamMemberApi(selectedTeam.teamId, targetUserId);
      showToast('success', isSelf ? 'Bạn đã rời khỏi đội bóng.' : 'Đã xóa thành viên khỏi đội.');
      await loadAll();
      if (isSelf) {
        setSelectedTeam(null);
      } else {
        await openTeamDetail(selectedTeam.teamId);
      }
    } catch (err: unknown) {
      if (isCancelledErr(err)) return;
      showToast('error', extractErrMessage(err, 'Không thể thực hiện thao tác.'));
    }
  }

  function findMyPendingRequestForTeam(teamId: number): TeamJoinRequestItem | undefined {
    return mySentRequests.find((r) => r.teamId === teamId && r.status === 'PENDING');
  }

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">
      {/* Toast thông báo */}
      {toast && (
        <div
          className={`fixed bottom-5 right-5 z-50 px-4 py-3 rounded-2xl shadow-xl border text-sm font-semibold flex items-center gap-2 ${
            toast.type === 'success'
              ? 'bg-emerald-600 text-white border-emerald-500'
              : 'bg-red-600 text-white border-red-500'
          }`}
        >
          <span>{toast.text}</span>
          <button type="button" onClick={() => setToast(null)} className="opacity-80 hover:opacity-100 cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Hero Header */}
      <div className="bg-gradient-to-r from-[#0c2f68] via-[#134696] to-[#1d63ed] rounded-3xl p-6 sm:p-8 text-white shadow-lg">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-5">
          <div>
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/15 text-xs font-bold mb-3">
              <Users className="w-3.5 h-3.5" />
              <span>WBS 5.2.6 · Quản lý Đội bóng SportLink</span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight">
              Đội bóng & Thành viên
            </h1>
            <p className="text-blue-100 text-sm mt-1.5 max-w-2xl">
              Thành lập đội bóng của riêng bạn, khám phá đội bóng và gửi CV cá nhân xin gia nhập để Đội trưởng xét duyệt, quản lý đội hình và sẵn sàng nhận kèo thách đấu tranh hạng ELO.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => {
                setActiveTab('explore');
                setSearchParams({});
              }}
              className="px-4 py-2.5 rounded-xl bg-white/15 hover:bg-white/25 text-white text-sm font-bold flex items-center gap-2 border border-white/25 transition cursor-pointer"
            >
              <FileText className="w-4 h-4" />
              Khám phá & Xin vào đội
            </button>
            <button
              type="button"
              onClick={() => (token ? setShowCreateModal(true) : navigate('/login'))}
              className="px-4 py-2.5 rounded-xl bg-white text-[#0c2f68] hover:bg-blue-50 text-sm font-extrabold flex items-center gap-2 shadow-sm transition cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              Tạo đội bóng mới
            </button>
            <button
              type="button"
              onClick={() => navigate('/rankings')}
              className="px-4 py-2.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-900 text-sm font-extrabold flex items-center gap-2 shadow-sm transition cursor-pointer"
            >
              <Trophy className="w-4 h-4" />
              BXH & Thách đấu
            </button>
          </div>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white rounded-2xl p-4 border border-gray-200/80 shadow-xs">
          <div className="text-xs font-semibold text-gray-500">Tổng số đội hoạt động</div>
          <div className="text-2xl font-extrabold text-gray-900 mt-1">{teams.length}</div>
          <div className="text-[11px] text-emerald-600 font-medium mt-1">Đa môn thể thao</div>
        </div>
        <div className="bg-white rounded-2xl p-4 border border-gray-200/80 shadow-xs">
          <div className="text-xs font-semibold text-gray-500">Đội của tôi</div>
          <div className="text-2xl font-extrabold text-blue-600 mt-1">{myTeams.length}</div>
          <div className="text-[11px] text-gray-500 mt-1">
            {myCaptainedTeams.length} đội làm Đội trưởng
          </div>
        </div>
        <button
          type="button"
          onClick={() => {
            setActiveTab('requests');
            setRequestsSubTab(myCaptainedTeams.length > 0 ? 'incoming' : 'sent');
            setSearchParams({ tab: 'requests' });
          }}
          className="text-left bg-white rounded-2xl p-4 border border-gray-200/80 hover:border-amber-300 shadow-xs transition cursor-pointer"
        >
          <div className="text-xs font-semibold text-gray-500">CV xin vào đội chờ duyệt</div>
          <div className="text-2xl font-extrabold text-amber-600 mt-1">
            {myCaptainedTeams.length > 0 ? pendingIncomingCount : pendingSentCount}
          </div>
          <div className="text-[11px] text-gray-500 mt-1">
            {myCaptainedTeams.length > 0
              ? `${pendingSentCount} đơn bạn gửi · ${invitations.length} lời mời`
              : `${invitations.length} lời mời từ đội khác`}
          </div>
        </button>
        <div className="bg-white rounded-2xl p-4 border border-gray-200/80 shadow-xs">
          <div className="text-xs font-semibold text-gray-500">Điểm ELO cao nhất</div>
          <div className="text-2xl font-extrabold text-indigo-600 mt-1">{highestElo}</div>
          <div className="text-[11px] text-indigo-600 font-medium mt-1">Top 1 toàn hệ thống</div>
        </div>
      </div>

      {/* Tabs + Bộ lọc */}
      <div className="bg-white rounded-2xl border border-gray-200/80 p-4 shadow-xs space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={() => {
                setActiveTab('my');
                setSearchParams({});
              }}
              className={`px-4 py-2 rounded-xl text-sm font-bold transition cursor-pointer ${
                activeTab === 'my'
                  ? 'bg-blue-600 text-white shadow-xs'
                  : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
              }`}
            >
              Đội của tôi ({myTeams.length})
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveTab('explore');
                setSearchParams({});
              }}
              className={`px-4 py-2 rounded-xl text-sm font-bold transition cursor-pointer ${
                activeTab === 'explore'
                  ? 'bg-blue-600 text-white shadow-xs'
                  : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
              }`}
            >
              Khám phá đội bóng ({teams.length})
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveTab('requests');
                setSearchParams({ tab: 'requests' });
              }}
              className={`px-4 py-2 rounded-xl text-sm font-bold transition flex items-center gap-1.5 cursor-pointer ${
                activeTab === 'requests'
                  ? 'bg-emerald-600 text-white shadow-xs'
                  : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
              }`}
            >
              <ClipboardList className="w-4 h-4" />
              Đơn xin vào đội
              {pendingIncomingCount > 0 ? (
                <span className="px-1.5 py-0.5 rounded-full text-[10px] font-black bg-red-500 text-white">
                  {pendingIncomingCount}
                </span>
              ) : pendingSentCount > 0 ? (
                <span className="px-1.5 py-0.5 rounded-full text-[10px] font-black bg-amber-500 text-white">
                  {pendingSentCount}
                </span>
              ) : null}
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveTab('invitations');
                setSearchParams({ tab: 'invitations' });
              }}
              className={`px-4 py-2 rounded-xl text-sm font-bold transition flex items-center gap-1.5 cursor-pointer ${
                activeTab === 'invitations'
                  ? 'bg-amber-500 text-white shadow-xs'
                  : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
              }`}
            >
              <Mail className="w-4 h-4" />
              Lời mời vào đội
              {invitations.length > 0 && (
                <span className="px-1.5 py-0.5 rounded-full text-[10px] font-black bg-red-500 text-white">
                  {invitations.length}
                </span>
              )}
            </button>
          </div>

          {(activeTab === 'my' || activeTab === 'explore') && (
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchText}
                  onChange={(e) => setSearchText(e.target.value)}
                  placeholder="Tìm tên đội, khu vực, đội trưởng..."
                  className="pl-9 pr-3 py-2 text-sm border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500/30 w-60"
                />
              </div>
              <select
                value={sportFilter}
                onChange={(e) => setSportFilter(e.target.value)}
                className="px-3 py-2 text-sm border border-gray-200 rounded-xl bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/30"
              >
                <option value="ALL">Tất cả môn thể thao</option>
                {sports.map((s) => (
                  <option key={s.sport_id} value={String(s.sport_id)}>
                    {s.sport_name}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        {/* Nội dung Tab Đơn xin vào đội (CV cá nhân) */}
        {activeTab === 'requests' ? (
          !token ? (
            <div className="py-12 text-center">
              <p className="text-gray-600 text-sm">
                Vui lòng đăng nhập để xem và xét duyệt hồ sơ (CV) xin gia nhập đội bóng.
              </p>
              <button
                type="button"
                onClick={() => navigate('/login')}
                className="mt-3 px-5 py-2 bg-blue-600 text-white rounded-xl text-sm font-bold hover:bg-blue-700 cursor-pointer"
              >
                Đăng nhập ngay
              </button>
            </div>
          ) : (
            <div className="space-y-4">
              {/* Sub-tabs: Đội trưởng duyệt vs Đơn tôi đã gửi */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-gray-100">
                <div className="flex items-center gap-2 flex-wrap">
                  <button
                    type="button"
                    onClick={() => setRequestsSubTab('incoming')}
                    className={`px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 transition cursor-pointer ${
                      requestsSubTab === 'incoming'
                        ? 'bg-[#0c2f68] text-white'
                        : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                    }`}
                  >
                    <Crown className="w-3.5 h-3.5" />
                    CV cần duyệt (Đội trưởng)
                    {pendingIncomingCount > 0 && (
                      <span className="px-1.5 py-0.5 rounded-full text-[10px] font-black bg-red-500 text-white">
                        {pendingIncomingCount}
                      </span>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => setRequestsSubTab('sent')}
                    className={`px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 transition cursor-pointer ${
                      requestsSubTab === 'sent'
                        ? 'bg-[#0c2f68] text-white'
                        : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                    }`}
                  >
                    <FileText className="w-3.5 h-3.5" />
                    Đơn tôi đã gửi ({mySentRequests.length})
                  </button>
                </div>

                {requestsSubTab === 'incoming' && captainRequests.length > 0 && (
                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      value={incomingStatusFilter}
                      onChange={(e) =>
                        setIncomingStatusFilter(e.target.value as 'PENDING' | 'ALL' | 'APPROVED' | 'REJECTED')
                      }
                      className="px-3 py-1.5 text-xs font-semibold border border-gray-200 rounded-xl bg-white"
                    >
                      <option value="PENDING">Đang chờ duyệt</option>
                      <option value="APPROVED">Đã duyệt</option>
                      <option value="REJECTED">Đã từ chối</option>
                      <option value="ALL">Tất cả trạng thái</option>
                    </select>
                    {myCaptainedTeams.length > 1 && (
                      <select
                        value={incomingTeamFilter}
                        onChange={(e) => setIncomingTeamFilter(e.target.value)}
                        className="px-3 py-1.5 text-xs font-semibold border border-gray-200 rounded-xl bg-white"
                      >
                        <option value="ALL">Tất cả đội của tôi</option>
                        {myCaptainedTeams.map((t) => (
                          <option key={t.teamId} value={String(t.teamId)}>
                            {t.teamName}
                          </option>
                        ))}
                      </select>
                    )}
                  </div>
                )}
              </div>

              {requestsSubTab === 'incoming' ? (
                myCaptainedTeams.length === 0 ? (
                  <div className="py-12 text-center space-y-2">
                    <p className="text-gray-500 text-sm">
                      Bạn chưa làm Đội trưởng của đội bóng nào. Chỉ Đội trưởng mới có quyền xem và xét duyệt CV xin vào đội.
                    </p>
                    <button
                      type="button"
                      onClick={() => setShowCreateModal(true)}
                      className="px-4 py-2 rounded-xl bg-blue-600 text-white text-xs font-bold hover:bg-blue-700 cursor-pointer"
                    >
                      + Tạo đội bóng của bạn
                    </button>
                  </div>
                ) : filteredIncomingRequests.length === 0 ? (
                  <div className="py-12 text-center text-gray-500 text-sm">
                    {incomingStatusFilter === 'PENDING'
                      ? 'Hiện chưa có CV xin vào đội nào đang chờ bạn duyệt.'
                      : 'Không có hồ sơ xin gia nhập nào khớp với bộ lọc.'}
                  </div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {filteredIncomingRequests.map((req) => (
                      <div
                        key={req.requestId}
                        className={`p-5 rounded-2xl border flex flex-col justify-between gap-4 transition ${
                          req.status === 'PENDING'
                            ? 'border-amber-200 bg-amber-50/30'
                            : 'border-gray-200 bg-white'
                        }`}
                      >
                        <div className="space-y-3">
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex items-center gap-3 min-w-0">
                              {req.applicantAvatar ? (
                                <img
                                  src={getBackendAssetUrl(req.applicantAvatar)}
                                  alt={req.applicantName}
                                  className="w-11 h-11 rounded-xl object-cover border border-gray-200 shrink-0"
                                />
                              ) : (
                                <div className="w-11 h-11 rounded-xl bg-[#0c2f68] text-white font-extrabold flex items-center justify-center shrink-0">
                                  {req.applicantName.trim().charAt(0).toUpperCase()}
                                </div>
                              )}
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <span className="text-sm font-extrabold text-gray-900 truncate">
                                    {req.applicantName}
                                  </span>
                                  <span className="inline-flex items-center gap-0.5 text-[11px] font-bold text-amber-600">
                                    <Star className="w-3 h-3 fill-amber-500 text-amber-500" />
                                    {req.applicantReputation.toFixed(1)}
                                  </span>
                                </div>
                                <div className="text-[11px] text-gray-500">
                                  Xin vào <strong className="text-blue-700">{req.teamName}</strong> ·{' '}
                                  {formatDateShortVi(req.createdAt)}
                                </div>
                              </div>
                            </div>
                            {getRequestStatusBadge(req.status)}
                          </div>

                          <div className="flex flex-wrap gap-1.5 text-[11px]">
                            <span className="px-2.5 py-0.5 rounded-lg bg-blue-50 text-blue-700 font-bold border border-blue-100">
                              Vị trí: {req.position}
                            </span>
                            <span className="px-2.5 py-0.5 rounded-lg bg-indigo-50 text-indigo-700 font-bold border border-indigo-100">
                              Trình độ: {req.skillLevel}
                            </span>
                            {req.preferredJerseyNumber && (
                              <span className="px-2.5 py-0.5 rounded-lg bg-slate-100 text-slate-700 font-bold">
                                Áo #{req.preferredJerseyNumber}
                              </span>
                            )}
                            {req.cvFileUrl && (
                              <span className="px-2.5 py-0.5 rounded-lg bg-emerald-50 text-emerald-700 font-bold inline-flex items-center gap-1 border border-emerald-100">
                                <Paperclip className="w-3 h-3" /> Có tệp CV
                              </span>
                            )}
                          </div>

                          <p className="text-xs text-gray-700 bg-white rounded-xl p-3 border border-gray-100 line-clamp-2">
                            <strong className="text-gray-900">Kinh nghiệm:</strong> {req.experience}
                          </p>
                          <p className="text-xs text-gray-600 line-clamp-2 italic">
                            "{req.introduction}"
                          </p>
                        </div>

                        <div className="flex items-center gap-2 pt-2 border-t border-gray-100">
                          <button
                            type="button"
                            onClick={() =>
                              setReviewingRequest({
                                request: req,
                                canReview: req.status === 'PENDING',
                                canCancel: false,
                              })
                            }
                            className="flex-1 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold flex items-center justify-center gap-1.5 transition cursor-pointer"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            Xem CV chi tiết
                          </button>
                          {req.status === 'PENDING' && (
                            <>
                              <button
                                type="button"
                                onClick={() => handleQuickRespondRequest(req, 'APPROVE')}
                                className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-1 transition cursor-pointer"
                              >
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                Duyệt
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  setReviewingRequest({
                                    request: req,
                                    canReview: true,
                                    canCancel: false,
                                  })
                                }
                                className="px-3.5 py-2 rounded-xl bg-white hover:bg-rose-50 text-rose-600 border border-rose-200 text-xs font-bold flex items-center gap-1 transition cursor-pointer"
                              >
                                <XCircle className="w-3.5 h-3.5" />
                                Từ chối
                              </button>
                            </>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )
              ) : mySentRequests.length === 0 ? (
                <div className="py-12 text-center space-y-3">
                  <p className="text-gray-500 text-sm">
                    Bạn chưa gửi CV xin gia nhập đội bóng nào. Hãy vào mục Khám phá đội bóng để chọn đội phù hợp!
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setActiveTab('explore');
                      setSearchParams({});
                    }}
                    className="px-4 py-2 rounded-xl bg-blue-600 text-white text-xs font-bold hover:bg-blue-700 cursor-pointer"
                  >
                    Khám phá đội bóng ngay
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {mySentRequests.map((req) => {
                    const matchedTeam = teams.find((t) => t.teamId === req.teamId);
                    return (
                      <div
                        key={req.requestId}
                        className="p-5 rounded-2xl border border-gray-200 bg-white flex flex-col justify-between gap-4"
                      >
                        <div className="space-y-2.5">
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-blue-50 text-blue-700">
                                {req.sportName}
                              </span>
                              <h3 className="text-base font-extrabold text-gray-900 mt-1.5">
                                {req.teamName}
                              </h3>
                              <p className="text-xs text-gray-500">
                                Đội trưởng: <strong className="text-gray-700">{req.captainName}</strong> · Gửi ngày{' '}
                                {formatDateShortVi(req.createdAt)}
                              </p>
                            </div>
                            {getRequestStatusBadge(req.status)}
                          </div>

                          <div className="flex flex-wrap gap-1.5 text-[11px]">
                            <span className="px-2.5 py-0.5 rounded-lg bg-slate-100 text-slate-700 font-semibold">
                              Vị trí: {req.position}
                            </span>
                            <span className="px-2.5 py-0.5 rounded-lg bg-slate-100 text-slate-700 font-semibold">
                              Trình độ: {req.skillLevel}
                            </span>
                          </div>

                          {req.responseNote && (
                            <div
                              className={`p-2.5 rounded-xl text-xs border ${
                                req.status === 'APPROVED'
                                  ? 'bg-emerald-50 border-emerald-100 text-emerald-800'
                                  : 'bg-rose-50 border-rose-100 text-rose-800'
                              }`}
                            >
                              <strong>Phản hồi của Đội trưởng:</strong> "{req.responseNote}"
                            </div>
                          )}
                        </div>

                        <div className="flex items-center gap-2 pt-2 border-t border-gray-100">
                          <button
                            type="button"
                            onClick={() =>
                              setReviewingRequest({
                                request: req,
                                canReview: false,
                                canCancel: req.status === 'PENDING',
                              })
                            }
                            className="flex-1 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            Xem CV đã gửi
                          </button>
                          {req.status === 'PENDING' && (
                            <button
                              type="button"
                              onClick={() => handleQuickCancelRequest(req.teamId, req.requestId)}
                              className="px-3.5 py-2 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-600 border border-rose-200 text-xs font-bold cursor-pointer"
                            >
                              Hủy đơn
                            </button>
                          )}
                          {req.status === 'REJECTED' && matchedTeam && !matchedTeam.isMember && (
                            <button
                              type="button"
                              onClick={() => handleOpenApplyModal(matchedTeam)}
                              className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer"
                            >
                              Gửi lại CV
                            </button>
                          )}
                          {req.status === 'APPROVED' && (
                            <button
                              type="button"
                              onClick={() => openTeamDetail(req.teamId)}
                              className="px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold cursor-pointer"
                            >
                              Vào trang đội
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )
        ) : activeTab === 'invitations' ? (
          /* Nội dung Tab Lời mời */
          !token ? (
            <div className="py-12 text-center">
              <p className="text-gray-600 text-sm">Vui lòng đăng nhập để xem các lời mời gia nhập đội bóng.</p>
              <button
                type="button"
                onClick={() => navigate('/login')}
                className="mt-3 px-5 py-2 bg-blue-600 text-white rounded-xl text-sm font-bold hover:bg-blue-700 cursor-pointer"
              >
                Đăng nhập ngay
              </button>
            </div>
          ) : invitations.length === 0 ? (
            <div className="py-12 text-center text-gray-500 text-sm">
              Bạn chưa có lời mời gia nhập đội bóng nào đang chờ xử lý.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {invitations.map((inv) => (
                <div
                  key={inv.invitationId}
                  className="p-5 rounded-2xl border border-amber-200 bg-amber-50/40 flex flex-col justify-between gap-4"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-blue-100 text-blue-700">
                        {inv.sportName}
                      </span>
                      <span className="text-xs font-bold text-indigo-700">{inv.points} điểm ELO</span>
                    </div>
                    <h3 className="text-lg font-extrabold text-gray-900 mt-2">{inv.teamName}</h3>
                    <p className="text-xs text-gray-600 mt-1">
                      Người mời: <span className="font-semibold text-gray-900">{inv.inviterName}</span> · Trình độ: {inv.level}
                    </p>
                    {inv.message && (
                      <p className="mt-2 text-xs text-gray-700 bg-white rounded-xl p-2.5 border border-amber-100 italic">
                        "{inv.message}"
                      </p>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleRespondInvitation(inv.invitationId, 'ACCEPT')}
                      className="flex-1 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition cursor-pointer"
                    >
                      Chấp nhận gia nhập
                    </button>
                    <button
                      type="button"
                      onClick={() => handleRespondInvitation(inv.invitationId, 'REJECT')}
                      className="px-4 py-2 rounded-xl bg-white hover:bg-red-50 text-red-600 border border-red-200 text-xs font-bold transition cursor-pointer"
                    >
                      Từ chối
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )
        ) : loading ? (
          <div className="py-12 text-center text-gray-500 text-sm">Đang tải danh sách đội bóng...</div>
        ) : filteredTeams.length === 0 ? (
          <div className="py-12 text-center space-y-3">
            <p className="text-gray-500 text-sm">
              {activeTab === 'my'
                ? 'Bạn chưa tham gia đội bóng nào. Hãy tạo đội mới hoặc khám phá đội bóng để gửi CV xin gia nhập!'
                : 'Không tìm thấy đội bóng nào phù hợp với bộ lọc.'}
            </p>
            {activeTab === 'my' && (
              <div className="flex justify-center gap-2">
                <button
                  type="button"
                  onClick={() => (token ? setShowCreateModal(true) : navigate('/login'))}
                  className="px-4 py-2 rounded-xl bg-blue-600 text-white text-xs font-bold hover:bg-blue-700 cursor-pointer"
                >
                  + Tạo đội bóng đầu tiên
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('explore')}
                  className="px-4 py-2 rounded-xl bg-gray-100 text-gray-700 text-xs font-bold hover:bg-gray-200 cursor-pointer"
                >
                  Khám phá các đội
                </button>
              </div>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {filteredTeams.map((team) => {
              const isFull = team.memberCount >= team.maxMembers;
              const isPendingMyRequest = team.myJoinRequestStatus === 'PENDING';
              const wasRejected = team.myJoinRequestStatus === 'REJECTED';
              const myPendingReqObj = findMyPendingRequestForTeam(team.teamId);

              return (
                <div
                  key={team.teamId}
                  className="bg-white rounded-2xl border border-gray-200 hover:border-blue-300 hover:shadow-md transition p-5 flex flex-col justify-between gap-4"
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-blue-50 text-blue-700 border border-blue-100">
                          {team.sportName}
                        </span>
                        <span className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${getTierBadgeClass(team.tier?.code)}`}>
                          {team.tier?.name || 'Đồng'}
                        </span>
                        {team.myRole && getRoleBadge(team.myRole)}
                      </div>
                      <div className="text-right shrink-0">
                        <div className="text-lg font-black text-indigo-700 leading-none">{team.points}</div>
                        <div className="text-[10px] font-semibold text-gray-400 mt-0.5">điểm ELO</div>
                      </div>
                    </div>

                    <h3 className="text-lg font-extrabold text-gray-900 mt-3">{team.teamName}</h3>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-gray-500 mt-1">
                      <span>Đội trưởng: <strong className="text-gray-700">{team.captainName}</strong></span>
                      <span>· {team.level}</span>
                    </div>
                    {team.homeArea && (
                      <div className="flex items-center gap-1 text-xs text-gray-500 mt-1">
                        <MapPin className="w-3.5 h-3.5 text-gray-400" />
                        <span>{team.homeArea}</span>
                      </div>
                    )}
                    {team.description && (
                      <p className="text-xs text-gray-600 mt-2 line-clamp-2">{team.description}</p>
                    )}

                    {/* Thành tích */}
                    <div className="grid grid-cols-3 gap-2 mt-4 pt-3 border-t border-gray-100 text-center">
                      <div className="bg-gray-50 rounded-xl py-1.5">
                        <div className="text-xs font-extrabold text-gray-900">
                          {team.memberCount}/{team.maxMembers}
                        </div>
                        <div className="text-[10px] text-gray-500">Thành viên</div>
                      </div>
                      <div className="bg-emerald-50/70 rounded-xl py-1.5">
                        <div className="text-xs font-extrabold text-emerald-700">
                          {team.wins}W-{team.draws}D-{team.losses}L
                        </div>
                        <div className="text-[10px] text-emerald-700/80">Thắng {team.winRate}%</div>
                      </div>
                      <div className="bg-amber-50/70 rounded-xl py-1.5">
                        <div className="text-xs font-extrabold text-amber-700">+{team.challengePoints}</div>
                        <div className="text-[10px] text-amber-700/80">Điểm thách đấu</div>
                      </div>
                    </div>
                  </div>

                  <div className="space-y-2">
                    {/* Thông báo cho Đội trưởng nếu đội có CV chờ duyệt */}
                    {team.myRole === 'CAPTAIN' && (team.pendingJoinRequestCount || 0) > 0 && (
                      <button
                        type="button"
                        onClick={() => openTeamDetail(team.teamId)}
                        className="w-full px-3 py-2 rounded-xl bg-amber-50 hover:bg-amber-100 border border-amber-200 text-amber-900 text-xs font-bold flex items-center justify-between transition cursor-pointer"
                      >
                        <span className="flex items-center gap-1.5">
                          <ClipboardList className="w-3.5 h-3.5 text-amber-600" />
                          {team.pendingJoinRequestCount} CV xin vào đội chờ duyệt
                        </span>
                        <span className="underline text-[11px]">Xét duyệt →</span>
                      </button>
                    )}

                    {/* Nút Xin vào đội (chỉ hiển thị khi chưa là thành viên) */}
                    {!team.isMember && (
                      isPendingMyRequest ? (
                        <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-amber-50 border border-amber-200 text-xs">
                          <span className="font-bold text-amber-800 flex items-center gap-1.5">
                            <Clock className="w-3.5 h-3.5 shrink-0" />
                            Đã gửi CV · Chờ duyệt
                          </span>
                          <div className="flex items-center gap-2 shrink-0">
                            {myPendingReqObj && (
                              <button
                                type="button"
                                onClick={() =>
                                  setReviewingRequest({
                                    request: myPendingReqObj,
                                    canReview: false,
                                    canCancel: true,
                                  })
                                }
                                className="text-[11px] font-bold text-blue-700 hover:underline cursor-pointer"
                              >
                                Xem CV
                              </button>
                            )}
                            {team.myJoinRequestId && (
                              <button
                                type="button"
                                onClick={() =>
                                  handleQuickCancelRequest(team.teamId, team.myJoinRequestId!)
                                }
                                className="text-[11px] font-bold text-rose-600 hover:underline cursor-pointer"
                              >
                                Hủy đơn
                              </button>
                            )}
                          </div>
                        </div>
                      ) : (
                        <div className="space-y-1">
                          {wasRejected && (
                            <div className="text-[11px] text-rose-600 font-medium px-1">
                              CV trước chưa được duyệt · Bạn có thể cập nhật và gửi lại
                            </div>
                          )}
                          <button
                            type="button"
                            disabled={isFull}
                            onClick={() => handleOpenApplyModal(team)}
                            className={`w-full py-2.5 rounded-xl text-xs font-extrabold flex items-center justify-center gap-1.5 transition ${
                              isFull
                                ? 'bg-gray-100 text-gray-400 cursor-not-allowed'
                                : 'bg-emerald-600 hover:bg-emerald-700 text-white shadow-xs cursor-pointer'
                            }`}
                          >
                            <UserPlus className="w-4 h-4" />
                            {isFull
                              ? 'Đội đã đủ thành viên'
                              : wasRejected
                                ? 'Gửi lại CV xin vào đội'
                                : 'Xin vào đội'}
                          </button>
                        </div>
                      )
                    )}

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => openTeamDetail(team.teamId)}
                        className="flex-1 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold transition cursor-pointer"
                      >
                        {team.isMember ? 'Quản lý đội & Thành viên' : 'Xem chi tiết đội'}
                      </button>
                      {!team.isMember && (
                        <button
                          type="button"
                          onClick={() => navigate(`/rankings?tab=challenges&opponentTeamId=${team.teamId}`)}
                          className="px-3 py-2 rounded-xl bg-amber-100 hover:bg-amber-200 text-amber-900 text-xs font-bold flex items-center gap-1 transition cursor-pointer"
                          title="Gửi lời thách đấu đội này"
                        >
                          <Swords className="w-3.5 h-3.5" />
                          Thách đấu
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Modal Tạo đội bóng mới */}
      {showCreateModal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-lg w-full p-6 shadow-2xl border border-gray-100">
            <div className="flex items-center justify-between pb-3 border-b border-gray-100">
              <h2 className="text-lg font-extrabold text-gray-900">Tạo đội bóng mới</h2>
              <button type="button" onClick={() => setShowCreateModal(false)} className="p-1.5 rounded-xl hover:bg-gray-100 cursor-pointer">
                <X className="w-5 h-5 text-gray-500" />
              </button>
            </div>
            <form onSubmit={handleCreateTeam} className="space-y-4 mt-4">
              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">Tên đội bóng *</label>
                <input
                  type="text"
                  required
                  value={createForm.teamName}
                  onChange={(e) => setCreateForm({ ...createForm, teamName: e.target.value })}
                  placeholder="Ví dụ: FC Rồng Lửa Thủ Đức"
                  className="w-full px-3.5 py-2.5 text-sm border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500/30"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1">Môn thể thao *</label>
                  <select
                    value={createForm.sportId}
                    onChange={(e) => setCreateForm({ ...createForm, sportId: Number(e.target.value) })}
                    className="w-full px-3 py-2.5 text-sm border border-gray-200 rounded-xl bg-white"
                  >
                    {sports.map((s) => (
                      <option key={s.sport_id} value={s.sport_id}>
                        {s.sport_name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1">Trình độ</label>
                  <select
                    value={createForm.level}
                    onChange={(e) => setCreateForm({ ...createForm, level: e.target.value })}
                    className="w-full px-3 py-2.5 text-sm border border-gray-200 rounded-xl bg-white"
                  >
                    {LEVELS.map((lv) => (
                      <option key={lv} value={lv}>
                        {lv}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1">Khu vực hoạt động</label>
                  <input
                    type="text"
                    value={createForm.homeArea}
                    onChange={(e) => setCreateForm({ ...createForm, homeArea: e.target.value })}
                    className="w-full px-3.5 py-2.5 text-sm border border-gray-200 rounded-xl"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1">Số thành viên tối đa</label>
                  <input
                    type="number"
                    min={2}
                    max={50}
                    value={createForm.maxMembers}
                    onChange={(e) => setCreateForm({ ...createForm, maxMembers: Number(e.target.value) })}
                    className="w-full px-3.5 py-2.5 text-sm border border-gray-200 rounded-xl"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">Giới thiệu đội</label>
                <textarea
                  rows={3}
                  value={createForm.description}
                  onChange={(e) => setCreateForm({ ...createForm, description: e.target.value })}
                  placeholder="Lịch sinh hoạt, phong cách thi đấu, tiêu chí tuyển thành viên..."
                  className="w-full px-3.5 py-2.5 text-sm border border-gray-200 rounded-xl"
                />
              </div>
              <div className="bg-blue-50 text-blue-800 rounded-xl p-3 text-xs flex items-center gap-2">
                <Sparkles className="w-4 h-4 shrink-0" />
                <span>
                  Đội mới được khởi tạo với <strong>1,000 điểm ELO</strong>. Người chơi khác có thể gửi CV cá nhân xin gia nhập để bạn xem xét duyệt.
                </span>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowCreateModal(false)}
                  className="px-4 py-2 rounded-xl bg-gray-100 text-gray-700 text-sm font-bold cursor-pointer"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  disabled={creating}
                  className="px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-bold disabled:opacity-60 cursor-pointer"
                >
                  {creating ? 'Đang tạo...' : 'Xác nhận tạo đội'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Gửi CV cá nhân xin vào đội */}
      {applyTargetTeam && (
        <TeamJoinCvModal
          team={applyTargetTeam}
          onClose={() => setApplyTargetTeam(null)}
          onSubmitted={async (msg) => {
            const targetId = applyTargetTeam.teamId;
            setApplyTargetTeam(null);
            showToast('success', msg);
            await loadAll();
            if (selectedTeam && selectedTeam.teamId === targetId) {
              await openTeamDetail(targetId);
            }
          }}
        />
      )}

      {/* Modal Xem & Xét duyệt CV chi tiết */}
      {reviewingRequest && (
        <TeamCvReviewModal
          request={reviewingRequest.request}
          canReview={reviewingRequest.canReview}
          canCancel={reviewingRequest.canCancel}
          onClose={() => setReviewingRequest(null)}
          onUpdated={async (msg) => {
            const teamId = reviewingRequest.request.teamId;
            setReviewingRequest(null);
            showToast('success', msg);
            await loadAll();
            if (selectedTeam && selectedTeam.teamId === teamId) {
              await openTeamDetail(teamId);
            }
          }}
        />
      )}

      {/* Modal Chi tiết Đội bóng, Xét duyệt CV, Mời thành viên & Lịch sử ELO */}
      {(selectedTeam || loadingDetail) && (
        <div className="fixed inset-0 z-50 bg-black/65 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-3xl max-w-3xl w-full p-6 shadow-2xl border border-gray-100 my-8 max-h-[92vh] overflow-y-auto space-y-5">
            {loadingDetail || !selectedTeam ? (
              <div className="py-12 text-center text-gray-500 text-sm">Đang tải thông tin đội bóng...</div>
            ) : (
              <>
                <div className="flex items-start justify-between gap-3 pb-4 border-b border-gray-100">
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-blue-50 text-blue-700">
                        {selectedTeam.sportName}
                      </span>
                      <span className={`px-2.5 py-0.5 rounded-full text-xs font-bold border ${getTierBadgeClass(selectedTeam.tier?.code)}`}>
                        Hạng {selectedTeam.tier?.name}
                      </span>
                      {selectedTeam.myRole && getRoleBadge(selectedTeam.myRole)}
                    </div>
                    <h2 className="text-2xl font-extrabold text-gray-900 mt-2">{selectedTeam.teamName}</h2>
                    <p className="text-xs text-gray-500 mt-0.5">
                      Đội trưởng: <strong className="text-gray-700">{selectedTeam.captainName}</strong> · {selectedTeam.level}
                      {selectedTeam.homeArea ? ` · ${selectedTeam.homeArea}` : ''}
                    </p>
                    {selectedTeam.description && (
                      <p className="text-xs text-gray-600 mt-2">{selectedTeam.description}</p>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedTeam(null);
                      setSearchParams({});
                    }}
                    className="p-2 rounded-xl hover:bg-gray-100 text-gray-500 cursor-pointer"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>

                {/* Banner Xin vào đội khi người xem chưa là thành viên */}
                {!selectedTeam.isMember && (
                  <div className="rounded-2xl p-4 border border-emerald-200 bg-emerald-50/60 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    {selectedTeam.myJoinRequest?.status === 'PENDING' ? (
                      <>
                        <div>
                          <div className="text-sm font-extrabold text-amber-900 flex items-center gap-1.5">
                            <Clock className="w-4 h-4 text-amber-600" />
                            Bạn đã gửi CV xin gia nhập đội này
                          </div>
                          <p className="text-xs text-amber-800 mt-0.5">
                            Vị trí đăng ký: <strong>{selectedTeam.myJoinRequest.position}</strong> · Đang chờ Đội trưởng xem xét duyệt.
                          </p>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() =>
                              setReviewingRequest({
                                request: selectedTeam.myJoinRequest!,
                                canReview: false,
                                canCancel: true,
                              })
                            }
                            className="px-3.5 py-2 rounded-xl bg-white hover:bg-slate-50 text-slate-800 border border-slate-200 text-xs font-bold cursor-pointer"
                          >
                            Xem CV đã gửi
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              handleQuickCancelRequest(
                                selectedTeam.teamId,
                                selectedTeam.myJoinRequest!.requestId
                              )
                            }
                            className="px-3.5 py-2 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-xs font-bold cursor-pointer"
                          >
                            Hủy đơn
                          </button>
                        </div>
                      </>
                    ) : (
                      <>
                        <div>
                          <div className="text-sm font-extrabold text-emerald-950">
                            Muốn trở thành thành viên của {selectedTeam.teamName}?
                          </div>
                          <p className="text-xs text-emerald-800 mt-0.5">
                            {selectedTeam.memberCount >= selectedTeam.maxMembers
                              ? 'Hiện đội đã đủ số lượng thành viên tối đa.'
                              : 'Gửi CV cá nhân (vị trí, kinh nghiệm, lịch rảnh...) để Đội trưởng xem xét duyệt.'}
                          </p>
                        </div>
                        <button
                          type="button"
                          disabled={selectedTeam.memberCount >= selectedTeam.maxMembers}
                          onClick={() => handleOpenApplyModal(selectedTeam)}
                          className="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold flex items-center gap-1.5 disabled:opacity-50 shrink-0 cursor-pointer"
                        >
                          <UserPlus className="w-4 h-4" />
                          {selectedTeam.myJoinRequest?.status === 'REJECTED'
                            ? 'Gửi lại CV xin vào đội'
                            : 'Gửi CV xin vào đội'}
                        </button>
                      </>
                    )}
                  </div>
                )}

                {/* Chỉ số đội */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div className="bg-indigo-50 rounded-2xl p-3 text-center">
                    <div className="text-xl font-black text-indigo-700">{selectedTeam.points}</div>
                    <div className="text-[11px] font-semibold text-indigo-600">Điểm ELO</div>
                  </div>
                  <div className="bg-amber-50 rounded-2xl p-3 text-center">
                    <div className="text-xl font-black text-amber-700">+{selectedTeam.challengePoints}</div>
                    <div className="text-[11px] font-semibold text-amber-700">Điểm Thách đấu</div>
                  </div>
                  <div className="bg-emerald-50 rounded-2xl p-3 text-center">
                    <div className="text-xl font-black text-emerald-700">
                      {selectedTeam.wins}W-{selectedTeam.draws}D-{selectedTeam.losses}L
                    </div>
                    <div className="text-[11px] font-semibold text-emerald-700">
                      Tỷ lệ thắng {selectedTeam.winRate}%
                    </div>
                  </div>
                  <div className="bg-slate-50 rounded-2xl p-3 text-center">
                    <div className="text-xl font-black text-slate-800">
                      {selectedTeam.memberCount}/{selectedTeam.maxMembers}
                    </div>
                    <div className="text-[11px] font-semibold text-slate-600">Thành viên</div>
                  </div>
                </div>

                {/* Khu vực Xét duyệt CV xin vào đội (chỉ Đội trưởng) */}
                {selectedTeam.myRole === 'CAPTAIN' && (
                  <div className="bg-amber-50/50 border border-amber-200/80 rounded-2xl p-4 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 text-sm font-extrabold text-amber-950">
                        <ClipboardList className="w-4 h-4 text-amber-600" />
                        <span>
                          Hồ sơ (CV) xin gia nhập đội ({selectedTeam.pendingJoinRequestCount || 0} chờ duyệt)
                        </span>
                      </div>
                    </div>

                    {!selectedTeam.joinRequests || selectedTeam.joinRequests.length === 0 ? (
                      <div className="text-xs text-amber-800/80 bg-white/70 rounded-xl p-3 border border-amber-100">
                        Chưa có người chơi nào gửi CV xin gia nhập đội bóng này.
                      </div>
                    ) : (
                      <div className="space-y-2.5 max-h-72 overflow-y-auto pr-1">
                        {selectedTeam.joinRequests.map((req) => (
                          <div
                            key={req.requestId}
                            className="bg-white rounded-xl p-3.5 border border-amber-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                          >
                            <div className="min-w-0 space-y-1">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="text-sm font-extrabold text-gray-900">
                                  {req.applicantName}
                                </span>
                                <span className="inline-flex items-center gap-0.5 text-[11px] font-bold text-amber-600">
                                  <Star className="w-3 h-3 fill-amber-500 text-amber-500" />
                                  {req.applicantReputation.toFixed(1)}
                                </span>
                                {getRequestStatusBadge(req.status)}
                              </div>
                              <div className="text-xs text-gray-600 flex flex-wrap gap-x-2 gap-y-0.5">
                                <span>
                                  Vị trí: <strong className="text-blue-700">{req.position}</strong>
                                </span>
                                <span>· Trình độ: <strong>{req.skillLevel}</strong></span>
                                {req.preferredJerseyNumber && (
                                  <span>· Áo #{req.preferredJerseyNumber}</span>
                                )}
                                {req.cvFileUrl && (
                                  <span className="text-emerald-700 font-semibold inline-flex items-center gap-0.5">
                                    · <Paperclip className="w-3 h-3" /> Đính kèm CV
                                  </span>
                                )}
                              </div>
                              <p className="text-xs text-gray-500 line-clamp-1">{req.introduction}</p>
                            </div>
                            <div className="flex items-center gap-1.5 shrink-0">
                              <button
                                type="button"
                                onClick={() =>
                                  setReviewingRequest({
                                    request: req,
                                    canReview: req.status === 'PENDING',
                                    canCancel: false,
                                  })
                                }
                                className="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold flex items-center gap-1 cursor-pointer"
                              >
                                <Eye className="w-3.5 h-3.5" />
                                Xem CV
                              </button>
                              {req.status === 'PENDING' && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => handleQuickRespondRequest(req, 'APPROVE')}
                                    className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer"
                                  >
                                    Duyệt
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setReviewingRequest({
                                        request: req,
                                        canReview: true,
                                        canCancel: false,
                                      })
                                    }
                                    className="px-3 py-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-xs font-bold cursor-pointer"
                                  >
                                    Từ chối
                                  </button>
                                </>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {/* Khu vực Mời thành viên (chỉ Đội trưởng / Đội phó) */}
                {(selectedTeam.myRole === 'CAPTAIN' || selectedTeam.myRole === 'VICE_CAPTAIN') && (
                  <div className="bg-blue-50/60 border border-blue-200/80 rounded-2xl p-4 space-y-3">
                    <div className="flex items-center gap-2 text-sm font-extrabold text-blue-900">
                      <UserPlus className="w-4 h-4" />
                      <span>Mời thành viên gia nhập đội</span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <input
                        type="text"
                        value={inviteSearch}
                        onChange={(e) => setInviteSearch(e.target.value)}
                        placeholder="Tìm theo tên, email hoặc SĐT người chơi..."
                        className="px-3.5 py-2 text-sm bg-white border border-blue-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500/30"
                      />
                      <input
                        type="text"
                        value={inviteMessage}
                        onChange={(e) => setInviteMessage(e.target.value)}
                        placeholder="Lời nhắn mời (tùy chọn)..."
                        className="px-3.5 py-2 text-sm bg-white border border-blue-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500/30"
                      />
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] text-blue-700">
                        Nhập chính xác Email/SĐT rồi bấm "Gửi lời mời trực tiếp", hoặc chọn từ danh sách gợi ý bên dưới.
                      </span>
                      <button
                        type="button"
                        disabled={inviting || !inviteSearch.trim()}
                        onClick={() => handleInviteUser({ identifier: inviteSearch.trim() })}
                        className="px-3.5 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold disabled:opacity-50 shrink-0 cursor-pointer"
                      >
                        Gửi lời mời trực tiếp
                      </button>
                    </div>

                    {inviteCandidates.length > 0 && (
                      <div className="bg-white rounded-xl border border-blue-100 divide-y divide-gray-100 max-h-44 overflow-y-auto">
                        {inviteCandidates.map((cand) => (
                          <div key={cand.userId} className="px-3 py-2 flex items-center justify-between gap-2">
                            <div className="min-w-0">
                              <div className="text-xs font-bold text-gray-900 truncate">{cand.fullName}</div>
                              <div className="text-[11px] text-gray-500 truncate">
                                {cand.email} {cand.phone ? `· ${cand.phone}` : ''} · Uy tín {cand.reputationScore}★
                              </div>
                            </div>
                            <button
                              type="button"
                              disabled={inviting}
                              onClick={() => handleInviteUser({ userId: cand.userId })}
                              className="px-3 py-1 rounded-lg bg-blue-100 hover:bg-blue-200 text-blue-800 text-xs font-bold shrink-0 cursor-pointer"
                            >
                              + Mời
                            </button>
                          </div>
                        ))}
                      </div>
                    )}

                    {selectedTeam.pendingInvitations.length > 0 && (
                      <div className="pt-2 border-t border-blue-100">
                        <div className="text-[11px] font-bold text-blue-800 mb-1.5">
                          Lời mời đang chờ xác nhận ({selectedTeam.pendingInvitations.length}):
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {selectedTeam.pendingInvitations.map((inv) => (
                            <span
                              key={inv.invitationId}
                              className="px-2.5 py-1 rounded-full bg-white border border-blue-200 text-[11px] font-medium text-blue-900"
                            >
                              {inv.inviteeName} (Chờ xác nhận)
                            </span>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* Danh sách thành viên */}
                <div>
                  <h3 className="text-sm font-extrabold text-gray-900 mb-2.5">
                    Danh sách thành viên ({selectedTeam.members.length})
                  </h3>
                  <div className="border border-gray-200 rounded-2xl divide-y divide-gray-100 overflow-hidden">
                    {selectedTeam.members.map((m) => {
                      const isMe = user && Number(user.id) === Number(m.userId);
                      return (
                        <div key={m.memberId} className="px-4 py-3 flex items-center justify-between gap-3 bg-white">
                          <div className="min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="text-sm font-bold text-gray-900">
                                {m.fullName} {isMe ? '(Bạn)' : ''}
                              </span>
                              {getRoleBadge(m.role)}
                              {m.position && (
                                <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-100">
                                  {m.position}
                                  {m.jerseyNumber ? ` · #${m.jerseyNumber}` : ''}
                                </span>
                              )}
                              {!m.position && m.jerseyNumber && (
                                <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-slate-100 text-slate-700">
                                  #{m.jerseyNumber}
                                </span>
                              )}
                              <span className="text-[11px] font-semibold text-amber-600">
                                {m.reputationScore}★
                              </span>
                            </div>
                            <div className="text-xs text-gray-500 mt-0.5">
                              {m.email} {m.phone ? `· ${m.phone}` : ''}
                            </div>
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0">
                            {selectedTeam.myRole === 'CAPTAIN' && m.role !== 'CAPTAIN' && (
                              <>
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleChangeMemberRole(
                                      m.userId,
                                      m.role === 'VICE_CAPTAIN' ? 'MEMBER' : 'VICE_CAPTAIN'
                                    )
                                  }
                                  className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-bold cursor-pointer"
                                >
                                  {m.role === 'VICE_CAPTAIN' ? 'Hạ xuống TV' : 'Cấp Đội phó'}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleChangeMemberRole(m.userId, 'CAPTAIN')}
                                  className="px-2.5 py-1 rounded-lg bg-amber-100 hover:bg-amber-200 text-amber-800 text-[11px] font-bold cursor-pointer"
                                >
                                  Chuyển Đội trưởng
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleRemoveOrLeave(m.userId, false)}
                                  className="p-1.5 rounded-lg text-red-500 hover:bg-red-50 cursor-pointer"
                                  title="Xóa khỏi đội"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              </>
                            )}
                            {isMe && m.role !== 'CAPTAIN' && (
                              <button
                                type="button"
                                onClick={() => handleRemoveOrLeave(m.userId, true)}
                                className="px-2.5 py-1 rounded-lg bg-red-50 hover:bg-red-100 text-red-600 text-xs font-bold flex items-center gap-1 cursor-pointer"
                              >
                                <LogOut className="w-3.5 h-3.5" /> Rời đội
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Lịch sử biến động điểm ELO của đội */}
                <div>
                  <h3 className="text-sm font-extrabold text-gray-900 mb-2.5 flex items-center gap-1.5">
                    <TrendingUp className="w-4 h-4 text-indigo-600" />
                    Lịch sử thi đấu & Biến động điểm xếp hạng ({selectedTeam.rankingHistory.length})
                  </h3>
                  {selectedTeam.rankingHistory.length === 0 ? (
                    <div className="p-4 rounded-2xl bg-gray-50 text-xs text-gray-500 text-center">
                      Chưa có trận đấu được xác nhận tỷ số. Hãy thách đấu và xác nhận tỷ số để ghi nhận biến động ELO!
                    </div>
                  ) : (
                    <div className="border border-gray-200 rounded-2xl divide-y divide-gray-100 overflow-hidden">
                      {selectedTeam.rankingHistory.map((h) => (
                        <div key={h.historyId} className="px-4 py-2.5 flex items-center justify-between gap-3 text-xs">
                          <div>
                            <div className="font-bold text-gray-900">
                              vs {h.opponentName}{' '}
                              {h.scoreDisplay && (
                                <span className="px-2 py-0.5 ml-1 rounded bg-slate-100 font-mono">
                                  {h.scoreDisplay}
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] text-gray-500 mt-0.5">{h.formulaSummary}</div>
                          </div>
                          <div className="text-right shrink-0">
                            <span
                              className={`font-extrabold ${
                                h.totalDelta >= 0 ? 'text-emerald-600' : 'text-red-600'
                              }`}
                            >
                              {h.totalDelta >= 0 ? `+${h.totalDelta}` : h.totalDelta}đ
                            </span>
                            <div className="text-[11px] text-gray-500">
                              {h.pointsBefore} → <strong>{h.pointsAfter}</strong>
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
