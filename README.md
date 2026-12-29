# SportLink — Nền tảng Đặt sân, Cáp kèo & Quản lý Sân Thể Thao

**SportLink** là hệ thống Web Full-Stack hỗ trợ đặt sân thể thao trực tuyến, cáp kèo tìm người chơi/tìm đối thủ, quản lý đội bóng & bảng xếp hạng ELO, đồng thời cung cấp bộ công cụ quản trị vận hành toàn diện cho **Chủ sân (`OWNER`)** và **Nhân viên (`STAFF`)**.

> 📖 **Xem thêm hướng dẫn vận hành & xử lý sự cố chi tiết tại:** [HUONG_DAN_CHAY.md](./HUONG_DAN_CHAY.md)  
> 📑 **Tài liệu đặc tả nghiệp vụ (Sprint 3 – Sprint 4):** thư mục [docs/](./docs/)

---

## Mục lục

1. [Tổng quan tính năng](#1-tổng-quan-tính-năng)
2. [Công nghệ sử dụng](#2-công-nghệ-sử-dụng)
3. [Cấu trúc dự án](#3-cấu-trúc-dự-án)
4. [Kiến trúc Backend API & Cơ sở dữ liệu](#4-kiến-trúc-backend-api--cơ-sở-dữ-liệu)
5. [Hướng dẫn cài đặt & khởi chạy](#5-hướng-dẫn-cài-đặt--khởi-chạy)
6. [Tài khoản kiểm thử & Đường dẫn nhanh](#6-tài-khoản-kiểm-thử--đường-dẫn-nhanh)
7. [Kiểm thử tự động (Test Scripts)](#7-kiểm-thử-tự-động-test-scripts)
8. [Quy ước làm việc nhóm](#8-quy-ước-làm-việc-nhóm)

---

## 1. Tổng quan tính năng

Hệ thống hỗ trợ mặc định **6 môn thể thao** *(Bóng đá, Cầu lông, Pickleball, Tennis, Bóng rổ, Bóng chuyền)* và phân quyền theo 4 vai trò (`PLAYER`, `STAFF`, `OWNER`, `ADMIN`).

### Xác thực, Bảo mật & Phân quyền
- **Đăng ký / Quên mật khẩu / Đổi mật khẩu qua Email OTP**: Gửi mã OTP 6 số qua Gmail SMTP (`nodemailer`) hoặc chế độ `MAIL_MODE=log` khi dev; hỗ trợ giới hạn số lần nhập sai, thời hạn mã và cooldown gửi lại.
- **Kiểm duyệt Số điện thoại di động Việt Nam thật**: Xác thực đầu số nhà mạng hợp lệ (Viettel, MobiFone, VinaPhone, Vietnamobile, Gmobile, Wintel, Itelecom) qua `libphonenumber-js`, chặn số mẫu/rác, tự chuẩn hóa và ràng buộc duy nhất.
- **Đăng nhập Google OAuth**: Tích hợp Google Identity Services.
- **Phân quyền RBAC & Strict Owner Isolation**: Cô lập hoàn toàn dữ liệu cơ sở, sân con, nhân viên, biểu phí và danh mục môn thể thao theo `owner_id`.

### Dành cho Người chơi (`PLAYER`)
- **Khám phá sân & Bản đồ tương tác**: Tìm kiếm theo môn thể thao, khu vực, xem vị trí trên bản đồ **Leaflet** (`SportLinkMap`), điều hướng focus thẳng tới sân con trong cơ sở mẹ.
- **Đặt sân thời gian thực & Giỏ đặt sân**: Chặn đặt khung giờ quá khứ ở cả Frontend và Backend, tính **biểu phí động** theo khung giờ (ngày thường / cuối tuần / giờ vàng), hỗ trợ **Giỏ đặt nhiều khung giờ** (`BookingCartDrawer`) và khóa giao dịch (Transaction Lock) chống đặt trùng (TC02).
- **Thanh toán & Hoàn tiền**: Hỗ trợ Payment Sandbox, Webhook xác thực HMAC, mã **VietQR** fallback, theo dõi lịch sử đơn, hủy đơn và hoàn tiền tự động theo chính sách.
- **Cáp kèo đấu (`Matches`)**: Tạo kèo **Tìm người chơi (`FIND_PLAYER`)** hoặc **Tìm đối thủ (`FIND_OPPONENT`)**, tự động kiểm tra sân trống & giữ chỗ (`HOLD`), gửi yêu cầu tham gia kèo để chủ kèo duyệt/từ chối (`match_join_requests`), tự động xác nhận sân khi đủ người (TC03), tự động nhả sân khi hủy/hết hạn giữ chỗ và quản lý phí phạt hủy muộn.
- **Đội bóng, CV Gia nhập, Thách đấu & Bảng xếp hạng ELO (`Teams`)**:
  - Tạo & quản lý đội bóng, phân vai trò thành viên, gửi lời mời gia nhập.
  - Gửi **CV cá nhân** (vị trí, trình độ, kinh nghiệm, tệp CV đính kèm) để xin gia nhập đội; Đội trưởng xem xét duyệt hoặc từ chối (`team_join_requests`).
  - Tạo lời **Thách đấu (`CHALLENGE`)**, nhập và **xác nhận tỷ số hai chiều** (S4-09 / S4-10 TC05).
  - Công thức **ELO** theo hệ số K (`FRIENDLY: 20`, `RANKED: 32`, `CHALLENGE: 40`), hệ số cách biệt bàn thắng (`1.0x → 1.35x`), điểm thưởng Upset Bonus và 5 bậc xếp hạng (`Đồng`, `Bạc`, `Vàng`, `Kim Cương`, `Huyền thoại`).
- **Uy tín & Đánh giá (`Reputation`)**: Điểm uy tín, phân hạng, lịch sử cộng/trừ điểm, đánh giá người chơi sau trận, đánh giá cơ sở sân (`facility_reviews`) và báo cáo vi phạm.
- **Hồ sơ cá nhân & Thông báo**: Quản lý thông tin, cắt/tải ảnh đại diện (`react-easy-crop`), xem hồ sơ công khai (`/players/:id`), nhận thông báo thời gian thực.

### Dành cho Chủ sân (`OWNER`) & Nhân viên (`STAFF`)
- **Lịch biểu & Vận hành đặt sân**: Xem lịch theo Ngày / Tuần / Tháng, tạo đơn tại quầy, duyệt/từ chối đơn online kèm lý do, thu phần tiền còn lại tại quầy, quản lý lịch bảo trì sân kèm cảnh báo các đơn bị ảnh hưởng.
- **Quy tắc trạng thái thời gian thực**:
  - `CHECKED-IN`: Cho phép check-in trước tối đa 30 phút so với giờ bắt đầu đến trước giờ kết thúc.
  - `PLAYING`: Chỉ kích hoạt khi thời gian thực nằm trong khung giờ đặt sân.
  - `NO-SHOW`: Chỉ cho phép đánh dấu sau khi hết khung giờ đặt sân.
- **Quản lý Cơ sở, Sân con & Biểu phí (`OWNER`)**: CRUD cơ sở & sân con, tải lên/xóa nhiều ảnh cơ sở & sân con, cấu hình tỷ lệ đặt cọc (`deposit_rate`) và biểu phí động theo khung giờ.
- **Quản lý Danh mục Môn thể thao (`OWNER`)**: Bật/tắt và quản lý danh mục môn thể thao độc lập theo từng chủ sân.
- **Quản lý Nhân viên (`OWNER`)**: Tạo, sửa, khóa tài khoản nhân viên và phân quyền phạm vi sân phụ trách (`court_staff`).
- **Quản lý Khách hàng (`OWNER` & `STAFF`)**: Xem danh sách khách hàng, lịch sử đặt sân và điều chỉnh điểm uy tín (`OWNER`).
- **Báo cáo, Phân tích & Đối soát (`OWNER`)**: Dashboard doanh thu (`/owner/revenue`), phân tích tỷ lệ lấp đầy sân (`/owner/analytics`) và đối soát tiền cọc/thanh toán (`/owner/settings`).

---

## 2. Công nghệ sử dụng

| Tầng hệ thống | Công nghệ chính |
| :--- | :--- |
| **Frontend (`app/`)** | React 19, TypeScript 5.7, Vite 6, Tailwind CSS 4, React Router 7, Zustand 5, Axios, Lucide React, Leaflet & React-Leaflet, `react-easy-crop` |
| **Backend (`backend/`)** | Node.js 20+ (ES Modules), Express 5, `mssql`, `jsonwebtoken`, `bcrypt` / `bcryptjs`, `multer`, `nodemailer`, `libphonenumber-js` |
| **Cơ sở dữ liệu** | Microsoft SQL Server 2019+ / SQL Server 2022 |
| **Triển khai / DevOps** | Docker, Docker Compose, Nginx (reverse proxy `/api`, `/uploads` và SPA fallback) |

---

## 3. Cấu trúc dự án

```text
QuanLySanTheThao/
├── docker-compose.yml            # Khởi chạy Production (SQL Server 2022 + db-init + Backend + Nginx Frontend)
├── docker-compose.dev.yml        # Override chạy chế độ Development có Hot-Reload
├── .env.docker.example           # Mẫu biến môi trường cho Docker Compose
├── HUONG_DAN_CHAY.md             # Hướng dẫn chạy chi tiết & xử lý sự cố
├── docs/                         # 10 tài liệu đặc tả nghiệp vụ Sprint 3 & Sprint 4
│
├── backend/                      # API Server (Node.js + Express 5 + SQL Server)
│   ├── Dockerfile
│   ├── .env.example              # Mẫu biến môi trường Backend (DB, JWT, Gmail SMTP & OTP)
│   ├── uploads/                  # Lưu ảnh avatar, cơ sở, sân con và tệp CV tải lên
│   └── src/
│       ├── app.js                # Entry point Express, CORS, static /uploads, mount 12 routers
│       ├── core/
│       │   ├── config/db.js      # Kết nối SQL Server connection pool
│       │   ├── errors/           # AppError chuẩn hóa HTTP error
│       │   ├── middlewares/      # auth (JWT, RBAC, ownership), upload (multer), errorHandler
│       │   ├── services/         # mail.service.js (Gmail SMTP / log mode)
│       │   └── utils/            # crypto, datetime, phoneValidator (SĐT di động VN)
│       ├── modules/              # 12 module nghiệp vụ
│       │   ├── analytics/        # Doanh thu & tỷ lệ lấp đầy sân (OWNER)
│       │   ├── auth/             # Đăng ký/OTP, đăng nhập, Google OAuth, hồ sơ
│       │   ├── bookings/         # Đặt sân, giỏ hàng, báo giá động, thanh toán, đối soát, bảo trì
│       │   ├── courts/           # Danh sách sân con & biểu phí động
│       │   ├── customers/        # Quản lý khách hàng, lịch sử & uy tín
│       │   ├── facilities/       # Quản lý cơ sở sân mẹ, ảnh & cấu hình cọc
│       │   ├── matches/          # Cáp kèo đấu, giữ sân tự động & duyệt yêu cầu tham gia
│       │   ├── notifications/    # Hệ thống thông báo người dùng & chủ sân
│       │   ├── reputation/       # Điểm uy tín, đánh giá người chơi/cơ sở & báo cáo vi phạm
│       │   ├── sports/           # Quản lý danh mục môn thể thao theo chủ sân
│       │   ├── staff/            # Quản lý nhân viên & phân công sân
│       │   └── teams/            # Đội bóng, CV gia nhập, thách đấu & ranking.engine.js (ELO)
│       └── scripts/              # Migration, seed, docker_init_db.js và 12 script kiểm thử tự động
│
└── app/                          # Frontend SPA (React 19 + TypeScript + Vite)
    ├── Dockerfile                # Multi-stage build (dev & production Nginx)
    ├── nginx.conf                # Cấu hình reverse proxy /api & /uploads
    ├── .env.example              # Mẫu biến môi trường Frontend (VITE_API_URL, VITE_GOOGLE_CLIENT_ID)
    └── src/
        ├── App.tsx               # Định tuyến & Route Guards (Player / Owner / Staff)
        ├── features/             # 13 nhóm tính năng giao diện
        │   ├── analytics/        # RevenueDashboardPage, OccupancyAnalyticsPage
        │   ├── auth/             # LoginPage, RegisterPage, ForgotPasswordPage
        │   ├── booking/          # CourtSchedulePage, PlayerBookingsPage, BookingCartDrawer, PaymentSandboxModal, OwnerSettingsReconciliationPage, bookingStatusRules
        │   ├── courts/           # CourtListPage
        │   ├── customers/        # CustomerManagementPage, CustomerProfilePage
        │   ├── facilities/       # FacilityDetailPage, FacilityManagementPage, CourtPricingModal
        │   ├── home/             # PlayerHomePage, SportLinkMap (Leaflet)
        │   ├── matches/          # MatchListPage
        │   ├── notifications/    # OwnerNotificationsPage
        │   ├── profile/          # PlayerProfilePage, PlayerPublicProfilePage
        │   ├── reputation/       # FacilityReviewSection, ReputationBadge, ReputationHistoryPanel, ReviewFormModal, ViolationReportModal
        │   ├── sports/           # SportManagementPage
        │   ├── staff/            # StaffManagementPage
        │   ├── support/          # HelpPages (FAQ, nội quy, chính sách hủy/uy tín/bảo mật/điều khoản)
        │   └── teams/            # TeamsPage, RankingsChallengesPage, TeamJoinCvModal, TeamCvReviewModal
        └── shared/               # Components (OtpInput, Navbar, Sidebar, Modals...), Layouts, Stores (Zustand), Hooks, Utils
```

---

## 4. Kiến trúc Backend API & Cơ sở dữ liệu

### Các nhóm API chính (`http://localhost:3000/api`)

| Prefix | Mô tả chức năng chính |
| :--- | :--- |
| `/api/auth` | Đăng ký/Quên mật khẩu/Đổi mật khẩu qua Email OTP, đăng nhập, Google OAuth, hồ sơ & avatar |
| `/api/facilities` | Cơ sở sân công khai (`/public`), CRUD cơ sở & sân con, upload/xóa ảnh, tỷ lệ đặt cọc, kiểm tra đơn bị ảnh hưởng khi bảo trì |
| `/api/courts` | Tra cứu danh sách/chi tiết sân con, CRUD sân và cấu hình biểu phí động (`/:id/prices`) |
| `/api/sports` | Danh mục môn thể thao công khai và cấu hình môn thể thao cô lập theo từng Chủ sân (`/owner`) |
| `/api/bookings` | Kiểm tra sân trống (`/availability`), báo giá động (`/quote`), giỏ đặt sân (`/cart/quote`, `/cart/checkout`), lịch vận hành (`/schedule`), bảo trì, thanh toán Sandbox/VietQR/Webhook, thu tiền còn lại (`/settle-remaining`), đối soát (`/reconciliation`) |
| `/api/matches` | Kèo đấu, gợi ý sân trống giữ chỗ, hết hạn giữ sân, yêu cầu tham gia & duyệt yêu cầu (`/join-requests`), phí phạt hủy muộn |
| `/api/teams` | Đội bóng, lời mời, đơn CV xin gia nhập đội (`/join-requests`), thách đấu (`/challenges`), nhập & xác nhận tỷ số hai chiều (`/results`), bảng xếp hạng & mô phỏng công thức ELO (`/leaderboard`, `/ranking-formula`) |
| `/api/staff` | Quản lý nhân viên và phân công sân phụ trách (chỉ `OWNER`) |
| `/api/customers` | Quản lý khách hàng, lịch sử đặt sân (`OWNER`/`STAFF`) và điều chỉnh uy tín (`OWNER`) |
| `/api/analytics` | Báo cáo doanh thu (`/revenue`) và phân tích tỷ lệ lấp đầy (`/occupancy`) — chỉ `OWNER` |
| `/api/reputation` | Điểm uy tín, đánh giá người chơi, đánh giá cơ sở sân và báo cáo vi phạm |
| `/api/notifications` | Danh sách thông báo, đếm chưa đọc, đánh dấu đã đọc và xóa thông báo |

### Các bảng Cơ sở dữ liệu chính (SQL Server)
- **Tài khoản & Bảo mật**: `users`, `email_otps`, `court_staff`, `customers`, `notifications`
- **Cơ sở & Sân thể thao**: `sports`, `owner_sports`, `facilities`, `courts`, `court_prices`, `court_maintenances`
- **Đặt sân & Thanh toán**: `bookings`, `transactions`
- **Cáp kèo đấu**: `matches`, `match_participants`, `match_join_requests`
- **Đội bóng & Xếp hạng ELO**: `teams`, `team_members`, `team_invitations`, `team_join_requests`, `team_challenges`, `team_match_results`, `team_ranking_history`
- **Uy tín & Đánh giá**: `reputation_history`, `player_reviews`, `facility_reviews`, `violation_reports`

---

## 5. Hướng dẫn cài đặt & khởi chạy

### Yêu cầu môi trường

| Công cụ | Phiên bản tối thiểu | Ghi chú |
| :--- | :--- | :--- |
| **Docker Desktop** | Mới nhất | Chỉ cần Docker nếu chạy theo **Cách 1** |
| **Node.js** | 20+ | Bắt buộc nếu chạy thủ công theo **Cách 2** |
| **SQL Server** | 2019+ | Bắt buộc nếu chạy thủ công theo **Cách 2** |
| **Git** | Bất kỳ | Clone & quản lý mã nguồn |

---

### Cách 1: Chạy nhanh bằng Docker Compose (Khuyên dùng)

Docker sẽ tự động khởi chạy **SQL Server 2022**, tạo database `sportlink_db`, chạy đầy đủ toàn bộ migration (Sprint 2 → Sprint 5 & Auth OTP), nạp dữ liệu mẫu và khởi động Backend + Frontend.

```bash
# 1. Clone dự án
git clone <link-repo>
cd QuanLySanTheThao

# 2. (Tùy chọn) Tạo file .env ở thư mục gốc để cấu hình SMTP/OTP, cổng hoặc Google Client ID
cp .env.docker.example .env

# 3. Khởi chạy chế độ Production (Nginx + Express + SQL Server)
docker compose up -d --build
```

Hoặc chạy chế độ **Development (Hot-Reload cả Backend & Frontend)**:

```bash
docker compose -f docker-compose.yml -f docker-compose.dev.yml up --build
```

- **Frontend:** `http://localhost:5173`
- **Backend API:** `http://localhost:3000` (hoặc qua Nginx tại `http://localhost:5173/api`)
- **SQL Server (host):** `localhost,14333` — User: `sa`, Password mặc định: `SportLink@2026!`

---

### Cách 2: Chạy thủ công trên máy Local

#### Bước 1: Cài đặt & cấu hình Backend

```bash
cd backend
npm install
cp .env.example .env
```

Cập nhật file `backend/.env` với thông tin máy của bạn:

```env
PORT=3000
NODE_ENV=development

# SQL Server
DB_SERVER=localhost
DB_PORT=1433
DB_NAME=sportlink_db
DB_USER=sa
DB_PASSWORD=your_password_here

# JWT
JWT_SECRET=your_super_secret_key_here
JWT_EXPIRES_IN=7d

# Gmail SMTP & OTP
# Dùng MAIL_MODE=log khi dev/test chưa cấu hình Google App Password (OTP sẽ in ra console backend)
MAIL_MODE=log
SMTP_HOST=smtp.gmail.com
SMTP_PORT=587
SMTP_SECURE=false
SMTP_USER=your_gmail@gmail.com
SMTP_PASS=your_16_char_google_app_password
MAIL_FROM="SportLink <your_gmail@gmail.com>"
OTP_EXPIRES_MINUTES=5
OTP_RESEND_COOLDOWN_SECONDS=60
OTP_MAX_ATTEMPTS=5
```

> ⚠️ **Không commit file `.env` lên Git.**

#### Bước 2: Đồng bộ Database (Migration & Seed)

> 💡 **Lưu ý kiến trúc:** Khi chạy `npm run dev`, Backend **không tự ý chạy DDL/DML** làm thay đổi hay ghi đè dữ liệu hiện có. Các script migration & seed đều được tách độc lập và viết theo cơ chế idempotent (`IF NOT EXISTS`).

Chạy lần lượt trong thư mục `backend/` (sau khi đã tạo sẵn database `sportlink_db` trong SQL Server):

```bash
# 1. Migration nền tảng & Sprint 2
npm run db:migrate

# 2. Migration Uy tín, Đánh giá cơ sở & Yêu cầu tham gia kèo
npm run db:migrate:reputation
node --env-file=.env src/scripts/migrate_facility_reviews.js
npm run db:migrate:joinrequests

# 3. Nạp dữ liệu mẫu (6 môn thể thao, tài khoản Owner/Staff/Player, 6 cơ sở & sân con)
npm run db:seed

# 4. Migration Sprint 4 (Đội bóng, Thách đấu, ELO, deposit_rate), CV Gia nhập đội & Email OTP
npm run db:migrate:sprint4
npm run db:migrate:teamrequests
npm run db:migrate:auth-otp
```

> Hoặc chạy một lệnh duy nhất (tự tạo database nếu chưa có và chạy trọn bộ theo đúng thứ tự trên):
> ```bash
> node --env-file=.env src/scripts/docker_init_db.js
> ```

Khởi động Backend:

```bash
npm run dev
```

Backend chạy tại: `http://localhost:3000`

#### Bước 3: Cài đặt & khởi chạy Frontend (`app/`)

Mở một terminal mới tại thư mục gốc:

```bash
cd app
npm install
cp .env.example .env.local
```

Kiểm tra nội dung `app/.env.local`:

```env
VITE_API_URL=http://localhost:3000/api
VITE_GOOGLE_CLIENT_ID=your_google_client_id
```

Khởi động Frontend:

```bash
npm run dev
```

Frontend chạy tại: `http://localhost:5173`

---

## 6. Tài khoản kiểm thử & Đường dẫn nhanh

- **Trang đăng nhập:** `http://localhost:5173/login`
- **Mật khẩu chung cho tất cả tài khoản mẫu:** `password123`

| Vai trò | Email đăng nhập | Tên hiển thị | Ghi chú phạm vi |
| :--- | :--- | :--- | :--- |
| **OWNER** | `owner@sportlink.vn` | Trần Chủ Sân (Cụm Man Thiện & Arena) | Sở hữu Cụm Sân Bóng Đá Man Thiện & CLB Cầu Lông Arena Hiệp Phú |
| **OWNER** | `owner2@sportlink.vn` | Nguyễn Minh Hoàng (Chủ sân Khu CNC) | Sở hữu Trung Tâm Pickleball & Tennis SHTP & Nhà Thi Đấu Đặng Văn Bi |
| **OWNER** | `owner3@sportlink.vn` | Lê Hoàng Phúc (Chủ sân Làng Đại Học) | Sở hữu Tổ Hợp Thể Thao Làng Đại Học & Trung Tâm Sinh Viên ĐHQG Khu B |
| **OWNER** | `luan.owner@sportlink.vn` | Đặng Quang Luân (Chủ sân SportLink) | Tài khoản Chủ sân bổ sung |
| **STAFF** | `staff@sportlink.vn` | Lê Văn Trực Sân | Nhân viên trực sân & thu ngân (phụ trách sân của `owner@sportlink.vn`) |
| **STAFF** | `staff2@sportlink.vn` | Phạm Thị Thu Ngân | Nhân viên lễ tân & check-in (phụ trách sân của `owner@sportlink.vn`) |
| **STAFF** | `staff3@sportlink.vn` | Hoàng Gia Bảo | Nhân viên vận hành sân (phụ trách sân của `owner2@sportlink.vn`) |
| **PLAYER** | `player@sportlink.vn` | Nguyễn Văn Cầu Thủ (Player 1) | Đặt sân, cáp kèo, đội bóng, đánh giá |
| **PLAYER** | `player2@sportlink.vn` | Trần Quốc Tuấn (Player 2) | Kiểm thử cáp kèo / thách đấu nhiều người chơi |
| **PLAYER** | `player3@sportlink.vn` | Lê Minh Khôi (Player 3) | Kiểm thử duyệt yêu cầu tham gia kèo / nộp CV vào đội |

### Các đường dẫn kiểm thử chính
- **Người chơi (`PLAYER`)**: `/` (Trang chủ + Bản đồ), `/courts` (Danh sách sân), `/bookings` (Đơn đặt sân), `/matches` (Cáp kèo đấu), `/teams` (Đội bóng & CV gia nhập), `/rankings` (BXH ELO & Thách đấu), `/profile` (Hồ sơ cá nhân).
- **Chủ sân (`OWNER`)**: `/owner/bookings` (Lịch biểu & xử lý đơn), `/owner/courts` (Cơ sở, sân con & biểu phí), `/owner/sports` (Môn thể thao), `/owner/staff` (Nhân viên), `/owner/customers` (Khách hàng), `/owner/revenue` (Doanh thu), `/owner/analytics` (Tỷ lệ lấp đầy), `/owner/settings` (Đối soát thanh toán), `/owner/notifications` (Thông báo).
- **Nhân viên (`STAFF`)**: `/staff/bookings` (Lịch sân & check-in), `/staff/customers` (Khách hàng), `/staff/notifications` (Thông báo).

---

## 7. Kiểm thử tự động (Test Scripts)

Trong thư mục `backend/` cung cấp sẵn bộ script kiểm thử tích hợp theo từng đặc tả và test case (đảm bảo Backend & Database đang chạy trước khi thực thi):

| Lệnh `npm run ...` | Nội dung kiểm thử |
| :--- | :--- |
| `npm run test:auth` | Bảo mật xác thực, JWT & đăng nhập |
| `npm run test:auth:otp` | Luồng Email OTP (Đăng ký, Quên mật khẩu, Đổi mật khẩu) & kiểm duyệt SĐT Việt Nam thật |
| `npm run test:sprint2` | Đặc tả Sprint 2 (Cơ sở, sân con, môn thể thao, phân quyền chủ sân) |
| `npm run test:tc01` | TC01 — Tính toán biểu phí động theo khung giờ / ngày thường / cuối tuần |
| `npm run test:tc02` | TC02 — Kiểm thử đồng thời (Concurrency / Transaction Lock chống đặt trùng sân) |
| `npm run test:s207` | S2-07 — Cấu hình & áp dụng biểu phí sân |
| `npm run test:tc04` | TC04 — Kiểm thử phân quyền RBAC (Analytics chỉ cho phép `OWNER`) |
| `npm run test:bookingflow` | Toàn trình luồng đặt sân, thanh toán, check-in, hoàn tất & đối soát |
| `npm run test:s3huu` | Đặc tả Sprint 3 (hồ sơ, đặt sân, thông báo) |
| `npm run test:notifications` | Hệ thống thông báo thời gian thực |
| `npm run test:s4luan` / `npm run test:tc05` | Sprint 4 & TC05 — Đội bóng, CV gia nhập, Thách đấu & Công thức tính điểm ELO |
| `npm run test:s4huu` | Sprint 4 — Cáp kèo đấu, giữ sân tự động & duyệt yêu cầu tham gia kèo |

---

## 8. Quy ước làm việc nhóm

- **Mỗi tính năng** phát triển trên một branch riêng: `feature/<ten-tinh-nang>`.
- **Không push trực tiếp** lên branch `main`; tạo Pull Request để review trước khi merge.
- **Không commit** file `.env`, `.env.local` hoặc thư mục `node_modules`.
- Kiểm tra build Frontend (`cd app && npm run build`) và chạy các test script liên quan trước khi đẩy code.
