import { Component, lazy, Suspense, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Link, Navigate, NavLink, Route, Routes, useLocation } from "react-router-dom";
import {
  BookOpen,
  Compass,
  Footprints,
  Map,
  MountainSnow,
  Route as RouteIcon,
  UserRound,
  Waves,
} from "lucide-react";
import { buildUserProfilePath } from "./auth";
import AIFloatingBall from "./components/AIFloatingBall";
import HomePage from "./pages/HomePage";

const CheckinPage = lazy(() => import("./pages/CheckinPage"));
const ProfilePage = lazy(() => import("./pages/ProfilePage"));
const LocationDetailPage = lazy(() => import("./pages/LocationDetailPage"));
const OverviewPage = lazy(() => import("./pages/LuguLakeOverviewPage"));
const CulturePage = lazy(() => import("./pages/MosuoCulturePage"));
const ScrollPage = lazy(() => import("./pages/ScrollPage"));
const GuidePage = lazy(() => import("./pages/GuidePage"));
const DirectoryPage = lazy(() => import("./pages/DirectoryPage"));
const EcologyPage = lazy(() => import("./pages/EcologyPage"));
const AdminLogin = lazy(() => import("./pages/admin/AdminLoginPage"));
const AdminDashboard = lazy(() => import("./pages/admin/AdminDashboardPage"));

const sections = [
  { path: "/home", title: "目的地首页", short: "首页", icon: Compass },
  { path: "/explore", title: "环湖景点", short: "景点", icon: Map },
  { path: "/mosuo-culture", title: "摩梭文化", icon: BookOpen },
  { path: "/guide", title: "行程规划", short: "行程", icon: RouteIcon },
  { path: "/checkin", title: "足迹打卡", short: "打卡", icon: Footprints },
];
const pageNames = {
  "/eco": "生态手记",
  "/lugu-lake": "走近泸沽湖",
  "/scroll": "旅行绘卷",
  "/locations": "景点详情",
  "/me": "我的旅行",
  "/admin": "运营管理",
};

export function LakeBrand() {
  return (
    <Link className="lake-brand" to="/home" aria-label="泸沽湖旅行指南首页">
      <span className="lake-emblem" aria-hidden="true">
        <MountainSnow />
        <Waves />
      </span>
      <span className="lake-wordmark">
        <strong>泸沽湖</strong>
        <small lang="en">LUGU LAKE</small>
      </span>
    </Link>
  );
}

function Navigation() {
  const profile = buildUserProfilePath();
  const { pathname } = useLocation();
  const mobileGroup = pathname.startsWith("/locations/")
    ? "/explore"
    : pathname === "/scroll" || pathname.startsWith("/me")
      ? profile
      : ["/eco", "/lugu-lake", "/mosuo-culture"].includes(pathname)
        ? "/home"
        : pathname;
  return (
    <>
      <header className="site-header">
        <div className="header-inner">
          <LakeBrand />
          <nav className="desktop-links" aria-label="主导航">
            {sections.map((item) => (
              <NavLink key={item.path} to={item.path}>
                {item.title}
              </NavLink>
            ))}
          </nav>
          <NavLink className="profile-link" to={profile}>
            <UserRound size={16} />
            我的旅行
          </NavLink>
          <div className="mobile-assistant-slot" id="mobile-assistant-slot" />
        </div>
      </header>
      <nav className="mobile-links" aria-label="移动主导航">
        {[
          ...sections.filter((item) => item.short),
          { path: profile, short: "我的", icon: UserRound },
        ].map(({ path, short, icon: Icon }) => (
          <Link
            key={short}
            className={mobileGroup === path ? "active" : undefined}
            aria-current={mobileGroup === path ? "page" : undefined}
            to={path}
          >
            <Icon size={20} />
            <span>{short}</span>
          </Link>
        ))}
      </nav>
    </>
  );
}

class PageBoundary extends Component {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    if (this.state.failed)
      return (
        <section className="page-status" role="alert">
          <h1>这一页暂时无法打开</h1>
          <p>请刷新页面，重新加载旅行指南。</p>
          <button className="lake-action" onClick={() => window.location.reload()}>
            刷新页面
          </button>
        </section>
      );
    return this.props.children;
  }
}

function VisitorPages() {
  const location = useLocation();
  const [sessionVersion, setSessionVersion] = useState(0);
  const main = useRef(null);
  const previous = useRef(location.pathname);
  useEffect(() => {
    const refresh = () => setSessionVersion((value) => value + 1);
    window.addEventListener("lugu:user-session-changed", refresh);
    return () => window.removeEventListener("lugu:user-session-changed", refresh);
  }, []);
  useLayoutEffect(() => {
    if (previous.current === location.pathname) return;
    previous.current = location.pathname;
    window.scrollTo({ top: 0, behavior: "instant" });
    main.current?.focus({ preventScroll: true });
  }, [location.pathname]);
  return (
    <div className="visitor-shell">
      <a className="skip-link" href="#main-content">
        跳至主要内容
      </a>
      <Navigation />
      <main id="main-content" ref={main} tabIndex={-1}>
        <PageBoundary key={`${sessionVersion}:${location.pathname}`}>
          <Suspense
            fallback={
              <div className="page-status" role="status">
                正在翻开旅行指南…
              </div>
            }
          >
            <Routes>
              <Route path="/" element={<Navigate to="/home" replace />} />
              <Route path="/home" element={<HomePage />} />
              <Route path="/explore" element={<DirectoryPage />} />
              <Route path="/eco" element={<EcologyPage />} />
              <Route path="/guide" element={<GuidePage />} />
              <Route path="/checkin" element={<CheckinPage />} />
              <Route path="/me" element={<ProfilePage />} />
              <Route path="/me/:username" element={<ProfilePage />} />
              <Route path="/scroll" element={<ScrollPage />} />
              <Route path="/lugu-lake" element={<OverviewPage />} />
              <Route path="/mosuo-culture" element={<CulturePage />} />
              <Route path="/locations/:id" element={<LocationDetailPage />} />
              <Route
                path="*"
                element={
                  <section className="page-status">
                    <h1>没有找到这一页</h1>
                    <Link className="lake-action" to="/home">
                      返回目的地首页
                    </Link>
                  </section>
                }
              />
            </Routes>
          </Suspense>
        </PageBoundary>
      </main>
      <AIFloatingBall key={sessionVersion} />
    </div>
  );
}

export default function App() {
  const { pathname } = useLocation();
  const section = "/" + pathname.split("/")[1];
  useEffect(() => {
    const title = sections.find((item) => item.path === section)?.title || pageNames[section];
    document.title = title ? title + " · 泸沽湖旅行指南" : "泸沽湖旅行指南";
    if (section !== "/home" && section !== "/") {
      // 完整中文字库只在进入阅读及工具页后加载，首页字样已有精简字形。
      import("lxgw-wenkai-webfont/lxgwwenkai-regular.css").catch(() => {});
    }
  }, [section]);
  return (
    <PageBoundary key={section === "/admin" ? pathname : "visitor"}>
      <Suspense
        fallback={
          <div className="page-status" role="status">
            正在加载…
          </div>
        }
      >
        <Routes>
          <Route path="/admin/login" element={<AdminLogin />} />
          <Route path="/admin" element={<AdminDashboard />} />
          <Route path="/admin/:username" element={<AdminDashboard />} />
          <Route path="/*" element={<VisitorPages />} />
        </Routes>
      </Suspense>
    </PageBoundary>
  );
}
