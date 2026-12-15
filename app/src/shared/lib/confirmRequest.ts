import { create } from 'zustand';

/**
 * Cổng xác nhận dùng chung: mọi thao tác ghi dữ liệu (POST/PUT/PATCH/DELETE)
 * đều đi qua một hộp thoại xác nhận trước khi gửi lên server.
 */
export interface ConfirmRequest {
  title: string;
  description?: string;
  detail?: { label: string; value: string }[];
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: 'primary' | 'danger';
}

export const USER_CANCELLED_MESSAGE = 'Bạn đã quay lại — thao tác chưa được thực hiện.';

interface ConfirmState {
  current: ConfirmRequest | null;
  queue: ConfirmRequest[];
}

export const useConfirmStore = create<ConfirmState>(() => ({
  current: null,
  queue: [],
}));

const resolvers: ((accepted: boolean) => void)[] = [];

function showNextIfIdle() {
  const { current, queue } = useConfirmStore.getState();
  if (current || queue.length === 0) return;
  const [next, ...rest] = queue;
  useConfirmStore.setState({ current: next, queue: rest });
}

/** Mở hộp thoại xác nhận và chờ người dùng chọn Xác nhận / Quay lại */
export function confirmAction(request: ConfirmRequest): Promise<boolean> {
  return new Promise<boolean>((resolve) => {
    resolvers.push(resolve);
    useConfirmStore.setState((state) => ({ queue: [...state.queue, request] }));
    showNextIfIdle();
  });
}

/** Kết thúc hộp thoại hiện tại và chuyển sang yêu cầu kế tiếp (nếu có) */
export function resolveConfirm(accepted: boolean) {
  const resolve = resolvers.shift();
  useConfirmStore.setState({ current: null });
  resolve?.(accepted);
  showNextIfIdle();
}

const DEFAULT_DESCRIPTION: Record<string, string> = {
  post: 'Hệ thống sẽ ghi nhận thay đổi ngay sau khi bạn bấm xác nhận.',
  put: 'Thông tin sẽ được cập nhật ngay sau khi bạn bấm xác nhận.',
  patch: 'Thay đổi sẽ được áp dụng ngay sau khi bạn bấm xác nhận.',
  delete: 'Thao tác xóa không thể hoàn tác. Bạn có chắc chắn muốn tiếp tục?',
};

// Các endpoint không cần hỏi lại (đăng nhập, OTP, đọc thông báo, tính giá...)
const SKIP_PATHS: RegExp[] = [
  /^\/auth\/(login|google|register|forgot-password|verify-reset-otp|reset-password|logout|me)$/,
  /^\/notifications\/read-all$/,
  /^\/notifications\/\d+\/read$/,
  /^\/auth\/notifications\/read$/,
  /^\/bookings\/payment\/webhook$/,
  /^\/bookings\/quote$/,
  /^\/bookings\/cart\/quote$/,
];

interface ActionRule {
  test: RegExp;
  title: string;
  description?: string;
  danger?: boolean;
}

const ACTION_RULES: ActionRule[] = [
  {
    test: /^\/bookings\/cart\/checkout$/,
    title: 'Xác nhận tạo đơn đặt sân?',
  },
  {
    test: /^\/bookings\/\d+\/payment\/init$/,
    title: 'Xác nhận thanh toán đơn đặt sân?',
    description: 'Hệ thống sẽ mở cổng thanh toán cho đơn này.',
  },
  {
    test: /^\/bookings\/\d+\/payment\/vietqr-confirm$/,
    title: 'Xác nhận đã chuyển khoản VietQR?',
    description: 'Chỉ bấm xác nhận sau khi bạn đã chuyển khoản thành công.',
  },
  {
    test: /^\/bookings\/\d+\/cancel$/,
    title: 'Xác nhận hủy đơn đặt sân?',
    description: 'Khung giờ sẽ được mở lại cho người khác và tiền hoàn (nếu có) được xử lý tự động.',
    danger: true,
  },
  {
    test: /^\/bookings\/\d+\/reject$/,
    title: 'Xác nhận từ chối đơn đặt sân?',
    danger: true,
  },
  {
    test: /^\/bookings\/\d+\/status$/,
    title: 'Xác nhận đổi trạng thái đơn đặt sân?',
  },
  {
    test: /^\/bookings\/maintenances\/\d+$/,
    title: 'Xác nhận xóa lịch bảo trì?',
    danger: true,
  },
  {
    test: /^\/bookings\/maintenances$/,
    title: 'Xác nhận tạo lịch bảo trì sân?',
  },
  {
    test: /^\/bookings$/,
    title: 'Xác nhận tạo đơn đặt sân?',
  },
  { test: /^\/matches\/\d+\/join$/, title: 'Xác nhận tham gia kèo?' },
  { test: /^\/matches\/\d+\/leave$/, title: 'Xác nhận rời kèo?', danger: true },
  {
    test: /^\/matches\/\d+\/cancel$/,
    title: 'Xác nhận hủy kèo & giải phóng sân?',
    danger: true,
  },
  { test: /^\/matches$/, title: 'Xác nhận đăng kèo?' },
  {
    test: /^\/teams\/\d+\/join-requests\/\d+\/respond$/,
    title: 'Xác nhận xét duyệt CV xin vào đội?',
    description: 'Kết quả duyệt / từ chối sẽ được gửi thông báo ngay tới người nộp CV.',
  },
  {
    test: /^\/teams\/\d+\/join-requests\/\d+$/,
    title: 'Xác nhận hủy đơn xin gia nhập đội?',
    description: 'Đơn xin gia nhập của bạn sẽ được thu hồi khỏi danh sách chờ duyệt.',
    danger: true,
  },
  {
    test: /^\/teams\/\d+\/join-requests$/,
    title: 'Xác nhận gửi CV xin gia nhập đội?',
    description: 'CV cá nhân của bạn sẽ được gửi tới Đội trưởng để xem xét duyệt.',
  },
  {
    test: /^\/facilities\/courts\/\d+\/prices$/,
    title: 'Xác nhận cập nhật bảng giá sân?',
  },
  {
    test: /^\/facilities\/courts\/\d+\/status$/,
    title: 'Xác nhận đổi trạng thái sân?',
  },
  {
    test: /^\/facilities\/courts\/\d+$/,
    title: 'Xác nhận cập nhật thông tin sân con?',
  },
  {
    test: /^\/facilities\/\d+\/status$/,
    title: 'Xác nhận đổi trạng thái cơ sở?',
  },
  {
    test: /^\/facilities\/\d+\/courts$/,
    title: 'Xác nhận thêm sân con?',
  },
  {
    test: /^\/facilities\/\d+\/images$/,
    title: 'Xác nhận cập nhật ảnh cơ sở?',
  },
  {
    test: /^\/facilities\/courts\/\d+\/images$/,
    title: 'Xác nhận cập nhật ảnh sân con?',
  },
  {
    test: /^\/facilities\/\d+$/,
    title: 'Xác nhận cập nhật cơ sở?',
  },
  { test: /^\/facilities$/, title: 'Xác nhận tạo cơ sở mới?' },
  {
    test: /^\/courts\/\d+\/prices$/,
    title: 'Xác nhận cập nhật bảng giá sân?',
  },
  { test: /^\/courts\/\d+$/, title: 'Xác nhận cập nhật sân?' },
  { test: /^\/courts$/, title: 'Xác nhận tạo sân mới?' },
  { test: /^\/sports\/\d+\/status$/, title: 'Xác nhận đổi trạng thái môn thể thao?' },
  { test: /^\/sports\/\d+$/, title: 'Xác nhận cập nhật môn thể thao?' },
  { test: /^\/sports$/, title: 'Xác nhận thêm môn thể thao?' },
  {
    test: /^\/staff\/\d+\/status$/,
    title: 'Xác nhận đổi trạng thái nhân viên?',
  },
  { test: /^\/staff\/\d+$/, title: 'Xác nhận cập nhật nhân viên?' },
  { test: /^\/staff$/, title: 'Xác nhận thêm nhân viên?' },
  { test: /^\/customers\/\d+\/reputation$/, title: 'Xác nhận cập nhật khách hàng?' },
  { test: /^\/reputation\/reviews\/facilities$/, title: 'Xác nhận gửi đánh giá cơ sở?' },
  { test: /^\/reputation\/reviews$/, title: 'Xác nhận gửi đánh giá người chơi?' },
  { test: /^\/reputation\/reports$/, title: 'Xác nhận gửi báo cáo vi phạm?' },
  { test: /^\/notifications\/\d+$/, title: 'Xác nhận xóa thông báo?', danger: true },
  { test: /^\/auth\/avatar$/, title: 'Xác nhận đổi ảnh đại diện?' },
  { test: /^\/auth\/profile$/, title: 'Xác nhận lưu thay đổi hồ sơ?' },
  { test: /^\/auth\/change-password$/, title: 'Xác nhận đổi mật khẩu?' },
];

/**
 * Sinh nội dung hộp thoại xác nhận từ method + đường dẫn API.
 * Trả về null nếu endpoint không cần hỏi lại.
 */
export function describeAction(method: string, path: string): ConfirmRequest | null {
  const m = (method || 'get').toLowerCase();
  if (!['post', 'put', 'patch', 'delete'].includes(m)) return null;

  const cleanPath = (path || '').split('?')[0].replace(/\/+$/, '') || '/';
  if (SKIP_PATHS.some((re) => re.test(cleanPath))) return null;

  const rule = ACTION_RULES.find((r) => r.test.test(cleanPath));
  if (rule) {
    return {
      title: rule.title,
      description: rule.description ?? DEFAULT_DESCRIPTION[m],
      tone: rule.danger ? 'danger' : 'primary',
    };
  }

  return {
    title: m === 'delete' ? 'Xác nhận xóa dữ liệu?' : 'Xác nhận thực hiện thao tác?',
    description: DEFAULT_DESCRIPTION[m],
    tone: m === 'delete' ? 'danger' : 'primary',
  };
}
