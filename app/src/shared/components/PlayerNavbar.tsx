import { useState, useRef, useEffect } from "react";
import { NavLink, Link, useNavigate, useLocation } from "react-router";
import { useAuthStore } from "../stores/authStore";
import { useBookingCartStore } from "../stores/bookingCartStore";
import { useNotificationStore } from "../stores/notificationStore";
import NotificationPanel from "./NotificationPanel";
import AppIcon from "./AppIcon";
import { ShoppingCart } from "lucide-react";

export default function PlayerNavbar() {
  const { user, logout } = useAuthStore();
  const { items: cartItems, setOpen: setCartOpen } = useBookingCartStore();
  const { unreadCount, loadNotifications } = useNotificationStore();
  const navigate = useNavigate();
  const location = useLocation();

  const [showUserMenu, setShowUserMenu] = useState(false);
  const [showNotificationMenu, setShowNotificationMenu] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [avatarError, setAvatarError] = useState(false);

  const userMenuRef = useRef<HTMLDivElement>(null);
  const notifMenuRef = useRef<HTMLDivElement>(null);

  // Chuyển đổi đường dẫn ảnh avatar tương đối (/uploads/...) thành URL backend đầy đủ (cổng 3000)
  function getAvatarUrl(url?: string | null): string {
    if (!url) return "";
    if (
      url.startsWith("http://") ||
      url.startsWith("https://") ||
      url.startsWith("data:")
    ) {
      return url;
    }
    const backendBase = (
      import.meta.env.VITE_API_URL || "http://localhost:3000/api"
    ).replace(/\/api\/?$/, "");
    return `${backendBase}${url.startsWith("/") ? "" : "/"}${url}`;
  }

  // Đóng dropdown khi click ra ngoài
  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (
        userMenuRef.current &&
        !userMenuRef.current.contains(event.target as Node)
      ) {
        setShowUserMenu(false);
      }
      if (
        notifMenuRef.current &&
        !notifMenuRef.current.contains(event.target as Node)
      ) {
        setShowNotificationMenu(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  // Đóng mobile menu khi chuyển trang & tải thông báo thực tế từ Backend
  useEffect(() => {
    setMobileMenuOpen(false);
    setShowUserMenu(false);
    setShowNotificationMenu(false);
    if (user) {
      loadNotifications();
    }
  }, [location.pathname, user?.id, loadNotifications]);

  function handleLogout() {
    logout();
    navigate("/login");
  }

  // Lấy ký tự đại diện cho avatar (mặc định 'L' theo mẫu hoặc chữ cái đầu tên)
  const userInitial = user?.fullName
    ? user.fullName.trim().charAt(0).toUpperCase()
    : "L";

  const navItems = [
    {
      to: "/",
      label: "Trang chủ",
      end: true,
      icon: (
        <svg
          className="w-4 h-4 shrink-0"
          fill="currentColor"
          viewBox="0 0 20 20"
        >
          <path d="M10.707 2.293a1 1 0 00-1.414 0l-7 7a1 1 0 001.414 1.414L4 10.414V17a1 1 0 001 1h2a1 1 0 001-1v-2a1 1 0 011-1h2a1 1 0 011 1v2a1 1 0 001 1h2a1 1 0 001-1v-6.586l.293.293a1 1 0 001.414-1.414l-7-7z" />
        </svg>
      ),
    },
    {
      to: "/courts",
      label: "Sân bóng",
      end: false,
      icon: (
        <svg
          className="w-4 h-4 shrink-0"
          fill="none"
          stroke="currentColor"
          viewBox="0 0 24 24"
        >
          <circle cx="12" cy="12" r="9" strokeWidth="1.8" />
          <path
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
            d="m12 8 3 2.2v3.6L12 16l-3-2.2v-3.6zM12 8V3m3 2.2 4-1.5m-1 7.1 3.5 1.7M12 16v5m-3-7.8-3.5 1.7m1-7.1-4-1.5"
          />
        </svg>
      ),
    },
    {
      to: "/bookings",
      label: "Đặt sân",
      end: false,
      icon: (
        <svg
          className="w-4 h-4 shrink-0"
          fill="none"
          stroke="currentColor"
          viewBox="0 0 24 24"
        >
          <rect x="3" y="4" width="18" height="18" rx="2" strokeWidth="1.8" />
          <path
            strokeWidth="1.8"
            strokeLinecap="round"
            d="M16 2v4M8 2v4M3 10h18"
          />
          <path
            strokeWidth="1.5"
            strokeLinecap="round"
            d="M8 14h.01M12 14h.01M16 14h.01M8 18h.01M12 18h.01M16 18h.01"
          />
        </svg>
      ),
    },
    {
      to: "/matches",
      label: "Cáp kèo",
      end: false,
      icon: (
        <svg
          className="w-4 h-4 shrink-0"
          fill="none"
          stroke="currentColor"
          viewBox="0 0 24 24"
        >
          <path
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
            d="M17 20h5v-2a3 3 0 0 0-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 0 1 5.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 0 1 9.288 0M15 7a3 3 0 1 1-6 0 3 3 0 0 1 6 0zm6 3a2 2 0 1 1-4 0 2 2 0 0 1 4 0zM7 10a2 2 0 1 1-4 0 2 2 0 0 1 4 0z"
          />
        </svg>
      ),
    },
    {
      to: "/teams",
      label: "Đội bóng",
      end: false,
      icon: (
        <svg
          className="w-4 h-4 shrink-0"
          fill="none"
          stroke="currentColor"
          viewBox="0 0 24 24"
        >
          <path
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
            d="M12 3l7 4v5c0 5-3.5 8.5-7 9-3.5-.5-7-4-7-9V7l7-4z"
          />
        </svg>
      ),
    },
    {
      to: "/rankings",
      label: "Xếp hạng",
      end: false,
      icon: (
        <svg
          className="w-4 h-4 shrink-0"
          fill="none"
          stroke="currentColor"
          viewBox="0 0 24 24"
        >
          <path
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
            d="M8 21h8m-4-4v4m-5-9a5 5 0 0 0 10 0V5H7v7zm10-5h2a2 2 0 0 1 0 4h-2M7 7H5a2 2 0 0 0 0 4h2"
          />
        </svg>
      ),
    },
  ];

  return (
    <header className="sticky top-0 z-50 bg-white border-b border-gray-200/90 shadow-xs">
      <div className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex items-center justify-between h-16">
          {/* 1. Logo & Thương hiệu */}
          <div className="flex items-center gap-8">
            <Link to="/" className="flex items-center gap-2.5 group">
              {/* Logo chính thức từ /logo/logo.png */}
              <img
                src="/logo/logo.png"
                alt="SportLink Logo"
                className="h-8 w-auto object-contain shrink-0"
              />
              <span className="font-extrabold text-xl tracking-tight text-[#0f172a] group-hover:text-blue-600 transition-colors">
                SportLink
              </span>
            </Link>

            {/* 2. Menu Điều hướng chính (Desktop) */}
            <nav className="hidden md:flex items-center gap-1.5 lg:gap-2">
              {navItems.map((item) => (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.end}
                  className={({ isActive }) =>
                    `flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-sm transition-all duration-150 ${
                      isActive
                        ? "bg-[#eef4ff] text-[#1d63ed] font-semibold shadow-xs"
                        : "text-gray-700 hover:text-[#1d63ed] hover:bg-gray-50 font-medium"
                    }`
                  }
                >
                  {item.icon}
                  <span>{item.label}</span>
                </NavLink>
              ))}
            </nav>
          </div>

          {/* 3. Khu vực Thao tác bên phải (Giỏ đặt sân, Thông báo, Tài khoản & Hamburger) */}
          <div className="flex items-center gap-2.5 sm:gap-3">
            {/* Nút Giỏ đặt sân đa khung giờ (S3-06) */}
            <button
              type="button"
              data-cart-target
              onClick={() => setCartOpen(true)}
              className="relative flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200/80 text-xs font-bold transition cursor-pointer"
              title="Giỏ đặt sân đa khung giờ (Tự động tính giá)"
            >
              <span>
                <AppIcon icon={ShoppingCart} />
              </span>
              <span className="hidden sm:inline">Giỏ đặt sân</span>
              <span className="px-1.5 py-0.2 bg-blue-600 text-white rounded-full text-[10px] font-black">
                {cartItems.length}
              </span>
            </button>

            {/* Nút Chuông thông báo có Badge số màu đỏ */}
            <div className="relative" ref={notifMenuRef}>
              <button
                onClick={() => {
                  const nextOpen = !showNotificationMenu;
                  setShowNotificationMenu(nextOpen);
                  setShowUserMenu(false);
                  if (nextOpen && user) {
                    loadNotifications();
                  }
                }}
                className="relative p-2 text-gray-700 hover:text-blue-600 hover:bg-gray-100 rounded-full transition-colors focus:outline-none cursor-pointer"
                title="Thông báo"
                aria-label="Thông báo"
              >
                <svg
                  className="w-5 h-5"
                  fill="none"
                  stroke="currentColor"
                  viewBox="0 0 24 24"
                >
                  <path
                    strokeWidth="1.8"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    d="M15 17h5l-1.405-1.405A2.032 2.032 0 0118 14.158V11a6.002 6.002 0 00-4-5.659V5a2 2 0 10-4 0v.341C7.67 6.165 6 8.388 6 11v3.159c0 .538-.214 1.055-.595 1.436L4 17h5m6 0v1a3 3 0 11-6 0v-1m6 0H9"
                  />
                </svg>
                {user && unreadCount > 0 && (
                  <span className="absolute top-1 right-1 min-w-[16px] h-4 px-1 bg-red-500 text-white text-[10px] font-bold rounded-full flex items-center justify-center border-2 border-white shadow-xs">
                    {unreadCount > 99 ? "99+" : unreadCount}
                  </span>
                )}
              </button>

              {/* Dropdown Menu Thông báo */}
              {showNotificationMenu &&
                (user ? (
                  <NotificationPanel
                    variant="light"
                    onClose={() => setShowNotificationMenu(false)}
                    className="absolute right-0 mt-2 w-80 sm:w-96 z-50"
                  />
                ) : (
                  <div className="absolute right-0 mt-2 w-72 bg-white rounded-2xl shadow-xl border border-gray-100 p-4 z-50 text-center">
                    <p className="text-xs font-semibold text-gray-800">
                      Đăng nhập để nhận thông báo
                    </p>
                    <p className="text-[11px] text-gray-500 mt-1">
                      Theo dõi trạng thái đặt sân, thanh toán và lời mời cáp kèo
                      ngay lập tức.
                    </p>
                    <Link
                      to="/login"
                      onClick={() => setShowNotificationMenu(false)}
                      className="inline-block mt-3 px-4 py-1.5 text-xs font-bold bg-black text-white rounded-xl hover:bg-gray-800 transition"
                    >
                      Đăng nhập ngay
                    </Link>
                  </div>
                ))}
            </div>

            {/* Khu vực Tài khoản / Avatar */}
            {!user ? (
              <div className="flex items-center gap-2">
                <Link
                  to="/login"
                  className="px-3.5 py-1.5 text-xs font-bold text-gray-700 hover:text-black hover:bg-gray-100 rounded-xl transition"
                >
                  Đăng nhập
                </Link>
                <Link
                  to="/register"
                  className="px-3.5 py-1.5 text-xs font-bold bg-black text-white hover:bg-gray-800 rounded-xl transition shadow-xs"
                >
                  Đăng ký
                </Link>
              </div>
            ) : (
              <div className="relative" ref={userMenuRef}>
                <button
                  onClick={() => {
                    setShowUserMenu(!showUserMenu);
                    setShowNotificationMenu(false);
                  }}
                  className="flex items-center gap-1.5 p-1 rounded-full hover:bg-gray-100 transition-colors focus:outline-none cursor-pointer"
                  title={user.fullName || "Tài khoản của tôi"}
                >
                  {user.avatarUrl && !avatarError ? (
                    <img
                      src={getAvatarUrl(user.avatarUrl)}
                      alt={user.fullName || "User"}
                      onError={() => setAvatarError(true)}
                      className="w-9 h-9 rounded-full object-cover border border-gray-200 shadow-2xs"
                    />
                  ) : (
                    <div className="w-9 h-9 rounded-full bg-[#0c2f68] text-white font-bold flex items-center justify-center text-sm shadow-xs">
                      {userInitial}
                    </div>
                  )}
                  <svg
                    className={`w-3.5 h-3.5 text-gray-500 transition-transform duration-200 ${
                      showUserMenu ? "rotate-180" : ""
                    }`}
                    fill="none"
                    stroke="currentColor"
                    viewBox="0 0 24 24"
                  >
                    <path
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      d="M19 9l-7 7-7-7"
                    />
                  </svg>
                </button>

                {/* Dropdown Menu Tài khoản Người chơi */}
                {showUserMenu && (
                  <div className="absolute right-0 mt-2 w-64 bg-white rounded-xl shadow-xl border border-gray-100 py-2 z-50 animate-in fade-in duration-100">
                    <div className="px-4 py-3 border-b border-gray-100 flex items-center gap-3">
                      {user.avatarUrl && !avatarError ? (
                        <img
                          src={getAvatarUrl(user.avatarUrl)}
                          alt={user.fullName || "User"}
                          onError={() => setAvatarError(true)}
                          className="w-10 h-10 rounded-full object-cover border border-gray-200 shrink-0 shadow-2xs"
                        />
                      ) : (
                        <div className="w-10 h-10 rounded-full bg-[#0c2f68] text-white font-bold flex items-center justify-center text-base shrink-0 shadow-xs">
                          {userInitial}
                        </div>
                      )}
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-bold text-gray-900 truncate">
                          {user.fullName || "Người chơi SportLink"}
                        </p>
                        <p className="text-xs text-gray-500 truncate mt-0.5">
                          {user.email || "player@sportlink.vn"}
                        </p>
                        <span className="inline-block mt-1 px-2 py-0.5 text-[10px] font-semibold rounded-full bg-blue-100 text-blue-700">
                          {user.role?.toUpperCase() || "PLAYER"}
                        </span>
                      </div>
                    </div>

                    <div className="py-1">
                      <Link
                        to="/profile"
                        className="flex items-center gap-2 px-4 py-2 text-sm text-gray-700 hover:bg-blue-50 hover:text-blue-600 transition-colors font-medium"
                      >
                        <svg
                          className="w-4 h-4 text-gray-400"
                          fill="none"
                          stroke="currentColor"
                          viewBox="0 0 24 24"
                        >
                          <path
                            strokeWidth="1.8"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z"
                          />
                        </svg>
                        Hồ sơ cá nhân
                      </Link>

                      <Link
                        to="/bookings"
                        className="flex items-center gap-2 px-4 py-2 text-sm text-gray-700 hover:bg-blue-50 hover:text-blue-600 transition-colors"
                      >
                        <svg
                          className="w-4 h-4 text-gray-400"
                          fill="none"
                          stroke="currentColor"
                          viewBox="0 0 24 24"
                        >
                          <rect
                            x="3"
                            y="4"
                            width="18"
                            height="18"
                            rx="2"
                            strokeWidth="1.8"
                          />
                          <path
                            strokeWidth="1.8"
                            strokeLinecap="round"
                            d="M16 2v4M8 2v4M3 10h18"
                          />
                        </svg>
                        Lịch đặt của tôi
                      </Link>

                      <Link
                        to="/matches"
                        className="flex items-center gap-2 px-4 py-2 text-sm text-gray-700 hover:bg-blue-50 hover:text-blue-600 transition-colors"
                      >
                        <svg
                          className="w-4 h-4 text-gray-400"
                          fill="none"
                          stroke="currentColor"
                          viewBox="0 0 24 24"
                        >
                          <path
                            strokeWidth="1.8"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            d="M17 20h5v-2a3 3 0 0 0-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 0 1 5.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 0 1 9.288 0M15 7a3 3 0 1 1-6 0 3 3 0 0 1 6 0zm6 3a2 2 0 1 1-4 0 2 2 0 0 1 4 0zM7 10a2 2 0 1 1-4 0 2 2 0 0 1 4 0z"
                          />
                        </svg>
                        Kèo thể thao đã tham gia
                      </Link>

                      {/* Lối tắt quản trị nếu tài khoản có quyền Owner */}
                      {(user?.role || "").toLowerCase() === "owner" && (
                        <Link
                          to="/owner/bookings"
                          className="flex items-center gap-2 px-4 py-2 text-sm text-purple-700 hover:bg-purple-50 transition-colors font-medium"
                        >
                          <svg
                            className="w-4 h-4 text-purple-500"
                            fill="none"
                            stroke="currentColor"
                            viewBox="0 0 24 24"
                          >
                            <path
                              strokeWidth="2"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                              d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z"
                            />
                            <circle cx="12" cy="12" r="3" strokeWidth="2" />
                          </svg>
                          Trang Quản lý Chủ sân
                        </Link>
                      )}
                    </div>

                    <div className="border-t border-gray-100 pt-1">
                      <button
                        onClick={handleLogout}
                        className="w-full flex items-center gap-2 px-4 py-2 text-sm text-red-600 hover:bg-red-50 transition-colors text-left font-medium"
                      >
                        <svg
                          className="w-4 h-4"
                          fill="none"
                          stroke="currentColor"
                          viewBox="0 0 24 24"
                        >
                          <path
                            strokeWidth="1.8"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            d="M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1"
                          />
                        </svg>
                        Đăng xuất
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Nút Hamburger menu trên thiết bị di động */}
            <div className="md:hidden">
              <button
                onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
                className="p-2 text-gray-600 hover:text-blue-600 hover:bg-gray-100 rounded-lg focus:outline-none"
                aria-label="Toggle menu"
              >
                {mobileMenuOpen ? (
                  <svg
                    className="w-6 h-6"
                    fill="none"
                    stroke="currentColor"
                    viewBox="0 0 24 24"
                  >
                    <path
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      d="M6 18L18 6M6 6l12 12"
                    />
                  </svg>
                ) : (
                  <svg
                    className="w-6 h-6"
                    fill="none"
                    stroke="currentColor"
                    viewBox="0 0 24 24"
                  >
                    <path
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      d="M4 6h16M4 12h16M4 18h16"
                    />
                  </svg>
                )}
              </button>
            </div>
          </div>
        </div>

        {/* 4. Menu xổ xuống trên thiết bị di động (Mobile Dropdown) */}
        {mobileMenuOpen && (
          <div className="md:hidden border-t border-gray-100 py-3 space-y-1 bg-white">
            {navItems.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                className={({ isActive }) =>
                  `flex items-center gap-3 px-4 py-2.5 rounded-lg text-sm font-medium ${
                    isActive
                      ? "bg-[#eef4ff] text-[#1d63ed] font-semibold"
                      : "text-gray-700 hover:bg-gray-50"
                  }`
                }
              >
                {item.icon}
                <span>{item.label}</span>
              </NavLink>
            ))}
          </div>
        )}
      </div>
    </header>
  );
}
