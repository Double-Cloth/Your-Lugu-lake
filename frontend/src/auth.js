const USER_SESSION_MARKER_KEY = "lugu_user_session_active";

const USER_SESSION_NAME_KEY = "lugu_user_session_name";

let userSessionActive = false;
let userNameMemory = "";
let adminSessionActive = false;
let adminNameMemory = "";

function getWindow() {
  return typeof window !== "undefined" ? window : null;
}

function normalizeText(value) {
  if (typeof value !== "string") return "";
  const next = value.trim();
  if (!next || next === "null" || next === "undefined") return "";
  return next;
}

function readStorageValue(key) {
  try {
    return getWindow()?.localStorage.getItem(key) || "";
  } catch {
    return "";
  }
}

function writeStorageValue(key, value) {
  try {
    const storage = getWindow()?.localStorage;
    if (value) storage?.setItem(key, value);
    else storage?.removeItem(key);
  } catch {
    // 隐私模式或存储已满时，当前页面仍可使用内存中的会话。
  }
}

// Cookie 在同一浏览器的标签间共享，其他标签切换账号时同步草稿所有者。
getWindow()?.addEventListener?.("storage", (event) => {
  if (event.key !== null && event.key !== USER_SESSION_MARKER_KEY && event.key !== USER_SESSION_NAME_KEY) return;
  const active = readStorageValue(USER_SESSION_MARKER_KEY) === "1";
  const username = active ? normalizeText(readStorageValue(USER_SESSION_NAME_KEY)) : "";
  if (active === userSessionActive && username === userNameMemory) return;
  userSessionActive = active;
  userNameMemory = username;
  getWindow().dispatchEvent(new Event("lugu:user-session-changed"));
});

function decodeUriSafe(value) {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function getPathname() {
  const win = getWindow();
  return win?.location?.pathname || "";
}

function readUsernameFromPath() {
  const match = getPathname().match(/^\/me\/([^/]+)$/);
  if (!match?.[1]) return "";
  return normalizeText(decodeUriSafe(match[1]));
}

function readAdminNameFromPath() {
  const pathname = getPathname();
  if (pathname === "/admin/login") return "";
  const match = pathname.match(/^\/admin\/([^/]+)$/);
  if (!match?.[1]) return "";
  return normalizeText(decodeUriSafe(match[1]));
}

function isAdminSessionPath() {
  const pathname = getPathname();
  return pathname === "/admin" || /^\/admin\/[^/]+$/.test(pathname);
}

function sessionMarker(active) {
  return active ? "cookie-session" : "";
}

export function setUserSession(_token, username) {
  clearAdminSession();
  userSessionActive = true;
  userNameMemory = normalizeText(username) || userNameMemory || readUsernameFromPath();
  writeStorageValue(USER_SESSION_NAME_KEY, userNameMemory);
  writeStorageValue(USER_SESSION_MARKER_KEY, "1");
}

export function clearUserSession() {
  userSessionActive = false;
  userNameMemory = "";
  writeStorageValue(USER_SESSION_MARKER_KEY, "");
  writeStorageValue(USER_SESSION_NAME_KEY, "");
}

export function hasUserSession() {
  if (userSessionActive) return true;
  const restored = readStorageValue(USER_SESSION_MARKER_KEY) === "1";
  userSessionActive = restored;
  return restored;
}

export function getUserSessionToken() {
  return sessionMarker(hasUserSession());
}

export function getUserSessionUsername() {
  if (!hasUserSession()) return "";
  if (!userNameMemory) userNameMemory = normalizeText(readStorageValue(USER_SESSION_NAME_KEY));
  return userNameMemory;
}

export function withUserSessionPath(path) {
  return path;
}

export function buildUserProfilePath() {
  const username = getUserSessionUsername();
  return username ? `/me/${encodeURIComponent(username)}` : "/me";
}

export function setAdminSession(_token, username) {
  clearUserSession();
  adminSessionActive = true;
  const normalizedUsername = normalizeText(username);
  if (normalizedUsername) {
    adminNameMemory = normalizedUsername;
    return;
  }
  const fromPath = readAdminNameFromPath();
  if (fromPath) {
    adminNameMemory = fromPath;
  }
}

export function clearAdminSession() {
  adminSessionActive = false;
  adminNameMemory = "";
}

export function getAdminSessionToken() {
  return sessionMarker(adminSessionActive || isAdminSessionPath());
}

export function getAdminSessionUsername() {
  if (adminNameMemory) return adminNameMemory;
  const fromPath = readAdminNameFromPath();
  if (fromPath) {
    adminNameMemory = fromPath;
  }
  return adminNameMemory;
}

export function withAdminSessionPath(path) {
  return path;
}

export function buildAdminDashboardPath() {
  const username = getAdminSessionUsername();
  return username ? `/admin/${encodeURIComponent(username)}` : "/admin";
}
