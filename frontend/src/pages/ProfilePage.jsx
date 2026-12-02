import { useEffect, useMemo, useRef, useState } from "react";
import LucideIcon from "../components/LucideIcon";
import { Dialog, Popup, Toast } from "antd-mobile";
import "../traveler-tools.css";
import { useNavigate, useParams, useLocation } from "react-router-dom";
import { CardComponent, ButtonComponent, GlassInput, SkeletonComponent, EmptyStateComponent } from "../components/SharedUI";
import { DISPLAY_FONT, UI_FONT, canvasFont, loadBrandFonts } from "../typography";
import {
  buildAssetUrl,
  deleteRoute,
  fetchCurrentUser,
  fetchTrackingState,
  fetchLocations,
  fetchMyFootprints,
  fetchMyRoutes,
  getUserToken,
  loginUser,
  logoutSession,
  registerUser,
  updateCurrentUser,
} from "../api";
import {
  buildUserProfilePath,
  buildAdminDashboardPath,
  clearUserSession,
  getUserSessionUsername,
  hasUserSession,
  setUserSession,
  setAdminSession,
  withUserSessionPath,
} from "../auth";

function toRecordList(footprints, locationMap) {
  return footprints.map((item) => ({
    id: item.id,
    title: locationMap[item.location_id]?.name || `景点 #${item.location_id}`,
    time: item.check_in_time && Number.isFinite(Date.parse(item.check_in_time)) ? new Date(item.check_in_time).toLocaleString("zh-CN") : "时间未知",
    checkInTime: item.check_in_time,
    mood: item.mood_text || "完成打卡",
    photoList: Array.isArray(item.photo_urls)
      ? item.photo_urls
      : (item.photo_url ? [item.photo_url] : []),
  }));
}

function formatTravelProfile(profile) {
  if (!profile || typeof profile !== "object") return "";

  const durationMap = {
    "half-day": "半天",
    "one-day": "一天",
  };
  const groupMap = {
    solo: "独行",
    friends: "朋友",
    family: "亲子",
    couple: "情侣",
  };
  const focusMap = {
    culture: "礼俗讲解",
    mixed: "景观+文化",
    light: "轻松体验",
  };
  const paceMap = {
    relaxed: "松弛",
    balanced: "平衡",
    intense: "高效",
  };

  const duration = durationMap[profile.duration] || profile.duration || "";
  const group = groupMap[profile.group_type] || profile.group_type || "";
  const focus = focusMap[profile.preference] || profile.preference || "";
  const pace = paceMap[profile.pace] || profile.pace || "";

  return [duration, group, focus, pace].filter(Boolean).join(" · ");
}

function isUnauthorizedError(error) {
  return Number(error?.response?.status) === 401;
}

function delay(ms) {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

function normalizePosterTrackPoints(trackPoints) {
  if (!Array.isArray(trackPoints)) {
    return [];
  }

  return trackPoints
    .map((item) => {
      const lat = Number(item?.lat);
      const lon = Number(item?.lon);
      const t = Number(item?.t);
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
        return null;
      }
      return {
        lat,
        lon,
        t: Number.isFinite(t) ? t : Date.now(),
      };
    })
    .filter(Boolean)
    .slice(-600);
}

function drawTrackPreview(ctx, points, x, y, width, height) {
  if (!points || points.length < 2) {
    return;
  }

  const panelRadius = 20;
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(x, y, width, height, panelRadius);
  ctx.fillStyle = "rgba(28, 14, 6, 0.5)";
  ctx.fill();
  ctx.strokeStyle = "rgba(255, 205, 160, 0.38)";
  ctx.lineWidth = 1.4;
  ctx.stroke();

  const padding = 18;
  const minLon = Math.min(...points.map((point) => point.lon));
  const maxLon = Math.max(...points.map((point) => point.lon));
  const minLat = Math.min(...points.map((point) => point.lat));
  const maxLat = Math.max(...points.map((point) => point.lat));
  const lonSpan = Math.max(0.00001, maxLon - minLon);
  const latSpan = Math.max(0.00001, maxLat - minLat);

  const gridColor = "rgba(255, 220, 185, 0.12)";
  ctx.strokeStyle = gridColor;
  ctx.lineWidth = 1;
  for (let idx = 1; idx <= 3; idx += 1) {
    const gx = x + padding + ((width - padding * 2) * idx) / 4;
    const gy = y + padding + ((height - padding * 2) * idx) / 4;
    ctx.beginPath();
    ctx.moveTo(gx, y + padding);
    ctx.lineTo(gx, y + height - padding);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(x + padding, gy);
    ctx.lineTo(x + width - padding, gy);
    ctx.stroke();
  }

  const plotPoints = points.map((point) => {
    const px = x + padding + ((point.lon - minLon) / lonSpan) * (width - padding * 2);
    const py = y + height - padding - ((point.lat - minLat) / latSpan) * (height - padding * 2);
    return { x: px, y: py };
  });

  ctx.beginPath();
  ctx.moveTo(plotPoints[0].x, plotPoints[0].y);
  plotPoints.slice(1).forEach((point) => {
    ctx.lineTo(point.x, point.y);
  });
  ctx.strokeStyle = "rgba(245, 160, 90, 0.95)";
  ctx.lineWidth = 4;
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  ctx.shadowColor = "rgba(240, 160, 90, 0.55)";
  ctx.shadowBlur = 8;
  ctx.stroke();

  const startPoint = plotPoints[0];
  const endPoint = plotPoints[plotPoints.length - 1];

  ctx.shadowBlur = 0;
  ctx.fillStyle = "#ffe1b8";
  ctx.beginPath();
  ctx.arc(startPoint.x, startPoint.y, 5, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = "#fff4de";
  ctx.beginPath();
  ctx.arc(endPoint.x, endPoint.y, 6, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = "rgba(255, 238, 218, 0.92)";
  ctx.font = canvasFont({ weight: 400, size: 18, family: DISPLAY_FONT });
  ctx.fillText(`轨迹点 ${points.length}`, x + 16, y + height - 14);
  ctx.restore();
}

export default function ProfilePage() {
  const navigate = useNavigate();
  const location = useLocation();
  const { username: usernameFromPath } = useParams();
  const posterBackgroundUrl = "/knowledge-base/locations/lige-peninsula/images/1.jpeg";
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [authMode, setAuthMode] = useState("login"); // "login" | "register"
  const [loggedIn, setLoggedIn] = useState(hasUserSession());
  const [profile, setProfile] = useState(null);
  const [loading, setLoading] = useState(false);

  const [editMode, setEditMode] = useState(false);
  const [editName, setEditName] = useState("");
  const [editPassword, setEditPassword] = useState("");

  const [records, setRecords] = useState([]);
  const [recordLoading, setRecordLoading] = useState(false);
  const [savedRoutes, setSavedRoutes] = useState([]);
  const [savedRoutesLoading, setSavedRoutesLoading] = useState(false);
  const [deletingRouteId, setDeletingRouteId] = useState(null);
  const [quickRefreshing, setQuickRefreshing] = useState(false);

  const [recordsError, setRecordsError] = useState("");
  const [posterVisible, setPosterVisible] = useState(false);
  const [posterTrackPoints, setPosterTrackPoints] = useState([]);
  const sessionVersion = useRef(0);
  const canvasRef = useRef(null);
  const accountSectionRef = useRef(null);
  const recordsSectionRef = useRef(null);
  const routesSectionRef = useRef(null);

  const displayName = useMemo(() => {
    return profile?.username || getUserSessionUsername() || "游客";
  }, [profile]);

  useEffect(() => {
    if (!loggedIn) return;
    void restoreSessionFromCookie();
    void loadRecords();
    return () => { sessionVersion.current += 1; };
  }, [loggedIn]);

  useEffect(() => {
    setEditName(displayName);
  }, [displayName]);

  useEffect(() => {
    if (!posterVisible) return;
    void drawPoster();
  }, [posterVisible, records, savedRoutes, displayName, posterTrackPoints]);

  useEffect(() => {
    if (loggedIn) {
      if (location.state?.resumeGuide === true) return;
      const sessionUser = getUserSessionUsername();
      if (!sessionUser) return;

      const normalizedPathUser = typeof usernameFromPath === "string"
        ? usernameFromPath.trim()
        : "";
      if (normalizedPathUser === sessionUser) return;

      navigate(buildUserProfilePath(), { replace: true });
      return;
    }

    if (typeof usernameFromPath === "string") {
      const normalizedPathUser = usernameFromPath.trim();
      if (normalizedPathUser) {
        setUsername((prev) => (prev ? prev : normalizedPathUser));
      }
    }
  }, [loggedIn, location.state?.resumeGuide, navigate, usernameFromPath]);

  async function restoreSessionFromCookie() {
    const version = sessionVersion.current;
    if (!hasUserSession()) {
      setLoggedIn(false);
      return;
    }

    const token = getUserToken();
    if (!token) {
      setLoggedIn(false);
      return;
    }

    try {
      let data = null;
      let lastError = null;

      // 移动端切回前台时网络可能短暂不可用，避免一次失败就清会话。
      for (let attempt = 0; attempt < 3; attempt += 1) {
        try {
          data = await fetchCurrentUser(token);
          lastError = null;
          break;
        } catch (error) {
          lastError = error;
          if (isUnauthorizedError(error)) {
            break;
          }
          if (attempt < 2) {
            await delay(400 * (attempt + 1));
          }
        }
      }

      if (version !== sessionVersion.current) return;
      if (lastError) {
        throw lastError;
      }

      if (!data) {
        clearUserSession();
        setLoggedIn(false);
        return;
      }
      setUserSession("", data?.username || "");
      setProfile(data);
      setLoggedIn(true);
    } catch (error) {
      if (isUnauthorizedError(error)) {
        clearUserSession();
        setLoggedIn(false);
        return;
      }

      // 非 401 不强制登出，避免用户感知为“自动刷新/跳回登录”。
      setLoggedIn(true);
    }
  }

  function finishVisitorLogin(owner) {
    if (location.state?.resumeGuide === true) {
      navigate("/guide", { replace: true, state: {
        resumeGuide: true, resumeGuideOwner: owner, resumeGuestDraft: location.state.resumeGuestDraft === true,
      } });
    } else {
      navigate(buildUserProfilePath(), { replace: true });
    }
  }

  async function handleRegister() {
    if (loading) return;
    if (!username.trim() || !password) {
      Toast.show({ content: "请输入账号与密码" });
      return;
    }
    if (password !== confirmPassword) {
      Toast.show({ content: "两次输入的密码不一致" });
      return;
    }
    setLoading(true);
    try {
      const data = await registerUser({ username: username.trim(), password });
      setUserSession("", data?.username || username);
      if (!location.state?.resumeGuide) setLoggedIn(true);
      setPassword("");
      setConfirmPassword("");
      finishVisitorLogin(data?.username || username.trim());
      Toast.show({ content: "注册并登录成功" });
    } catch (error) {
      const errorMsg = typeof error?.message === "string"
        ? error.message
        : (error?.response?.data?.detail || "注册失败，请重试");
      Toast.show({ content: String(errorMsg) });
    } finally {
      setLoading(false);
    }
  }

  async function handleLogin() {
    if (loading) return;
    if (!username.trim() || !password) {
      Toast.show({ content: "请输入账号与密码" });
      return;
    }
    setLoading(true);
    try {
      const data = await loginUser({ username: username.trim(), password });
      // 管理员使用独立的管理页面。
      if (data.role === "admin") {
        setAdminSession("", data?.username || username);
        navigate(buildAdminDashboardPath(), { replace: true });
        Toast.show({ content: "登录成功" });
      } else if (data.role === "user") {
        setUserSession("", data?.username || username);
        if (!location.state?.resumeGuide) setLoggedIn(true);
        setPassword("");
        finishVisitorLogin(data?.username || username.trim());
        Toast.show({ content: "登录成功" });
      } else {
        Toast.show({ content: "账号角色不明确，登录失败" });
      }
    } catch (error) {
      const status = error?.response?.status;
      if (status === 401) {
        Toast.show({ content: "账号或密码错误" });
      } else {
        const errorMsg =
          typeof error?.message === "string"
            ? error.message
            : error?.response?.data?.detail || "登录失败，请稍后重试";
        Toast.show({ content: String(errorMsg) });
      }
    } finally {
      setLoading(false);
    }
  }


  async function handleLogout() {
    if (loading) return;
    setLoading(true);
    try {
      await logoutSession();
    } catch (error) {
      if (!isUnauthorizedError(error)) {
        Toast.show({ content: "退出失败，请检查网络后重试" });
        return;
      }
    } finally {
      setLoading(false);
    }
    sessionVersion.current += 1;
    clearUserSession();
    setLoggedIn(false);
    setProfile(null);
    setRecords([]);
    setSavedRoutes([]);
    setPosterTrackPoints([]);
    setEditName("");
    navigate("/me", { replace: true });
    Toast.show({ content: "已退出游客登录" });
  }

  async function loadRecords() {
    const version = sessionVersion.current;
    const token = getUserToken();
    if (!token) {
      setRecords([]);
      setSavedRoutes([]);
      setPosterTrackPoints([]);
      return;
    }
    setRecordLoading(true);
    setSavedRoutesLoading(true);
    try {
      const [footprints, locations, routes, trackingState] = await Promise.allSettled([
        fetchMyFootprints(token), fetchLocations(), fetchMyRoutes(token), fetchTrackingState(),
      ]);
      if (!hasUserSession() || version !== sessionVersion.current) return false;
      const locationMap = {};
      if (locations.status === "fulfilled" && Array.isArray(locations.value)) {
        locations.value.forEach((item) => { locationMap[item.id] = item; });
      }
      if (footprints.status === "fulfilled") {
        setRecords(toRecordList(Array.isArray(footprints.value) ? footprints.value : [], locationMap));
      }
      if (routes.status === "fulfilled") setSavedRoutes(Array.isArray(routes.value) ? routes.value : []);
      if (trackingState.status === "fulfilled") setPosterTrackPoints(normalizePosterTrackPoints(trackingState.value?.track_points));
      const complete = [footprints, locations, routes, trackingState].every((request) => request.status === "fulfilled");
      setRecordsError(complete ? "" : "部分旅行记录未能加载，请刷新重试。");
      return complete;
    } finally {
      if (version === sessionVersion.current) {
        setRecordLoading(false);
        setSavedRoutesLoading(false);
      }
    }
  }

  async function handleQuickRefresh() {
    if (quickRefreshing || recordLoading || savedRoutesLoading) {
      return;
    }

    setQuickRefreshing(true);
    try {
      if (await loadRecords()) Toast.show({ content: "旅行记录已刷新" });
    } finally {
      setQuickRefreshing(false);
    }
  }

  async function saveProfile() {
    const nextName = editName.trim();
    if (nextName.length < 3 || nextName.length > 64) {
      Toast.show({ content: "用户名需为 3 至 64 个字符" });
      return;
    }
    if (editPassword && editPassword.length < 6) {
      Toast.show({ content: "密码长度至少 6 位" });
      return;
    }
    const token = getUserToken();
    if (!token) {
      Toast.show({ content: "请先登录" });
      return;
    }
    try {
      const payload = {
        username: nextName !== profile?.username ? nextName : undefined,
        password: editPassword || undefined,
      };
      const data = await updateCurrentUser(payload, token);
      setProfile(data);
      setUserSession("", data?.username || "");
      navigate(buildUserProfilePath(), { replace: true });
      setEditMode(false);
      setEditPassword("");
      Toast.show({ content: "资料已更新" });
    } catch (error) {
      const detail = error?.response?.data?.detail;
      Toast.show({ content: detail || "更新失败" });
    }
  }

  async function handleDeleteRoute(routeId) {
    const token = getUserToken();
    if (!token) {
      Toast.show({ content: "请先登录" });
      return;
    }

    if (deletingRouteId !== null) {
      return;
    }

    Dialog.confirm({
      className: "route-delete-confirm-dialog",
      title: "删除路线",
      content: "确认删除这条路线吗？删除后不可恢复。",
      confirmText: "确认删除",
      cancelText: "取消",
      onConfirm: async () => {
        setDeletingRouteId(routeId);
        try {
          await deleteRoute(routeId, token);
          setSavedRoutes((prev) => prev.filter((item) => item.id !== routeId));
          Toast.show({ content: "路线已删除" });
        } catch (error) {
          const detail = error?.response?.data?.detail;
          Toast.show({ content: detail || "删除失败，请稍后重试" });
        } finally {
          setDeletingRouteId(null);
        }
      },
    });
  }

  async function loadImage(url) {
    return new Promise((resolve, reject) => {
      const image = new Image();
      image.crossOrigin = "anonymous";
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error("图片加载失败"));
      image.src = url;
    });
  }

  function drawCoverImage(ctx, image, canvasWidth, canvasHeight) {
    const scale = Math.max(canvasWidth / image.width, canvasHeight / image.height);
    const drawWidth = image.width * scale;
    const drawHeight = image.height * scale;
    const offsetX = (canvasWidth - drawWidth) / 2;
    const offsetY = (canvasHeight - drawHeight) / 2;
    ctx.drawImage(image, offsetX, offsetY, drawWidth, drawHeight);
  }

  async function drawPoster() {
    let canvas = canvasRef.current;
    for (let attempt = 0; !canvas && attempt < 6; attempt += 1) {
      await new Promise((resolve) => window.requestAnimationFrame(resolve));
      canvas = canvasRef.current;
    }
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    canvas.width = 720;
    canvas.height = 1080;

    await loadBrandFonts([
      { weight: 700, size: 44, family: DISPLAY_FONT, text: "泸沽湖旅行海报" },
      { weight: 400, size: 22, family: DISPLAY_FONT, text: "泸沽湖旅行绘卷" },
      { weight: 400, size: 26, family: UI_FONT, text: "旅行者打卡探索景点路线" },
      { weight: 400, size: 18, family: DISPLAY_FONT, text: "轨迹点" },
    ]);

    const uniqueSpots = new Set(records.map((item) => item.title)).size;
    const topMood = records.find((item) => item.mood && item.mood !== "完成打卡");
    const trackPointsForPoster = normalizePosterTrackPoints(posterTrackPoints);
    const hasTrackPreview = trackPointsForPoster.length >= 2;

    ctx.clearRect(0, 0, canvas.width, canvas.height);

    try {
      const background = await loadImage(posterBackgroundUrl);
      ctx.save();
      drawCoverImage(ctx, background, canvas.width, canvas.height);
      ctx.restore();
    } catch {
      const gradient = ctx.createLinearGradient(0, 0, canvas.width, canvas.height);
      gradient.addColorStop(0, "#3a1f10");
      gradient.addColorStop(1, "#1d0e06");
      ctx.fillStyle = gradient;
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    }

    const overlay = ctx.createLinearGradient(0, 0, 0, canvas.height);
    overlay.addColorStop(0, "rgba(24, 11, 4, 0.34)");
    overlay.addColorStop(0.55, "rgba(22, 10, 4, 0.5)");
    overlay.addColorStop(1, "rgba(14, 6, 2, 0.82)");
    ctx.fillStyle = overlay;
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    ctx.fillStyle = "rgba(255, 246, 236, 0.06)";
    ctx.fillRect(32, 32, canvas.width - 64, canvas.height - 64);
    ctx.strokeStyle = "rgba(255, 205, 160, 0.35)";
    ctx.lineWidth = 2;
    ctx.strokeRect(32, 32, canvas.width - 64, canvas.height - 64);

    ctx.fillStyle = "#fff9f2";
    ctx.font = canvasFont({ weight: 700, size: 44, family: DISPLAY_FONT });
    ctx.fillText("泸沽湖旅行海报", 56, 430);

    ctx.font = canvasFont({ weight: 400, size: 26, family: UI_FONT });
    ctx.fillStyle = "rgba(255, 244, 232, 0.9)";
    ctx.fillText(`旅行者：${displayName}`, 56, 472);

    ctx.font = canvasFont({ weight: 400, size: 22, family: UI_FONT });
    ctx.fillStyle = "rgba(255, 231, 206, 0.95)";
    ctx.fillText(`打卡 ${records.length} 次  ·  探索 ${uniqueSpots} 个景点  ·  路线 ${savedRoutes.length} 条`, 56, 510);

    if (hasTrackPreview) {
      drawTrackPreview(ctx, trackPointsForPoster, 56, 538, canvas.width - 112, 188);
    }

    ctx.font = canvasFont({ weight: 400, size: 21, family: UI_FONT });
    records.slice(0, hasTrackPreview ? 3 : 5).forEach((item, idx) => {
      const y = (hasTrackPreview ? 780 : 578) + idx * 72;
      ctx.fillStyle = "#f0a05a";
      ctx.beginPath();
      ctx.arc(62, y - 6, 6, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = "#fff4e6";
      ctx.fillText(`${item.title} · ${item.time.split(" ")[0]}`, 80, y);
      ctx.fillStyle = "rgba(255, 238, 222, 0.85)";
      const mood = (item.mood || "完成打卡").slice(0, 24);
      ctx.fillText(mood, 80, y + 30);
    });

    if (topMood) {
      ctx.fillStyle = "rgba(255, 227, 188, 0.95)";
      ctx.font = canvasFont({ weight: 400, size: 22, family: UI_FONT });
      ctx.fillText(`今日心情：${(topMood.mood || "湖畔风正好").slice(0, 26)}`, 56, 968);
    }

    ctx.fillStyle = "#ffc98f";
    ctx.font = canvasFont({ weight: 400, size: 20, family: DISPLAY_FONT });
    ctx.fillText(`生成于 ${new Date().toLocaleDateString("zh-CN")}`, 56, canvas.height - 56);
  }

  async function savePoster() {
    await drawPoster();
    const canvas = canvasRef.current;
    if (!canvas) return;
    try {
      const link = document.createElement("a");
      link.href = canvas.toDataURL("image/png");
      link.download = `lugu-poster-${Date.now()}.png`;
      link.click();
      Toast.show({ content: "海报已导出为图片" });
    } catch {
      Toast.show({ content: "海报导出失败，请稍后重试" });
    }
  }

  function openPoster() {
    if (records.length === 0) {
      Toast.show({ content: "暂无真实游览记录，无法生成海报" });
      return;
    }
    setPosterVisible(true);
  }

  function scrollToSection(sectionRef) {
    if (!sectionRef?.current) return;
    sectionRef.current.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  const registering = authMode === "register";
  const renderUnauth = () => (
    <section className="lake-auth">
      <figure className="lake-auth-image">
        <img src="/knowledge-base/locations/lige-peninsula/images/1.jpeg" alt="泸沽湖里格半岛的水岸与山峦" />
        <figcaption><LucideIcon name="MapPin" size={15} /> 里格半岛 · 泸沽湖</figcaption>
      </figure>
      <div className="lake-auth-content">
        <h1>我的旅行手记</h1>
        <p>登录后，湖边的足迹、照片和收藏的路线都在这里。</p>
        <div className="lake-auth-modes" aria-label="账号操作">
          {[["login", "登录"], ["register", "注册"]].map(([mode, label]) => (
            <button type="button" key={mode} aria-pressed={authMode === mode} disabled={loading}
              onClick={() => { setAuthMode(mode); setPassword(""); setConfirmPassword(""); }}>{label}</button>
          ))}
        </div>
        <form onSubmit={(event) => { event.preventDefault(); void (registering ? handleRegister() : handleLogin()); }} className="lake-form">
          <label htmlFor="traveler-username">用户名{registering && <small>3 至 64 个字符</small>}</label>
          <GlassInput id="traveler-username" name="username" value={username} onChange={setUsername}
            autoComplete="username" autoCapitalize="none" spellCheck={false} required minLength={registering ? 3 : undefined}
            maxLength={registering ? 64 : undefined} placeholder="输入用户名" />
          <label htmlFor="traveler-password">密码{registering && <small>至少 6 个字符</small>}</label>
          <GlassInput id="traveler-password" name="password" inputType="password" required minLength={registering ? 6 : undefined}
            value={password} onChange={setPassword} autoComplete={registering ? "new-password" : "current-password"} placeholder="输入密码" />
          {registering && <>
            <label htmlFor="traveler-confirm">确认密码</label>
            <GlassInput id="traveler-confirm" name="confirmation" value={confirmPassword} onChange={setConfirmPassword}
              inputType="password" required autoComplete="new-password" placeholder="再次输入密码" />
          </>}
          <button className="lake-submit" type="submit" disabled={loading}>
            {loading ? "正在提交…" : registering ? "创建账号" : "登录"}<LucideIcon name="ArrowRight" size={16} />
          </button>
        </form>
      </div>
    </section>
  );

  const renderAuth = () => (
    <div className="lake-profile">
      <header className="lake-heading">
        <p>我的旅行手记</p><h1>{displayName}</h1>
      </header>
      <div className="lake-metrics">
        <div><strong>{records.length}</strong><span>次打卡</span></div>
        <div><strong>{new Set(records.map((item) => item.title)).size}</strong><span>处景点</span></div>
        <div><strong>{savedRoutes.length}</strong><span>条路线</span></div>
      </div>
      {recordsError && <p role="status" className="lake-notice">{recordsError}</p>}
      <div className="lake-tools">
        <button onClick={() => navigate(withUserSessionPath("/checkin"))}><LucideIcon name="MapPin" />地图打卡</button>
        <button onClick={() => navigate(withUserSessionPath("/scroll"))}><LucideIcon name="BookOpen" />旅行绘卷</button>
        <button onClick={openPoster}><LucideIcon name="Image" />生成海报</button>
        <button onClick={handleQuickRefresh} disabled={quickRefreshing || recordLoading || savedRoutesLoading}><LucideIcon name="RefreshCw" />刷新数据</button>
      </div>
      <nav className="lake-section-nav" aria-label="个人中心目录">
        <button onClick={() => scrollToSection(accountSectionRef)}>账号设置</button>
        <button onClick={() => scrollToSection(recordsSectionRef)}>游览记录</button>
        <button onClick={() => scrollToSection(routesSectionRef)}>我的路线</button>
      </nav>
      <div className="mb-6" ref={accountSectionRef}>
        <h3 className="text-sm font-bold text-white/90 mb-3 px-1 flex items-center">
          <span className="w-1 h-3.5 bg-amber-400 rounded-full mr-2"></span>
          账号设置
        </h3>
        <CardComponent variant="immersive" className="p-4 space-y-4 shrink-0">
          <div>
            <label htmlFor="profile-edit-name" className="app-field-label block mb-1">用户名</label>
            <GlassInput
              id="profile-edit-name" autoComplete="username" value={editName}
              onChange={setEditName}
              disabled={!editMode}
              placeholder="用户名"
              className={!editMode ? "opacity-70" : ""}
            />
          </div>
          <div>
            <label htmlFor="profile-edit-password" className="app-field-label block mb-1">登录密码</label>
            <GlassInput
              id="profile-edit-password" autoComplete="new-password" value={editPassword}
              onChange={setEditPassword}
              disabled={!editMode}
              inputType="password"
              placeholder={editMode ? "输入新密码（可选）" : "点击「修改资料」后可修改"}
              className={!editMode ? "opacity-70" : ""}
            />
          </div>
          <div className="flex gap-3 pt-2">
            <ButtonComponent
              variant="secondary"
              className="flex-1"
              onClick={() => {
                if (editMode) {
                  setEditName(displayName);
                  setEditPassword("");
                }
                setEditMode(!editMode);
              }}
            >
              {editMode ? "取消" : "修改资料"}
            </ButtonComponent>
            {editMode && (
              <ButtonComponent
                variant="primary"
                className="flex-1"
                onClick={() => void saveProfile()}
              >
                保存
              </ButtonComponent>
            )}
          </div>
        </CardComponent>
      </div>

      <div className="mb-6" ref={recordsSectionRef}>
        <h3 className="text-sm font-bold text-white/90 mb-3 px-1 flex items-center">
          <span className="w-1 h-3.5 bg-orange-400 rounded-full mr-2"></span>
          游览记录
        </h3>
        <CardComponent variant="immersive" className="p-5 overflow-visible">
          {recordLoading ? (
            <SkeletonComponent className="h-32 mb-0" />
          ) : records.length > 0 ? (
            <div className="relative border-l-2 border-white/10 ml-3 space-y-6">
              {records.map((item) => (
                <div key={item.id} className="relative pl-5">
                  <div className="absolute w-3 h-3 bg-amber-400 rounded-full -left-[7px] top-1.5 shadow-[0_0_8px_rgba(251, 146, 60, 0.5)] border-2 border-[#2a1408]"></div>
                  <div className="text-xs text-white/50 font-mono tracking-wider">{item.time}</div>
                  <div className="text-base font-bold text-white mt-1 mb-0.5">{item.title}</div>
                  <div className="text-sm text-white/70 leading-relaxed bg-white/5 p-2 rounded-lg mt-2 italic shadow-inner">"{item.mood}"</div>
                </div>
              ))}
            </div>
          ) : (
            <EmptyStateComponent
              icon={<LucideIcon name="Map" size={48} className="text-white/40 mb-3 mx-auto" strokeWidth={1.5} />}
              title="暂无足迹"
              description="去景点打卡，记录你的专属旅程吧"
              className="border-none shadow-none bg-transparent mb-0 p-4"
            />
          )}
        </CardComponent>
      </div>

      <div className="mb-6" ref={routesSectionRef}>
        <h3 className="text-sm font-bold text-white/90 mb-3 px-1 flex items-center">
          <span className="w-1 h-3.5 bg-amber-300 rounded-full mr-2"></span>
          我的路线
        </h3>
        <CardComponent variant="immersive" className="p-5 overflow-visible">
          {savedRoutesLoading ? (
            <SkeletonComponent className="h-28 mb-0" />
          ) : savedRoutes.length > 0 ? (
            <div className="space-y-4">
              {savedRoutes.map((item) => {
                const route = item?.route && typeof item.route === "object" ? item.route : {};
                const timeline = Array.isArray(route.timeline) ? route.timeline : [];
                const routeTitle = route.title || `文化路线 #${item.id}`;
                const routeRequirement = typeof route.requirement === "string" ? route.requirement : "";
                const templateTitle = route?.inspiration_template?.title || "";
                const profileSummary = formatTravelProfile(route.travel_profile);
                return (
                  <div key={`route-${item.id}`} className="rounded-2xl border border-white/15 bg-white/5 p-3">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <div className="text-sm font-semibold text-white">{routeTitle}</div>
                        <div className="text-xs text-white/55 mt-1">保存时间：{new Date(item.created_at).toLocaleString()}</div>
                        {templateTitle ? (
                          <div className="mt-1 inline-flex items-center px-2 py-0.5 rounded-full text-[11px] bg-amber-300/20 border border-amber-200/30 text-amber-100">
                            {templateTitle}
                          </div>
                        ) : null}
                      </div>
                      <span className="shrink-0 px-2 py-1 rounded-full text-[11px] bg-amber-300/20 border border-amber-200/30 text-amber-100">
                        {timeline.length} 站
                      </span>
                    </div>

                    {profileSummary ? (
                      <div className="mt-2 text-xs text-white/70">画像：{profileSummary}</div>
                    ) : null}

                    {routeRequirement ? (
                      <div className="mt-2 text-xs text-white/70 bg-white/5 border border-white/10 rounded-lg px-2.5 py-2">
                        需求：{routeRequirement}
                      </div>
                    ) : null}

                    {timeline.length > 0 ? (
                      <div className="mt-3 space-y-2">
                        {timeline.map((stop, idx) => (
                          <div key={`route-${item.id}-stop-${idx}`} className="flex items-center justify-between text-xs">
                            <span className="text-amber-100/90">{stop.time || `第 ${idx + 1} 站`}</span>
                            <span className="text-white/80 max-w-[60%] truncate">{stop.location || "景点"}</span>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div className="mt-3 text-xs text-white/55">该路线暂未包含时间轴明细。</div>
                    )}

                    <ButtonComponent
                      variant="secondary"
                      className="w-full mt-3"
                      onClick={() => navigate(withUserSessionPath("/home"), {
                        state: {
                          openPanel: "culture",
                          cultureSeed: {
                            owner: profile?.username || getUserSessionUsername(),
                            route_id: item.id,
                            created_at: item.created_at,
                            route,
                          },
                        },
                      })}
                    >
                      基于此路线继续优化
                    </ButtonComponent>

                    <ButtonComponent
                      variant="danger"
                      className="w-full mt-2"
                      loading={deletingRouteId === item.id}
                      disabled={deletingRouteId !== null && deletingRouteId !== item.id}
                      onClick={() => void handleDeleteRoute(item.id)}
                    >
                      删除路线
                    </ButtonComponent>
                  </div>
                );
              })}

              <ButtonComponent
                variant="secondary"
                className="w-full"
                onClick={() => navigate(withUserSessionPath("/home"), { state: { openPanel: "culture" } })}
              >
                继续优化文化路线
              </ButtonComponent>
            </div>
          ) : (
            <EmptyStateComponent
              icon={<LucideIcon name="Compass" size={48} className="text-white/40 mb-3 mx-auto" strokeWidth={1.5} />}
              title="暂无路线"
              description="去首页-文化导览生成并自动保存你的专属路线"
              className="border-none shadow-none bg-transparent mb-0 p-4"
            />
          )}
        </CardComponent>
      </div>

      <div className="mb-10 mt-8 shrink-0">
        <ButtonComponent
          variant="danger"
          size="lg"
          className="w-full bg-red-500/10 border border-red-500/20 text-red-400 hover:bg-red-500/20 backdrop-blur-md"
          loading={loading} onClick={handleLogout}
        >
          退出登录
        </ButtonComponent>
      </div>

      <Popup
        visible={posterVisible}
        onMaskClick={() => setPosterVisible(false)}
        bodyStyle={{ backgroundColor: "transparent" }}
      >
        <div className="lake-poster-dialog">
          <h3 className="text-xl font-bold text-white mb-2 tracking-wide text-center">旅行海报</h3>
          <p className="text-xs text-white/50 text-center mb-6">根据游览记录自动生成，可下载为图片</p>

          <div className="poster-preview-wrap flex justify-center mb-6">
            <canvas ref={canvasRef} width={720} height={1080} className="lake-poster-canvas" />
          </div>

          <div className="flex gap-3">
            <ButtonComponent variant="secondary" className="flex-1" onClick={() => void drawPoster()}>重新生成</ButtonComponent>
            <ButtonComponent variant="primary" className="flex-1 shadow-lg shadow-amber-500/30" onClick={() => void savePoster()}>一键保存</ButtonComponent>
          </div>
        </div>
      </Popup>
    </div>
  );

  return (
    <div className="lake-workspace">
      {loggedIn ? renderAuth() : renderUnauth()}
    </div>
  );
}

