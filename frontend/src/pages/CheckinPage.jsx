import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Toast, Modal, ImageUploader } from "antd-mobile";
import { ButtonComponent, GlassInput } from "../components/SharedUI";
import "../traveler-tools.css";
import { getUserSessionUsername, hasUserSession, setUserSession } from "../auth";
import { buildAssetUrl, createFootprint, fetchCurrentUser, fetchLocationById, fetchTrackingState, getUserToken, saveTrackingState } from "../api";
import {
  getTrackingState,
  recordTrackingPoint,
  resetTrackingState,
  setTrackingActive,
  setTrackingLocation,
  setTrackingState,
  toTrackingApiPayload,
  subscribeTrackingState,
} from "../store/trackingStore";
import LucideIcon from "../components/LucideIcon";

function parseLocationIdFromText(text) {
  const rawText = String(text || "").trim();
  if (!rawText) return null;

  let normalizedText = rawText;
  if (normalizedText.startsWith("{") || normalizedText.startsWith("[")) {
    try {
      const parsed = JSON.parse(normalizedText);
      normalizedText = String(parsed?.scan_content || parsed?.scanContent || parsed?.location_id || parsed?.locationId || normalizedText).trim();
    } catch {
      // 旧二维码也可能直接包含文本链接。
    }
  }

  const pathMatch = normalizedText.match(/\/locations\/(\d+)(?:[/?#]|$)/);
  if (pathMatch?.[1]) normalizedText = pathMatch[1];

  const urlMatch = normalizedText.match(/[?&](?:location_id|locationId)=(\d+)/i);
  if (urlMatch?.[1]) normalizedText = urlMatch[1];

  const plainNumber = Number(normalizedText);
  if (/^[1-9]\d*$/.test(normalizedText) && Number.isSafeInteger(plainNumber)) {
    return plainNumber;
  }

  return null;
}

function isLocalhostLike(hostname) {
  return ["localhost", "127.0.0.1", "::1"].includes(hostname);
}

function isHttpIpAccess() {
  if (typeof window === "undefined") return false;
  const hostname = window.location.hostname;
  return window.location.protocol === "http:" && !isLocalhostLike(hostname) && /^\d{1,3}(\.\d{1,3}){3}$/.test(hostname);
}

function isMobileBrowserLike() {
  if (typeof navigator === "undefined") {
    return false;
  }
  const ua = String(navigator.userAgent || "").toLowerCase();
  return /android|iphone|ipad|ipod|mobile|harmonyos/.test(ua);
}

async function requestLocationPermission() {
  if (!navigator.geolocation) {
    Toast.show({ content: "当前设备不支持定位" });
    return false;
  }

  if (typeof window !== "undefined" && !window.isSecureContext) {
    Toast.show({ content: "当前页面未被浏览器识别为安全上下文，定位无法启用。请确认使用的是受信任的 HTTPS 证书，而不只是 HTTPS 协议。" });
    return false;
  }

  if (navigator.permissions?.query) {
    try {
      const status = await navigator.permissions.query({ name: "geolocation" });
      if (status?.state === "denied") {
        Toast.show({ content: "浏览器已禁止定位权限，请在站点设置中改为允许" });
        return false;
      }
    } catch {
      // ignore unsupported Permission API implementations
    }
  }

  try {
    await getCurrentPositionWithFallback();
    return true;
  } catch (error) {
    Toast.show({ content: getGeolocationErrorMessage(error, "定位权限请求失败") });
    return false;
  }
}

function getGeolocationErrorMessage(error, prefix = "定位失败") {
  if (!error) return `${prefix}，请稍后重试`;
  if (error.code === 1) return "请在浏览器站点设置中允许定位权限";
  if (error.code === 2) return "无法获取位置（可能是信号较弱或系统定位服务未开启）";
  if (error.code === 3) return "定位超时，请移动到开阔区域后重试";
  return `${prefix}，请稍后重试`;
}

function getCurrentPosition(options) {
  return new Promise((resolve, reject) => {
    navigator.geolocation.getCurrentPosition(resolve, reject, options);
  });
}

function toRadians(value) {
  return (value * Math.PI) / 180;
}

function calculateDistanceMeters(lat1, lon1, lat2, lon2) {
  const earthRadius = 6371000;
  const dLat = toRadians(lat2 - lat1);
  const dLon = toRadians(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRadians(lat1)) * Math.cos(toRadians(lat2)) *
    Math.sin(dLon / 2) * Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return earthRadius * c;
}

function resolveSamplingPolicy({ speed = 0, batteryLow = false, visibilityState = "visible" }) {
  const hidden = visibilityState === "hidden";

  if (hidden || batteryLow) {
    return {
      minIntervalMs: 9000,
      minDistanceMeters: 12,
      forceIntervalMs: 30000,
      maxAccuracyMeters: 150,
    };
  }

  if (speed >= 5) {
    return {
      minIntervalMs: 2500,
      minDistanceMeters: 4,
      forceIntervalMs: 10000,
      maxAccuracyMeters: 120,
    };
  }

  if (speed >= 1.5) {
    return {
      minIntervalMs: 3500,
      minDistanceMeters: 6,
      forceIntervalMs: 12000,
      maxAccuracyMeters: 130,
    };
  }

  return {
    minIntervalMs: 4500,
    minDistanceMeters: 8,
    forceIntervalMs: 15000,
    maxAccuracyMeters: 140,
  };
}

function shouldRecordTrackingSample(position, lastPoint, { batteryLow = false } = {}) {
  const lat = Number(position?.coords?.latitude);
  const lon = Number(position?.coords?.longitude);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
    return { accept: false, point: null };
  }

  const now = Date.now();
  const speedRaw = Number(position?.coords?.speed);
  const speed = Number.isFinite(speedRaw) && speedRaw > 0 ? speedRaw : 0;
  const headingRaw = Number(position?.coords?.heading);
  const heading = Number.isFinite(headingRaw) ? headingRaw : null;
  const accuracyRaw = Number(position?.coords?.accuracy);
  const accuracy = Number.isFinite(accuracyRaw) && accuracyRaw > 0 ? accuracyRaw : 999;
  const visibilityState = typeof document !== "undefined" ? document.visibilityState : "visible";
  const policy = resolveSamplingPolicy({ speed, batteryLow, visibilityState });
  const point = { lat, lon, t: now };

  if (!lastPoint) {
    return { accept: true, point };
  }

  const elapsedMs = Math.max(0, now - Number(lastPoint.t || 0));
  if (accuracy > policy.maxAccuracyMeters && elapsedMs < policy.forceIntervalMs) {
    return { accept: false, point };
  }

  const distanceMeters = calculateDistanceMeters(
    Number(lastPoint.lat),
    Number(lastPoint.lon),
    lat,
    lon
  );
  const accuracyAdjustedDistance = Math.max(
    policy.minDistanceMeters * 0.75,
    Math.min(35, accuracy * 0.55)
  );

  if (elapsedMs >= policy.forceIntervalMs) {
    return { accept: true, point };
  }

  if (speed >= 4 && elapsedMs >= policy.minIntervalMs && distanceMeters >= policy.minDistanceMeters * 0.65) {
    return { accept: true, point };
  }

  if (heading !== null && speed >= 1.5 && elapsedMs >= policy.minIntervalMs && distanceMeters >= policy.minDistanceMeters * 0.6) {
    return { accept: true, point };
  }

  if (elapsedMs >= policy.minIntervalMs && distanceMeters >= accuracyAdjustedDistance) {
    return { accept: true, point };
  }

  return { accept: false, point };
}

async function getCurrentPositionWithFallback() {
  const onMobile = isMobileBrowserLike();
  const attempts = onMobile
    ? [
        // 移动端优先取可接受的缓存定位，避免一上来高精度导致超时。
        { enableHighAccuracy: false, maximumAge: 180000, timeout: 8000 },
        { enableHighAccuracy: true, maximumAge: 0, timeout: 15000 },
        { enableHighAccuracy: false, maximumAge: 600000, timeout: 30000 },
      ]
    : [
        { enableHighAccuracy: true, maximumAge: 0, timeout: 10000 },
        { enableHighAccuracy: false, maximumAge: 30000, timeout: 18000 },
      ];

  let lastError = null;
  for (const options of attempts) {
    try {
      return await getCurrentPosition(options);
    } catch (error) {
      lastError = error;
      if (error?.code === 1) {
        throw error;
      }
    }
  }
  throw lastError || new Error("定位失败");
}

async function requestCameraPermission(onUnsupported) {
  if (!navigator.mediaDevices?.getUserMedia) {
    onUnsupported?.();
    Toast.show({ content: "当前设备不支持摄像头" });
    return false;
  }

  if (typeof window !== "undefined" && !window.isSecureContext) {
    onUnsupported?.();
    Toast.show({ content: "当前页面未被浏览器识别为安全上下文，摄像头无法启用。请确认 HTTPS 证书已被浏览器信任。" });
    return false;
  }

  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: "environment" },
    });
    stream.getTracks().forEach((track) => track.stop());
    return true;
  } catch (error) {
    if (error?.name === "NotAllowedError" || error?.name === "PermissionDeniedError") {
      Toast.show({ content: "请在浏览器弹窗中允许摄像头权限" });
    } else {
      Toast.show({ content: "摄像头权限请求失败，请稍后重试" });
    }
    return false;
  }
}


const CHECKIN_DRAFT_STORAGE_PREFIX = "lugu_checkin_draft_v1_";

function getDraftStorage() {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage;
  } catch {
    try {
      return window.sessionStorage;
    } catch {
      return null;
    }
  }
}

function writeCheckinDraft(username, data) {
  if (!username) return;
  const storage = getDraftStorage();
  if (!storage) return;
  try { storage.setItem(CHECKIN_DRAFT_STORAGE_PREFIX + username, JSON.stringify(data)); } catch (e) {}
}

function readCheckinDraft(username) {
  if (!username) return null;
  try {
    const key = CHECKIN_DRAFT_STORAGE_PREFIX + username;
    const storage = getDraftStorage();
    let raw = storage ? storage.getItem(key) : null;

    // 兼容历史版本：旧草稿存放在 sessionStorage。
    if (!raw && typeof window !== "undefined") {
      raw = window.sessionStorage?.getItem(key) || null;
      if (raw && storage && storage !== window.sessionStorage) {
        storage.setItem(key, raw);
      }
    }

    return raw ? JSON.parse(raw) : null;
  } catch (e) { return null; }
}

function clearCheckinDraft(username) {
  if (!username) return;
  const key = CHECKIN_DRAFT_STORAGE_PREFIX + username;
  try { window.localStorage?.removeItem(key); } catch (e) {}
  try { window.sessionStorage?.removeItem(key); } catch (e) {}
}

function readCookieValue(name) {
  if (typeof document === "undefined") return "";
  const chunks = document.cookie ? document.cookie.split(";") : [];
  for (const rawChunk of chunks) {
    const chunk = rawChunk.trim();
    if (!chunk) continue;
    const [key, ...rest] = chunk.split("=");
    if (key !== name) continue;
    return decodeURIComponent(rest.join("=") || "");
  }
  return "";
}

function resolveApiBaseUrl(rawValue) {
  const configuredValue = String(rawValue || "").trim();
  if (!configuredValue) return "";

  if (typeof window === "undefined") {
    return configuredValue.replace(/\/$/, "");
  }

  const currentHost = window.location.hostname;
  const currentIsLocal = ["localhost", "127.0.0.1", "::1"].includes(currentHost);
  const configuredIsLocal = /^(localhost|127\.0\.0\.1|::1)(:\d+)?$/.test(configuredValue.replace(/^https?:\/\//, ""));

  if (configuredIsLocal && !currentIsLocal) {
    return "";
  }

  return configuredValue.replace(/\/$/, "");
}

async function fileToDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

const MAX_PHOTO_BYTES = 12 * 1024 * 1024;

async function compressImageFile(file, maxSize = 1600, quality = 0.82, targetBytes = 1.2 * 1024 * 1024) {
  const extension = file.name.split(".").pop()?.toLowerCase() || "";
  const heic = /image\/(heic|heif)/i.test(file.type) || /^(heic|heif)$/.test(extension);
  const supported = !heic && (/^image\/(jpeg|png|webp|gif|bmp|avif)$/i.test(file.type) ||
    (!file.type && /^(jpg|jpeg|png|webp|gif|bmp|avif)$/.test(extension)));
  if (!file.size) throw new Error("这张照片是空文件，请重新选择。");
  if (supported && file.size <= targetBytes) return file;

  // 相册有时仅提供 HEIC 扩展名。补全类型，让支持该格式的浏览器尝试本地解码。
  const type = !file.type && heic ? "image/" + extension : file.type;
  const url = URL.createObjectURL(type !== file.type ? new Blob([file], { type }) : file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const factor = Math.min(1, maxSize / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(img.naturalWidth * factor));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * factor));
    const context = canvas.getContext("2d");
    if (!context) throw new Error();
    context.fillStyle = "#fff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(img, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise(resolve => canvas.toBlob(resolve, "image/jpeg", quality));
    if (!blob?.size || blob.size > MAX_PHOTO_BYTES) throw new Error();
    if (supported && file.size <= MAX_PHOTO_BYTES && file.size <= blob.size) return file;
    const baseName = file.name.replace(/\.[^.]+$/, "") || "湖畔照片";
    return new File([blob], baseName + ".jpg", { type: "image/jpeg", lastModified: file.lastModified });
  } catch {
    if (heic) throw new Error("此浏览器无法读取 HEIC/HEIF，请从相册导出为 JPEG 后重新选择。");
    if (!supported) throw new Error("此格式无法读取，请选择 JPEG、PNG、WebP、GIF、BMP 或 AVIF 照片。");
    if (file.size > MAX_PHOTO_BYTES) throw new Error("单张上传照片不能超过 12 MiB，请缩小图片后重试。");
    return file;
  } finally {
    URL.revokeObjectURL(url);
  }
}

function dataUrlToFile(dataUrl, fileName, mimeType) {
  try {
    const arr = dataUrl.split(",");
    const match = arr[0].match(/:(.*?);/);
    const mime = match ? match[1] : mimeType;
    const bstr = atob(arr[1]);
    let n = bstr.length;
    const u8arr = new Uint8Array(n);
    while (n--) { u8arr[n] = bstr.charCodeAt(n); }
    return new File([u8arr], fileName, { type: mime });
  } catch (e) {
    return null;
  }
}

async function normalizeUploadItemToFile(item, index = 0) {
  const directFile = item?.file;
  if (directFile instanceof File) {
    return directFile;
  }

  const maybeBlob = item?.file;
  if (maybeBlob instanceof Blob) {
    return new File([maybeBlob], `checkin-photo-${index + 1}.jpg`, { type: maybeBlob.type || "image/jpeg" });
  }

  const url = String(item?.url || "").trim();
  if (!url) {
    return null;
  }

  if (url.startsWith("data:")) {
    const restored = dataUrlToFile(url, `checkin-photo-${index + 1}.jpg`, "image/jpeg");
    if (restored) {
      return restored;
    }
  }

  try {
    const response = await fetch(url);
    const blob = await response.blob();
    return new File([blob], `checkin-photo-${index + 1}.jpg`, { type: blob.type || "image/jpeg" });
  } catch {
    return null;
  }
}

export default function CheckinPage() {
  const navigate = useNavigate();
  const [sessionUsername, setSessionUsername] = useState(getUserSessionUsername);
  const signedIn = hasUserSession();
  const isAuthenticated = signedIn && Boolean(sessionUsername);
  // 旧版本仅保存会话标记。恢复用户名后才能读写该游客的轨迹及草稿。
  useEffect(() => {
    if (!signedIn || sessionUsername) return;
    let active = true;
    fetchCurrentUser(getUserToken()).then(user => {
      if (!active || !user?.username) return;
      setUserSession("", user.username);
      setSessionUsername(user.username);
    }).catch(() => {});
    return () => { active = false; };
  }, [signedIn, sessionUsername]);
  const persistedTrackingState = getTrackingState(sessionUsername);

  const mapRef = useRef(null);
  const amapRef = useRef(null);
  const amapAuthFailedRef = useRef(false);
  const [mapRequested, setMapRequested] = useState(false);
  const [mapAttempt, setMapAttempt] = useState(0);
  const submitLock = useRef(false);
  const polylineRef = useRef(null);
  const markerRef = useRef(null);
  const watchIdRef = useRef(null);
  const watchFallbackRef = useRef(false);
  const trackingEnabledRef = useRef(false);
  const disposedRef = useRef(false);
  const lastAcceptedTrackPointRef = useRef(null);
  const lowPowerSamplingRef = useRef(false);

  const scannerRef = useRef(null);
  const qrReaderRef = useRef(null);

  const [tracking, setTracking] = useState(persistedTrackingState.tracking);
  const [trackPoints, setTrackPoints] = useState(persistedTrackingState.trackPoints);
  const [scanLoading, setScanLoading] = useState(false);
  const [isLocating, setIsLocating] = useState(false);
  const [isStartingTrack, setIsStartingTrack] = useState(false);
  const [scanEnabled, setScanEnabled] = useState(false);
  const [scanModalVisible, setScanModalVisible] = useState(false);
  const [scannedQrText, setScannedQrText] = useState("");

  const [locationId, setLocationId] = useState("");
  const [activeSpot, setActiveSpot] = useState(null);
  const [gps, setGps] = useState(persistedTrackingState.gps);
  const [moodText, setMoodText] = useState("");
  const [files, setFiles] = useState([]);
  const [pendingPhotos, setPendingPhotos] = useState(0);
  const [photoError, setPhotoError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [mapLoaded, setMapLoaded] = useState(false);
  const [mapError, setMapError] = useState("");
  const [activeTool, setActiveTool] = useState("checkin");
  const [mapFullscreen, setMapFullscreen] = useState(false);
  const [cameraSupported, setCameraSupported] = useState(true);
  const [trackingUpdatedAt, setTrackingUpdatedAt] = useState(persistedTrackingState.updatedAt || "");
  const trackPointsLengthRef = useRef(Array.isArray(persistedTrackingState.trackPoints) ? persistedTrackingState.trackPoints.length : 0);
  const draftHydratedRef = useRef(false);
  const draftSaveTimerRef = useRef(null);
  const lastSavedPayload = useRef("");
  const resetSequence = useRef(0);
  const resetStorageKey = "lugu_pending_track_reset_" + sessionUsername;
  const pendingReset = useRef(0);
  const trackingSyncReadyRef = useRef(false);
  const trackingSyncRetryTimerRef = useRef(null);
  const trackingSyncRetryDelayRef = useRef(1000);
  const trackingSyncInFlightRef = useRef(false);
  const trackingSyncDirtyRef = useRef(false);
  const csrfCookieName = import.meta.env.VITE_CSRF_COOKIE_NAME || "lugu_csrf_token";
  const csrfHeaderName = import.meta.env.VITE_CSRF_HEADER_NAME || "X-CSRF-Token";
  const resolvedApiBaseUrl = resolveApiBaseUrl(import.meta.env.VITE_API_BASE_URL || "");

  function flushTrackingSyncOnPageHide() {
    if (!isAuthenticated || sessionUsername !== getUserSessionUsername() || !trackingSyncReadyRef.current || typeof window === "undefined") {
      return;
    }

    const payload = toTrackingApiPayload(getTrackingState(sessionUsername));
    const serialized = JSON.stringify(payload);
    if (trackingSyncInFlightRef.current || (!pendingReset.current && serialized === lastSavedPayload.current)) return;
    if (pendingReset.current) payload.replace_track_points = true;
    const csrfToken = readCookieValue(csrfCookieName);
    const endpoint = `${resolvedApiBaseUrl}/api/tracking/me` || "/api/tracking/me";
    const headers = {
      "Content-Type": "application/json",
    };
    if (csrfToken) {
      headers[csrfHeaderName] = csrfToken;
    }

    try {
      void fetch(endpoint, {
        method: "PUT",
        credentials: "include",
        keepalive: true,
        headers,
        body: JSON.stringify(payload),
      }).catch(() => {});
    } catch {
      // ignore best-effort keepalive sync errors
    }
  }

  function normalizeRemoteTrackingState(remoteState) {
    return {
      tracking: Boolean(remoteState?.tracking),
      gps: remoteState?.gps || { lat: "", lon: "" },
      trackPoints: Array.isArray(remoteState?.track_points) ? remoteState.track_points : [],
      updatedAt: remoteState?.updated_at || "",
    };
  }

  function scheduleTrackingSync(delayMs = 500) {
    if (disposedRef.current || !trackingSyncReadyRef.current) {
      return;
    }

    if (trackingSyncRetryTimerRef.current) {
      window.clearTimeout(trackingSyncRetryTimerRef.current);
      trackingSyncRetryTimerRef.current = null;
    }

    trackingSyncRetryTimerRef.current = window.setTimeout(() => {
      trackingSyncRetryTimerRef.current = null;
      void flushTrackingSync();
    }, Math.max(0, delayMs));
  }

  async function flushTrackingSync() {
    if (!isAuthenticated || sessionUsername !== getUserSessionUsername() || !trackingSyncReadyRef.current || trackingSyncInFlightRef.current) {
      return;
    }

    trackingSyncInFlightRef.current = true;
    trackingSyncDirtyRef.current = false;
    const payload = toTrackingApiPayload(getTrackingState(sessionUsername));
    const serialized = JSON.stringify(payload);
    const reset = pendingReset.current;
    if (!reset && serialized === lastSavedPayload.current) {
      trackingSyncInFlightRef.current = false;
      return;
    }
    if (reset) payload.replace_track_points = true;
    let failed = false;

    try {
      const remoteState = await saveTrackingState(payload);
      trackingSyncRetryDelayRef.current = 1000;

      lastSavedPayload.current = serialized;
      if (reset && pendingReset.current === reset) {
        pendingReset.current = 0;
        try { window.localStorage.removeItem(resetStorageKey); } catch { /* 可继续在内存中记录。 */ }
      }
      if (!disposedRef.current && !pendingReset.current && !trackingSyncDirtyRef.current && remoteState) {
        const normalizedRemoteState = normalizeRemoteTrackingState(remoteState);
        setTrackingState(sessionUsername, (currentState) => {
          const currentPoints = Array.isArray(currentState?.trackPoints) ? currentState.trackPoints : [];
          const remotePoints = Array.isArray(normalizedRemoteState.trackPoints) ? normalizedRemoteState.trackPoints : [];
          const currentUpdatedAt = Date.parse(currentState?.updatedAt || "") || 0;
          const remoteUpdatedAt = Date.parse(normalizedRemoteState.updatedAt || "") || 0;

          const merged = {
            ...currentState,
            tracking: Boolean(normalizedRemoteState.tracking),
            gps: normalizedRemoteState.gps || currentState.gps,
            trackPoints: remotePoints.length >= currentPoints.length ? remotePoints : currentPoints,
            updatedAt: remoteUpdatedAt >= currentUpdatedAt ? normalizedRemoteState.updatedAt : currentState.updatedAt,
          };
          lastSavedPayload.current = JSON.stringify(toTrackingApiPayload(merged));
          return merged;
        });
      }
    } catch {
      failed = true;
      trackingSyncDirtyRef.current = true;
    } finally {
      trackingSyncInFlightRef.current = false;
    }

    if (failed) {
      const retryDelay = trackingSyncRetryDelayRef.current;
      trackingSyncRetryDelayRef.current = Math.min(retryDelay * 2, 30000);
      scheduleTrackingSync(retryDelay);
      return;
    }

    if (trackingSyncDirtyRef.current) {
      scheduleTrackingSync(300);
    }
  }

  function ensureAuthenticated(actionLabel = "使用该功能") {
    if (isAuthenticated) {
      return true;
    }
    Toast.show({ content: `请先登录后再${actionLabel}` });
    navigate("/me", { replace: false });
    return false;
  }

  useEffect(() => {
    const points = Array.isArray(persistedTrackingState?.trackPoints) ? persistedTrackingState.trackPoints : [];
    const lastPoint = points.length > 0 ? points[points.length - 1] : null;
    if (lastPoint && Number.isFinite(Number(lastPoint.lat)) && Number.isFinite(Number(lastPoint.lon))) {
      lastAcceptedTrackPointRef.current = {
        lat: Number(lastPoint.lat),
        lon: Number(lastPoint.lon),
        t: Number.isFinite(Number(lastPoint.t)) ? Number(lastPoint.t) : Date.now(),
      };
      return;
    }
    lastAcceptedTrackPointRef.current = null;
  }, [sessionUsername]);

  useEffect(() => {
    if (!navigator.getBattery) {
      lowPowerSamplingRef.current = false;
      return undefined;
    }

    let batteryManager = null;
    let cancelled = false;

    const updateBatteryState = () => {
      if (!batteryManager || cancelled) {
        return;
      }
      lowPowerSamplingRef.current = !batteryManager.charging && Number(batteryManager.level) <= 0.2;
    };

    navigator.getBattery()
      .then((battery) => {
        if (cancelled) {
          return;
        }
        batteryManager = battery;
        updateBatteryState();
        batteryManager.addEventListener("chargingchange", updateBatteryState);
        batteryManager.addEventListener("levelchange", updateBatteryState);
      })
      .catch(() => {
        lowPowerSamplingRef.current = false;
      });

    return () => {
      cancelled = true;
      if (batteryManager) {
        batteryManager.removeEventListener("chargingchange", updateBatteryState);
        batteryManager.removeEventListener("levelchange", updateBatteryState);
      }
    };
  }, []);

  useEffect(() => {
    const unsubscribe = subscribeTrackingState(sessionUsername, (state) => {
      setTracking(Boolean(state?.tracking));
      setTrackPoints(Array.isArray(state?.trackPoints) ? state.trackPoints : []);
      setGps(state?.gps || { lat: "", lon: "" });
      setTrackingUpdatedAt(state?.updatedAt || "");
    });

    return unsubscribe;
  }, [sessionUsername]);

  useEffect(() => {
    let cancelled = false;

    if (!isAuthenticated) {
      trackingSyncReadyRef.current = false;
      trackingSyncDirtyRef.current = false;
      return () => {
        cancelled = true;
      };
    }

    lastSavedPayload.current = "";
    try {
      if (window.localStorage.getItem(resetStorageKey) === "1") pendingReset.current = ++resetSequence.current;
    } catch { /* 无持久化存储时，本次会话仍可清空。 */ }
    async function hydrateRemoteTrackingState() {
      try {
        const remoteState = await fetchTrackingState();
        if (cancelled || !remoteState) {
          return;
        }

        const normalizedRemoteState = normalizeRemoteTrackingState(remoteState);
        lastSavedPayload.current = JSON.stringify(toTrackingApiPayload(normalizedRemoteState));

        const localState = getTrackingState(sessionUsername);
        const remoteUpdatedAt = Date.parse(normalizedRemoteState.updatedAt || "") || 0;
        const localUpdatedAt = Date.parse(localState.updatedAt || "") || 0;

        if (!pendingReset.current && (remoteUpdatedAt >= localUpdatedAt || localState.trackPoints.length === 0)) {
          setTrackingState(sessionUsername, normalizedRemoteState);
        }
        setTrackingUpdatedAt(normalizedRemoteState.updatedAt || localState.updatedAt || "");
      } catch {
        // 服务不可用时继续使用本地轨迹。
      } finally {
        if (!cancelled) {
          trackingSyncReadyRef.current = true;
          trackingSyncDirtyRef.current = true;
          scheduleTrackingSync(0);
        }
      }
    }

    void hydrateRemoteTrackingState();

    return () => {
      cancelled = true;
    };
  }, [sessionUsername, isAuthenticated]);

  useEffect(() => {
    if (!isAuthenticated) return undefined;
    if (!trackingSyncReadyRef.current) return undefined;
    trackingSyncDirtyRef.current = true;
    const pointsLength = Array.isArray(trackPoints) ? trackPoints.length : 0;
    const pointsChanged = pointsLength !== trackPointsLengthRef.current;
    trackPointsLengthRef.current = pointsLength;
    const syncDelay = tracking ? (pointsChanged ? 2500 : 4000) : 1200;
    scheduleTrackingSync(syncDelay);

    return () => {
      if (trackingSyncRetryTimerRef.current) {
        window.clearTimeout(trackingSyncRetryTimerRef.current);
        trackingSyncRetryTimerRef.current = null;
      }
    };
  }, [tracking, gps, trackPoints, sessionUsername, isAuthenticated]);

  useEffect(() => {
    if (!isAuthenticated) {
      return undefined;
    }

    const handleVisibilityChange = () => {
      if (document.visibilityState === "hidden") {
        flushTrackingSyncOnPageHide();
      }
    };

    const handlePageHide = () => {
      flushTrackingSyncOnPageHide();
    };

    document.addEventListener("visibilitychange", handleVisibilityChange);
    window.addEventListener("pagehide", handlePageHide);
    window.addEventListener("beforeunload", handlePageHide);
    return () => {
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      window.removeEventListener("pagehide", handlePageHide);
      window.removeEventListener("beforeunload", handlePageHide);
    };
  }, [sessionUsername, isAuthenticated]);

  useEffect(() => {
    let cancelled = false;
    draftHydratedRef.current = false;

    const restoreDraft = async () => {
      const draft = readCheckinDraft(sessionUsername);
      if (!draft) {
        setScanLoading(false);
        setScanEnabled(false);
        setScanModalVisible(false);
        setScannedQrText("");
        setLocationId("");
        setActiveSpot(null);
        setMoodText("");
        setFiles([]);
        setSubmitting(false);
        setMapRequested(false);
        draftHydratedRef.current = true;
        return;
      }

      const restoredFiles = Array.isArray(draft.files)
        ? await Promise.all(
            draft.files.map(async (item, index) => {
              if (!item?.dataUrl) return null;
              const file = dataUrlToFile(item.dataUrl, item.fileName || `checkin-photo-${index + 1}`, item.mimeType || "image/jpeg");
              if (!file) return null;
              return { url: item.dataUrl, file };
            })
          )
        : [];

      if (cancelled) return;

      setLocationId(typeof draft.locationId === "string" ? draft.locationId : "");
      setActiveSpot(draft.activeSpot || null);
      setMoodText(typeof draft.moodText === "string" ? draft.moodText : "");
      setFiles(restoredFiles.filter(Boolean));
      setScannedQrText(typeof draft.scannedQrText === "string" ? draft.scannedQrText : "");
      setScanModalVisible(!!draft.scanModalVisible);
      setMapRequested(Boolean(draft.mapRequested));

      draftHydratedRef.current = true;
    };

    void restoreDraft();

    return () => {
      cancelled = true;
    };
  }, [sessionUsername]);

  useEffect(() => {
    if (!draftHydratedRef.current) return undefined;

    if (draftSaveTimerRef.current) {
      window.clearTimeout(draftSaveTimerRef.current);
    }

    draftSaveTimerRef.current = window.setTimeout(async () => {
      try {
        const storedFiles = await Promise.all(
          files.map(async (item, index) => {
            if (!item?.file) return null;
            const dataUrl = item.url?.startsWith("data:") ? item.url : await fileToDataUrl(item.file);
            return {
              fileName: item.file?.name || `checkin-photo-${index}`,
              mimeType: item.file?.type || "image/jpeg",
              dataUrl,
            };
          })
        );

        const payload = {
          locationId,
          activeSpot,
          moodText,
          files: storedFiles.filter(Boolean),
          scannedQrText,
          scanModalVisible,
          mapRequested,
        };
        writeCheckinDraft(sessionUsername, payload);
      } catch {
        // ignore persistence errors
      }
    }, 250);

    return () => {
      if (draftSaveTimerRef.current) {
        window.clearTimeout(draftSaveTimerRef.current);
        draftSaveTimerRef.current = null;
      }
    };
  }, [sessionUsername, locationId, activeSpot, moodText, files, scannedQrText, scanModalVisible, mapRequested]);

  const ipHttpAccess = useMemo(() => isHttpIpAccess(), []);


  const loadAmapScript = async (aMapKey) => {
    if (window.AMap) {
      return window.AMap;
    }

    if (!window.__amapScriptPromise) {
      window.__amapScriptPromise = new Promise((resolve, reject) => {
        const existingScript = document.querySelector('script[data-amap-sdk="true"]');
        if (existingScript) {
          existingScript.addEventListener("load", () => resolve(window.AMap));
          existingScript.addEventListener("error", reject);
          return;
        }

        const script = document.createElement("script");
        const scriptUrl = new URL("https://webapi.amap.com/maps");
        scriptUrl.searchParams.set("v", "1.4.15");
        scriptUrl.searchParams.set("key", aMapKey);
        script.dataset.amapSdk = "true";
        script.src = scriptUrl.toString();
        script.async = true;
        script.onload = () => resolve(window.AMap);
        script.onerror = () => {
          script.remove();
          window.__amapScriptPromise = null;
          reject(new Error("高德地图脚本加载失败"));
        };
        document.head.appendChild(script);
      });
    }

    try {
      return await window.__amapScriptPromise;
    } catch (error) {
      window.__amapScriptPromise = null;
      throw error;
    }
  };

  const hasGps = gps.lat !== "" && gps.lon !== "" && gps.lat != null && gps.lon != null;
  const validLocation = /^[1-9]\d*$/.test(locationId.trim()) && Number.isSafeInteger(Number(locationId));
  const canSubmit = locationId.trim() ? validLocation : (Boolean(moodText.trim()) || hasGps);

  // 初始化地图
  useEffect(() => {
    let isMounted = true;
    disposedRef.current = false;

    const aMapKey = import.meta.env.VITE_AMAP_KEY;
    const aMapSecurityJsCode = import.meta.env.VITE_AMAP_SECURITY_JS_CODE;
    amapAuthFailedRef.current = false;
    setMapLoaded(false);
    setMapError("");
    
    // 如果没有配置Key，则跳过地图加载
    if (!aMapKey) {
      setMapLoaded(false);
      setMapError("此站点暂未启用地图。你仍可扫码或填写景点编号打卡。");
      return;
    }

    const handleGlobalError = (event) => {
      const message = String(event?.error?.message || event?.message || "");
      if (!message.includes("INVALID_USER_DOMAIN") && !message.includes("Unimplemented type: 3")) return;
      event?.preventDefault?.();
      event?.stopImmediatePropagation?.();
      if (!isMounted) return;
      amapAuthFailedRef.current = true;
      setMapLoaded(false);
      setMapError("地图服务暂不可用，你仍可继续填写打卡记录。");
    };

    if (typeof window !== "undefined") {
      window.addEventListener("error", handleGlobalError);
    }

    if (typeof window !== "undefined" && aMapSecurityJsCode) {
      window._AMapSecurityConfig = {
        ...(window._AMapSecurityConfig || {}),
        securityJsCode: aMapSecurityJsCode,
      };
    }
    
    const loadAMap = async () => {
      if (!mapRequested) return;
      if (amapAuthFailedRef.current) return;
      try {
        await loadAmapScript(aMapKey);
        if (amapAuthFailedRef.current) return;
        if (isMounted) initMap();
      } catch (error) {
        console.error("高德地图加载失败，请检查API Key是否有效", error);
        if (isMounted) {
          setMapError("地图连接失败，请检查网络后重试。");
        }
      }
    };

    const initMap = () => {
      try {
        if (!mapRef.current || !isMounted || amapAuthFailedRef.current) return;
        
        const map = new window.AMap.Map(mapRef.current, {
          viewMode: "2D",
          zoom: 14,
          center: [100.7537, 27.6452],
          resizeEnable: true,
        });

        if (isMounted) {
          amapAuthFailedRef.current = false;
          amapRef.current = map;
          setMapLoaded(true);
          setMapError("");
        }
      } catch (error) {
        console.error("地图初始化失败:", error);
        if (isMounted) {
          setMapError("地图暂时无法显示，请稍后重试。");
        }
      }
    };

    loadAMap();

    return () => {
      isMounted = false;
      if (typeof window !== "undefined") {
        window.removeEventListener("error", handleGlobalError);
      }
      polylineRef.current = null;
      markerRef.current = null;
      amapRef.current?.destroy?.();
      amapRef.current = null;
    };
  }, [mapRequested, mapAttempt]);

  useEffect(() => {
    return () => {
      trackingEnabledRef.current = false;
      disposedRef.current = true;
      if (watchIdRef.current !== null && typeof navigator !== "undefined" && navigator.geolocation) {
        navigator.geolocation.clearWatch(watchIdRef.current);
        watchIdRef.current = null;
      }
      if (trackingSyncRetryTimerRef.current) {
        window.clearTimeout(trackingSyncRetryTimerRef.current);
        trackingSyncRetryTimerRef.current = null;
      }
      setTrackingActive(sessionUsername, false);
      const scanner = scannerRef.current;
      scannerRef.current = null;
      if (scanner) {
        void scanner.stop().catch(() => null);
      }
    };
  }, []);

  useEffect(() => {
    if (typeof document === "undefined") {
      return undefined;
    }

    if (mapFullscreen) {
      document.body.classList.add("checkin-map-fullscreen-open");
    } else {
      document.body.classList.remove("checkin-map-fullscreen-open");
    }

    return () => {
      document.body.classList.remove("checkin-map-fullscreen-open");
    };
  }, [mapFullscreen]);

  useEffect(() => {
    if (!mapFullscreen) {
      return undefined;
    }

    const handleEsc = (event) => {
      if (event.key === "Escape") {
        setMapFullscreen(false);
      }
    };

    window.addEventListener("keydown", handleEsc);
    return () => {
      window.removeEventListener("keydown", handleEsc);
    };
  }, [mapFullscreen]);

  useEffect(() => {
    if (!mapLoaded || !amapRef.current) {
      return;
    }

    const resizeMap = () => {
      try {
        amapRef.current?.resize?.();
      } catch {
        // ignore map resize errors on older SDK runtime
      }
    };

    resizeMap();
    const timer = window.setTimeout(resizeMap, 220);
    return () => {
      window.clearTimeout(timer);
    };
  }, [mapFullscreen, mapLoaded, activeTool]);

  useEffect(() => {
    const handleVisibilityChange = () => {
      if (document.visibilityState !== "hidden") return;
      if (scannerRef.current) {
        void stopScan();
      }
    };

    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => {
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, []);

  function focusMapOnPosition(lat, lon, zoom = 16) {
    if (!amapRef.current || amapAuthFailedRef.current) {
      return;
    }

    const map = amapRef.current;

    if (markerRef.current) {
      markerRef.current.setMap(null);
      markerRef.current = null;
    }

    const marker = new window.AMap.Marker({
      position: [lon, lat],
      title: "当前位置",
      icon: new window.AMap.Icon({
        size: [19, 31],
        image: "https://webapi.amap.com/theme/v1.3/markers/n/mark_bs.png",
        imageSize: [19, 31],
      }),
      offset: new window.AMap.Pixel(-9, -31),
    });

    marker.setMap(map);
    markerRef.current = marker;
    map.setCenter([lon, lat]);
    map.setZoom(zoom);
  }

  // 更新地图标记和轨迹线
  useEffect(() => {
    if (!mapLoaded || !amapRef.current || amapAuthFailedRef.current) return;

    const map = amapRef.current;

    if (polylineRef.current) {
      polylineRef.current.setMap(null);
      polylineRef.current = null;
    }

    const hasTrackPoints = Array.isArray(trackPoints) && trackPoints.length > 0;
    const hasGps = Boolean(gps?.lat && gps?.lon);

    if (hasTrackPoints) {
      const path = trackPoints.map((point) => [point.lon, point.lat]);

      if (path.length > 1) {
        const polyline = new window.AMap.Polyline({
          path,
          strokeColor: "#00D9FF",
          strokeWeight: 4,
          strokeOpacity: 0.8,
          lineJoin: "round",
        });

        polyline.setMap(map);
        polylineRef.current = polyline;
      }

      if (tracking) {
        const lastPoint = trackPoints[trackPoints.length - 1];
        focusMapOnPosition(lastPoint.lat, lastPoint.lon, 16);
      }
      return;
    }

    if (tracking && hasGps) {
      focusMapOnPosition(Number(gps.lat), Number(gps.lon), 16);
    }
  }, [mapLoaded, gps.lat, gps.lon, trackPoints, tracking]);

  // 开始实时定位和轨迹记录
  async function startTracking() {
    if (!ensureAuthenticated("记录轨迹")) {
      return;
    }

    setIsStartingTrack(true);
    setMapRequested(true);
    const permissionGranted = await requestLocationPermission();
    if (!permissionGranted) {
      setIsStartingTrack(false);
      return;
    }
    if (watchIdRef.current !== null) {
      setIsStartingTrack(false);
      return;
    }

    watchFallbackRef.current = false;
    trackingEnabledRef.current = true;
    setTrackingActive(sessionUsername, true);

    try {
      const initialPosition = await getCurrentPositionWithFallback();
      if (!trackingEnabledRef.current) {
        setIsStartingTrack(false);
        return;
      }
      const initialDecision = shouldRecordTrackingSample(initialPosition, lastAcceptedTrackPointRef.current, {
        batteryLow: lowPowerSamplingRef.current,
      });
      if (initialDecision.accept && initialDecision.point) {
        lastAcceptedTrackPointRef.current = initialDecision.point;
        recordTrackingPoint(sessionUsername, initialDecision.point.lat, initialDecision.point.lon);
      }
    } catch {
      // ignore initial snapshot failures; watchPosition will continue trying
    }

    const startWatch = (options) => {
      watchIdRef.current = navigator.geolocation.watchPosition(
        (pos) => {
          if (!trackingEnabledRef.current) {
            return;
          }
          setIsStartingTrack(false);
          const decision = shouldRecordTrackingSample(pos, lastAcceptedTrackPointRef.current, {
            batteryLow: lowPowerSamplingRef.current,
          });
          if (!decision.accept || !decision.point) {
            return;
          }

          lastAcceptedTrackPointRef.current = decision.point;
          recordTrackingPoint(sessionUsername, decision.point.lat, decision.point.lon);
        },
        (error) => {
          const canFallback = !watchFallbackRef.current && (error?.code === 2 || error?.code === 3);
          if (canFallback) {
            watchFallbackRef.current = true;
            if (watchIdRef.current !== null) {
              navigator.geolocation.clearWatch(watchIdRef.current);
              watchIdRef.current = null;
            }
            Toast.show({ content: "高精度定位不稳定，已自动切换到普通精度" });
            startWatch({ enableHighAccuracy: false, maximumAge: 30000, timeout: 20000 });
            return;
          }

          setIsStartingTrack(false);
          if (error?.code === 1) {
            if (watchIdRef.current !== null) {
              navigator.geolocation.clearWatch(watchIdRef.current);
              watchIdRef.current = null;
            }
            setTrackingActive(sessionUsername, false);
          }
          Toast.show({ content: getGeolocationErrorMessage(error, "实时定位失败") });
        },
        options
      );
    };

    const onMobile = isMobileBrowserLike();
    startWatch(
      onMobile
        ? { enableHighAccuracy: false, maximumAge: 30000, timeout: 20000 }
        : { enableHighAccuracy: true, maximumAge: 0, timeout: 12000 }
    );
  }

  // 停止定位
  function stopTracking() {
    trackingEnabledRef.current = false;
    if (watchIdRef.current !== null && typeof navigator !== "undefined" && navigator.geolocation) {
      navigator.geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }
    watchFallbackRef.current = false;
    setIsStartingTrack(false);
    setTrackingActive(sessionUsername, false);
  }

  // 重置轨迹
  function resetTrack() {
    stopTracking();
    lastAcceptedTrackPointRef.current = null;
    pendingReset.current = ++resetSequence.current;
    try { window.localStorage.setItem(resetStorageKey, "1"); } catch { /* 网络恢复后仍会重试。 */ }
    trackingSyncDirtyRef.current = true;
    resetTrackingState(sessionUsername);
    void flushTrackingSync();
    if (polylineRef.current) {
      polylineRef.current.setMap(null);
      polylineRef.current = null;
    }
    if (markerRef.current) {
      markerRef.current.setMap(null);
      markerRef.current = null;
    }
  }

  // 定位到当前位置
  async function locateMe() {
    if (!ensureAuthenticated("定位并打卡")) {
      return;
    }

    setIsLocating(true);
    setMapRequested(true);
    try {
      const permissionGranted = await requestLocationPermission();
      if (!permissionGranted) {
        setIsLocating(false);
        return;
      }
      const pos = await getCurrentPositionWithFallback();
      const lat = pos.coords.latitude;
      const lon = pos.coords.longitude;
      setTrackingLocation(sessionUsername, lat, lon);
      focusMapOnPosition(lat, lon, 16);
    } catch (error) {
      Toast.show({ content: getGeolocationErrorMessage(error, "定位失败") });
    } finally {
      setIsLocating(false);
    }
  }

  async function submitCheckin(qrContent = scannedQrText) {
    if (!ensureAuthenticated("打卡")) {
      return false;
    }

    if (!canSubmit) {
      Toast.show({ content: "请至少填写景点ID或心情" });
      return false;
    }

    if (submitLock.current || pendingPhotos) return false;
    submitLock.current = true;
    setSubmitting(true);
    try {
      const normalizedQrContent = typeof qrContent === "string" ? qrContent.trim() : "";

      const formData = new FormData();
      if (locationId) {
        formData.append("location_id", locationId);
      }
      if (hasGps) {
        formData.append("gps_lat", gps.lat);
        formData.append("gps_lon", gps.lon);
      }
      formData.append("mood_text", moodText);
      if (normalizedQrContent) {
        formData.append("qr_content", normalizedQrContent);
      }
      for (let index = 0; index < files.length; index += 1) {
        const normalizedFile = await normalizeUploadItemToFile(files[index], index);
        if (!normalizedFile) {
          Toast.show({ content: "照片读取失败，请重新选择后再试" });
          return false;
        }
        formData.append("photos", normalizedFile);
      }

      const result = await createFootprint(formData, getUserToken() || "cookie-session");
      if (!locationId && result?.location_name) {
        Toast.show({ content: `打卡成功，已自动匹配景点：${result.location_name}` });
      } else {
        Toast.show({ content: "打卡成功" });
      }
      setMoodText("");
      setFiles([]);
      setLocationId("");
      setActiveSpot(null);
      setScannedQrText("");
      setScanModalVisible(false);
      clearCheckinDraft(sessionUsername);
      return true;
    } catch (error) {
      if (error?.response?.status === 401) {
        Toast.show({ content: "请先在“我的”页面登录游客账号" });
        return false;
      }
      if (error?.code === "ECONNABORTED") {
        Toast.show({ content: "图片上传超时，请压缩图片或稍后重试" });
        return false;
      }
      if (error?.response?.status === 413) {
        Toast.show({ content: "上传照片过大，单张须小于或等于 12 MiB。" });
        return false;
      }
      Toast.show({ content: error?.response?.data?.detail || "打卡失败，请稍后再试" });
      return false;
    } finally {
      submitLock.current = false;
      setSubmitting(false);
    }
  }

  async function stopScan() {
    const scanner = scannerRef.current;
    if (!scanner) {
      setScanEnabled(false);
      return;
    }

    try {
      await scanner.stop();
    } catch {
      // ignore
    }
    try {
      await scanner.clear();
    } catch {
      // ignore
    }
    scannerRef.current = null;
    if (qrReaderRef.current) {
      qrReaderRef.current.innerHTML = "";
    }
    setScanEnabled(false);
  }

  async function waitForQrReaderReady() {
    await new Promise((resolve) => window.requestAnimationFrame(() => resolve()));
    await new Promise((resolve) => window.requestAnimationFrame(() => resolve()));

    const container = qrReaderRef.current;
    if (!container) {
      throw new Error("二维码容器未挂载");
    }

    if (container.clientWidth === 0 || container.clientHeight === 0) {
      await new Promise((resolve) => window.setTimeout(resolve, 50));
    }

    if (container.clientWidth === 0 || container.clientHeight === 0) {
      throw new Error("二维码容器尺寸无效");
    }
  }

  async function startScan() {
    if (!ensureAuthenticated("扫码打卡")) {
      return;
    }

    if (scanEnabled) {
      await stopScan();
      return;
    }

    if (!window.isSecureContext && !isLocalhostLike(window.location.hostname)) {
      setCameraSupported(false);
      Toast.show({ content: "摄像头需要浏览器认可的安全上下文。请检查 HTTPS 证书是否受信任，或改用 localhost 测试。" });
      return;
    }

    if (!cameraSupported) {
      Toast.show({ content: "当前浏览器不支持摄像头，请改用手动输入景点ID" });
      return;
    }

    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraSupported(false);
      Toast.show({ content: "当前设备不支持摄像头，请改用手动输入景点ID" });
      return;
    }

    if (scanLoading) return;
    setScanLoading(true);
    try {
      const permissionGranted = await requestCameraPermission(() => setCameraSupported(false));
      if (!permissionGranted || disposedRef.current) return;
      const { Html5Qrcode } = await import("html5-qrcode");
      if (disposedRef.current) return;
      setScanEnabled(true);
      await waitForQrReaderReady();

      if (disposedRef.current) {
        return;
      }

      const instance = new Html5Qrcode("qr-reader");
      scannerRef.current = instance;

      let processed = false;
      const onScanSuccess = async (decodedText) => {
        if (processed) return;
        if (disposedRef.current) {
          return;
        }
        const parsedId = parseLocationIdFromText(decodedText);
        if (!parsedId) {
          Toast.show({ content: "二维码内容无效" });
          return;
        }

        processed = true;
        setLocationId(String(parsedId));
        setScannedQrText(decodedText);
        try {
          const location = await fetchLocationById(parsedId);
          setActiveSpot(location);
        } catch {
          setActiveSpot(null);
        }
        setScanModalVisible(true);
        Toast.show({ content: `扫码成功，已识别景点ID: ${parsedId}，可继续填写心情后再确认打卡` });
        await stopScan();
      };

      const scanConfig = { fps: 10, qrbox: { width: 220, height: 220 } };
      const cameraCandidates = [{ facingMode: "environment" }, { facingMode: "user" }];

      try {
        const cameras = await Html5Qrcode.getCameras();
        if (Array.isArray(cameras) && cameras.length > 0) {
          const backCamera = cameras.find((camera) => /back|rear|environment|后置|背面/i.test(camera?.label || ""));
          cameraCandidates.unshift({ deviceId: { exact: (backCamera || cameras[0]).id } });
        }
      } catch {
        // ignore camera enumeration failures and fall back to facingMode
      }

      let started = false;
      let lastError = null;
      for (const cameraOption of cameraCandidates) {
        try {
          await instance.start(cameraOption, scanConfig, onScanSuccess);
          if (disposedRef.current) {
            await instance.stop();
            return;
          }
          started = true;
          break;
        } catch (error) {
          lastError = error;
        }
      }

      if (!started) {
        throw lastError || new Error("未找到可用摄像头");
      }
    } catch (error) {
      console.error("启动扫码失败:", error);
      if (error?.name === "NotAllowedError" || error?.name === "PermissionDeniedError") {
        Toast.show({ content: "请在浏览器弹窗中允许摄像头权限" });
      } else {
        Toast.show({ content: "启动扫码失败，请检查浏览器权限、HTTPS 证书和二维码容器是否已渲染" });
      }
      setScanEnabled(false);
      await stopScan();
    } finally {
      setScanLoading(false);
    }
  }

  return (
    <div className="lake-workspace">
      <header className="lake-heading"><h1>湖畔打卡</h1><p>沿湖记录行走的轨迹，把这一站的风景写进手记。</p></header>
      {!isAuthenticated && <div className="lake-notice">
        <span>登录后即可记录轨迹、扫码和保存打卡。</span>
        <button className="lake-text-link" onClick={() => navigate("/me")}>游客登录 <LucideIcon name="ArrowRight" size={15} /></button>
      </div>}
      <div className="lake-checkin-switch" aria-label="打卡工具">
        <button type="button" aria-controls="checkin-entry" aria-pressed={activeTool === "checkin"} onClick={() => setActiveTool("checkin")}><LucideIcon name="BookOpen" size={17} />景点打卡</button>
        <button type="button" aria-controls="checkin-map" aria-pressed={activeTool === "map"} onClick={() => setActiveTool("map")}><LucideIcon name="Map" size={17} />轨迹地图</button>
      </div>
      <div className="lake-checkin-grid" data-tool={activeTool}>
        <div className="lake-checkin-column" id="checkin-map">
          <section className={`lake-map-frame ${mapFullscreen ? "is-fullscreen" : ""}`} aria-label="环湖地图">
            <div className="lake-map-canvas" ref={mapRef} />
            {!mapLoaded && <div className="lake-map-placeholder">
              <img src="/knowledge-base/locations/nvshen-bay/images/1.jpeg" alt="" />
              <div><LucideIcon name="Map" size={30} />
                <p role="status">{mapError || (mapRequested ? "正在连接地图…" : "环湖地图")}</p>
                {import.meta.env.VITE_AMAP_KEY && (!mapRequested || mapError) &&
                  <button className="lake-map-enable" onClick={() => { setMapRequested(true); setMapAttempt(n => n + 1); }}>
                    {mapRequested ? "重新连接" : "打开地图"}
                  </button>}
              </div>
            </div>}
            {(mapLoaded || mapFullscreen) && <button type="button" className="lake-map-expand" aria-pressed={mapFullscreen}
              onClick={() => setMapFullscreen(value => !value)}>{mapFullscreen ? "退出全屏" : "全屏查看"}</button>}
          </section>
          <section className="lake-panel">
            <div className="lake-panel-head"><h2><LucideIcon name="Navigation" size={20}/>实时轨迹</h2>
              <span className="lake-tag">{tracking ? "记录中" : "未记录"}</span></div>
            <p className="lake-helper">{trackPoints.length ? `已记录 ${trackPoints.length} 个定位点` : "开启定位后，行走路线会随位置更新。"}</p>
            {trackingUpdatedAt && trackPoints.length > 0 && <p className="lake-helper">最近更新 {new Date(trackingUpdatedAt).toLocaleString("zh-CN")}</p>}
            <div className="lake-tool-actions">
              <ButtonComponent loading={isStartingTrack} disabled={!isAuthenticated} onClick={tracking ? stopTracking : startTracking}>
                {tracking ? "停止记录" : "开始记录"}</ButtonComponent>
              <ButtonComponent variant="secondary" loading={isLocating} disabled={!isAuthenticated} onClick={locateMe}>定位当前位置</ButtonComponent>
              <button className="lake-text-link" disabled={!isAuthenticated || !trackPoints.length}
                onClick={() => Modal.confirm({ title: "清空轨迹？", content: "已记录的定位点将被清空。", confirmText: "清空", cancelText: "取消", onConfirm: resetTrack })}>清空轨迹</button>
            </div>
            {hasGps && <p className="lake-helper">当前位置 {Number(gps.lat).toFixed(4)}° N · {Number(gps.lon).toFixed(4)}° E</p>}
          </section>
        </div>
        <div className="lake-checkin-column" id="checkin-entry">
          <section className="lake-panel">
            <div className="lake-panel-head"><h2><LucideIcon name="QrCode" size={20}/>识别景点</h2></div>
            <p className="lake-helper">扫描现场景点二维码，或手动填写景点编号。</p>
            <div className="lake-scan-fields">
              <GlassInput aria-label="景点编号" placeholder="景点编号（选填）" inputMode="numeric" value={locationId}
                disabled={!isAuthenticated} onChange={(value) => { setLocationId(value.trim()); setActiveSpot(null); setScannedQrText(""); }} />
              <ButtonComponent variant="secondary" loading={scanLoading} disabled={!isAuthenticated} onClick={startScan}>{scanEnabled ? "关闭扫码" : "扫码识别"}</ButtonComponent>
            </div>
            {locationId && !validLocation && <p className="lake-error" role="status">请输入有效的正整数景点编号。</p>}
            <div id="qr-reader" ref={qrReaderRef} hidden={!scanEnabled && !scanLoading} />
            {activeSpot && <p className="lake-helper">{activeSpot.name} · {activeSpot.description}</p>}
            {(!cameraSupported || ipHttpAccess) && <p className="lake-helper">摄像头与定位需要 HTTPS 或 localhost；也可手动填写景点编号。</p>}
          </section>
          <section className="lake-panel">
            <div className="lake-panel-head"><h2><LucideIcon name="BookOpen" size={20}/>写下这一站</h2></div>
            <label className="lake-label" htmlFor="checkin-mood">旅行手记</label>
            <textarea id="checkin-mood" rows={3} placeholder="此刻的湖畔，是什么模样？" value={moodText}
              onChange={event => setMoodText(event.target.value)} disabled={!isAuthenticated} />
            <div className="lake-label">随行照片 <small>最多 9 张</small></div>
            <ImageUploader value={files} onChange={setFiles} disableUpload={!isAuthenticated || submitting} showUpload={isAuthenticated}
              deletable={isAuthenticated && !submitting} maxCount={9}
              accept="image/*,.heic,.heif"
              beforeUpload={async file => {
                setPhotoError("");
                setPendingPhotos(count => count + 1);
                try { return await compressImageFile(file); }
                catch (error) { setPhotoError(error.message || "照片处理失败，请重新选择。"); return null; }
                finally { setPendingPhotos(count => count - 1); }
              }}
              upload={async file => {
                setPendingPhotos(count => count + 1);
                try { return { url: await fileToDataUrl(file), file }; }
                catch (error) { setPhotoError("照片读取失败，请重新选择。"); throw error; }
                finally { setPendingPhotos(count => count - 1); }
              }} />
            {pendingPhotos > 0 && <p role="status" className="lake-helper">正在准备照片…</p>}
            {photoError && <p role="alert" className="lake-error">{photoError}</p>}
            <ButtonComponent className="lake-save-button" disabled={!isAuthenticated || !canSubmit || pendingPhotos > 0} loading={submitting} onClick={() => void submitCheckin()}>保存打卡</ButtonComponent>
          </section>
        </div>
      </div>
      <Modal
        className="checkin-modal"
        visible={scanModalVisible}
        content={
          <div className="checkin-modal-content">
            <div className="checkin-modal-title text-base font-semibold">{activeSpot?.name || "当前景点"}</div>
            {activeSpot?.qr_code_url ? <img src={buildAssetUrl(activeSpot.qr_code_url)} alt="景点二维码" className="w-full rounded-xl mt-2" /> : null}
            <div className="checkin-modal-desc text-sm mt-2">{activeSpot?.description || "已识别景点，请继续填写心情、照片后再确认打卡。"}</div>
            <div className="checkin-modal-meta text-xs mt-3">分类：{activeSpot?.category || "景点"}</div>
          </div>
        }
        closeOnMaskClick
        onClose={() => setScanModalVisible(false)}
        actions={[
          { key: "later", text: "继续填写", onClick: () => setScanModalVisible(false) },
          { key: "checkin", text: "确认打卡", primary: true, onClick: () => void submitCheckin(scannedQrText) },
        ]}
      />
    </div>
  );
}
