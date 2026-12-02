import axios from "axios";
import {
  getAdminSessionToken,
  getUserSessionToken,
} from "./auth";

function resolveApiBaseUrl(rawValue) {
  const configuredValue = String(rawValue || "").trim();
  if (!configuredValue) {
    return "";
  }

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

const resolvedApiBaseUrl = resolveApiBaseUrl(import.meta.env.VITE_API_BASE_URL || "");

const api = axios.create({
  baseURL: resolvedApiBaseUrl,
  timeout: 15000,
  withCredentials: true,
  headers: {
    "Content-Type": "application/json",
  },
});

const API_BASE = resolvedApiBaseUrl;
const CSRF_COOKIE_NAME = import.meta.env.VITE_CSRF_COOKIE_NAME || "lugu_csrf_token";
const CSRF_HEADER_NAME = import.meta.env.VITE_CSRF_HEADER_NAME || "X-CSRF-Token";
const PASSWORD_CIPHER_PREFIX = "enc:rsa_oaep_sha256:";

let passwordPublicKeyCache = null;
let passwordPublicKeyFetchedAt = 0;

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

function arrayBufferToBase64(buffer) {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  for (let i = 0; i < bytes.byteLength; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function pemToArrayBuffer(pem) {
  const body = String(pem || "")
    .replace(/-----BEGIN PUBLIC KEY-----/g, "")
    .replace(/-----END PUBLIC KEY-----/g, "")
    .replace(/\s+/g, "");
  const binary = atob(body);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

async function fetchPasswordPublicKeyConfig() {
  const now = Date.now();
  if (passwordPublicKeyCache && now - passwordPublicKeyFetchedAt < 5 * 60 * 1000) {
    return passwordPublicKeyCache;
  }

  const { data } = await api.get("/api/auth/password-public-key");
  passwordPublicKeyCache = data;
  passwordPublicKeyFetchedAt = now;
  return data;
}

async function encryptPasswordTransport(password) {
  const plain = typeof password === "string" ? password : "";
  if (!plain || plain.startsWith(PASSWORD_CIPHER_PREFIX)) {
    return plain;
  }

  const keyConfig = await fetchPasswordPublicKeyConfig();
  if (!keyConfig?.enabled || !keyConfig?.public_key) {
    return plain;
  }

  const subtle = globalThis?.crypto?.subtle;
  if (!subtle) {
    return plain;
  }

  try {
    const keyData = pemToArrayBuffer(keyConfig.public_key);
    const publicKey = await subtle.importKey(
      "spki",
      keyData,
      { name: "RSA-OAEP", hash: "SHA-256" },
      false,
      ["encrypt"]
    );

    const encoded = new TextEncoder().encode(plain);
    const encrypted = await subtle.encrypt({ name: "RSA-OAEP" }, publicKey, encoded);
    const cipherB64 = arrayBufferToBase64(encrypted);
    return `${PASSWORD_CIPHER_PREFIX}${cipherB64}`;
  } catch {
    return plain;
  }
}

api.interceptors.request.use((config) => {
  const method = String(config.method || "get").toUpperCase();
  if (!["POST", "PUT", "PATCH", "DELETE"].includes(method)) {
    return config;
  }

  const csrfToken = readCookieValue(CSRF_COOKIE_NAME);
  if (!csrfToken) {
    return config;
  }

  config.headers = config.headers || {};
  config.headers[CSRF_HEADER_NAME] = csrfToken;
  return config;
});

export function getUserToken() {
  return getUserSessionToken();
}

export function getAdminToken() {
  return getAdminSessionToken();
}

function authHeader(token) {
  const normalized = typeof token === "string" ? token.trim() : "";
  const isLikelyJwt = /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(normalized);
  return isLikelyJwt ? { Authorization: `Bearer ${normalized}` } : {};
}

export function buildAssetUrl(path) {
  if (!path) return "";
  if (/^https?:\/\//i.test(path)) return path;
  return `${API_BASE}${path.startsWith("/") ? path : `/${path}`}`;
}

export async function fetchLocations() {
  const { data } = await api.get("/api/locations");
  return data;
}

export async function fetchLocationById(id) {
  const { data } = await api.get(`/api/locations/${id}`);
  return data;
}

const pendingKnowledgeRequests = new Map();

function readKnowledgeJson(relativePath) {
  const url = `/knowledge-base/${relativePath}`;
  if (pendingKnowledgeRequests.has(url)) return pendingKnowledgeRequests.get(url);

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10000);
  const request = fetch(url, { signal: controller.signal })
    .then((response) => response.ok ? response.json() : null)
    .catch(() => null)
    .finally(() => {
      clearTimeout(timer);
      pendingKnowledgeRequests.delete(url);
    });
  pendingKnowledgeRequests.set(url, request);
  return request;
}

function validSlug(slug) {
  return typeof slug === "string" && /^[\p{L}\p{N}_-]+$/u.test(slug);
}

export async function fetchKnowledgeBaseLocationFromAPI(slug) {
  if (!validSlug(slug)) return null;
  try {
    const { data } = await api.get(`/api/locations/knowledge-base/${encodeURIComponent(slug)}`);
    return data;
  } catch {
    return null;
  }
}

export async function fetchKnowledgeBaseLocationBySlug(slug) {
  if (!validSlug(slug)) return null;
  const info = await readKnowledgeJson(`locations/${encodeURIComponent(slug)}/info.json`);
  return info || fetchKnowledgeBaseLocationFromAPI(slug);
}

export function knowledgeBaseImageUrls(slug, info) {
  if (!validSlug(slug) || !Array.isArray(info?.images?.files)) return [];
  const segments = String(info.images.basePath || "images").split("/").filter(Boolean);
  if (segments.some((segment) => segment === "." || segment === ".." || segment.includes("\\"))) return [];
  const prefix = ["", "knowledge-base", "locations", slug, ...segments].map(encodeURIComponent).join("/");
  return info.images.files
    .filter((file) => typeof file === "string" && file.trim() && !/[/\\]/.test(file) && file !== "." && file !== "..")
    .map((file) => `${prefix}/${encodeURIComponent(file)}`);
}

export async function fetchKnowledgeBaseLocationImages(slug) {
  return knowledgeBaseImageUrls(slug, await fetchKnowledgeBaseLocationBySlug(slug));
}

export function fetchKnowledgeBaseCommonConfig() {
  return readKnowledgeJson("common/config.json");
}

export function fetchKnowledgeBaseOverview() {
  return readKnowledgeJson("common/overview.json");
}

export async function fetchKnowledgeBaseCommonPage(pageSlug) {
  if (!validSlug(pageSlug)) return null;
  const slug = encodeURIComponent(pageSlug);
  return (await readKnowledgeJson(`common/pages/${slug}.json`)) || readKnowledgeJson(`common/${slug}.json`);
}

export async function fetchKnowledgeBaseCommonModule(relativePath) {
  if (!relativePath) return null;
  return readKnowledgeJson(`common/pages/${relativePath}`);
}

async function fetchLocationIndexEntries() {
  const index = await readKnowledgeJson("locations/index.json");
  if (Array.isArray(index?.locations)) return index.locations;
  try {
    const { data } = await api.get("/api/locations/knowledge-base/index");
    return Array.isArray(data?.locations) ? data.locations : [];
  } catch {
    return [];
  }
}

async function detailForEntry(entry) {
  if (!entry || !validSlug(entry.slug)) return null;
  // 构建和开发服务器均输出带详情的索引，旧版文件及后端索引按原路径补全。
  if (typeof entry.description === "string") return entry;
  const detail = await fetchKnowledgeBaseLocationBySlug(entry.slug);
  return detail ? { ...detail, ...entry } : null;
}

export async function fetchKnowledgeBaseLocationsIndex() {
  const entries = await fetchLocationIndexEntries();
  return (await Promise.all(entries.map(detailForEntry))).filter(Boolean);
}

export async function fetchLocationDetail(idOrSlug) {
  const ref = String(idOrSlug ?? "").trim();
  if (!/^\d+$/.test(ref)) {
    const item = await fetchKnowledgeBaseLocationBySlug(ref);
    return item ? { ...item, slug: ref, database_id: null, _source: "knowledge-base" } : null;
  }

  // 扫码入口使用数据库自增 ID，历史知识库 ID 可能与其重号。用名称关联内容。
  const [databaseItem, entries] = await Promise.all([
    fetchLocationById(ref).catch(() => null),
    fetchLocationIndexEntries(),
  ]);
  const entry = databaseItem
    ? entries.find((item) => item?.name === databaseItem.name)
    : entries.find((item) => Number(item?.id) === Number(ref));
  const detail = await detailForEntry(entry);
  if (databaseItem) {
    return { ...databaseItem, ...detail, id: databaseItem.id, database_id: databaseItem.id, _source: detail ? "hybrid" : "database" };
  }
  return detail ? { ...detail, database_id: null, _source: "knowledge-base" } : null;
}

export async function registerUser(payload) {
  if (!payload || !payload.username || !payload.password) {
    throw new Error("Username and password are required");
  }
  try {
    const encryptedPassword = await encryptPasswordTransport(String(payload.password));
    const { data } = await api.post("/api/auth/register", {
      username: String(payload.username).trim(),
      password: encryptedPassword,
    });
    return data;
  } catch (error) {
    console.error("Register error:", error.response?.status, error.response?.data);
    // 提取可读的错误消息
    const errorMsg = extractErrorMessage(error);
    const newError = new Error(errorMsg);
    newError.response = error.response;
    throw newError;
  }
}

export async function loginUser(payload) {
  if (!payload || !payload.username || !payload.password) {
    throw new Error("Username and password are required");
  }
  try {
    const encryptedPassword = await encryptPasswordTransport(String(payload.password));
    const { data } = await api.post("/api/auth/login", {
      username: String(payload.username).trim(),
      password: encryptedPassword,
    });
    return data;
  } catch (error) {
    console.error("Login error:", error.response?.status, error.response?.data);
    // 提取可读的错误消息
    const errorMsg = extractErrorMessage(error);
    const newError = new Error(errorMsg);
    newError.response = error.response;
    throw newError;
  }
}

export async function logoutSession() {
  await api.post("/api/auth/logout");
}

/**
 * 从 API 错误响应中提取可读的错误消息
 */
function extractErrorMessage(error) {
  // 如果是 FastAPI Pydantic 验证错误
  const detail = error?.response?.data?.detail;
  
  if (Array.isArray(detail)) {
    // 多个验证错误：[{loc, msg, type, ...}, ...]
    const messages = detail.map(err => {
      const field = Array.isArray(err.loc) ? err.loc[err.loc.length - 1] : 'field';
      return `${field}: ${err.msg}`;
    });
    return messages.join('; ') || '请求格式错误';
  }
  
  if (typeof detail === 'string') {
    // 单个错误消息
    return detail;
  }
  
  // 其他错误格式
  return error?.message || '请求失败，请重试';
}

export async function fetchCurrentUser(token) {
  try {
    const { data } = await api.get("/api/auth/me", {
      headers: authHeader(token),
    });
    return data;
  } catch (error) {
    if (error?.response?.status === 401) {
      return null;
    }
    throw error;
  }
}

export async function updateCurrentUser(payload, token) {
  const nextPayload = { ...payload };
  if (typeof nextPayload.password === "string" && nextPayload.password) {
    nextPayload.password = await encryptPasswordTransport(nextPayload.password);
  }

  const { data } = await api.put("/api/auth/me", nextPayload, {
    headers: authHeader(token),
  });
  return data;
}

export async function fetchTrackingState() {
  const { data } = await api.get("/api/tracking/me");
  return data;
}

export async function saveTrackingState(payload) {
  const { data } = await api.put("/api/tracking/me", payload);
  return data;
}

export async function generateRoute(payload, token) {
  const { data } = await api.post("/api/routes/generate", payload, {
    headers: authHeader(token),
    timeout: 45000,
  });
  return data;
}

export async function createFootprint(formData, token) {
  const { data } = await api.post("/api/footprints", formData, {
    headers: {
      ...authHeader(token),
      "Content-Type": "multipart/form-data",
    },
    timeout: 120000,
  });
  return data;
}

export async function fetchMyFootprints(token) {
  const { data } = await api.get("/api/footprints/me", {
    headers: authHeader(token),
  });
  return data;
}

export async function fetchMyRoutes(token) {
  const { data } = await api.get("/api/routes/my", {
    headers: authHeader(token),
  });
  return Array.isArray(data?.routes) ? data.routes : [];
}

export async function deleteRoute(routeId, token) {
  await api.delete(`/api/routes/${routeId}`, {
    headers: authHeader(token),
  });
}

export async function fetchAdminStats(token) {
  const { data } = await api.get("/api/admin/stats", {
    headers: authHeader(token),
  });
  return data;
}

export async function createAdminLocation(payload, token) {
  const { data } = await api.post("/api/admin/locations", payload, {
    headers: authHeader(token),
  });
  return data;
}

export async function updateAdminLocation(locationId, payload, token) {
  const { data } = await api.put(`/api/admin/locations/${locationId}`, payload, {
    headers: authHeader(token),
  });
  return data;
}

export async function deleteAdminLocation(locationId, token, kbSlug = "") {
  const { data } = await api.delete(`/api/admin/locations/${locationId}`, {
    params: kbSlug ? { kb_slug: kbSlug } : undefined,
    headers: authHeader(token),
  });
  return data;
}

export async function generateLocationQr(locationId, token) {
  const { data } = await api.post(`/api/admin/qrcodes/generate/${locationId}`, {}, {
    headers: authHeader(token),
  });
  return data;
}

export async function generateQrcodesFromKnowledgeBase(token) {
  const { data } = await api.post("/api/admin/qrcodes/generate-from-knowledge-base", {}, {
    headers: authHeader(token),
  });
  return data;
}

export async function sceneChat(message, systemPrompt, token, sceneContext = null, sessionKey = null) {
  const { data } = await api.post("/api/routes/chat", 
    {
      message,
      system_prompt: systemPrompt,
      scene_context: sceneContext,
      session_key: sessionKey,
    },
    {
      headers: authHeader(token),
      timeout: 135000,
    }
  );
  return data;
}

export async function fetchChatHistory(token) {
  try {
    const { data } = await api.get("/api/routes/chat/history", {
      headers: authHeader(token),
    });
    return data;
  } catch (error) {
    if (error?.response?.status === 401) {
      return { sessions: [] };
    }
    throw error;
  }
}

export async function deleteChatSession(sessionKey, token) {
  await api.delete(`/api/routes/chat/history/${sessionKey}`, {
    headers: authHeader(token),
  });
}

export async function downloadQrcodeZip(token) {
  const response = await api.get("/api/admin/qrcodes/batch-export", {
    headers: authHeader(token),
    responseType: "blob",
  });
  return response.data;
}

// ==================== 游客管理 ====================
export async function fetchAdminUsers(token, page = 1, perPage = 20, search = "", role = "") {
  const params = { page, per_page: perPage, search };
  if (role) {
    params.role = role;
  }
  const { data } = await api.get("/api/admin/users", {
    params,
    headers: authHeader(token),
  });
  return data;
}

export async function fetchAdminUserDetail(userId, token) {
  const { data } = await api.get(`/api/admin/users/${userId}`, {
    headers: authHeader(token),
  });
  return data;
}

export async function deleteAdminUser(userId, token) {
  const { data } = await api.delete(`/api/admin/users/${userId}`, {
    headers: authHeader(token),
  });
  return data;
}

export async function updateAdminUser(userId, payload, token) {
  const { data } = await api.put(`/api/admin/users/${userId}`, payload, {
    headers: authHeader(token),
  });
  return data;
}

export async function resetAdminUserPassword(userId, payload, token) {
  const { data } = await api.post(`/api/admin/users/${userId}/reset-password`, payload, {
    headers: authHeader(token),
  });
  return data;
}

// ==================== 打卡记录 ====================
export async function fetchAdminFootprints(token, page = 1, perPage = 20, filters = {}) {
  const { data } = await api.get("/api/admin/footprints", {
    params: { page, per_page: perPage, ...filters },
    headers: authHeader(token),
  });
  return data;
}

export async function fetchFootprintStats(token) {
  const { data } = await api.get("/api/admin/footprints/stats", {
    headers: authHeader(token),
  });
  return data;
}

export async function deleteAdminFootprint(footprintId, token) {
  const { data } = await api.delete(`/api/admin/footprints/${footprintId}`, {
    headers: authHeader(token),
  });
  return data;
}

// ==================== 二维码管理 ====================
export async function fetchAdminQrcodes(token, page = 1, perPage = 20, filters = {}) {
  const { data } = await api.get("/api/admin/qrcodes", {
    params: { page, per_page: perPage, ...filters },
    headers: authHeader(token),
  });
  return data;
}

export async function updateAdminQrcode(qrcodeId, payload, token) {
  const { data } = await api.put(`/api/admin/qrcodes/${qrcodeId}`, payload, {
    headers: authHeader(token),
  });
  return data;
}

export async function regenerateAdminQrcode(qrcodeId, token) {
  const { data } = await api.post(`/api/admin/qrcodes/${qrcodeId}/regenerate`, {}, {
    headers: authHeader(token),
  });
  return data;
}

export async function regenerateAllAdminQrcodes(token) {
  const { data } = await api.post("/api/admin/qrcodes/regenerate-all", {}, {
    headers: authHeader(token),
  });
  return data;
}

export async function fetchKnowledgeBaseHotels() {
  const data = await readKnowledgeJson("hotels/index.json");
  return Array.isArray(data?.hotels) ? data.hotels : [];
}

export async function fetchKnowledgeBaseNearbySpots() {
  const data = await readKnowledgeJson("nearby-spots/index.json");
  return Array.isArray(data?.spots) ? data.spots : [];
}

export async function importLocationsFromFile(file, token) {
  const formData = new FormData();
  formData.append("file", file);
  
  const response = await api.post("/api/admin/locations/import-from-file", formData, {
    headers: {
      ...authHeader(token),
      "Content-Type": "multipart/form-data",
    },
    timeout: 60000,
  });
  
  return response.data;
}

export default api;
