import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { ArrowRight, ChevronDown, Headphones, Map, Route } from "lucide-react";
import { Link, useLocation } from "react-router-dom";
import { isAxiosError } from "axios";
import { buildAssetUrl, fetchLocations, generateRoute, getUserToken } from "../api";
import { buildUserProfilePath, getUserSessionUsername, hasUserSession } from "../auth";
import { GuideLink, PhotoSpread } from "./GuideArticle";

const choices = {
  duration: { title: "游玩时长", options: { "half-day": "半天", "one-day": "一天" } },
  group_type: { title: "同行人群", options: { solo: "独行", friends: "朋友", family: "亲子", couple: "情侣" } },
  preference: { title: "内容重心", options: { culture: "礼俗讲解", mixed: "景观与文化", light: "轻松体验", nature: "自然风光" } },
  pace: { title: "游览节奏", options: { relaxed: "松弛", balanced: "平衡", intense: "高效" } },
} as const;

type Field = keyof typeof choices;
type Profile = Record<Field, string>;
const defaultProfile: Profile = { duration: "one-day", group_type: "friends", preference: "culture", pace: "balanced" };
const templates = [
  {
    id: "elder-halfday", title: "老人半天", hint: "舒缓节奏，重体验轻奔波",
    need: "我带老人游玩半天，想多了解摩梭文化与核心礼俗。",
    profile: { duration: "half-day", group_type: "family", preference: "culture", pace: "relaxed" },
  },
  {
    id: "friends-oneday", title: "朋友一天", hint: "拍照与体验并重",
    need: "我和朋友游玩一天，希望看人文景观并体验当地文化活动。",
    profile: { duration: "one-day", group_type: "friends", preference: "mixed", pace: "balanced" },
  },
  {
    id: "solo-halfday", title: "独行沉浸", hint: "深度讲解，节奏紧凑",
    need: "我独自游玩半天，想高密度了解摩梭文化脉络并打卡重点点位。",
    profile: { duration: "half-day", group_type: "solo", preference: "culture", pace: "intense" },
  },
];

interface Stop { time?: string; location: string; stay_minutes?: number | string; highlight?: string }
interface CultureSeed {
  owner?: string;
  route_id?: number | string;
  saved?: boolean;
  created_at?: string;
  route?: {
    title?: string; travel_profile?: Partial<Profile>; timeline?: Stop[]; requirement?: string;
    generated_at?: string; custom_need?: string; inspiration_template?: { id?: string };
  };
}

function restoreProfile(saved?: Partial<Profile>): Profile {
  const profile = { ...defaultProfile };
  for (const field of Object.keys(defaultProfile) as Field[]) {
    const value = saved?.[field];
    if (value && Object.hasOwn(choices[field].options, value)) profile[field] = value;
  }
  return profile;
}

function readText(value: unknown) {
  return typeof value === "string" ? value.trim() : "";
}

interface RouteDraft {
  profile: Profile;
  need: string;
  templateId: string;
  entryKey: string;
}

const guestDraftKey = "lugu.route-draft.guest";

function draftKeyForUser() {
  if (!hasUserSession()) return guestDraftKey;
  const username = getUserSessionUsername();
  return username ? "lugu.route-draft.user." + username : "";
}

function readDraft(key: string): RouteDraft | null {
  if (!key) return null;
  try {
    const value = JSON.parse(sessionStorage.getItem(key) || "null");
    if (!value || typeof value !== "object" || !value.profile) return null;
    return {
      profile: restoreProfile(value.profile),
      need: typeof value.need === "string" ? value.need : "",
      templateId: templates.some((template) => template.id === value.templateId) ? value.templateId : "",
      entryKey: readText(value.entryKey),
    };
  } catch {
    return null;
  }
}

function storeDraft(key: string, draft: RouteDraft | null) {
  if (!key) return false;
  try {
    if (draft) sessionStorage.setItem(key, JSON.stringify(draft));
    else sessionStorage.removeItem(key);
    return true;
  } catch {
    // 存储受限时继续使用当前表单。
    return false;
  }
}

function routeStops(seed?: CultureSeed | null): Stop[] {
  const timeline = seed?.route?.timeline;
  return Array.isArray(timeline) ? timeline.filter((stop) => readText(stop?.location)) : [];
}

function formatGeneratedAt(value: unknown) {
  const raw = readText(value);
  if (!raw) return "";
  const timestamp = new Date(/^\d{4}-\d{2}-\d{2}T[\d:.]+$/.test(raw) ? raw + "Z" : raw);
  return Number.isNaN(timestamp.getTime()) ? "" : timestamp.toLocaleString("zh-CN", { hour12: false });
}

interface AudioLocation { id: number; name: string; audio_url: string }

function AudioGuides() {
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<AudioLocation[] | null>();
  useEffect(() => {
    if (!open || items !== undefined) return;
    let active = true;
    fetchLocations().then((locations) => {
      if (active) setItems(Array.isArray(locations) ? locations.filter((item: AudioLocation) => readText(item?.audio_url)) : []);
    }).catch(() => { if (active) setItems(null); });
    return () => { active = false; };
  }, [open, items]);
  return <details className="guide-audio" onToggle={(event) => setOpen(event.currentTarget.open)}>
    <summary><Headphones size={19} aria-hidden="true" />景点语音导览<ChevronDown size={18} aria-hidden="true" /></summary>
    {open && <div>
      {items === undefined ? <p role="status">正在读取语音资料…</p>
        : items === null ? <p role="status">语音资料暂时无法读取。<button type="button" className="guide-link" onClick={() => setItems(undefined)}>重新加载</button></p>
        : items.length === 0 ? <p>当前景点暂未提供语音讲解。</p>
        : items.map((item) => <div className="guide-audio-track" key={item.id}><span>{item.name}</span><audio aria-label={item.name + "语音讲解"} controls preload="none" src={buildAssetUrl(item.audio_url)} /></div>)}
    </div>}
  </details>;
}

function CulturePlanner({ seed, storageKey, entryKey, resumeLogin }: {
  seed?: CultureSeed; storageKey: string; entryKey: string; resumeLogin: boolean;
}) {
  const [draft, setDraft] = useState<RouteDraft>(() => {
    const saved = readDraft(storageKey);
    // 同一段浏览历史刷新时恢复已编辑内容；从个人中心再次打开时以所选路线为准。
    if (seed?.route && saved?.entryKey !== entryKey) return {
      profile: restoreProfile(seed.route.travel_profile), need: readText(seed.route.custom_need),
      templateId: readText(seed.route.inspiration_template?.id), entryKey,
    };
    return (resumeLogin ? readDraft(guestDraftKey) : null) || saved || {
      profile: { ...defaultProfile }, need: "", templateId: "", entryKey,
    };
  });
  const { profile, need, templateId } = draft;
  const [plan, setPlan] = useState<CultureSeed | null>(seed?.route ? seed : null);
  const [loading, setLoading] = useState(false);
  const [feedback, setFeedback] = useState("");
  const [needsLogin, setNeedsLogin] = useState(false);
  const submitting = useRef(false);
  const mounted = useRef(false);
  const resultRef = useRef<HTMLDivElement>(null);
  const stops = routeStops(plan);
  const generatedAt = formatGeneratedAt(plan?.route?.generated_at || plan?.created_at);
  const isSaved = plan?.saved ?? Number(plan?.route_id) > 0;
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  useEffect(() => {
    if (!resumeLogin || !readDraft(guestDraftKey)) return;
    if (storeDraft(storageKey, draft)) storeDraft(guestDraftKey, null);
  }, [resumeLogin, storageKey, draft]);

  function updateDraft(changes: Partial<RouteDraft>) {
    const next = { ...draft, ...changes, entryKey };
    setDraft(next);
    storeDraft(storageKey, next);
  }

  async function createRoute(event?: FormEvent) {
    event?.preventDefault();
    if (submitting.current) return;
    submitting.current = true;
    setLoading(true);
    setFeedback("");
    setNeedsLogin(false);
    const submittedDraft = JSON.stringify(readDraft(storageKey));
    const selected = templates.find((item) => item.id === templateId);
    const fieldLabels = (Object.keys(choices) as Field[]).map((field) => {
      const options: Record<string, string> = choices[field].options;
      return options[profile[field]];
    });
    const requirement = [
      selected && `灵感模板：${selected.title}（${selected.hint}）。`,
      `出行画像：${fieldLabels.join("，")}。`,
      need.trim() && `个性诉求：${need.trim()}`,
    ].filter(Boolean).join(" ");
    try {
      const result: CultureSeed = await generateRoute({
        ...profile, template_id: selected?.id || null, template_title: selected?.title || null,
        custom_need: need.trim() || null, requirement_text: requirement,
      }, getUserToken());
      const hasStops = routeStops(result).length > 0;
      // 请求返回时，游客可能已经离开表单、开始编辑另一份草稿。
      if (hasStops && JSON.stringify(readDraft(storageKey)) === submittedDraft) {
        storeDraft(storageKey, null);
      }
      if (!mounted.current) return;
      if (!hasStops) {
        setFeedback("这次生成的路线没有游览站点，请再试一次。");
        return;
      }
      setPlan({ ...result, route: { ...result.route, requirement: readText(result.route?.requirement) || requirement } });
      setFeedback(result.saved ? "路线已保存到个人中心。" : "路线已生成。");
      requestAnimationFrame(() => resultRef.current?.focus());
    } catch (error) {
      if (!mounted.current) return;
      const response = isAxiosError(error) ? error.response : undefined;
      if (response?.status === 401) {
        setNeedsLogin(true);
        setFeedback("登录游客账号后即可生成并保存路线。");
      } else {
        setFeedback(readText(response?.data?.detail) || "暂时无法生成路线，已保留你的出行偏好，请稍后再试。");
      }
    } finally {
      submitting.current = false;
      if (mounted.current) setLoading(false);
    }
  }

  return <article className="guide-paper guide-planner">
    <div className="guide-spread">
      <header className="guide-heading">
        <h1>文化路线</h1><p className="guide-subtitle">按自己的节奏，走访湖畔村落。</p>
        <p className="guide-intro">选好时长和同行人群，生成一份带游览顺序、停留时长与看点的行程。登录后，路线会保存到个人中心。</p>
      </header>
      <PhotoSpread images={["/knowledge-base/locations/zouhun-bridge/images/1.jpeg"]} alt="游客沿着木桥步行穿过绿色湿地" />
    </div>
    <form onSubmit={createRoute} className="guide-planner-form">
      <section className="guide-section">
        <h2>灵感模板</h2>
        <div className="guide-templates">{templates.map((template) => <button type="button" key={template.id}
          aria-pressed={template.id === templateId} disabled={loading}
          onClick={() => updateDraft({ templateId: template.id, profile: template.profile, need: template.need })}>
          <span><strong>{template.title}</strong><small>{template.hint}</small></span><ArrowRight size={17} aria-hidden="true" />
        </button>)}</div>
      </section>
      <section className="guide-section"><h2>出行偏好</h2>
        {(Object.keys(choices) as Field[]).map((field) => <fieldset key={field} className="guide-fieldset" disabled={loading}>
          <legend>{choices[field].title}</legend><div>{Object.entries(choices[field].options).map(([value, label]) =>
            <label className="guide-choice" key={value}>
              <input type="radio" name={field} value={value} checked={profile[field] === value}
                onChange={() => updateDraft({ templateId: "", profile: { ...profile, [field]: value } })} />
              <span>{label}</span>
            </label>
          )}</div>
        </fieldset>)}
        <label className="guide-note"><span>额外需求 <small>选填</small></span>
          <textarea rows={2} value={need} disabled={loading} onChange={(event) => updateDraft({ need: event.target.value })} placeholder="例如，想多听母系家庭的故事，尽量少走台阶。" />
        </label>
        <button className="guide-primary" type="submit" disabled={loading}><Route size={18} aria-hidden="true" />{loading ? "正在生成路线…" : "生成文化路线"}</button>
        <div role="status" className="guide-feedback">{feedback}{needsLogin && <Link to={buildUserProfilePath()}
          state={{ resumeGuide: true, resumeGuestDraft: storageKey === guestDraftKey }}>去登录<ArrowRight size={15} aria-hidden="true" /></Link>}</div>
      </section>
    </form>
    {stops.length > 0 && <div className="guide-route-result" ref={resultRef} tabIndex={-1}>
      <h2>{readText(plan?.route?.title) || "文化导览路线"}</h2>
      {(isSaved || generatedAt) && <p className="guide-result-meta">{[isSaved && "已保存", generatedAt].filter(Boolean).join(" · ")}</p>}
      {readText(plan?.route?.requirement) && <p>{plan?.route?.requirement}</p>}
      <ol>{stops.map((stop, index) => <li key={index}>
        <time>{readText(stop.time)}</time><div><h3>{stop.location}</h3>
          {Number(stop.stay_minutes) > 0 && <small>停留约 {Number(stop.stay_minutes)} 分钟</small>}
          {readText(stop.highlight) && <p>{stop.highlight}</p>}
        </div>
      </li>)}</ol>
      <div className="guide-result-actions">
        <button type="button" className="guide-primary" disabled={loading} onClick={() => void createRoute()}>再生成一版</button>
        <GuideLink to={buildUserProfilePath()}>我的路线</GuideLink><GuideLink to="/checkin">去打卡</GuideLink>
      </div>
    </div>}
    <AudioGuides />
    <Link className="guide-back guide-reading" to="/mosuo-culture"><Map size={17} aria-hidden="true" />阅读摩梭文化介绍<ArrowRight size={16} aria-hidden="true" /></Link>
  </article>;
}

export default function GuidePage() {
  const location = useLocation();
  const [storageKey, setStorageKey] = useState(draftKeyForUser);
  useEffect(() => {
    const refresh = () => setStorageKey(draftKeyForUser());
    window.addEventListener("lugu:user-session-changed", refresh);
    window.addEventListener("pageshow", refresh);
    return () => {
      window.removeEventListener("lugu:user-session-changed", refresh);
      window.removeEventListener("pageshow", refresh);
    };
  }, []);
  const seed = location.state?.cultureSeed;
  const owner = getUserSessionUsername();
  const resumeLogin = !!owner && location.state?.resumeGuestDraft === true && location.state?.resumeGuideOwner === owner;
  return <CulturePlanner key={location.key + storageKey} storageKey={storageKey} entryKey={location.key}
    seed={!seed?.owner || seed.owner === owner ? seed : undefined} resumeLogin={resumeLogin} />;
}
