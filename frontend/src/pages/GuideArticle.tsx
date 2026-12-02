import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import { ArrowLeft, ArrowUpRight, ChevronLeft, ChevronRight, ImageOff } from "lucide-react";
import { Link, useLocation } from "react-router-dom";
import { fetchKnowledgeBaseCommonPage } from "../api";
import "./guide-pages.css";

interface TopicData {
  coverImage?: string;
  coverAlt?: string;
  title?: string;
  name?: string;
  description?: string;
  subtitle?: string;
  details?: {
    introduction?: string;
    highlights?: string[];
    experienceTips?: string[];
    bestSeasonToVisit?: string;
    recommendedDuration?: string;
    accommodationTips?: string;
  };
  sections?: Record<string, string>;
}

const backDestinations: Record<string, [string, string]> = {
  home: ["/home", "目的地首页"], overview: ["/lugu-lake", "走近泸沽湖"], global: ["/explore", "环湖景点"], eco: ["/eco", "生态手记"],
};

export function BackLink({ panel = "home" }: { panel?: string }) {
  const [path, label] = backDestinations[panel] || backDestinations.global;
  const fromSearch = useLocation().state?.fromSearch;
  const search = path === "/explore" && typeof fromSearch === "string" && fromSearch.startsWith("?") ? fromSearch : "";
  return <Link className="guide-back" to={{ pathname: path, search }} state={path === "/explore" ? { returnToDirectory: true } : null}>
    <ArrowLeft size={16} aria-hidden="true" />{label}
  </Link>;
}

export function ArticleStatus({ title, loading, retry, panel }: {
  title: string; loading: boolean; retry: () => void; panel?: string;
}) {
  return <article className="guide-paper">
    <BackLink panel={panel} />
    <div className="guide-status">
      <h1>{title}</h1>
      <p role="status">{loading ? "正在读取导览资料…" : "暂时无法读取这份资料。"}</p>
      {!loading && <button type="button" className="guide-primary" onClick={retry}>重新加载</button>}
    </div>
  </article>;
}

export function PhotoSpread({ images, alt, caption, title }: {
  images: string[]; alt: string; caption?: string; title?: string;
}) {
  const [missing, setMissing] = useState<string[]>([]);
  const [position, setPosition] = useState(0);
  const available = images.filter((src) => !missing.includes(src));
  const index = Math.min(position, available.length - 1);
  const src = available[index];
  if (!src) return <div className="guide-photo-empty"><ImageOff size={24} aria-hidden="true" /><span>照片暂时无法显示</span></div>;
  const canSwitch = available.length > 1;
  return <figure className="guide-photo" aria-label={title}>
    <img src={src} alt={alt} {...{ fetchpriority: "high" }} width="960" height="610"
      onError={() => setMissing((previous) => [...previous, src])} />
    {(caption || canSwitch) && <figcaption>
      {caption && <span>{caption}</span>}
      {canSwitch && <div className="guide-photo-controls">
        <button type="button" aria-label="上一张照片" onClick={() => setPosition((index + available.length - 1) % available.length)}><ChevronLeft size={17} /></button>
        <span aria-live="polite">{index + 1} / {available.length}</span>
        <button type="button" aria-label="下一张照片" onClick={() => setPosition((index + 1) % available.length)}><ChevronRight size={17} /></button>
      </div>}
    </figcaption>}
  </figure>;
}

export function InfoSection({ title, rows }: { title: string; rows: [string, string | undefined][] }) {
  const entries = rows.filter(([, value]) => typeof value === "string" && value.trim());
  if (!entries.length) return null;
  return <section className="guide-section"><h2>{title}</h2>
    <dl className="guide-facts">{entries.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
  </section>;
}

export function TextList({ items }: { items?: string[] }) {
  const texts = Array.isArray(items) ? items.filter((item) => typeof item === "string" && item.trim()) : [];
  if (!texts.length) return null;
  return <ul className="guide-list">{texts.map((text, index) => <li key={`${text}-${index}`}>{text}</li>)}</ul>;
}

export function GuideLink({ to, children }: { to: string; children: ReactNode }) {
  return <Link className="guide-link" to={to}>{children}<ArrowUpRight size={19} aria-hidden="true" /></Link>;
}

const topics = {
  "lugu-lake": {
    title: "泸沽湖整体介绍",
    photo: "/knowledge-base/locations/caohai-wetland/images/1.jpeg",
    alt: "远山环抱，湖面映着岸边的绿树",
    next: "/mosuo-culture",
    nextTitle: "了解摩梭文化",
  },
  "mosuo-culture": {
    title: "摩梭文化介绍",
    photo: "/knowledge-base/locations/mosuo-museum/images/2.jpeg",
    alt: "停泊在泸沽湖岸边的木船",
    next: "/guide",
    nextTitle: "规划文化路线",
  },
};

export function TopicArticle({ slug }: { slug: keyof typeof topics }) {
  const topic = topics[slug];
  const [attempt, setAttempt] = useState(0);
  const [data, setData] = useState<TopicData | null | undefined>(undefined);
  useEffect(() => {
    let active = true;
    setData(undefined);
    fetchKnowledgeBaseCommonPage(slug).then((result) => {
      if (active) setData(result?.name || result?.title ? result : null);
    }).catch(() => { if (active) setData(null); });
    return () => { active = false; };
  }, [slug, attempt]);

  if (!data) return <ArticleStatus title={topic.title} loading={data === undefined} retry={() => setAttempt((value) => value + 1)} />;
  const details = data.details || {};
  const sections = data.sections || {};
  return <article className="guide-paper">
    <BackLink />
    <div className="guide-spread">
      <header className="guide-heading"><h1>{data.title || data.name}</h1>
        {data.subtitle && <p className="guide-subtitle">{data.subtitle}</p>}
        {data.description && <p className="guide-intro">{data.description}</p>}
      </header>
      <PhotoSpread images={[data.coverImage || topic.photo]} alt={data.coverAlt || topic.alt} />
    </div>
    <div className="guide-columns">
      {(details.introduction || details.highlights?.length) ? <section className="guide-section"><h2>{sections.highlightsTitle || "值得留意"}</h2>
        {details.introduction && details.introduction !== data.description && <p>{details.introduction}</p>}
        <TextList items={details.highlights} />
      </section> : null}
      {slug === "lugu-lake"
        ? <InfoSection title={sections.tipsTitle || sections.visitTipsTitle || "游览建议"} rows={[
            ["适游季节", details.bestSeasonToVisit], ["建议时长", details.recommendedDuration], ["住宿建议", details.accommodationTips],
          ]} />
        : Array.isArray(details.experienceTips) && details.experienceTips.length > 0 && <section className="guide-section"><h2>{sections.tipsTitle || sections.experienceTipsTitle || "参访建议"}</h2><TextList items={details.experienceTips} /></section>}
    </div>
    <GuideLink to={topic.next}>{topic.nextTitle}</GuideLink>
  </article>;
}
