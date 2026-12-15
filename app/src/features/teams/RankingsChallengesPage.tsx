import { useEffect, useState, useMemo } from "react";
import { useNavigate, useSearchParams } from "react-router";
import {
  Trophy,
  Swords,
  ClipboardCheck,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  Plus,
  Flame,
  Calendar,
  Clock,
  X,
  ArrowRight,
  Users,
} from "lucide-react";
import { useAuthStore } from "../../shared/stores/authStore";
import { getAllSportsApi, type SportItem } from "../sports/sport.api";
import {
  getLeaderboardApi,
  getTeamsApi,
  getChallengesApi,
  createChallengeApi,
  respondChallengeApi,
  getMatchResultsApi,
  submitTeamScoreApi,
  confirmTeamScoreApi,
  type LeaderboardEntry,
  type TeamSummary,
  type ChallengeItem,
  type MatchResultItem,
} from "./team.api";

function getTierPill(code?: string, name?: string) {
  const styles: Record<string, string> = {
    LEGEND: "bg-amber-100 text-amber-800 border-amber-300",
    DIAMOND: "bg-cyan-100 text-cyan-800 border-cyan-300",
    GOLD: "bg-yellow-100 text-yellow-800 border-yellow-300",
    SILVER: "bg-slate-100 text-slate-700 border-slate-300",
    BRONZE: "bg-orange-50 text-orange-700 border-orange-200",
  };
  return (
    <span
      className={`px-2 py-0.5 rounded-full text-[11px] font-bold border ${styles[code || "BRONZE"] || styles.BRONZE}`}
    >
      {name || "Đồng"}
    </span>
  );
}

function getChallengeStatusBadge(status: string) {
  switch (status) {
    case "PENDING":
      return (
        <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-amber-100 text-amber-800">
          Chờ đối thủ duyệt
        </span>
      );
    case "ACCEPTED":
      return (
        <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-blue-100 text-blue-700">
          Đã nhận kèo · Chờ thi đấu
        </span>
      );
    case "SCORE_SUBMITTED":
      return (
        <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-indigo-100 text-indigo-700">
          Đã nhập tỷ số · Chờ xác nhận
        </span>
      );
    case "DISPUTED":
      return (
        <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-red-100 text-red-700">
          Đang đối chiếu tỷ số
        </span>
      );
    case "COMPLETED":
      return (
        <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-100 text-emerald-700">
          Hoàn tất & Đã cộng điểm
        </span>
      );
    case "REJECTED":
      return (
        <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-gray-100 text-gray-600">
          Đã từ chối
        </span>
      );
    default:
      return (
        <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-gray-100 text-gray-500">
          Đã hủy
        </span>
      );
  }
}

export default function RankingsChallengesPage() {
  const { user, token } = useAuthStore();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  const paramTab = searchParams.get("tab") as
    | "leaderboard"
    | "challenges"
    | "scores"
    | null;
  const [activeTab, setActiveTab] = useState<
    "leaderboard" | "challenges" | "scores"
  >(
    paramTab && ["leaderboard", "challenges", "scores"].includes(paramTab)
      ? paramTab
      : "leaderboard",
  );

  const [sports, setSports] = useState<SportItem[]>([]);
  const [sportFilter, setSportFilter] = useState<string>("ALL");
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>([]);
  const [allTeams, setAllTeams] = useState<TeamSummary[]>([]);
  const [challenges, setChallenges] = useState<ChallengeItem[]>([]);
  const [challengeScope, setChallengeScope] = useState<
    "all" | "my_teams" | "incoming" | "outgoing"
  >("all");
  const [results, setResults] = useState<MatchResultItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  // Modal hướng dẫn cách tính điểm cho người chơi
  const [showGuide, setShowGuide] = useState(false);

  // Phân trang bảng xếp hạng (20 đội / trang)
  const [leaderboardPage, setLeaderboardPage] = useState(1);

  // Modal tạo thách đấu (S4-11)
  const [showChallengeModal, setShowChallengeModal] = useState(false);
  const [challengeForm, setChallengeForm] = useState({
    challengerTeamId: 0,
    opponentTeamId: 0,
    scheduledDate: new Date(Date.now() + 86400000).toISOString().slice(0, 10),
    startTime: "18:00",
    endTime: "19:30",
    stakePoints: 25,
    locationNote: "Cụm sân Thủ Đức Sports Hub",
    message: "Giao lưu văn minh, đúng giờ, tranh điểm BXH!",
  });
  const [submittingChallenge, setSubmittingChallenge] = useState(false);

  // Modal nhập tỷ số (S4-09)
  const [showScoreModal, setShowScoreModal] = useState(false);
  const [scoreForm, setScoreForm] = useState({
    challengeId: undefined as number | undefined,
    teamAId: 0,
    teamBId: 0,
    matchType: "RANKED" as "FRIENDLY" | "RANKED" | "CHALLENGE",
    stakePoints: 25,
    teamAScore: 2,
    teamBScore: 1,
    note: "",
  });
  const [submittingScore, setSubmittingScore] = useState(false);

  // Modal khiếu nại / đề xuất lại tỷ số (S4-09)
  const [disputeTarget, setDisputeTarget] = useState<MatchResultItem | null>(
    null,
  );
  const [disputeForm, setDisputeForm] = useState({
    reason: "",
    counterTeamAScore: 0,
    counterTeamBScore: 0,
  });

  function showToast(type: "success" | "error", text: string) {
    setToast({ type, text });
    setTimeout(() => setToast(null), 4500);
  }

  const myManagedTeams = useMemo(
    () =>
      allTeams.filter(
        (t) => t.myRole === "CAPTAIN" || t.myRole === "VICE_CAPTAIN",
      ),
    [allTeams],
  );

  async function loadAllData() {
    setLoading(true);
    try {
      const [sportList, lbRes, teamList, chList, resList] = await Promise.all([
        getAllSportsApi().catch(() => []),
        getLeaderboardApi({
          sportId: sportFilter !== "ALL" ? sportFilter : undefined,
        }),
        getTeamsApi(),
        getChallengesApi({
          scope: challengeScope,
          sportId: sportFilter !== "ALL" ? sportFilter : undefined,
        }),
        getMatchResultsApi({
          sportId: sportFilter !== "ALL" ? sportFilter : undefined,
        }),
      ]);
      setSports(sportList);
      setLeaderboard(lbRes.leaderboard || []);
      setAllTeams(teamList);
      setChallenges(chList);
      setResults(resList);
    } catch (err: unknown) {
      const msg =
        err instanceof Error
          ? err.message
          : "Không thể tải dữ liệu xếp hạng & thách đấu.";
      showToast("error", msg);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadAllData();
  }, [sportFilter, challengeScope, user?.id, token]);

  useEffect(() => {
    setLeaderboardPage(1);
  }, [sportFilter, user?.id, token]);

  // Nếu có opponentTeamId trên URL -> mở sẵn modal Thách đấu
  useEffect(() => {
    const oppId = Number(searchParams.get("opponentTeamId"));
    if (oppId > 0 && myManagedTeams.length > 0 && allTeams.length > 0) {
      const opp = allTeams.find((t) => t.teamId === oppId);
      const compatible = myManagedTeams.find(
        (m) => opp && m.sportId === opp.sportId && m.teamId !== oppId,
      );
      setActiveTab("challenges");
      setChallengeForm((prev) => ({
        ...prev,
        challengerTeamId: compatible?.teamId || myManagedTeams[0].teamId,
        opponentTeamId: oppId,
      }));
      setShowChallengeModal(true);
    }
  }, [searchParams, myManagedTeams.length, allTeams.length]);

  const compatibleOpponentsForChallenge = useMemo(() => {
    const myTeam = allTeams.find(
      (t) => t.teamId === challengeForm.challengerTeamId,
    );
    return allTeams.filter(
      (t) =>
        t.teamId !== challengeForm.challengerTeamId &&
        (!myTeam || t.sportId === myTeam.sportId),
    );
  }, [allTeams, challengeForm.challengerTeamId]);

  const compatibleOpponentsForScore = useMemo(() => {
    const teamA = allTeams.find((t) => t.teamId === scoreForm.teamAId);
    return allTeams.filter(
      (t) =>
        t.teamId !== scoreForm.teamAId &&
        (!teamA || t.sportId === teamA.sportId),
    );
  }, [allTeams, scoreForm.teamAId]);

  function openNewChallengeModal() {
    if (!token) {
      navigate("/login");
      return;
    }
    if (myManagedTeams.length === 0) {
      showToast(
        "error",
        "Bạn cần là Đội trưởng hoặc Đội phó của một đội bóng để gửi lời thách đấu.",
      );
      return;
    }
    const defaultMy = myManagedTeams[0];
    const defaultOpp = allTeams.find(
      (t) => t.teamId !== defaultMy.teamId && t.sportId === defaultMy.sportId,
    );
    setChallengeForm((prev) => ({
      ...prev,
      challengerTeamId: defaultMy.teamId,
      opponentTeamId: defaultOpp?.teamId || 0,
    }));
    setShowChallengeModal(true);
  }

  function openNewScoreModal(challenge?: ChallengeItem) {
    if (!token) {
      navigate("/login");
      return;
    }
    if (challenge) {
      setScoreForm({
        challengeId: challenge.challengeId,
        teamAId: challenge.challengerTeamId,
        teamBId: challenge.opponentTeamId,
        matchType: "CHALLENGE",
        stakePoints: challenge.stakePoints,
        teamAScore: challenge.result?.teamAScore ?? 2,
        teamBScore: challenge.result?.teamBScore ?? 1,
        note: `Tỷ số trận thách đấu #CH-${challenge.challengeId}`,
      });
    } else {
      if (myManagedTeams.length === 0) {
        showToast(
          "error",
          "Chỉ Đội trưởng hoặc Đội phó mới có thể nhập tỷ số cho đội bóng.",
        );
        return;
      }
      const defaultMy = myManagedTeams[0];
      const defaultOpp = allTeams.find(
        (t) => t.teamId !== defaultMy.teamId && t.sportId === defaultMy.sportId,
      );
      setScoreForm({
        challengeId: undefined,
        teamAId: defaultMy.teamId,
        teamBId: defaultOpp?.teamId || 0,
        matchType: "RANKED",
        stakePoints: 25,
        teamAScore: 2,
        teamBScore: 1,
        note: "",
      });
    }
    setShowScoreModal(true);
  }

  async function handleCreateChallenge(e: React.FormEvent) {
    e.preventDefault();
    setSubmittingChallenge(true);
    try {
      const res = await createChallengeApi(challengeForm);
      showToast("success", res.message || "Đã gửi lời thách đấu!");
      setShowChallengeModal(false);
      await loadAllData();
    } catch (err: unknown) {
      const eObj = err as { response?: { data?: { message?: string } } };
      showToast(
        "error",
        eObj.response?.data?.message || "Không thể gửi lời thách đấu.",
      );
    } finally {
      setSubmittingChallenge(false);
    }
  }

  async function handleRespondChallenge(
    challengeId: number,
    action: "ACCEPT" | "REJECT" | "CANCEL",
  ) {
    try {
      const res = await respondChallengeApi(challengeId, action);
      showToast("success", res.message || "Đã cập nhật trạng thái thách đấu.");
      await loadAllData();
    } catch (err: unknown) {
      const eObj = err as { response?: { data?: { message?: string } } };
      showToast(
        "error",
        eObj.response?.data?.message || "Không thể xử lý thách đấu.",
      );
    }
  }

  async function handleSubmitScore(e: React.FormEvent) {
    e.preventDefault();
    setSubmittingScore(true);
    try {
      const res = await submitTeamScoreApi(scoreForm);
      showToast(
        "success",
        res.message || "Đã gửi tỷ số, đang chờ đối thủ xác nhận!",
      );
      setShowScoreModal(false);
      setActiveTab("scores");
      await loadAllData();
    } catch (err: unknown) {
      const eObj = err as { response?: { data?: { message?: string } } };
      showToast(
        "error",
        eObj.response?.data?.message || "Không thể gửi tỷ số.",
      );
    } finally {
      setSubmittingScore(false);
    }
  }

  async function handleConfirmScore(
    resultId: number,
    action: "CONFIRM" | "CONFIRM_COUNTER",
  ) {
    try {
      const res = await confirmTeamScoreApi(resultId, { action });
      showToast(
        "success",
        res.message || "Đã xác nhận tỷ số & cập nhật điểm ELO!",
      );
      await loadAllData();
    } catch (err: unknown) {
      const eObj = err as { response?: { data?: { message?: string } } };
      showToast(
        "error",
        eObj.response?.data?.message || "Không thể xác nhận tỷ số.",
      );
    }
  }

  async function handleSubmitDispute(e: React.FormEvent) {
    e.preventDefault();
    if (!disputeTarget) return;
    try {
      const res = await confirmTeamScoreApi(disputeTarget.resultId, {
        action: "DISPUTE",
        reason: disputeForm.reason,
        counterTeamAScore: disputeForm.counterTeamAScore,
        counterTeamBScore: disputeForm.counterTeamBScore,
      });
      showToast("success", res.message || "Đã gửi yêu cầu đối chiếu tỷ số.");
      setDisputeTarget(null);
      await loadAllData();
    } catch (err: unknown) {
      const eObj = err as { response?: { data?: { message?: string } } };
      showToast(
        "error",
        eObj.response?.data?.message || "Không thể gửi khiếu nại.",
      );
    }
  }

  const pendingScoreCount = results.filter(
    (r) => r.status === "AWAITING_CONFIRMATION" || r.status === "DISPUTED",
  ).length;
  const pendingChallengeCount = challenges.filter(
    (c) => c.status === "PENDING" || c.status === "ACCEPTED",
  ).length;

  // Phân trang bảng xếp hạng: 20 đội / trang
  const LEADERBOARD_PAGE_SIZE = 20;
  const totalLeaderboardPages = Math.max(
    1,
    Math.ceil(leaderboard.length / LEADERBOARD_PAGE_SIZE),
  );
  const safeLeaderboardPage = Math.min(
    leaderboardPage,
    totalLeaderboardPages,
  );
  const pagedLeaderboard = leaderboard.slice(
    (safeLeaderboardPage - 1) * LEADERBOARD_PAGE_SIZE,
    safeLeaderboardPage * LEADERBOARD_PAGE_SIZE,
  );
  const myLeaderboardTeams = leaderboard.filter(
    (t) => t.isMember || !!t.myRole,
  );
  const leaderboardPageNumbers: (number | string)[] = [];
  for (let p = 1; p <= totalLeaderboardPages; p++) {
    if (
      p === 1 ||
      p === totalLeaderboardPages ||
      Math.abs(p - safeLeaderboardPage) <= 1
    ) {
      leaderboardPageNumbers.push(p);
    } else if (
      leaderboardPageNumbers[leaderboardPageNumbers.length - 1] !== "..."
    ) {
      leaderboardPageNumbers.push("...");
    }
  }

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">
      {toast && (
        <div
          className={`fixed bottom-5 right-5 z-50 px-4 py-3 rounded-2xl shadow-xl border text-sm font-semibold flex items-center gap-2 ${
            toast.type === "success"
              ? "bg-emerald-600 text-white border-emerald-500"
              : "bg-red-600 text-white border-red-500"
          }`}
        >
          <span>{toast.text}</span>
          <button
            type="button"
            onClick={() => setToast(null)}
            className="cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Hero Header */}
      <div className="bg-gradient-to-r from-[#1e1b4b] via-[#312e81] to-[#1d4ed8] rounded-3xl p-6 sm:p-8 text-white shadow-lg">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-5">
          <div>
            <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight">
              Bảng Xếp Hạng & Đấu Trường Thách Đấu
            </h1>
            <p className="text-indigo-100 text-sm mt-1.5 max-w-2xl">
              Gửi lời thách đấu giữa các đội bóng, xác nhận tỷ số minh bạch từ
              cả hai phía và tự động cập nhật điểm ELO + điểm thưởng Thách đấu
              theo chuẩn SportLink.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => navigate("/teams")}
              className="px-4 py-2.5 rounded-xl bg-white/15 hover:bg-white/25 text-white text-sm font-bold flex items-center gap-2 border border-white/25 transition cursor-pointer"
            >
              <Users className="w-4 h-4" />
              Quản lý đội bóng
            </button>
            <button
              type="button"
              onClick={openNewChallengeModal}
              className="px-4 py-2.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-900 text-sm font-extrabold flex items-center gap-2 shadow-sm transition cursor-pointer"
            >
              <Swords className="w-4 h-4" />
              Gửi lời thách đấu
            </button>
            <button
              type="button"
              onClick={() => openNewScoreModal()}
              className="px-4 py-2.5 rounded-xl bg-white text-indigo-900 hover:bg-indigo-50 text-sm font-extrabold flex items-center gap-2 shadow-sm transition cursor-pointer"
            >
              <ClipboardCheck className="w-4 h-4" />
              Nhập tỷ số trận
            </button>
          </div>
        </div>
      </div>

      {/* Thanh Tabs & Lọc môn thể thao */}
      <div className="bg-white rounded-2xl border border-gray-200/80 p-4 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setActiveTab("leaderboard");
              setSearchParams({ tab: "leaderboard" });
            }}
            className={`px-4 py-2 rounded-xl text-sm font-bold flex items-center gap-1.5 transition cursor-pointer ${
              activeTab === "leaderboard"
                ? "bg-indigo-600 text-white shadow-xs"
                : "bg-gray-100 text-gray-700 hover:bg-gray-200"
            }`}
          >
            <Trophy className="w-4 h-4" />
            Bảng xếp hạng ({leaderboard.length})
          </button>
          <button
            type="button"
            onClick={() => {
              setActiveTab("challenges");
              setSearchParams({ tab: "challenges" });
            }}
            className={`px-4 py-2 rounded-xl text-sm font-bold flex items-center gap-1.5 transition cursor-pointer ${
              activeTab === "challenges"
                ? "bg-amber-500 text-white shadow-xs"
                : "bg-gray-100 text-gray-700 hover:bg-gray-200"
            }`}
          >
            <Swords className="w-4 h-4" />
            Thách đấu
            {pendingChallengeCount > 0 && (
              <span className="px-1.5 py-0.5 rounded-full text-[10px] font-black bg-slate-900 text-white">
                {pendingChallengeCount}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => {
              setActiveTab("scores");
              setSearchParams({ tab: "scores" });
            }}
            className={`px-4 py-2 rounded-xl text-sm font-bold flex items-center gap-1.5 transition cursor-pointer ${
              activeTab === "scores"
                ? "bg-emerald-600 text-white shadow-xs"
                : "bg-gray-100 text-gray-700 hover:bg-gray-200"
            }`}
          >
            <ClipboardCheck className="w-4 h-4" />
            Xác nhận tỷ số
            {pendingScoreCount > 0 && (
              <span className="px-1.5 py-0.5 rounded-full text-[10px] font-black bg-red-500 text-white">
                {pendingScoreCount}
              </span>
            )}
          </button>
        </div>

        <div className="flex items-center gap-2">
          <select
            value={sportFilter}
            onChange={(e) => setSportFilter(e.target.value)}
            className="px-3 py-2 text-sm border border-gray-200 rounded-xl bg-white"
          >
            <option value="ALL">Tất cả môn thể thao</option>
            {sports.map((s) => (
              <option key={s.sport_id} value={String(s.sport_id)}>
                {s.sport_name}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* ================= TAB 1: BẢNG XẾP HẠNG (S4-10 TC05) ================= */}
      {activeTab === "leaderboard" && (
        <div className="space-y-6">
          {/* Top 3 Podium */}
          {leaderboard.length > 0 && (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {leaderboard.slice(0, 3).map((team, idx) => {
                const podiumStyle =
                  idx === 0
                    ? "border-amber-300 bg-gradient-to-b from-amber-50 to-white ring-2 ring-amber-200/70"
                    : idx === 1
                      ? "border-slate-300 bg-gradient-to-b from-slate-50 to-white"
                      : "border-orange-200 bg-gradient-to-b from-orange-50/60 to-white";
                return (
                  <div
                    key={team.teamId}
                    className={`rounded-3xl border p-5 shadow-xs ${podiumStyle}`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-2xl font-black text-gray-900">
                        #{team.rank}
                      </span>
                      {getTierPill(team.tier?.code, team.tier?.name)}
                    </div>
                    <h3 className="text-lg font-extrabold text-gray-900 mt-2">
                      {team.teamName}
                    </h3>
                    <div className="text-xs text-gray-500">
                      {team.sportName} · Đội trưởng {team.captainName}
                    </div>
                    <div className="mt-4 flex items-end justify-between">
                      <div>
                        <div className="text-3xl font-black text-indigo-700 leading-none">
                          {team.points}
                        </div>
                        <div className="text-[11px] text-gray-500 mt-1">
                          ELO (+{team.challengePoints} điểm thách đấu)
                        </div>
                      </div>
                      <div className="text-right text-xs">
                        <div className="font-extrabold text-emerald-700">
                          {team.wins}W-{team.draws}D-{team.losses}L
                        </div>
                        <div className="text-gray-500">
                          Thắng {team.winRate}%
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Bảng xếp hạng đầy đủ */}
          <div className="bg-white rounded-3xl border border-gray-200/80 shadow-xs overflow-hidden">
            <div className="px-6 py-4 border-b border-gray-100 flex items-center justify-between gap-3 flex-wrap">
              <div className="flex items-center gap-2">
                <h2 className="text-base font-extrabold text-gray-900">
                  Bảng xếp hạng toàn hệ thống
                </h2>
                <button
                  type="button"
                  onClick={() => setShowGuide(true)}
                  title="Cách tính điểm & hướng dẫn cho người chơi"
                  aria-label="Cách tính điểm & hướng dẫn cho người chơi"
                  className="w-6 h-6 rounded-full border border-indigo-200 bg-indigo-50 text-indigo-700 text-xs font-black inline-flex items-center justify-center hover:bg-indigo-100 transition cursor-pointer"
                >
                  ?
                </button>
              </div>
              <span className="text-xs text-gray-500">
                Xếp theo: Điểm ELO → Điểm thách đấu → Tỷ lệ thắng → Số trận
                thắng
              </span>
            </div>
            {!loading && myLeaderboardTeams.length > 0 && (
              <div className="border-b border-indigo-100 bg-indigo-50/60 px-6 py-3">
                <div className="text-[11px] font-extrabold uppercase tracking-wide text-indigo-700 mb-1.5">
                  Đội của bạn trên bảng xếp hạng
                </div>
                <div className="space-y-1.5">
                  {myLeaderboardTeams.map((team) => (
                    <div
                      key={team.teamId}
                      className="flex items-center justify-between gap-3 flex-wrap bg-white border border-indigo-100 rounded-xl px-3 py-2"
                    >
                      <div className="flex items-center gap-2 min-w-0 flex-wrap">
                        <span className="inline-flex items-center justify-center min-w-8 h-7 px-2 rounded-lg bg-indigo-600 text-white text-xs font-black">
                          #{team.rank}
                        </span>
                        <span className="font-extrabold text-gray-900 text-sm">
                          {team.teamName}
                        </span>
                        {getTierPill(team.tier?.code, team.tier?.name)}
                        <span className="text-xs font-semibold text-blue-700">
                          {team.sportName}
                        </span>
                      </div>
                      <div className="flex items-center gap-3 text-xs">
                        <span className="font-bold text-emerald-700">
                          {team.wins}T-{team.draws}H-{team.losses}B
                        </span>
                        <span className="font-black text-indigo-700 text-sm">
                          {team.points} ELO
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
            {loading ? (
              <div className="p-10 text-center text-sm text-gray-500">
                Đang tải bảng xếp hạng...
              </div>
            ) : leaderboard.length === 0 ? (
              <div className="p-10 text-center text-sm text-gray-500">
                Chưa có đội bóng nào trong bảng xếp hạng.
              </div>
            ) : (
              <>
                <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="bg-gray-50 text-xs text-gray-500 uppercase">
                    <tr>
                      <th className="py-3 px-4 text-left">Hạng</th>
                      <th className="py-3 px-4 text-left">Đội bóng</th>
                      <th className="py-3 px-4 text-left">Môn</th>
                      <th className="py-3 px-4 text-center">Trận</th>
                      <th className="py-3 px-4 text-center">T / H / B</th>
                      <th className="py-3 px-4 text-center">Tỷ lệ thắng</th>
                      <th className="py-3 px-4 text-center">Phong độ</th>
                      <th className="py-3 px-4 text-right">Điểm Thách đấu</th>
                      <th className="py-3 px-4 text-right">Điểm ELO</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {pagedLeaderboard.map((team) => {
                      const isMyTeam = team.isMember || !!team.myRole;
                      return (
                        <tr
                          key={team.teamId}
                          className={`transition ${
                            isMyTeam
                              ? "bg-indigo-50/60 hover:bg-indigo-50"
                              : "hover:bg-blue-50/30"
                          }`}
                        >
                          <td className="py-3.5 px-4 font-black text-gray-800">
                            #{team.rank}
                          </td>
                          <td className="py-3.5 px-4">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="font-extrabold text-gray-900">
                                {team.teamName}
                              </span>
                              {isMyTeam && (
                                <span className="px-1.5 py-0.5 rounded-full text-[10px] font-black bg-indigo-600 text-white">
                                  Đội của bạn
                                </span>
                              )}
                              {getTierPill(team.tier?.code, team.tier?.name)}
                              {team.winStreak >= 3 && (
                                <span className="inline-flex items-center gap-0.5 text-[10px] font-bold text-orange-600 bg-orange-50 px-1.5 py-0.5 rounded-full">
                                  <Flame className="w-3 h-3" /> {team.winStreak}
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] text-gray-500">
                              Đội trưởng: {team.captainName} · {team.memberCount}{" "}
                              thành viên
                            </div>
                          </td>
                          <td className="py-3.5 px-4 text-xs font-semibold text-blue-700">
                            {team.sportName}
                          </td>
                          <td className="py-3.5 px-4 text-center font-semibold">
                            {team.matchesPlayed}
                          </td>
                          <td className="py-3.5 px-4 text-center text-xs font-bold">
                            <span className="text-emerald-600">{team.wins}</span>{" "}
                            / <span className="text-gray-500">{team.draws}</span>{" "}
                            / <span className="text-red-500">{team.losses}</span>
                          </td>
                          <td className="py-3.5 px-4 text-center font-bold text-gray-800">
                            {team.winRate}%
                          </td>
                          <td className="py-3.5 px-4">
                            <div className="flex items-center justify-center gap-1">
                              {team.recentForm.length === 0 ? (
                                <span className="text-xs text-gray-400">—</span>
                              ) : (
                                team.recentForm.map((f, i) => (
                                  <span
                                    key={i}
                                    className={`w-5 h-5 rounded-md text-[10px] font-black flex items-center justify-center ${
                                      f === "W"
                                        ? "bg-emerald-100 text-emerald-700"
                                        : f === "D"
                                          ? "bg-gray-200 text-gray-700"
                                          : "bg-red-100 text-red-700"
                                    }`}
                                  >
                                    {f}
                                  </span>
                                ))
                              )}
                            </div>
                          </td>
                          <td className="py-3.5 px-4 text-right font-bold text-amber-700">
                            +{team.challengePoints}
                          </td>
                          <td className="py-3.5 px-4 text-right font-black text-indigo-700 text-base">
                            {team.points}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
                {totalLeaderboardPages > 1 && (
                  <div className="px-6 py-4 border-t border-gray-100 flex flex-wrap items-center justify-between gap-3">
                    <span className="text-xs text-gray-500 font-medium">
                      Trang {safeLeaderboardPage} / {totalLeaderboardPages} ·{" "}
                      {leaderboard.length} đội (20 đội / trang)
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={safeLeaderboardPage === 1}
                        onClick={() =>
                          setLeaderboardPage(
                            Math.max(1, safeLeaderboardPage - 1),
                          )
                        }
                        className="px-2.5 py-1.5 rounded-lg border border-gray-200 text-xs font-bold text-gray-700 hover:bg-gray-50 disabled:opacity-40 disabled:cursor-not-allowed transition cursor-pointer"
                      >
                        Trước
                      </button>
                      {leaderboardPageNumbers.map((p, idx) =>
                        typeof p === "number" ? (
                          <button
                            key={p}
                            type="button"
                            onClick={() => setLeaderboardPage(p)}
                            className={`w-8 h-8 rounded-lg text-xs font-bold transition flex items-center justify-center cursor-pointer ${
                              safeLeaderboardPage === p
                                ? "bg-indigo-600 text-white shadow-xs"
                                : "bg-gray-100 hover:bg-gray-200 text-gray-700"
                            }`}
                          >
                            {p}
                          </button>
                        ) : (
                          <span
                            key={`dots-${idx}`}
                            className="px-1 text-xs text-gray-400"
                          >
                            ...
                          </span>
                        ),
                      )}
                      <button
                        type="button"
                        disabled={safeLeaderboardPage === totalLeaderboardPages}
                        onClick={() =>
                          setLeaderboardPage(
                            Math.min(
                              totalLeaderboardPages,
                              safeLeaderboardPage + 1,
                            ),
                          )
                        }
                        className="px-2.5 py-1.5 rounded-lg border border-gray-200 text-xs font-bold text-gray-700 hover:bg-gray-50 disabled:opacity-40 disabled:cursor-not-allowed transition cursor-pointer"
                      >
                        Sau
                      </button>
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      )}

      {/* ================= TAB 2: HỆ THỐNG THÁCH ĐẤU (S4-11) ================= */}
      {activeTab === "challenges" && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 flex-wrap">
              {[
                { key: "all", label: "Tất cả thách đấu" },
                { key: "my_teams", label: "Trận của đội tôi" },
                { key: "incoming", label: "Lời thách đấu đến" },
                { key: "outgoing", label: "Lời thách đấu đã gửi" },
              ].map((sc) => (
                <button
                  key={sc.key}
                  type="button"
                  onClick={() =>
                    setChallengeScope(sc.key as typeof challengeScope)
                  }
                  className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer ${
                    challengeScope === sc.key
                      ? "bg-slate-900 text-white"
                      : "bg-white border border-gray-200 text-gray-700 hover:bg-gray-50"
                  }`}
                >
                  {sc.label}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={openNewChallengeModal}
              className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-xs font-extrabold flex items-center gap-1.5 shadow-xs cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              Tạo lời thách đấu mới
            </button>
          </div>

          {challenges.length === 0 ? (
            <div className="bg-white rounded-3xl border border-gray-200 p-12 text-center text-sm text-gray-500">
              Chưa có lời thách đấu nào trong mục này. Hãy chọn một đội bóng và
              gửi lời thách đấu ngay!
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {challenges.map((ch) => (
                <div
                  key={ch.challengeId}
                  className="bg-white rounded-2xl border border-gray-200 p-5 shadow-xs space-y-4"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-blue-50 text-blue-700">
                        {ch.sportName}
                      </span>
                      <span className="px-2.5 py-0.5 rounded-full text-[11px] font-extrabold bg-amber-50 text-amber-800 border border-amber-200">
                        +{ch.stakePoints} điểm thách đấu
                      </span>
                    </div>
                    {getChallengeStatusBadge(ch.status)}
                  </div>

                  {/* Đối đầu 2 đội */}
                  <div className="bg-slate-50 rounded-2xl p-4 flex items-center justify-between gap-3">
                    <div className="flex-1 text-left">
                      <div className="text-sm font-extrabold text-gray-900">
                        {ch.challengerName}
                      </div>
                      <div className="text-[11px] text-indigo-600 font-bold">
                        {ch.challengerPoints} ELO
                      </div>
                    </div>
                    <div className="px-3 py-1 rounded-xl bg-slate-900 text-amber-400 text-xs font-black">
                      {ch.result && ch.result.teamAScore !== null
                        ? `${ch.result.teamAScore} - ${ch.result.teamBScore}`
                        : "VS"}
                    </div>
                    <div className="flex-1 text-right">
                      <div className="text-sm font-extrabold text-gray-900">
                        {ch.opponentName}
                      </div>
                      <div className="text-[11px] text-indigo-600 font-bold">
                        {ch.opponentPoints} ELO
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-gray-600">
                    <span className="inline-flex items-center gap-1">
                      <Calendar className="w-3.5 h-3.5 text-gray-400" />
                      {ch.scheduledDate}
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <Clock className="w-3.5 h-3.5 text-gray-400" />
                      {ch.startTime} - {ch.endTime}
                    </span>
                    {ch.locationNote && <span>· {ch.locationNote}</span>}
                  </div>

                  {ch.message && (
                    <p className="text-xs text-gray-600 bg-gray-50 rounded-xl px-3 py-2 italic">
                      "{ch.message}"
                    </p>
                  )}

                  {/* Hành động */}
                  <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-gray-100">
                    {ch.canRespondAsOpponent && (
                      <>
                        <button
                          type="button"
                          onClick={() =>
                            handleRespondChallenge(ch.challengeId, "ACCEPT")
                          }
                          className="flex-1 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center justify-center gap-1 cursor-pointer"
                        >
                          <CheckCircle2 className="w-4 h-4" /> Chấp nhận thách
                          đấu
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            handleRespondChallenge(ch.challengeId, "REJECT")
                          }
                          className="px-4 py-2 rounded-xl bg-red-50 hover:bg-red-100 text-red-600 text-xs font-bold flex items-center gap-1 cursor-pointer"
                        >
                          <XCircle className="w-4 h-4" /> Từ chối
                        </button>
                      </>
                    )}
                    {ch.canCancelAsChallenger && (
                      <button
                        type="button"
                        onClick={() =>
                          handleRespondChallenge(ch.challengeId, "CANCEL")
                        }
                        className="px-4 py-2 rounded-xl bg-gray-100 hover:bg-gray-200 text-gray-700 text-xs font-bold cursor-pointer"
                      >
                        Hủy lời thách đấu
                      </button>
                    )}
                    {ch.status === "ACCEPTED" && (
                      <button
                        type="button"
                        onClick={() => openNewScoreModal(ch)}
                        className="flex-1 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <ClipboardCheck className="w-4 h-4" /> Nhập tỷ số sau
                        trận
                      </button>
                    )}
                    {(ch.status === "SCORE_SUBMITTED" ||
                      ch.status === "DISPUTED") && (
                      <button
                        type="button"
                        onClick={() => setActiveTab("scores")}
                        className="flex-1 py-2 rounded-xl bg-blue-50 hover:bg-blue-100 text-blue-700 text-xs font-bold flex items-center justify-center gap-1 cursor-pointer"
                      >
                        Xem & Xác nhận tỷ số{" "}
                        <ArrowRight className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* ================= TAB 3: NHẬP & XÁC NHẬN TỶ SỐ 2 CHIỀU (S4-09) ================= */}
      {activeTab === "scores" && (
        <div className="space-y-4">
          <div className="flex items-center justify-between flex-wrap gap-3">
            <p className="text-xs text-gray-600">
              Quy tắc chống gian lận <strong>S4-09</strong>: Một đội nhập tỷ số
              → Đội đối thủ bắt buộc xác nhận (đội vừa nhập không thể tự xác
              nhận) → Hệ thống tự động cộng/trừ điểm ELO & Thách đấu!
            </p>
            <button
              type="button"
              onClick={() => openNewScoreModal()}
              className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold flex items-center gap-1.5 shadow-xs cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              Nhập tỷ số trận đấu
            </button>
          </div>

          {results.length === 0 ? (
            <div className="bg-white rounded-3xl border border-gray-200 p-12 text-center text-sm text-gray-500">
              Chưa có biên bản tỷ số nào. Hãy bấm "Nhập tỷ số trận đấu" sau khi
              hoàn tất thi đấu!
            </div>
          ) : (
            <div className="space-y-3">
              {results.map((r) => (
                <div
                  key={r.resultId}
                  className="bg-white rounded-2xl border border-gray-200 p-5 shadow-xs space-y-3"
                >
                  <div className="flex items-center justify-between flex-wrap gap-2">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-slate-100 text-slate-700">
                        Biên bản #{r.resultId}
                      </span>
                      <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-blue-50 text-blue-700">
                        {r.sportName}
                      </span>
                      <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-indigo-50 text-indigo-700">
                        {r.matchType === "CHALLENGE"
                          ? `Thách đấu (+${r.stakePoints}đ)`
                          : r.matchType === "FRIENDLY"
                            ? "Giao hữu"
                            : "Đấu hạng"}
                      </span>
                    </div>

                    {r.status === "CONFIRMED" ? (
                      <span className="px-3 py-1 rounded-full text-xs font-bold bg-emerald-100 text-emerald-800">
                        Đã xác nhận 2 chiều · Đã cộng điểm
                      </span>
                    ) : r.status === "DISPUTED" ? (
                      <span className="px-3 py-1 rounded-full text-xs font-bold bg-red-100 text-red-700">
                        Đang khiếu nại / Đối chiếu tỷ số
                      </span>
                    ) : (
                      <span className="px-3 py-1 rounded-full text-xs font-bold bg-amber-100 text-amber-800">
                        Chờ đội đối thủ xác nhận
                      </span>
                    )}
                  </div>

                  {/* Bảng tỷ số */}
                  <div className="bg-slate-50 rounded-2xl p-4 grid grid-cols-3 items-center gap-2">
                    <div>
                      <div className="text-sm sm:text-base font-extrabold text-gray-900">
                        {r.teamAName}
                      </div>
                      {r.status === "CONFIRMED" &&
                        r.teamAPointsDelta !== null &&
                        r.teamAPointsDelta !== undefined && (
                          <div className="text-xs font-bold mt-0.5">
                            <span
                              className={
                                r.teamAPointsDelta >= 0
                                  ? "text-emerald-600"
                                  : "text-red-600"
                              }
                            >
                              {r.teamAPointsDelta >= 0
                                ? `+${r.teamAPointsDelta}`
                                : r.teamAPointsDelta}
                              đ
                            </span>{" "}
                            <span className="text-gray-500">
                              ({r.teamAPointsBefore} → {r.teamAPointsAfter})
                            </span>
                          </div>
                        )}
                    </div>
                    <div className="text-center">
                      <div className="inline-block px-4 py-1.5 rounded-2xl bg-slate-900 text-white text-xl font-black tracking-wider">
                        {r.teamAScore} - {r.teamBScore}
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="text-sm sm:text-base font-extrabold text-gray-900">
                        {r.teamBName}
                      </div>
                      {r.status === "CONFIRMED" &&
                        r.teamBPointsDelta !== null &&
                        r.teamBPointsDelta !== undefined && (
                          <div className="text-xs font-bold mt-0.5">
                            <span
                              className={
                                r.teamBPointsDelta >= 0
                                  ? "text-emerald-600"
                                  : "text-red-600"
                              }
                            >
                              {r.teamBPointsDelta >= 0
                                ? `+${r.teamBPointsDelta}`
                                : r.teamBPointsDelta}
                              đ
                            </span>{" "}
                            <span className="text-gray-500">
                              ({r.teamBPointsBefore} → {r.teamBPointsAfter})
                            </span>
                          </div>
                        )}
                    </div>
                  </div>

                  <div className="text-xs text-gray-500 flex flex-wrap items-center justify-between gap-2">
                    <span>
                      Nhập bởi:{" "}
                      <strong className="text-gray-700">
                        {r.submittedByName || "Đội trưởng"}
                      </strong>
                      {r.confirmedByName ? (
                        <>
                          {" "}
                          · Xác nhận bởi:{" "}
                          <strong className="text-emerald-700">
                            {r.confirmedByName}
                          </strong>
                        </>
                      ) : null}
                    </span>
                    {r.note && (
                      <span className="italic">Ghi chú: {r.note}</span>
                    )}
                  </div>

                  {r.status === "DISPUTED" && (
                    <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800 space-y-1">
                      <div className="font-bold flex items-center gap-1.5">
                        <AlertTriangle className="w-4 h-4 shrink-0" />
                        Lý do đối chiếu lại: {r.disputeReason}
                      </div>
                      {r.counterTeamAScore !== null &&
                        r.counterTeamBScore !== null && (
                          <div>
                            Tỷ số đề xuất từ đối thủ:{" "}
                            <strong>
                              {r.teamAName} {r.counterTeamAScore} -{" "}
                              {r.counterTeamBScore} {r.teamBName}
                            </strong>
                          </div>
                        )}
                    </div>
                  )}

                  {/* Nút xác nhận / khiếu nại */}
                  {r.canConfirmAsOpponent && (
                    <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-gray-100">
                      <button
                        type="button"
                        onClick={() =>
                          handleConfirmScore(r.resultId, "CONFIRM")
                        }
                        className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                      >
                        <CheckCircle2 className="w-4 h-4" />
                        Xác nhận tỷ số & Cộng điểm ELO
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setDisputeTarget(r);
                          setDisputeForm({
                            reason: "",
                            counterTeamAScore: r.teamAScore ?? 0,
                            counterTeamBScore: r.teamBScore ?? 0,
                          });
                        }}
                        className="px-4 py-2 rounded-xl bg-red-50 hover:bg-red-100 text-red-600 border border-red-200 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                      >
                        <AlertTriangle className="w-4 h-4" />
                        Khiếu nại / Đề xuất tỷ số khác
                      </button>
                    </div>
                  )}

                  {r.canResolveDispute &&
                    r.counterTeamAScore !== null &&
                    r.counterTeamBScore !== null && (
                      <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-gray-100">
                        <button
                          type="button"
                          onClick={() =>
                            handleConfirmScore(r.resultId, "CONFIRM_COUNTER")
                          }
                          className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                        >
                          <CheckCircle2 className="w-4 h-4" />
                          Đồng ý tỷ số đề xuất ({r.counterTeamAScore} -{" "}
                          {r.counterTeamBScore}) & Chốt điểm
                        </button>
                      </div>
                    )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Modal Gửi lời thách đấu (S4-11) */}
      {showChallengeModal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-lg w-full p-6 shadow-2xl border border-gray-100">
            <div className="flex items-center justify-between pb-3 border-b border-gray-100">
              <h2 className="text-lg font-extrabold text-gray-900 flex items-center gap-2">
                <Swords className="w-5 h-5 text-amber-500" />
                Gửi lời thách đấu mới
              </h2>
              <button
                type="button"
                onClick={() => setShowChallengeModal(false)}
                className="p-1.5 rounded-xl hover:bg-gray-100 cursor-pointer"
              >
                <X className="w-5 h-5 text-gray-500" />
              </button>
            </div>
            <form onSubmit={handleCreateChallenge} className="space-y-4 mt-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1">
                    Đội của bạn *
                  </label>
                  <select
                    required
                    value={challengeForm.challengerTeamId}
                    onChange={(e) => {
                      const nextId = Number(e.target.value);
                      const chosen = allTeams.find((t) => t.teamId === nextId);
                      const firstOpp = allTeams.find(
                        (t) =>
                          t.teamId !== nextId &&
                          (!chosen || t.sportId === chosen.sportId),
                      );
                      setChallengeForm({
                        ...challengeForm,
                        challengerTeamId: nextId,
                        opponentTeamId: firstOpp?.teamId || 0,
                      });
                    }}
                    className="w-full px-3 py-2.5 text-sm border border-gray-200 rounded-xl bg-white"
                  >
                    {myManagedTeams.map((t) => (
                      <option key={t.teamId} value={t.teamId}>
                        {t.teamName} ({t.sportName} · {t.points}đ)
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1">
                    Đội đối thủ *
                  </label>
                  <select
                    required
                    value={challengeForm.opponentTeamId}
                    onChange={(e) =>
                      setChallengeForm({
                        ...challengeForm,
                        opponentTeamId: Number(e.target.value),
                      })
                    }
                    className="w-full px-3 py-2.5 text-sm border border-gray-200 rounded-xl bg-white"
                  >
                    <option value={0}>-- Chọn đội cùng môn --</option>
                    {compatibleOpponentsForChallenge.map((t) => (
                      <option key={t.teamId} value={t.teamId}>
                        {t.teamName} ({t.points}đ)
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1">
                    Ngày đấu *
                  </label>
                  <input
                    type="date"
                    required
                    value={challengeForm.scheduledDate}
                    onChange={(e) =>
                      setChallengeForm({
                        ...challengeForm,
                        scheduledDate: e.target.value,
                      })
                    }
                    className="w-full px-3 py-2 text-sm border border-gray-200 rounded-xl"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1">
                    Giờ bắt đầu
                  </label>
                  <input
                    type="time"
                    value={challengeForm.startTime}
                    onChange={(e) =>
                      setChallengeForm({
                        ...challengeForm,
                        startTime: e.target.value,
                      })
                    }
                    className="w-full px-3 py-2 text-sm border border-gray-200 rounded-xl"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1">
                    Giờ kết thúc
                  </label>
                  <input
                    type="time"
                    value={challengeForm.endTime}
                    onChange={(e) =>
                      setChallengeForm({
                        ...challengeForm,
                        endTime: e.target.value,
                      })
                    }
                    className="w-full px-3 py-2 text-sm border border-gray-200 rounded-xl"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1">
                    Điểm thưởng Thách đấu (10–100)
                  </label>
                  <input
                    type="number"
                    min={10}
                    max={100}
                    value={challengeForm.stakePoints}
                    onChange={(e) =>
                      setChallengeForm({
                        ...challengeForm,
                        stakePoints: Number(e.target.value),
                      })
                    }
                    className="w-full px-3 py-2 text-sm border border-gray-200 rounded-xl font-bold"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1">
                    Sân / Địa điểm dự kiến
                  </label>
                  <input
                    type="text"
                    value={challengeForm.locationNote}
                    onChange={(e) =>
                      setChallengeForm({
                        ...challengeForm,
                        locationNote: e.target.value,
                      })
                    }
                    className="w-full px-3 py-2 text-sm border border-gray-200 rounded-xl"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">
                  Lời nhắn gửi đối thủ
                </label>
                <textarea
                  rows={2}
                  value={challengeForm.message}
                  onChange={(e) =>
                    setChallengeForm({
                      ...challengeForm,
                      message: e.target.value,
                    })
                  }
                  className="w-full px-3 py-2 text-sm border border-gray-200 rounded-xl"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowChallengeModal(false)}
                  className="px-4 py-2 rounded-xl bg-gray-100 text-gray-700 text-sm font-bold cursor-pointer"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  disabled={
                    submittingChallenge || !challengeForm.opponentTeamId
                  }
                  className="px-5 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-sm font-extrabold disabled:opacity-50 cursor-pointer"
                >
                  {submittingChallenge ? "Đang gửi..." : "Gửi lời thách đấu"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Nhập tỷ số trận đấu (S4-09) */}
      {showScoreModal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-lg w-full p-6 shadow-2xl border border-gray-100">
            <div className="flex items-center justify-between pb-3 border-b border-gray-100">
              <h2 className="text-lg font-extrabold text-gray-900">
                {scoreForm.challengeId
                  ? `Nhập tỷ số Thách đấu #CH-${scoreForm.challengeId}`
                  : "Nhập tỷ số trận đấu giữa hai đội"}
              </h2>
              <button
                type="button"
                onClick={() => setShowScoreModal(false)}
                className="p-1.5 rounded-xl hover:bg-gray-100 cursor-pointer"
              >
                <X className="w-5 h-5 text-gray-500" />
              </button>
            </div>
            <form onSubmit={handleSubmitScore} className="space-y-4 mt-4">
              {!scoreForm.challengeId && (
                <>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-bold text-gray-700 mb-1">
                        Đội A *
                      </label>
                      <select
                        value={scoreForm.teamAId}
                        onChange={(e) => {
                          const nextA = Number(e.target.value);
                          const tA = allTeams.find((t) => t.teamId === nextA);
                          const firstB = allTeams.find(
                            (t) =>
                              t.teamId !== nextA &&
                              (!tA || t.sportId === tA.sportId),
                          );
                          setScoreForm({
                            ...scoreForm,
                            teamAId: nextA,
                            teamBId: firstB?.teamId || 0,
                          });
                        }}
                        className="w-full px-3 py-2 text-sm border border-gray-200 rounded-xl bg-white"
                      >
                        {myManagedTeams.map((t) => (
                          <option key={t.teamId} value={t.teamId}>
                            {t.teamName} ({t.sportName})
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-gray-700 mb-1">
                        Đội B (Đối thủ) *
                      </label>
                      <select
                        value={scoreForm.teamBId}
                        onChange={(e) =>
                          setScoreForm({
                            ...scoreForm,
                            teamBId: Number(e.target.value),
                          })
                        }
                        className="w-full px-3 py-2 text-sm border border-gray-200 rounded-xl bg-white"
                      >
                        <option value={0}>-- Chọn đối thủ --</option>
                        {compatibleOpponentsForScore.map((t) => (
                          <option key={t.teamId} value={t.teamId}>
                            {t.teamName} ({t.points}đ)
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-gray-700 mb-1">
                      Loại trận đấu
                    </label>
                    <select
                      value={scoreForm.matchType}
                      onChange={(e) =>
                        setScoreForm({
                          ...scoreForm,
                          matchType: e.target.value as
                            | "FRIENDLY"
                            | "RANKED"
                            | "CHALLENGE",
                        })
                      }
                      className="w-full px-3 py-2 text-sm border border-gray-200 rounded-xl bg-white"
                    >
                      <option value="RANKED">Trận đấu xếp hạng (K=32)</option>
                      <option value="FRIENDLY">Trận giao hữu (K=20)</option>
                      <option value="CHALLENGE">
                        Trận thách đấu (K=40 + Điểm thách đấu)
                      </option>
                    </select>
                  </div>
                </>
              )}

              <div className="grid grid-cols-2 gap-4 bg-slate-50 p-4 rounded-2xl border border-slate-200">
                <div className="text-center">
                  <div className="text-xs font-bold text-gray-700 mb-1.5 truncate">
                    {allTeams.find((t) => t.teamId === scoreForm.teamAId)
                      ?.teamName || "Đội A"}
                  </div>
                  <input
                    type="number"
                    min={0}
                    required
                    value={scoreForm.teamAScore}
                    onChange={(e) =>
                      setScoreForm({
                        ...scoreForm,
                        teamAScore: Number(e.target.value),
                      })
                    }
                    className="w-24 mx-auto text-center text-2xl font-black py-2 bg-white border border-gray-300 rounded-xl"
                  />
                </div>
                <div className="text-center">
                  <div className="text-xs font-bold text-gray-700 mb-1.5 truncate">
                    {allTeams.find((t) => t.teamId === scoreForm.teamBId)
                      ?.teamName || "Đội B"}
                  </div>
                  <input
                    type="number"
                    min={0}
                    required
                    value={scoreForm.teamBScore}
                    onChange={(e) =>
                      setScoreForm({
                        ...scoreForm,
                        teamBScore: Number(e.target.value),
                      })
                    }
                    className="w-24 mx-auto text-center text-2xl font-black py-2 bg-white border border-gray-300 rounded-xl"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">
                  Ghi chú trận đấu
                </label>
                <input
                  type="text"
                  value={scoreForm.note}
                  onChange={(e) =>
                    setScoreForm({ ...scoreForm, note: e.target.value })
                  }
                  placeholder="Ví dụ: Sân 5 số 2, trận đấu fair-play..."
                  className="w-full px-3.5 py-2 text-sm border border-gray-200 rounded-xl"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowScoreModal(false)}
                  className="px-4 py-2 rounded-xl bg-gray-100 text-gray-700 text-sm font-bold cursor-pointer"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  disabled={submittingScore || !scoreForm.teamBId}
                  className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold disabled:opacity-50 cursor-pointer"
                >
                  {submittingScore
                    ? "Đang gửi..."
                    : "Gửi tỷ số chờ đối thủ xác nhận"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Khiếu nại / Đối chiếu tỷ số */}
      {disputeTarget && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-md w-full p-6 shadow-2xl border border-gray-100">
            <div className="flex items-center justify-between pb-3 border-b border-gray-100">
              <h2 className="text-base font-extrabold text-red-700">
                Khiếu nại & Đề xuất tỷ số đúng
              </h2>
              <button
                type="button"
                onClick={() => setDisputeTarget(null)}
                className="p-1.5 rounded-xl hover:bg-gray-100 cursor-pointer"
              >
                <X className="w-5 h-5 text-gray-500" />
              </button>
            </div>
            <form onSubmit={handleSubmitDispute} className="space-y-4 mt-4">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1">
                    Tỷ số đúng ({disputeTarget.teamAName})
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={disputeForm.counterTeamAScore}
                    onChange={(e) =>
                      setDisputeForm({
                        ...disputeForm,
                        counterTeamAScore: Number(e.target.value),
                      })
                    }
                    className="w-full px-3 py-2 text-lg font-black border border-gray-200 rounded-xl text-center"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1">
                    Tỷ số đúng ({disputeTarget.teamBName})
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={disputeForm.counterTeamBScore}
                    onChange={(e) =>
                      setDisputeForm({
                        ...disputeForm,
                        counterTeamBScore: Number(e.target.value),
                      })
                    }
                    className="w-full px-3 py-2 text-lg font-black border border-gray-200 rounded-xl text-center"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">
                  Lý do khiếu nại *
                </label>
                <textarea
                  rows={3}
                  required
                  value={disputeForm.reason}
                  onChange={(e) =>
                    setDisputeForm({ ...disputeForm, reason: e.target.value })
                  }
                  placeholder="Ví dụ: Bàn thứ 3 việt vị nên tỷ số thực tế là 2 - 2..."
                  className="w-full px-3 py-2 text-sm border border-gray-200 rounded-xl"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setDisputeTarget(null)}
                  className="px-4 py-2 rounded-xl bg-gray-100 text-gray-700 text-xs font-bold cursor-pointer"
                >
                  Đóng
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-bold cursor-pointer"
                >
                  Gửi đề xuất đối chiếu
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ================= MODAL HƯỚNG DẪN CÁCH TÍNH ĐIỂM ================= */}
      {showGuide && (
        <div
          className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
          onClick={() => setShowGuide(false)}
        >
          <div
            className="bg-white rounded-3xl shadow-2xl max-w-2xl w-full max-h-[85vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3 px-6 py-4 border-b border-gray-100 sticky top-0 bg-white rounded-t-3xl">
              <div className="flex items-center gap-2.5">
                <span className="w-8 h-8 rounded-full bg-indigo-50 border border-indigo-200 text-indigo-700 text-sm font-black inline-flex items-center justify-center shrink-0">
                  ?
                </span>
                <div>
                  <h3 className="text-base font-extrabold text-gray-900">
                    Cách tính điểm & hướng dẫn cho người chơi
                  </h3>
                  <p className="text-[11px] text-gray-500">
                    Bảng xếp hạng đội bóng SportLink
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                aria-label="Đóng"
                className="p-1.5 rounded-xl text-gray-500 hover:bg-gray-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="px-6 py-5 space-y-5 text-sm text-gray-700">
              <section className="space-y-2">
                <h4 className="text-sm font-extrabold text-gray-900">
                  1. Công thức điểm ELO
                </h4>
                <div className="bg-indigo-50 border border-indigo-100 rounded-2xl px-4 py-3 font-mono text-sm font-bold text-indigo-800">
                  ΔELO = round(K × M × (S − E))
                </div>
                <ul className="list-disc pl-5 space-y-1 text-xs text-gray-600">
                  <li>
                    <strong>K</strong> — hệ số loại trận: Giao hữu 20 · Xếp
                    hạng 32 · Thách đấu 40.
                  </li>
                  <li>
                    <strong>M</strong> — hệ số cách biệt tỷ số: cách biệt 0–1
                    bàn/set ×1.00 · 2 bàn/set ×1.15 · 3–4 bàn/set ×1.25 · từ
                    5 bàn/set trở lên ×1.35.
                  </li>
                  <li>
                    <strong>S</strong> — kết quả trận: Thắng = 1 · Hòa = 0.5
                    · Thua = 0.
                  </li>
                  <li>
                    <strong>E</strong> — tỷ lệ thắng kỳ vọng, tính từ chênh
                    lệch điểm ELO của hai đội. Đội mạnh hơn phải thắng mới
                    được cộng nhiều điểm.
                  </li>
                  <li>
                    Đội thắng luôn được cộng ít nhất +5 điểm ELO. Mỗi đội bắt
                    đầu với 1000 điểm và không bao giờ xuống dưới 100 điểm.
                  </li>
                </ul>
              </section>

              <section className="space-y-2">
                <h4 className="text-sm font-extrabold text-gray-900">
                  2. Điểm thưởng trận thách đấu
                </h4>
                <ul className="list-disc pl-5 space-y-1 text-xs text-gray-600">
                  <li>
                    Mỗi lời thách đấu có mức cược từ 10 đến 100 điểm (mặc
                    định 25 điểm).
                  </li>
                  <li>
                    <strong>Thắng:</strong> nhận thêm đúng điểm cược. Nếu đội
                    thắng có điểm ELO thấp hơn đối thủ thì được{" "}
                    <strong>Upset Bonus +50%</strong> điểm cược.
                  </li>
                  <li>
                    <strong>Thua:</strong> chỉ bị trừ 50% điểm cược.
                  </li>
                  <li>
                    <strong>Hòa:</strong> mỗi đội nhận +20% điểm cược.
                  </li>
                </ul>
              </section>

              <section className="space-y-2">
                <h4 className="text-sm font-extrabold text-gray-900">
                  3. Danh hiệu phân hạng
                </h4>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                  <div className="flex items-center justify-between gap-2 bg-gray-50 border border-gray-100 rounded-xl px-3 py-2">
                    {getTierPill("LEGEND", "Huyền thoại")}
                    <span className="text-gray-600 font-semibold">
                      từ 1400 điểm
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2 bg-gray-50 border border-gray-100 rounded-xl px-3 py-2">
                    {getTierPill("DIAMOND", "Kim Cương")}
                    <span className="text-gray-600 font-semibold">
                      từ 1250 điểm
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2 bg-gray-50 border border-gray-100 rounded-xl px-3 py-2">
                    {getTierPill("GOLD", "Vàng")}
                    <span className="text-gray-600 font-semibold">
                      từ 1120 điểm
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2 bg-gray-50 border border-gray-100 rounded-xl px-3 py-2">
                    {getTierPill("SILVER", "Bạc")}
                    <span className="text-gray-600 font-semibold">
                      từ 1020 điểm
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2 bg-gray-50 border border-gray-100 rounded-xl px-3 py-2">
                    {getTierPill("BRONZE", "Đồng")}
                    <span className="text-gray-600 font-semibold">
                      dưới 1020 điểm
                    </span>
                  </div>
                </div>
              </section>

              <section className="space-y-2">
                <h4 className="text-sm font-extrabold text-gray-900">
                  4. Hướng dẫn cho người chơi
                </h4>
                <ol className="list-decimal pl-5 space-y-1.5 text-xs text-gray-600">
                  <li>
                    Tạo đội hoặc tham gia đội bóng ở mục{" "}
                    <strong>Đội bóng</strong>. Đội trưởng và đội phó quản lý
                    thành viên.
                  </li>
                  <li>
                    Vào mục <strong>Thách đấu</strong>, chọn đội đối thủ cùng
                    môn, chọn mức điểm cược rồi gửi lời thách đấu.
                  </li>
                  <li>
                    Đội đối thủ chấp nhận thách đấu và hai đội thi đấu.
                  </li>
                  <li>
                    Sau trận, một đội nhập tỷ số. Đội còn lại xác nhận tỷ số
                    (hoặc khiếu nại nếu thấy sai).
                  </li>
                  <li>
                    Khi cả hai xác nhận, hệ thống tự cộng/trừ điểm ELO và điểm
                    thách đấu, rồi cập nhật bảng xếp hạng.
                  </li>
                </ol>
              </section>

              <section className="bg-amber-50 border border-amber-200 rounded-2xl px-4 py-3 text-xs text-amber-900">
                <strong>Thứ hạng</strong> được xếp lần lượt theo: Điểm ELO →
                Điểm thách đấu → Tỷ lệ thắng → Số trận thắng. Đội thắng liên
                tiếp từ 3 trận trở lên có biểu tượng ngọn lửa trên bảng xếp
                hạng.
              </section>
            </div>

            <div className="px-6 py-4 border-t border-gray-100 flex justify-end">
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold cursor-pointer"
              >
                Đã hiểu
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
