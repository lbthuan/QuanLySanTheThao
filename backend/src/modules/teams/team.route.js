import { Router } from 'express';
import jwt from 'jsonwebtoken';
import { verifyToken, checkAccountStatus } from '../../core/middlewares/auth.js';
import { uploadTeamCvMiddleware } from '../../core/middlewares/upload.js';
import { getJwtSecret } from '../../core/utils/crypto.js';
import * as teamController from './team.controller.js';

const router = Router();

/**
 * Middleware giải mã JWT tùy chọn cho các endpoint công khai (BXH, danh sách đội)
 * để trả về thêm trường `myRole`, `isMember`, `canConfirmAsOpponent` khi người dùng đã đăng nhập.
 */
function optionalAuth(req, _res, next) {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice(7);
    try {
      const secret = getJwtSecret();
      const decoded = jwt.verify(token, secret);
      req.user = decoded;
    } catch {
      // Bỏ qua token hết hạn/không hợp lệ trên route công khai
    }
  }
  next();
}

// Công khai (có optionalAuth để hiển thị trạng thái thành viên của user hiện tại)
router.get('/leaderboard', optionalAuth, teamController.getLeaderboard);
router.get('/ranking-formula', teamController.getRankingFormula);
router.post('/ranking-formula/preview', teamController.previewRanking);
router.get('/challenges', optionalAuth, teamController.getChallenges);
router.get('/results', optionalAuth, teamController.getMatchResults);
router.get('/', optionalAuth, teamController.getTeams);

// Các route yêu cầu đăng nhập JWT
router.get('/invitations/mine', verifyToken, checkAccountStatus, teamController.getMyInvitations);
router.post('/invitations/:invitationId/respond', verifyToken, checkAccountStatus, teamController.respondInvitation);
router.get('/users/search', verifyToken, checkAccountStatus, teamController.searchInvitableUsers);

// Xin gia nhập đội bằng CV cá nhân & Đội trưởng duyệt/từ chối
router.get('/join-requests/mine', verifyToken, checkAccountStatus, teamController.getMyJoinRequests);
router.get('/join-requests/manage', verifyToken, checkAccountStatus, teamController.getCaptainJoinRequests);

// Thách đấu (S4-11)
router.post('/challenges', verifyToken, checkAccountStatus, teamController.createChallenge);
router.post('/challenges/:challengeId/respond', verifyToken, checkAccountStatus, teamController.respondChallenge);
router.post('/challenges/:challengeId/submit-score', verifyToken, checkAccountStatus, teamController.submitScore);

// Nhập & xác nhận tỷ số hai chiều (S4-09 & S4-10 TC05)
router.post('/results', verifyToken, checkAccountStatus, teamController.submitScore);
router.post('/results/:resultId/confirm', verifyToken, checkAccountStatus, teamController.confirmScore);

// Chi tiết & CRUD Đội bóng (S4-08)
router.post('/', verifyToken, checkAccountStatus, teamController.createTeam);
router.get('/:id', optionalAuth, teamController.getTeamDetail);
router.put('/:id', verifyToken, checkAccountStatus, teamController.updateTeam);
router.post('/:id/join-requests', verifyToken, checkAccountStatus, uploadTeamCvMiddleware.single('cvFile'), teamController.submitJoinRequest);
router.get('/:id/join-requests', verifyToken, checkAccountStatus, teamController.getTeamJoinRequests);
router.post('/:id/join-requests/:requestId/respond', verifyToken, checkAccountStatus, teamController.respondJoinRequest);
router.delete('/:id/join-requests/:requestId', verifyToken, checkAccountStatus, teamController.cancelJoinRequest);
router.post('/:id/invitations', verifyToken, checkAccountStatus, teamController.inviteMember);
router.patch('/:id/members/:userId/role', verifyToken, checkAccountStatus, teamController.updateMemberRole);
router.delete('/:id/members/:userId', verifyToken, checkAccountStatus, teamController.removeMember);

export default router;
