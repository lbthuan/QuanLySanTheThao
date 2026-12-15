import * as teamService from './team.service.js';
import { RANKING_FORMULA_CONFIG } from './ranking.engine.js';

export async function getTeams(req, res, next) {
  try {
    const teams = await teamService.listTeams(req.query || {}, req.user || null);
    res.json({ success: true, data: teams });
  } catch (err) {
    next(err);
  }
}

export async function getLeaderboard(req, res, next) {
  try {
    const data = await teamService.getTeamLeaderboard(req.query || {}, req.user || null);
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function getRankingFormula(req, res, next) {
  try {
    res.json({ success: true, data: RANKING_FORMULA_CONFIG });
  } catch (err) {
    next(err);
  }
}

export async function previewRanking(req, res, next) {
  try {
    const data = teamService.previewRankingFormula(req.body || req.query || {});
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function getTeamDetail(req, res, next) {
  try {
    const team = await teamService.getTeamDetail(req.params.id, req.user || null);
    res.json({ success: true, data: team });
  } catch (err) {
    next(err);
  }
}

export async function createTeam(req, res, next) {
  try {
    const team = await teamService.createTeam(req.body || {}, req.user);
    res.status(201).json({
      success: true,
      message: `Tạo đội bóng "${team.teamName}" thành công!`,
      data: team,
    });
  } catch (err) {
    next(err);
  }
}

export async function updateTeam(req, res, next) {
  try {
    const team = await teamService.updateTeam(req.params.id, req.body || {}, req.user);
    res.json({
      success: true,
      message: 'Cập nhật thông tin đội bóng thành công.',
      data: team,
    });
  } catch (err) {
    next(err);
  }
}

export async function submitJoinRequest(req, res, next) {
  try {
    const data = await teamService.submitTeamJoinRequest(
      req.params.id,
      req.body || {},
      req.file || null,
      req.user
    );
    res.status(201).json({
      success: true,
      message: `Đã gửi CV xin gia nhập đội "${data.teamName}"! Vui lòng chờ Đội trưởng xem xét duyệt.`,
      data,
    });
  } catch (err) {
    next(err);
  }
}

export async function getMyJoinRequests(req, res, next) {
  try {
    const list = await teamService.getMyTeamJoinRequests(req.user);
    res.json({ success: true, data: list });
  } catch (err) {
    next(err);
  }
}

export async function getCaptainJoinRequests(req, res, next) {
  try {
    const list = await teamService.getCaptainTeamJoinRequests(req.query || {}, req.user);
    res.json({ success: true, data: list });
  } catch (err) {
    next(err);
  }
}

export async function getTeamJoinRequests(req, res, next) {
  try {
    const list = await teamService.getTeamJoinRequestsForCaptain(req.params.id, req.user);
    res.json({ success: true, data: list });
  } catch (err) {
    next(err);
  }
}

export async function respondJoinRequest(req, res, next) {
  try {
    const data = await teamService.respondToTeamJoinRequest(
      req.params.id,
      req.params.requestId,
      req.body || {},
      req.user
    );
    res.json({
      success: true,
      message:
        data.status === 'APPROVED'
          ? `Đã duyệt ${data.applicantName} chính thức gia nhập đội "${data.teamName}"!`
          : `Đã từ chối đơn xin gia nhập của ${data.applicantName}.`,
      data,
    });
  } catch (err) {
    next(err);
  }
}

export async function cancelJoinRequest(req, res, next) {
  try {
    const data = await teamService.cancelMyTeamJoinRequest(
      req.params.id,
      req.params.requestId,
      req.user
    );
    res.json({
      success: true,
      message: 'Đã hủy đơn xin gia nhập đội bóng.',
      data,
    });
  } catch (err) {
    next(err);
  }
}

export async function searchInvitableUsers(req, res, next) {
  try {
    const users = await teamService.searchInvitableUsers(req.query?.q, req.query?.teamId);
    res.json({ success: true, data: users });
  } catch (err) {
    next(err);
  }
}

export async function inviteMember(req, res, next) {
  try {
    const inv = await teamService.inviteMemberToTeam(req.params.id, req.body || {}, req.user);
    res.status(201).json({
      success: true,
      message: `Đã gửi lời mời gia nhập đội cho ${inv.inviteeName}.`,
      data: inv,
    });
  } catch (err) {
    next(err);
  }
}

export async function getMyInvitations(req, res, next) {
  try {
    const list = await teamService.getMyTeamInvitations(req.user);
    res.json({ success: true, data: list });
  } catch (err) {
    next(err);
  }
}

export async function respondInvitation(req, res, next) {
  try {
    const data = await teamService.respondToTeamInvitation(
      req.params.invitationId,
      req.body?.action,
      req.user
    );
    res.json({
      success: true,
      message:
        data.status === 'ACCEPTED'
          ? `Bạn đã chính thức gia nhập đội "${data.teamName}"!`
          : `Đã từ chối lời mời vào đội "${data.teamName}".`,
      data,
    });
  } catch (err) {
    next(err);
  }
}

export async function updateMemberRole(req, res, next) {
  try {
    const team = await teamService.updateMemberRole(
      req.params.id,
      req.params.userId,
      req.body?.role,
      req.user
    );
    res.json({
      success: true,
      message: 'Cập nhật vai trò thành viên thành công.',
      data: team,
    });
  } catch (err) {
    next(err);
  }
}

export async function removeMember(req, res, next) {
  try {
    const data = await teamService.removeOrLeaveTeamMember(
      req.params.id,
      req.params.userId,
      req.user
    );
    res.json({
      success: true,
      message: 'Đã cập nhật danh sách thành viên đội bóng.',
      data,
    });
  } catch (err) {
    next(err);
  }
}

// ====================== Challenges (S4-11) ======================

export async function getChallenges(req, res, next) {
  try {
    const list = await teamService.listChallenges(req.query || {}, req.user || null);
    res.json({ success: true, data: list });
  } catch (err) {
    next(err);
  }
}

export async function createChallenge(req, res, next) {
  try {
    const data = await teamService.createChallenge(req.body || {}, req.user);
    res.status(201).json({
      success: true,
      message: `Đã gửi lời thách đấu tới đội "${data.opponentName}" (+${data.stakePoints} điểm)!`,
      data,
    });
  } catch (err) {
    next(err);
  }
}

export async function respondChallenge(req, res, next) {
  try {
    const data = await teamService.respondChallenge(
      req.params.challengeId,
      req.body?.action,
      req.user
    );
    res.json({
      success: true,
      message:
        data.status === 'ACCEPTED'
          ? `Đã chấp nhận lời thách đấu với đội "${data.challengerName}"!`
          : data.status === 'REJECTED'
            ? 'Đã từ chối lời thách đấu.'
            : 'Đã hủy lời thách đấu.',
      data,
    });
  } catch (err) {
    next(err);
  }
}

// ====================== Match Results & Score Confirmation (S4-09 & S4-10) ======================

export async function getMatchResults(req, res, next) {
  try {
    const list = await teamService.listMatchResults(req.query || {}, req.user || null);
    res.json({ success: true, data: list });
  } catch (err) {
    next(err);
  }
}

export async function submitScore(req, res, next) {
  try {
    const payload = {
      ...(req.body || {}),
      challengeId: req.params.challengeId || req.body?.challengeId,
    };
    const data = await teamService.submitTeamScore(payload, req.user);
    res.status(201).json({
      success: true,
      message: 'Đã gửi tỷ số trận đấu! Đang chờ đội đối thủ xác nhận để cập nhật điểm xếp hạng.',
      data,
    });
  } catch (err) {
    next(err);
  }
}

export async function confirmScore(req, res, next) {
  try {
    const data = await teamService.confirmOrDisputeTeamScore(
      req.params.resultId,
      req.body || {},
      req.user
    );
    res.json({
      success: true,
      message:
        data.status === 'CONFIRMED'
          ? 'Hai đội đã xác nhận tỷ số thành công! Bảng xếp hạng và điểm ELO đã được cập nhật.'
          : 'Đã gửi phản hồi yêu cầu đối chiếu lại tỷ số tới đội đối thủ.',
      data,
    });
  } catch (err) {
    next(err);
  }
}
