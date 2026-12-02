import { useEffect, useMemo, useRef, useState } from "react";
import type { ReactElement } from "react";
import { Toast } from "antd-mobile";
import "../traveler-tools.css";
import { useNavigate } from "react-router-dom";

import { buildAssetUrl, fetchLocations, fetchMyFootprints, getUserToken } from "../api";
import { ButtonComponent, GlassInput } from "../components/SharedUI";

type FootprintItem = {
	id: number;
	location_id: number;
	check_in_time?: string;
	mood_text?: string;
	photo_urls?: string[];
	photo_url?: string;
};

type LocationItem = {
	id: number;
	name: string;
};

type EnrichedItem = FootprintItem & {
	checkInTime: Date | null;
	locationName: string;
	photoList: string[];
};

function formatDateTime(value: Date | null): string {
	if (!value) {
		return "暂无";
	}

	return value.toLocaleString("zh-CN", {
		year: "numeric",
		month: "2-digit",
		day: "2-digit",
		hour: "2-digit",
		minute: "2-digit",
	});
}

function formatDateOnly(value: Date | null): string {
	if (!value) {
		return "暂无";
	}

	return value.toLocaleDateString("zh-CN", {
		year: "numeric",
		month: "2-digit",
		day: "2-digit",
	});
}

export default function ScrollPage(): ReactElement {
	const navigate = useNavigate();
	const [loading, setLoading] = useState(Boolean(getUserToken()));
	const [errorText, setErrorText] = useState("");
	const [manualCopy, setManualCopy] = useState("");
	const [exportingImage, setExportingImage] = useState<boolean>(false);
	const [copyingSummary, setCopyingSummary] = useState<boolean>(false);
	const [footprints, setFootprints] = useState<FootprintItem[]>([]);
	const [locationMap, setLocationMap] = useState<Record<number, LocationItem>>({});
	const [keyword, setKeyword] = useState<string>("");
	const [activeLocationId, setActiveLocationId] = useState<string>("all");
	const scrollRef = useRef<HTMLDivElement>(null);

	const enriched = useMemo<EnrichedItem[]>(() => {
		return footprints
			.map((item) => ({
				...item,
				checkInTime: item.check_in_time && Number.isFinite(Date.parse(item.check_in_time)) ? new Date(item.check_in_time) : null,
				locationName: locationMap[item.location_id]?.name || `景点#${item.location_id}`,
				photoList: Array.isArray(item.photo_urls)
					? item.photo_urls
					: item.photo_url
						? [item.photo_url]
						: [],
			}))
			.sort((a, b) => {
				const aTs = a.checkInTime ? a.checkInTime.getTime() : 0;
				const bTs = b.checkInTime ? b.checkInTime.getTime() : 0;
				return bTs - aTs;
			});
	}, [footprints, locationMap]);

	const filtered = useMemo<EnrichedItem[]>(() => {
		const normalizedKeyword = keyword.trim().toLowerCase();
		return enriched.filter((item) => {
			if (activeLocationId !== "all" && String(item.location_id) !== activeLocationId) {
				return false;
			}
			if (!normalizedKeyword) {
				return true;
			}

			const searchable = `${item.locationName} ${item.mood_text || ""}`.toLowerCase();
			return searchable.includes(normalizedKeyword);
		});
	}, [activeLocationId, enriched, keyword]);

	const locationOptions = useMemo(() => {
		const usedIds = Array.from(new Set(enriched.map((item) => item.location_id).filter(Boolean)));
		return usedIds
			.map((id) => ({ id: String(id), name: locationMap[id]?.name || `景点#${id}` }))
			.sort((a, b) => a.name.localeCompare(b.name, "zh-CN"));
	}, [enriched, locationMap]);

	const summary = useMemo(() => {
		const latest = filtered[0];
		const earliest = filtered.filter(item => item.checkInTime).at(-1);
		const uniqueLocationCount = new Set(filtered.map((item) => item.locationName)).size;
		const photoCount = filtered.reduce((total, item) => total + item.photoList.length, 0);
		const topLocations = Array.from(new Set(filtered.map((item) => item.locationName))).slice(0, 4);
		return {
			total: filtered.length,
			uniqueLocationCount,
			photoCount,
			latestLabel: latest?.checkInTime ? formatDateTime(latest.checkInTime) : "暂无",
			latestLocation: latest?.locationName || "暂无",
			latestMood: latest?.mood_text || "记录下第一段旅程感受",
			travelSpan:
				latest?.checkInTime && earliest?.checkInTime
					? `${formatDateOnly(earliest.checkInTime)} - ${formatDateOnly(latest.checkInTime)}`
					: "暂无",
			topLocations,
		};
	}, [filtered]);

	useEffect(() => {
		if (!getUserToken()) return;
		void loadScroll();
	}, []);

	async function loadScroll(): Promise<void> {
		setLoading(true);
		setErrorText("");
		try {
			const [myFootprints, locations] = await Promise.all([
				fetchMyFootprints(getUserToken() || "cookie-session"),
				fetchLocations().catch(() => []),
			]);

			const map: Record<number, LocationItem> = {};
			(Array.isArray(locations) ? locations : []).forEach((loc: LocationItem) => {
				map[loc.id] = loc;
			});

			setLocationMap(map);
			setFootprints(Array.isArray(myFootprints) ? (myFootprints as FootprintItem[]) : []);
		} catch (error: any) {
			if (error?.response?.status === 401) {
				setErrorText("登录已过期，请重新登录后查看旅行绘卷。");
				return;
			}
			setErrorText("旅途记录暂时无法加载，请稍后重试。");
		} finally {
			setLoading(false);
		}
	}

	async function snapshotScroll(): Promise<HTMLCanvasElement> {
		if (!scrollRef.current) {
			throw new Error("绘卷区域尚未渲染完成");
		}

		if (typeof document !== "undefined" && document.fonts?.ready) {
			await document.fonts.ready;
		}

		await new Promise((resolve) => window.requestAnimationFrame(() => window.requestAnimationFrame(resolve)));

		const { default: html2canvas } = await import("html2canvas");
		const capture = scrollRef.current;
		if (!capture) throw new Error("绘卷已关闭");
		const scale = Math.min(2, 12000 / capture.scrollHeight, Math.sqrt(12000000 / (capture.scrollHeight * capture.scrollWidth)));
		if (scale < 0.5) throw new Error("记录较长，请筛选景点后再导出");
		return html2canvas(capture, {
			scale,
			backgroundColor: "#faf8f2",
			useCORS: true,
			logging: false,
		});
	}

	async function exportImage(): Promise<void> {
		if (filtered.length === 0) {
			Toast.show({ content: "当前无可导出的绘卷内容" });
			return;
		}

		if (exportingImage || copyingSummary) {
			return;
		}

		setExportingImage(true);
		try {
			const canvas = await snapshotScroll();
			const link = document.createElement("a");
			const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob(value => value ? resolve(value) : reject(new Error("无法生成图片")), "image/png"));
			const url = URL.createObjectURL(blob);
			link.href = url;
			link.download = `lugu-scroll-${Date.now()}.png`;
			document.body.appendChild(link);
			link.click();
			link.remove();
			window.setTimeout(() => URL.revokeObjectURL(url), 1000);
			Toast.show({ content: "绘卷图片已生成" });
		} catch (error) {
			console.error("导出绘卷图片失败", error);
			Toast.show({ content: error instanceof Error && error.message.includes("筛选") ? error.message : "导出失败，请稍后重试" });
		} finally {
			setExportingImage(false);
		}
	}

	async function copySummary(): Promise<void> {
		if (filtered.length === 0) {
			Toast.show({ content: "当前没有可分享内容" });
			return;
		}
		if (exportingImage || copyingSummary) {
			return;
		}

		setCopyingSummary(true);
		const top3 = filtered.slice(0, 3).map((item) => `- ${item.locationName}｜${item.mood_text || "完成打卡"}`);
		const topLocations = summary.topLocations.length > 0 ? summary.topLocations.join("、") : "暂无";
		const content = [
			"我在泸沽湖的旅行绘卷",
			`总打卡：${summary.total} 次`,
			`探索景点：${summary.uniqueLocationCount} 个`,
			`足迹跨度：${summary.travelSpan}`,
			`重点地点：${topLocations}`,
			"近期足迹：",
			...top3,
		].join("\n");

		try {
			await navigator.clipboard.writeText(content);
			Toast.show({ content: "已复制分享文案" });
		} catch {
			setManualCopy(content);
		} finally {
			setCopyingSummary(false);
		}
	}

	return (
		<div className="lake-workspace lake-journal">
			<header className="lake-heading"><h1>我的旅行绘卷</h1><p>按时间翻阅湖畔手记，也可以把选中的足迹保存为一张长图。</p></header>
			{!getUserToken() ? (
				<section className="lake-journal-empty">
					<img src="/knowledge-base/locations/lige-peninsula/images/1.jpeg" alt="里格半岛的湖岸" />
					<div><h2>把旅程留在这里</h2><p>登录后，你在泸沽湖记录的足迹和照片将汇成旅行绘卷。</p><ButtonComponent onClick={() => navigate("/me")}>游客登录</ButtonComponent></div>
				</section>
			) : loading ? <p className="lake-notice" role="status">正在整理旅行记录…</p>
			: errorText ? <div className="lake-notice" role="status"><span>{errorText}</span><button className="lake-text-link" onClick={() => errorText.includes("登录") ? navigate("/me") : void loadScroll()}>{errorText.includes("登录") ? "前往登录" : "重新加载"}</button></div>
			: !enriched.length ? <section className="lake-journal-empty">
				<img src="/knowledge-base/locations/nvshen-bay/images/1.jpeg" alt="女神湾的湖面" />
				<div><h2>第一站，从湖边开始</h2><p>完成一次景点打卡，这里就会出现第一篇手记。</p><ButtonComponent onClick={() => navigate("/checkin")}>去打卡</ButtonComponent></div>
			</section> : <>
				<section className="lake-journal-filter" aria-label="筛选旅行记录">
					<GlassInput inputType="search" aria-label="搜索旅行记录" value={keyword} onChange={setKeyword} placeholder="搜索景点或心情" clearable />
					<select aria-label="选择景点" value={activeLocationId} onChange={event => setActiveLocationId(event.target.value)}>
						<option value="all">全部景点</option>{locationOptions.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
					</select>
				</section>
				{filtered.length > 0 ? <>
					<div className="lake-capture" ref={scrollRef}>
						<header><h2>泸沽湖旅行手记</h2><p>{summary.travelSpan}</p></header>
						<div className="lake-metrics">
							<div><strong>{summary.total}</strong><span>次打卡</span></div><div><strong>{summary.uniqueLocationCount}</strong><span>处景点</span></div>
							<div><strong>{summary.photoCount}</strong><span>张照片</span></div>
						</div>
						<ol className="lake-timeline">
							{filtered.map(item => <li key={item.id}>
								<time>{formatDateTime(item.checkInTime)}</time><h3>{item.locationName}</h3>{item.mood_text && <p>{item.mood_text}</p>}
								{item.photoList.length > 0 && <div className="lake-photo-grid">
									{item.photoList.map((url, n) => <img key={n} src={buildAssetUrl(url)} alt={item.locationName + "的第 " + (n + 1) + " 张照片"} />)}
								</div>}
							</li>)}
						</ol>
					</div>
					<div className="lake-tool-actions">
						<ButtonComponent loading={exportingImage} disabled={copyingSummary} onClick={exportImage}>下载绘卷图片</ButtonComponent>
						<ButtonComponent variant="secondary" loading={copyingSummary} disabled={exportingImage} onClick={copySummary}>复制分享文案</ButtonComponent>
					</div>
					{manualCopy && <div className="lake-panel"><label htmlFor="share-summary">选中文字即可手动复制</label>
						<textarea id="share-summary" readOnly value={manualCopy} onFocus={event => event.target.select()} rows={5} /></div>}
				</> : <div className="lake-notice"><span>没有符合这些条件的旅行记录。</span><button className="lake-text-link" onClick={() => { setKeyword(""); setActiveLocationId("all"); }}>清空筛选</button></div>}
			</>}
		</div>
	);
}
