// @ts-nocheck
import { useEffect, useState, useRef } from "react";
import { Input, Popup, Selector, Toast, Tabs } from "antd-mobile";
import { useNavigate } from "react-router-dom";
import "../../traveler-tools.css";
import { CardComponent, ButtonComponent, GlassInput } from "../../components/SharedUI";
import LucideIcon from "../../components/LucideIcon";

import {
	buildAssetUrl,
	createAdminLocation,
	deleteAdminLocation,
	deleteAdminUser,
	downloadQrcodeZip,
	fetchAdminStats,
	fetchAdminUserDetail,
	fetchLocations,
	fetchKnowledgeBaseLocationsIndex,
	getAdminToken,
	generateLocationQr,
	generateQrcodesFromKnowledgeBase,
	logoutSession,
	updateAdminLocation,
	updateAdminUser,
	resetAdminUserPassword,
	fetchAdminUsers,
	fetchAdminFootprints,
	fetchFootprintStats,
	fetchAdminQrcodes,
	regenerateAdminQrcode,
	regenerateAllAdminQrcodes,
} from "../../api";
import { clearAdminSession } from "../../auth";

const categoryOptions = [
	{ label: "人文文化", value: "culture" },
	{ label: "自然风光", value: "nature" },
];

function isValidCoordinatePair(lat, lon) {
	if (lat == null || lon == null || String(lat).trim() === "" || String(lon).trim() === "") {
		return false;
	}
	const latitude = Number(lat);
	const longitude = Number(lon);
	if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
		return false;
	}
	if (latitude === 0 && longitude === 0) {
		return false;
	}
	return latitude >= -90 && latitude <= 90 && longitude >= -180 && longitude <= 180;
}

function getMapLinks(lat, lon) {
	if (!isValidCoordinatePair(lat, lon)) {
		return { staticMapUrl: "", webMapUrl: "", tileUrl: "" };
	}

	const latitude = Number(lat);
	const longitude = Number(lon);

	return { webMapUrl: `https://www.openstreetmap.org/?mlat=${latitude}&mlon=${longitude}#map=13/${latitude}/${longitude}` };
}

const LOCATION_FILTER_STORAGE_KEY = "admin_location_filters_v1";

export default function AdminDashboardPage() {
	const [stats, setStats] = useState(null);
	const [locations, setLocations] = useState([]);
	const [knowledgeBaseLocations, setKnowledgeBaseLocations] = useState([]);
	const [editVisible, setEditVisible] = useState(false);
	const [editingId, setEditingId] = useState(null);
	const [activeTab, setActiveTab] = useState("overview");
	const [users, setUsers] = useState([]);
	const [userSearch, setUserSearch] = useState("");
	const [appliedSearch, setAppliedSearch] = useState("");
	const [page, setPage] = useState(1);
	const [listTotal, setListTotal] = useState(0);
	const [listLoading, setListLoading] = useState(false);
	const [listError, setListError] = useState("");
	const [userRoleFilter, setUserRoleFilter] = useState("");
	const [locationSearch, setLocationSearch] = useState("");
	const [locationCategoryFilter, setLocationCategoryFilter] = useState("");
	const [locationStatusFilter, setLocationStatusFilter] = useState("all");
	const [locationQrFilter, setLocationQrFilter] = useState("all");
	const [locationSortBy, setLocationSortBy] = useState("name-asc");
	const [userDetailVisible, setUserDetailVisible] = useState(false);
	const [selectedUserDetail, setSelectedUserDetail] = useState(null);
	const [selectedUserForOps, setSelectedUserForOps] = useState(null);
	const [newPasswordInput, setNewPasswordInput] = useState("");
	const [generatedPassword, setGeneratedPassword] = useState("");
	const [footprints, setFootprints] = useState([]);
	const [qrcodes, setQrcodes] = useState([]);
	const [loading, setLoading] = useState(true);
	const [loggingOut, setLoggingOut] = useState(false);
	const [loadError, setLoadError] = useState("");
	const listRequest = useRef(0);
	const [footprintStats, setFootprintStats] = useState(null);
	const [selectedCreateKbSlug, setSelectedCreateKbSlug] = useState("");
	const [editForm, setEditForm] = useState({
		name: "",
		description: "",
		audio_url: "",
		latitude: "",
		longitude: "",
		category: "culture",
		qr_code_url: "",
	});
	const navigate = useNavigate();

	const editMap = getMapLinks(editForm.latitude, editForm.longitude);
	const selectedCreateKbLocation = (knowledgeBaseLocations || []).find((item) => item.slug === selectedCreateKbSlug) || null;
	const createKbMap = getMapLinks(selectedCreateKbLocation?.latitude, selectedCreateKbLocation?.longitude);

	function validateLocationPayload(payload) {
		if (!payload.name?.trim()) {
			return "景点名称不能为空";
		}
		if (!payload.description?.trim()) {
			return "景点介绍不能为空";
		}
		if (!payload.category?.trim()) {
			return "景点类别不能为空";
		}

		const latitude = Number(payload.latitude);
		const longitude = Number(payload.longitude);
		if (!String(payload.latitude).trim() || !String(payload.longitude).trim() || !Number.isFinite(latitude) || !Number.isFinite(longitude)) {
			return "经纬度必须是数字";
		}
		if (latitude < -90 || latitude > 90) {
			return "纬度必须在 -90 到 90 之间";
		}
		if (longitude < -180 || longitude > 180) {
			return "经度必须在 -180 到 180 之间";
		}

		if (payload.audio_url && !/^https?:\/\//.test(payload.audio_url)) {
			return "音频链接需以 http:// 或 https:// 开头";
		}

		return "";
	}

	async function loadDashboard(token) {
		try {
			setLoading(true);
			setLoadError("");
			const results = await Promise.allSettled([
				fetchAdminStats(token),
				fetchLocations(),
				fetchKnowledgeBaseLocationsIndex(),
				fetchFootprintStats(token),
			]);

			const [statsRes, locsRes, kbLocsRes, statsFootprintRes] = results;

			if (statsRes.status === "rejected" && [401, 403].includes(statsRes.reason?.response?.status)) {
				clearAdminSession();
				navigate("/admin/login", { replace: true });
				return;
			}
			if (results.some(result => result.status === "rejected")) setLoadError("部分管理数据加载失败，可以重新连接。");
			if (statsRes.status === "fulfilled") setStats(statsRes.value);
			if (locsRes.status === "fulfilled") setLocations(Array.isArray(locsRes.value) ? locsRes.value : []);
			if (kbLocsRes.status === "fulfilled") {
				const kbList = Array.isArray(kbLocsRes.value) ? kbLocsRes.value : [];
				setKnowledgeBaseLocations(kbList);
				if (!selectedCreateKbSlug && kbList.length > 0) {
					setSelectedCreateKbSlug(kbList[0].slug || "");
				}
			}
			if (statsFootprintRes.status === "fulfilled") setFootprintStats(statsFootprintRes.value);
			if (["users", "footprints", "qrcodes"].includes(activeTab)) await loadList(token);
		} finally {
			setLoading(false);
		}
	}

	async function loadList(token) {
		const request = ++listRequest.current;
		setListLoading(true);
		setListError("");
		try {
			const result = activeTab === "users" ? await fetchAdminUsers(token, page, 20, appliedSearch, userRoleFilter)
				: activeTab === "footprints" ? await fetchAdminFootprints(token, page, 20) : await fetchAdminQrcodes(token, page, 20);
			if (request !== listRequest.current) return;
			const total = Number(result?.total) || 0;
			setListTotal(total);
			const lastPage = Math.max(1, Math.ceil(total / 20));
			if (page > lastPage) { setPage(lastPage); return; }
			const rows = Array.isArray(result?.data) ? result.data : [];
			if (activeTab === "users") setUsers(rows);
			else if (activeTab === "footprints") setFootprints(rows);
			else setQrcodes(rows);
		} catch {
			if (request === listRequest.current) setListError("列表暂时无法加载。");
		} finally {
			if (request === listRequest.current) setListLoading(false);
		}
	}

	useEffect(() => {
		const token = getAdminToken();
		if (!token) {
			navigate("/admin/login", { replace: true });
			return;
		}

		loadDashboard(token);
	}, [navigate]);

	useEffect(() => {
		if (typeof window === "undefined") return;
		try {
			const raw = window.localStorage.getItem(LOCATION_FILTER_STORAGE_KEY);
			if (!raw) return;
			const saved = JSON.parse(raw);
			if (typeof saved?.locationSearch === "string") setLocationSearch(saved.locationSearch);
			if (typeof saved?.locationCategoryFilter === "string") setLocationCategoryFilter(saved.locationCategoryFilter);
			if (typeof saved?.locationStatusFilter === "string") setLocationStatusFilter(saved.locationStatusFilter);
			if (typeof saved?.locationQrFilter === "string") setLocationQrFilter(saved.locationQrFilter);
			if (typeof saved?.locationSortBy === "string") setLocationSortBy(saved.locationSortBy);
		} catch {
			// ignore invalid local cache
		}
	}, []);

	useEffect(() => {
		if (typeof window === "undefined") return;
		const payload = {
			locationSearch,
			locationCategoryFilter,
			locationStatusFilter,
			locationQrFilter,
			locationSortBy,
		};
		try { window.localStorage.setItem(LOCATION_FILTER_STORAGE_KEY, JSON.stringify(payload)); } catch { /* 存储不可用时仍可使用筛选。 */ }
	}, [locationSearch, locationCategoryFilter, locationStatusFilter, locationQrFilter, locationSortBy]);

	useEffect(() => {
		const token = getAdminToken();
		if (!token || !["users", "footprints", "qrcodes"].includes(activeTab)) return;
		void loadList(token);
		return () => { listRequest.current += 1; };
	}, [activeTab, page, appliedSearch, userRoleFilter]);

	async function logout() {
		if (loggingOut) return;
		setLoggingOut(true);
		try {
			await logoutSession();
		} catch (error) {
			if (error?.response?.status !== 401) {
				Toast.show({ content: "退出失败，请检查网络后重试" });
				return;
			}
		} finally {
			setLoggingOut(false);
		}
		clearAdminSession();
		navigate("/me", { replace: true });
	}

	function resetLocationFilters() {
		setLocationSearch("");
		setLocationCategoryFilter("");
		setLocationStatusFilter("all");
		setLocationQrFilter("all");
		setLocationSortBy("name-asc");
	}

	function handleSearchUsers() {
		const keyword = userSearch.trim();
		if (appliedSearch === keyword && page === 1) void loadList(getAdminToken());
		else { setPage(1); setAppliedSearch(keyword); }
	}

	async function handleViewUserDetail(user) {
		const token = getAdminToken();
		if (!token) return;
		try {
			const detail = await fetchAdminUserDetail(user.id, token);
			setSelectedUserDetail(detail);
			setSelectedUserForOps(user);
			setGeneratedPassword("");
			setNewPasswordInput("");
			setUserDetailVisible(true);
		} catch {
			Toast.show({ content: "加载游客详情失败" });
		}
	}

	async function handleToggleUserRole(user) {
		const token = getAdminToken();
		if (!token) return;
		const nextRole = user.role === "admin" ? "user" : "admin";
		try {
			await updateAdminUser(user.id, { role: nextRole }, token);
			Toast.show({ content: `角色已更新为 ${nextRole}` });
			await loadList(token);
			if (selectedUserDetail && selectedUserDetail.id === user.id) {
				const detail = await fetchAdminUserDetail(user.id, token);
				setSelectedUserDetail(detail);
			}
		} catch (error) {
			Toast.show({ content: error?.response?.data?.detail || "更新角色失败" });
		}
	}

	async function handleResetUserPassword(user) {
		const token = getAdminToken();
		if (!token) return;
		const confirmText = newPasswordInput.trim()
			? `确认将用户 ${user.username} 的密码重置为你输入的新密码？`
			: `确认重置用户 ${user.username} 的密码并自动生成临时密码？`;
		if (!window.confirm(confirmText)) {
			return;
		}
		try {
			const payload = newPasswordInput.trim() ? { new_password: newPasswordInput.trim() } : {};
			const result = await resetAdminUserPassword(user.id, payload, token);
			setGeneratedPassword(result.temporary_password || "");
			setNewPasswordInput("");
			const temporaryPassword = result?.temporary_password || "";
			Toast.show({
				content: temporaryPassword ? `密码已重置，临时密码：${temporaryPassword}` : "密码已重置",
				duration: 3000,
			});
		} catch (error) {
			Toast.show({ content: error?.response?.data?.detail || "重置密码失败" });
		}
	}

	async function handleDeleteUser(user) {
		const token = getAdminToken();
		if (!token) return;
		if (!window.confirm(`确认删除用户 ${user.username} 吗？该操作会同时删除其全部打卡记录。`)) {
			return;
		}
		try {
			await deleteAdminUser(user.id, token);
			Toast.show({ content: "游客账号已删除" });
			await loadList(token);
			if (selectedUserDetail && selectedUserDetail.id === user.id) {
				setUserDetailVisible(false);
				setSelectedUserDetail(null);
			}
		} catch (error) {
			Toast.show({ content: error?.response?.data?.detail || "删除游客失败" });
		}
	}

	async function handleCreateLocation() {
		const token = getAdminToken();
		if (!token) return;

		if (!selectedCreateKbLocation) {
			Toast.show({ content: "请先选择 knowledge-base 景点" });
			return;
		}

		try {
			await createAdminLocation(
				{
					name: selectedCreateKbLocation.name || "",
					description: selectedCreateKbLocation.description || selectedCreateKbLocation.name || "",
					audio_url: selectedCreateKbLocation.audioUrl || selectedCreateKbLocation.audio_url || "",
					latitude: Number(selectedCreateKbLocation.latitude),
					longitude: Number(selectedCreateKbLocation.longitude),
					category: selectedCreateKbLocation.category || "culture",
					qr_code_url: "",
				},
				token
			);
			Toast.show({ content: "已按 knowledge-base 规范创建/同步景点" });
			const token2 = getAdminToken();
			if (token2) await loadDashboard(token2);
		} catch {
			Toast.show({ content: "创建失败：仅允许 knowledge-base 规范景点" });
		}
	}

	async function handleDeleteLocation(locationId, kbSlug = "") {
		const token = getAdminToken();
		if (!token) return;
		const target = (displayLocations || []).find((loc) => Number(loc.id) === Number(locationId));
		const displayName = target?.name || `#${locationId}`;
		if (!window.confirm(`确认删除景点 ${displayName} 吗？该操作会同时删除二维码和打卡关联数据。`)) {
			return;
		}
		try {
			await deleteAdminLocation(locationId, token, kbSlug);
			Toast.show({ content: `已删除景点：${displayName}` });
			await loadDashboard(token);
		} catch {
			Toast.show({ content: "删除失败" });
		}
	}

	function startEditLocation(location) {
		setEditingId(location.id);
		setEditForm({
			name: location.name || "",
			description: location.description || "",
			audio_url: location.audio_url || "",
			latitude: String(location.latitude ?? ""),
			longitude: String(location.longitude ?? ""),
			category: location.category || "culture",
			qr_code_url: location.qr_code_url || "",
		});
		setEditVisible(true);
	}

	function cancelEditLocation() {
		setEditingId(null);
		setEditVisible(false);
	}

	async function saveEditLocation(locationId) {
		const token = getAdminToken();
		if (!token) return;

		const validationError = validateLocationPayload(editForm);
		if (validationError) {
			Toast.show({ content: validationError });
			return;
		}

		try {
			await updateAdminLocation(
				locationId,
				{
					...editForm,
					latitude: Number(editForm.latitude),
					longitude: Number(editForm.longitude),
				},
				token
			);
			Toast.show({ content: "景点更新成功" });
			setEditingId(null);
			setEditVisible(false);
			await loadDashboard(token);
		} catch {
			Toast.show({ content: "更新失败，请检查字段" });
		}
	}

	async function handleQuickUpdateCategory(location) {
		const token = getAdminToken();
		if (!token) return;
		const nextCategory = location.category === "nature" ? "culture" : "nature";
		try {
			await updateAdminLocation(location.id, { category: nextCategory }, token);
			Toast.show({ content: `已切换为 ${nextCategory}` });
			await loadDashboard(token);
		} catch {
			Toast.show({ content: "更新失败" });
		}
	}

	async function handleGenerateQrcode(locationId) {
		const token = getAdminToken();
		if (!token) return;
		try {
			await generateLocationQr(locationId, token);
			Toast.show({ content: "二维码生成成功" });
			await loadDashboard(token);
		} catch {
			Toast.show({ content: "二维码生成失败" });
		}
	}

	function handleDownloadSingleQr(location) {
		if (!location.qr_code_url) {
			Toast.show({ content: "请先生成二维码" });
			return;
		}
		window.open(buildAssetUrl(location.qr_code_url), "_blank");
	}

	async function handleDownloadZip() {
		const token = getAdminToken();
		if (!token) return;

		try {
			const blob = await downloadQrcodeZip(token);
			const url = window.URL.createObjectURL(blob);
			const link = document.createElement("a");
			link.href = url;
			link.download = "location-qrcodes.zip";
			link.click();
			window.URL.revokeObjectURL(url);
		} catch {
			Toast.show({ content: "下载失败" });
		}
	}

	async function handleAutoGenerateQrcodes() {
		const token = getAdminToken();
		if (!token) return;

		try {
			const result = await generateQrcodesFromKnowledgeBase(token);
			Toast.show({
				content: `已生成${result.generated_qrcodes || 0}个二维码（新增景点${result.created_locations || 0}）`,
			});
			await loadDashboard(token);
		} catch {
			Toast.show({ content: "自动生成失败，请检查知识库数据" });
		}
	}

	async function handleRegenerateQrcodeRecord(qrcodeId) {
		const token = getAdminToken();
		if (!token) return;

		try {
			const result = await regenerateAdminQrcode(qrcodeId, token);
			const locationLabel = result?.location_name ? `（${result.location_name}）` : "";
			Toast.show({ content: `二维码已重新生成${locationLabel}` });
			await loadDashboard(token);
		} catch (error) {
			Toast.show({ content: error?.response?.data?.detail || "重新生成失败" });
		}
	}

	async function handleRegenerateAllQrcodes() {
		const token = getAdminToken();
		if (!token) return;

		if (!window.confirm("确认批量重新生成当前全部二维码吗？")) {
			return;
		}

		try {
			const result = await regenerateAllAdminQrcodes(token);
			Toast.show({
				content: `批量完成：成功 ${result?.success || 0}，失败 ${result?.failed || 0}`,
				duration: 3000,
			});
			await loadDashboard(token);
		} catch (error) {
			Toast.show({ content: error?.response?.data?.detail || "批量重生成失败" });
		}
	}

	const byName = new Map(locations.map(item => [item.name.trim(), item]));
	const linkedIds = new Set();
	const catalog = knowledgeBaseLocations.map(kb => {
		const stored = byName.get(kb.name.trim());
		if (stored) linkedIds.add(stored.id);
		return { ...kb, audio_url: kb.audioUrl || kb.audio_url || "", ...stored, id: stored?.id ?? null, kb_id: kb.id, slug: kb.slug };
	});
	const displayLocations = [...catalog, ...locations.filter(item => !linkedIds.has(item.id))];

	const normalizedLocationKeyword = locationSearch.trim().toLowerCase();
	const filteredLocations = (Array.isArray(displayLocations) ? displayLocations : []).filter((loc) => {
		if (locationCategoryFilter && String(loc.category || "") !== locationCategoryFilter) {
			return false;
		}

		if (locationStatusFilter === "db-only" && !loc.id) {
			return false;
		}
		if (locationStatusFilter === "kb-only" && loc.id) {
			return false;
		}

		if (locationQrFilter === "with-qr" && !loc.qr_code_url) {
			return false;
		}
		if (locationQrFilter === "without-qr" && !!loc.qr_code_url) {
			return false;
		}

		if (!normalizedLocationKeyword) {
			return true;
		}

		const haystacks = [
			String(loc.name || "").toLowerCase(),
			String(loc.slug || "").toLowerCase(),
			String(loc.description || "").toLowerCase(),
		];
		return haystacks.some((text) => text.includes(normalizedLocationKeyword));
	});

	const sortedFilteredLocations = [...filteredLocations].sort((a, b) => {
		if (locationSortBy === "name-desc") {
			return String(b.name || "").localeCompare(String(a.name || ""), "zh-CN");
		}
		if (locationSortBy === "id-asc") {
			const aId = Number(a.id ?? a.kb_id ?? Number.MAX_SAFE_INTEGER);
			const bId = Number(b.id ?? b.kb_id ?? Number.MAX_SAFE_INTEGER);
			return aId - bId;
		}
		if (locationSortBy === "id-desc") {
			const aId = Number(a.id ?? a.kb_id ?? -1);
			const bId = Number(b.id ?? b.kb_id ?? -1);
			return bId - aId;
		}
		return String(a.name || "").localeCompare(String(b.name || ""), "zh-CN");
	});

	const locationStats = {
		total: (Array.isArray(displayLocations) ? displayLocations : []).length,
		inDb: (Array.isArray(displayLocations) ? displayLocations : []).filter((item) => !!item.id).length,
		kbOnly: (Array.isArray(displayLocations) ? displayLocations : []).filter((item) => !item.id).length,
		withQr: (Array.isArray(displayLocations) ? displayLocations : []).filter((item) => !!item.qr_code_url).length,
	};

	return (
		<main className="lake-admin">
			<div className="lake-workspace">
				<header className="lake-admin-heading"><div className="lake-heading"><p>泸沽湖 · 导览运营</p><h1>管理中心</h1></div>
					<button className="lake-text-link" onClick={logout} disabled={loggingOut}>退出登录 <LucideIcon name="LogOut" size={16} /></button>
				</header>
				<div>
			{loadError && <div className="lake-notice" role="status">{loadError}<button className="lake-text-link" onClick={() => loadDashboard(getAdminToken())} disabled={loading}>重新加载</button></div>}
			{loading && !stats ? <p className="lake-notice" role="status">正在加载运营数据…</p> : (
				<Tabs activeKey={activeTab} onChange={key => { setPage(1); setListTotal(0); setActiveTab(key); }}>
					<Tabs.Tab title="概览" key="overview">
						<div className="lake-admin-stat-grid">
							<div className="lake-admin-stat-tile">
								<div className="lake-admin-stat-label">游客数量</div>
								<div className="lake-admin-stat-value">{stats?.users ?? "—"}</div>
							</div>
							<div className="lake-admin-stat-tile">
								<div className="lake-admin-stat-label">景点数量</div>
								<div className="lake-admin-stat-value">{stats?.locations ?? "—"}</div>
							</div>
							<div className="lake-admin-stat-tile">
								<div className="lake-admin-stat-label">打卡数量</div>
								<div className="lake-admin-stat-value">{stats?.footprints ?? "—"}</div>
							</div>
							<div className="lake-admin-stat-tile">
								<div className="lake-admin-stat-label">今日打卡</div>
								<div className="lake-admin-stat-value">{stats?.today_footprints ?? "—"}</div>
							</div>
						</div>

						{footprintStats && (
							<CardComponent variant="glass" className="mt-3">
								<h3>打卡统计</h3>
								<div className="text-sm space-y-1">
									<div>周打卡: {footprintStats.this_week}</div>
									<div>月打卡: {footprintStats.this_month}</div>
								</div>
							</CardComponent>
						)}
					</Tabs.Tab>

					<Tabs.Tab title="游客管理" key="users">
						<CardComponent variant="glass" className="mb-3">
							<div className="flex gap-2 mb-3">
								<GlassInput
									value={userSearch}
									onChange={setUserSearch}
									aria-label="按用户名搜索游客" placeholder="按用户名搜索游客" onKeyDown={event => { if (event.key === "Enter") handleSearchUsers(); }}
									clearable
								/>
								<ButtonComponent size="sm" onClick={handleSearchUsers}>搜索</ButtonComponent>
							</div>
							<div className="mb-3">
								<Selector
									options={[
										{ label: "全部角色", value: "" },
										{ label: "游客", value: "user" },
										{ label: "管理员", value: "admin" },
									]}
									value={[userRoleFilter]}
									onChange={arr => { setPage(1); setUserRoleFilter(arr[0] || ""); }}
								/>
							</div>
							<h3>游客列表 ({listTotal})</h3>
							{listLoading ? <p role="status" className="lake-helper">正在加载列表…</p> : listError ? <p role="status">{listError} <button className="lake-text-link" onClick={() => loadList(getAdminToken())}>重试</button></p> : users.length === 0 ? (
								<div className="text-center text-sm text-white/50 py-4">暂无游客</div>
							) : (
								<div className="space-y-3">
									{users.map((user) => (
										<article className="lake-admin-user" key={user.id}>
											<div><h4>{user.username}</h4><p>{user.role === "admin" ? "管理员" : "游客"} · {user.total_footprints} 次打卡 · {user.total_locations_visited} 个景点</p>
												<p>近 7 天打卡 {user.checkins_last_7_days || 0} 次 · 注册于 {new Date(user.created_at).toLocaleDateString("zh-CN")}</p></div>
											<div className="lake-admin-user-actions">
												<ButtonComponent size="sm" onClick={() => handleViewUserDetail(user)}>详情</ButtonComponent>
												<ButtonComponent size="sm" variant="secondary" onClick={() => handleResetUserPassword(user)}>重置密码</ButtonComponent>
												<ButtonComponent size="sm" variant="secondary" onClick={() => handleToggleUserRole(user)}>改角色</ButtonComponent>
												<ButtonComponent size="sm" variant="danger" onClick={() => handleDeleteUser(user)}>删除</ButtonComponent>
											</div>
										</article>
									))}
								</div>
							)}
						</CardComponent>
					</Tabs.Tab>

					<Tabs.Tab title="景点管理" key="locations">


						<CardComponent variant="glass" className="mb-3">
							<h3 className="m-0 mb-3">从知识库添加景点</h3>
							<div className="space-y-2">
								<div>
									<label className="lake-label" htmlFor="select-kb-spot">从知识库选择景点</label>
									<select className="w-full" id="select-kb-spot" value={selectedCreateKbSlug} onChange={event => setSelectedCreateKbSlug(event.target.value)}>
										<option value="">选择一个景点</option>
										{knowledgeBaseLocations.map(item => <option key={item.slug} value={item.slug}>{item.name}</option>)}
									</select>
								</div>
								<div className="rounded-xl bg-white/10 border border-white/20 p-3 text-sm">
									<div className="font-semibold text-white">{selectedCreateKbLocation?.name || "未选择景点"}</div>
									<div className="text-white/75 mt-1">类别：{selectedCreateKbLocation?.category || "-"}</div>
									<div className="text-white/75">坐标：{selectedCreateKbLocation ? `${selectedCreateKbLocation.latitude}, ${selectedCreateKbLocation.longitude}` : "-"}</div>
									<div className="text-white/75 line-clamp-3 mt-1">{selectedCreateKbLocation?.description || "选择景点后可查看简介"}</div>
								</div>

								<div className="rounded-xl bg-slate-50 p-2">
									<div className="text-xs text-slate-600 mb-2">坐标与地图</div>
									{createKbMap.webMapUrl ? (
										<div className="space-y-2">
											<div className="text-xs text-slate-700">
												<div className="font-semibold">纬度/经度：</div>
												<div className="font-mono text-slate-600">
													{selectedCreateKbLocation?.latitude}, {selectedCreateKbLocation?.longitude}
												</div>
											</div>
											<ButtonComponent
												size="sm"
												variant="secondary"
												className="w-full"
												onClick={() => window.open(createKbMap.webMapUrl, "_blank")}
											>
												打开 OpenStreetMap 地图
											</ButtonComponent>
											<div className="text-xs text-slate-500">
												在新窗口查看周边设施
											</div>
										</div>
									) : (
										<div className="text-xs text-slate-400">选择景点后可查看地图</div>
									)}
								</div>

								<ButtonComponent variant="primary" className="w-full" onClick={handleCreateLocation} disabled={!selectedCreateKbLocation}>添加或同步景点</ButtonComponent>
							</div>
						</CardComponent>

						<CardComponent variant="glass" className="">
							<div className="flex flex-wrap gap-2 items-center justify-between mb-3">
								<h3 className="m-0">景点列表</h3>
								<div className="flex flex-wrap items-center gap-2">
									<ButtonComponent size="sm" onClick={handleAutoGenerateQrcodes}>自动生成全部二维码</ButtonComponent>
									<ButtonComponent size="sm" onClick={handleDownloadZip}>批量下载二维码</ButtonComponent>
								</div>
							</div>

							<div className="grid grid-cols-2 gap-2 mb-3 text-xs">
								<div className="rounded-xl border border-white/20 bg-white/5 p-2">总景点：{locationStats.total}</div>
								<div className="rounded-xl border border-white/20 bg-white/5 p-2">已入库：{locationStats.inDb}</div>
								<div className="rounded-xl border border-white/20 bg-white/5 p-2">仅知识库：{locationStats.kbOnly}</div>
								<div className="rounded-xl border border-white/20 bg-white/5 p-2">已生成二维码：{locationStats.withQr}</div>
							</div>

							<div className="space-y-2 mb-3">
								<GlassInput
									value={locationSearch}
									onChange={setLocationSearch}
									placeholder="搜索景点名称/slug/描述"
									clearable
								/>
								<div>
									<div className="text-xs text-white/60 mb-1">类别筛选</div>
									<Selector
										options={[
											{ label: "全部", value: "" },
											{ label: "人文", value: "culture" },
											{ label: "自然", value: "nature" },
										]}
										value={[locationCategoryFilter]}
										onChange={(arr) => setLocationCategoryFilter((arr && arr[0]) || "")}
									/>
								</div>
								<div>
									<div className="text-xs text-white/60 mb-1">状态筛选</div>
									<Selector
										options={[
											{ label: "全部", value: "all" },
											{ label: "已入库", value: "db-only" },
											{ label: "仅知识库", value: "kb-only" },
										]}
										value={[locationStatusFilter]}
										onChange={(arr) => setLocationStatusFilter((arr && arr[0]) || "all")}
									/>
								</div>
								<div>
									<div className="text-xs text-white/60 mb-1">二维码筛选</div>
									<Selector
										options={[
											{ label: "全部", value: "all" },
											{ label: "有二维码", value: "with-qr" },
											{ label: "无二维码", value: "without-qr" },
										]}
										value={[locationQrFilter]}
										onChange={(arr) => setLocationQrFilter((arr && arr[0]) || "all")}
									/>
								</div>
								<div>
									<div className="text-xs text-white/60 mb-1">排序方式</div>
									<Selector
										options={[
											{ label: "名称 A-Z", value: "name-asc" },
											{ label: "名称 Z-A", value: "name-desc" },
											{ label: "编号升序", value: "id-asc" },
											{ label: "编号降序", value: "id-desc" },
										]}
										value={[locationSortBy]}
										onChange={(arr) => setLocationSortBy((arr && arr[0]) || "name-asc")}
									/>
								</div>
								<div className="flex justify-end">
									<ButtonComponent size="sm" variant="secondary" onClick={resetLocationFilters}>清空筛选</ButtonComponent>
								</div>
							</div>

							<div className="text-xs text-white/60 mb-2">当前结果：{sortedFilteredLocations.length} 条</div>
							<div className="space-y-2">
								{sortedFilteredLocations.length === 0 ? (
									<div className="text-center text-sm text-white/50 py-6 border border-dashed border-white/20 rounded-xl">
										当前筛选条件下暂无景点
									</div>
								) : sortedFilteredLocations.map((loc) => (
									<div key={`${loc.id ?? "kb"}-${loc.slug || loc.kb_id || loc.name || "unknown"}`} className="border rounded-xl p-3">
										<div className="font-medium">{loc.name}</div>
										<div className="text-xs text-white/50">{loc.category} | {loc.latitude}, {loc.longitude}</div>
										{!loc.id && (
											<div className="text-xs text-amber-200 mt-1">尚未入库，可通过上方知识库添加。</div>
										)}
										<div className="mt-2 flex flex-wrap gap-2">
											<ButtonComponent size="sm" disabled={!loc.id} onClick={() => startEditLocation(loc)}>编辑</ButtonComponent>
											<ButtonComponent size="sm" disabled={!loc.id} onClick={() => handleQuickUpdateCategory(loc)}>切换类别</ButtonComponent>
											<ButtonComponent size="sm" disabled={!loc.id} onClick={() => handleGenerateQrcode(loc.id)}>生成二维码</ButtonComponent>
											<ButtonComponent size="sm" onClick={() => handleDownloadSingleQr(loc)}>下载二维码</ButtonComponent>
											<ButtonComponent size="sm" variant="danger" disabled={!loc.id} onClick={() => handleDeleteLocation(loc.id, loc.slug || "")}>删除</ButtonComponent>
										</div>
										{loc.qr_code_url && <div className="text-xs text-white/95 mt-2">{loc.qr_code_url}</div>}
									</div>
								))}
							</div>
						</CardComponent>
					</Tabs.Tab>

					<Tabs.Tab title="打卡记录" key="footprints">
						<CardComponent variant="glass" className="">
							<h3>打卡记录 ({listTotal})</h3>
							{listLoading ? <p role="status" className="lake-helper">正在加载列表…</p> : listError ? <p role="status">{listError} <button className="lake-text-link" onClick={() => loadList(getAdminToken())}>重试</button></p> : footprints.length === 0 ? (
								<div className="text-center text-sm text-white/50 py-4">暂无打卡记录</div>
							) : (
								<div className="space-y-3">
									{footprints.map((fp) => (
										<div key={fp.id} className="p-3 bg-white/5 border border-white/10 rounded-xl">
											<div className="font-bold text-white mb-1">游客 #{fp.user_id} → 景点 #{fp.location_id}</div>
											<div className="text-xs text-white/60 space-y-0.5">
												<div>{new Date(fp.check_in_time).toLocaleString()}</div>
												<div>位置: ({Number(fp.gps_lat ?? 0).toFixed(4)}, {Number(fp.gps_lon ?? 0).toFixed(4)})</div>
												{fp.mood_text && <div>心情: {fp.mood_text}</div>}
												{fp.photo_url && <div>📸 有照片</div>}
											</div>
										</div>
									))}
								</div>
							)}
						</CardComponent>
					</Tabs.Tab>

					<Tabs.Tab title="二维码管理" key="qrcodes">
						<CardComponent variant="glass" className="">
							<div className="flex flex-wrap gap-2 items-center justify-between mb-3">
								<h3 className="m-0">二维码 ({listTotal})</h3>
								<ButtonComponent size="sm" onClick={handleRegenerateAllQrcodes}>一键重生成全部</ButtonComponent>
							</div>
							{listLoading ? <p role="status" className="lake-helper">正在加载列表…</p> : listError ? <p role="status">{listError} <button className="lake-text-link" onClick={() => loadList(getAdminToken())}>重试</button></p> : qrcodes.length === 0 ? (
								<div className="text-center text-sm text-white/50 py-4">暂无二维码</div>
							) : (
								<div className="space-y-3">
									{qrcodes.map((qr) => (
										<div key={qr.id} className="p-3 bg-white/5 border border-white/10 rounded-xl flex justify-between items-center">
											<div>
												<div className="font-bold text-white mb-1">景点 #{qr.location_id}</div>
												<div className="text-xs text-white/60 space-y-0.5">
													<div>生成: {new Date(qr.generated_at).toLocaleString()}</div>
													<div>状态: {qr.is_active ? "✓ 激活" : "✗ 禁用"}</div>
												</div>
											</div>
											<div className="flex gap-2">
												<ButtonComponent size="sm" onClick={() => handleRegenerateQrcodeRecord(qr.id)}>
													重新生成
												</ButtonComponent>
												<ButtonComponent
													size="sm"
													variant="secondary"
													onClick={() => qr.qr_code_url && window.open(buildAssetUrl(qr.qr_code_url), "_blank")}
													disabled={!qr.qr_code_url}
												>
													查看
												</ButtonComponent>
											</div>
										</div>
									))}
								</div>
							)}
						</CardComponent>
					</Tabs.Tab>
				</Tabs>
			)}

			{["users", "footprints", "qrcodes"].includes(activeTab) && listTotal > 20 && <nav className="lake-pagination" aria-label="列表分页">
				<button disabled={page <= 1 || listLoading} onClick={() => setPage(page - 1)}>上一页</button>
				<span>第 {page} / {Math.ceil(listTotal / 20)} 页</span>
				<button disabled={page * 20 >= listTotal || listLoading} onClick={() => setPage(page + 1)}>下一页</button>
			</nav>}
			<Popup
				visible={editVisible}
				onMaskClick={cancelEditLocation}
				bodyClassName="lake-admin-sheet"
			>
				<h3 className="m-0 mb-3">编辑景点</h3>
				<div className="space-y-2">
					<Input value={editForm.name} onChange={(val) => setEditForm((prev) => ({ ...prev, name: val }))} placeholder="景点名称" clearable />
					<Input value={editForm.description} onChange={(val) => setEditForm((prev) => ({ ...prev, description: val }))} placeholder="景点介绍" clearable />
					<Input value={editForm.audio_url} onChange={(val) => setEditForm((prev) => ({ ...prev, audio_url: val }))} placeholder="音频链接（http/https）" clearable />
					<div>
						<div className="text-xs text-slate-600 mb-1">景点类别</div>
						<Selector
							options={categoryOptions}
							value={[editForm.category]}
							onChange={(arr) => setEditForm((prev) => ({ ...prev, category: arr[0] || "culture" }))}
						/>
					</div>
					<Input
						value={editForm.latitude}
						onChange={(val) => setEditForm((prev) => ({ ...prev, latitude: val }))}
						placeholder="纬度（示例：27.7248）"
						type="number"
						inputMode="decimal"
						clearable
					/>
					<Input
						value={editForm.longitude}
						onChange={(val) => setEditForm((prev) => ({ ...prev, longitude: val }))}
						placeholder="经度（示例：100.7752）"
						type="number"
						inputMode="decimal"
						clearable
					/>

					<div className="rounded-xl bg-slate-50 p-2">
						<div className="text-xs text-slate-600 mb-2">坐标与地图</div>
						{editMap.webMapUrl ? (
							<div className="space-y-2">
								<div className="text-xs text-slate-700">
									<div className="font-semibold">纬度/经度：</div>
									<div className="font-mono text-slate-600">
										{editForm.latitude}, {editForm.longitude}
									</div>
								</div>
								<ButtonComponent
									size="sm"
									variant="secondary"
									className="w-full"
									onClick={() => window.open(editMap.webMapUrl, "_blank")}
								>
									打开 OpenStreetMap 地图
								</ButtonComponent>
								<div className="text-xs text-slate-500">
									在新窗口查看周边设施
								</div>
							</div>
						) : (
							<div className="text-xs text-slate-400">请输入合法经纬度后可预览</div>
						)}
					</div>

					<Input value={editForm.qr_code_url} onChange={(val) => setEditForm((prev) => ({ ...prev, qr_code_url: val }))} placeholder="二维码路径" clearable />
					<div className="flex gap-2 pt-2">
						<ButtonComponent className="w-full" variant="primary" disabled={!editingId} onClick={() => saveEditLocation(editingId)}>
							保存修改
						</ButtonComponent>
						<ButtonComponent className="w-full" onClick={cancelEditLocation}>取消</ButtonComponent>
					</div>
				</div>
			</Popup>

			<Popup
				visible={userDetailVisible}
				onMaskClick={() => setUserDetailVisible(false)}
				bodyClassName="lake-admin-sheet"
			>
				<h3 className="m-0 mb-3">游客账号详情</h3>
				{selectedUserDetail ? (
					<div className="space-y-2 text-sm">
						<div>用户名: {selectedUserDetail.username}</div>
						<div>角色: {selectedUserDetail.role}</div>
						<div>注册时间: {new Date(selectedUserDetail.created_at).toLocaleString()}</div>
						<div>总打卡: {selectedUserDetail.total_footprints}</div>
						<div>近7天打卡: {selectedUserDetail.checkins_last_7_days || 0}</div>
						<div>近30天打卡: {selectedUserDetail.checkins_last_30_days || 0}</div>
						<div>覆盖景点: {selectedUserDetail.total_locations_visited}</div>

						<div className="pt-2 border-t border-white/20">
							<div className="text-xs text-white/70 mb-1">重置密码（可选填新密码，不填则自动生成）</div>
							<div className="flex gap-2">
								<GlassInput
									autoComplete="new-password" inputType="password" value={newPasswordInput}
									onChange={setNewPasswordInput}
									placeholder="输入新密码（可留空自动生成）"
									clearable
								/>
								<ButtonComponent
									size="sm"
									onClick={() => selectedUserForOps && handleResetUserPassword(selectedUserForOps)}
								>
									重置密码
								</ButtonComponent>
							</div>
							{generatedPassword ? (
								<div className="mt-2 text-xs text-amber-300">临时密码: {generatedPassword}</div>
							) : null}
						</div>

						<div className="pt-2 border-t border-white/20">
							<div className="font-medium mb-1">最近打卡记录</div>
							{Array.isArray(selectedUserDetail.footprints) && selectedUserDetail.footprints.length > 0 ? (
								<div className="space-y-1 text-xs text-white/75">
									{selectedUserDetail.footprints.slice(0, 10).map((fp) => (
										<div key={fp.id} className="rounded-lg border border-white/15 p-2">
											<div>#{fp.id} 景点: {fp.location_name || `#${fp.location_id}`}</div>
											<div>时间: {new Date(fp.check_in_time).toLocaleString()}</div>
											<div>坐标: {Number(fp.gps_lat ?? 0).toFixed(4)}, {Number(fp.gps_lon ?? 0).toFixed(4)}</div>
										</div>
									))}
								</div>
							) : (
								<div className="text-xs text-white/50">暂无打卡记录</div>
							)}
						</div>
					</div>
				) : (
					<div className="text-sm text-white/60">正在加载...</div>
				)}
			</Popup>
				</div>
			</div>
		</main>
	);
}
