import { Router } from 'express';
import {
  requestRegisterOtp,
  verifyRegisterOtp,
  register,
  login,
  googleLogin,
  logout,
  getProfile,
  updateProfile,
  requestChangePasswordOtp,
  changePassword,
  forgotPassword,
  verifyResetOtp,
  resetPassword,
  uploadAvatar,
  getNotifications,
  markNotificationsRead,
} from './auth.controller.js';
import { verifyToken } from '../../core/middlewares/auth.js';
import { uploadAvatarMiddleware } from '../../core/middlewares/upload.js';

const router = Router();

// [4.1 - S3-01] Đăng ký (Email OTP + SĐT thật), Đăng nhập & Quên mật khẩu (Email OTP)
router.post('/register/request-otp', requestRegisterOtp);
router.post('/register/verify-otp', verifyRegisterOtp);
router.post('/register', register);
router.post('/login', login);
router.post('/google', googleLogin); // Đăng nhập / Đăng ký nhanh qua Google OAuth
router.post('/forgot-password', forgotPassword);
router.post('/verify-reset-otp', verifyResetOtp);
router.post('/reset-password', resetPassword);
router.post('/logout', verifyToken, logout);

// [4.1 - S3-02] Hồ sơ người chơi & Bảo mật tài khoản (Đặt lại mật khẩu qua Email OTP)
router.get('/profile', verifyToken, getProfile);
router.put('/profile', verifyToken, updateProfile);
router.post('/change-password/request-otp', verifyToken, requestChangePasswordOtp);
router.put('/change-password', verifyToken, changePassword);
router.post('/avatar', verifyToken, uploadAvatarMiddleware.single('avatar'), uploadAvatar);
router.get('/notifications', verifyToken, getNotifications);
router.patch('/notifications/read', verifyToken, markNotificationsRead);

export default router;
