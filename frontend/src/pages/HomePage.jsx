import { useEffect, useState } from "react";
import { Link, Navigate, useLocation } from "react-router-dom";
import {
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  ChevronLeft,
  ChevronRight,
  CloudSun,
  Compass,
  Feather,
  MapPin,
  Mountain,
  Route,
  ShoppingBag,
  Ticket,
} from "lucide-react";
import { fetchKnowledgeBaseOverview } from "../api";
import { SpotCard } from "../components/SpotCard";

const slides = [
  {
    image: "/images/lugu-sunset-1680.webp",
    caption: "泸沽湖 · 湖面落日",
    alt: "夕阳映在湖面上，远山与湖岛层层相接",
  },
  { image: "/images/zouhun-bridge-cover.webp", caption: "草海 · 走婚桥", alt: "木桥蜿蜒穿过绿色湿地" },
  {
    image: "/images/xiaoluoshui-village-cover.webp",
    caption: "小落水村 · 湖畔舟影",
    alt: "彩色木船停靠在村落的湖岸",
  },
];

const themes = [
  { title: "湖区概览", note: "初识高原湖泊", path: "/lugu-lake", icon: Mountain },
  { title: "摩梭文化", note: "探访湖畔人家", path: "/mosuo-culture", icon: BookOpen },
  { title: "生态手记", note: "观察湿地万物", path: "/eco", icon: Feather },
  { title: "行程规划", note: "定制环湖路线", path: "/guide", icon: Route },
];
const featured = [
  { name: "里格半岛", slug: "lige-peninsula", caption: "湖湾风光" },
  { name: "走婚桥", slug: "zouhun-bridge", caption: "木桥与湿地" },
  { name: "小落水村", slug: "xiaoluoshui-village", caption: "湖畔村落" },
];
const legacyPaths = { overview: "/lugu-lake", global: "/explore", culture: "/guide", eco: "/eco" };

function Hero() {
  const [current, setCurrent] = useState(0);
  const slide = slides[current];
  function advance(change) {
    setCurrent((index) => (index + change + slides.length) % slides.length);
  }
  return (
    <section className="lake-hero" aria-label="泸沽湖风景">
      <picture key={slide.image}>
        {current === 0 && <source media="(max-width: 720px)" srcSet="/images/lugu-sunset-800.webp" />}
        <img
          className="hero-photo"
          src={slide.image}
          alt={slide.alt}
          fetchpriority="high"
          width="1680"
          height="1141"
        />
      </picture>
      <div className="hero-shade" />
      <div className="hero-inner">
        <div className="hero-story">
          <h1>遇见泸沽湖</h1>
          <p className="hero-english" lang="en">
            Lugu Lake
          </p>
          <p className="hero-copy">沿着湖岸，走进摩梭人家与高原湿地。</p>
          <Link className="hero-link" to="/explore">
            探索环湖景点 <ArrowRight size={18} />
          </Link>
        </div>
        <div className="hero-foot">
          <span className="hero-location">
            <MapPin size={15} /> 川滇交界
            <span className="hero-divider" />
            泸沽湖
          </span>
          <div className="hero-controls">
            <span className="photo-caption" aria-live="polite">
              {slide.caption}
            </span>
            <span className="slide-count">
              <b>{String(current + 1).padStart(2, "0")}</b>
              <i>/</i>03
            </span>
            <button type="button" onClick={() => advance(-1)} aria-label="上一张湖景">
              <ChevronLeft size={18} />
            </button>
            <button type="button" onClick={() => advance(1)} aria-label="下一张湖景">
              <ChevronRight size={18} />
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}

const weatherLabels = {
  0: "晴朗",
  1: "大部晴朗",
  2: "局部多云",
  3: "多云",
  45: "雾",
  48: "冻雾",
  51: "毛毛雨",
  53: "毛毛雨",
  55: "毛毛雨",
  61: "小雨",
  63: "中雨",
  65: "大雨",
  71: "小雪",
  73: "中雪",
  75: "大雪",
  80: "阵雨",
  81: "阵雨",
  82: "强阵雨",
  95: "雷雨",
};
let recentWeather;
function TravelServices() {
  const [open, setOpen] = useState("");
  const [overview, setOverview] = useState(null);
  const [weather, setWeather] = useState("");
  useEffect(() => {
    if (!open || open === "weather" || overview) return;
    let active = true;
    fetchKnowledgeBaseOverview()
      .then((data) => {
        if (active) setOverview(data?.overview ?? {});
      })
      .catch(() => {
        if (active) setOverview({});
      });
    return () => {
      active = false;
    };
  }, [open, overview]);
  useEffect(() => {
    if (open !== "weather") return;
    if (recentWeather && Date.now() < recentWeather.expires) {
      setWeather(recentWeather.text);
      return;
    }
    let active = true;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 6000);
    setWeather("正在读取湖区天气…");
    async function load() {
      try {
        const response = await fetch(
          "https://api.open-meteo.com/v1/forecast?latitude=27.6931&longitude=100.7883&current=temperature_2m,weather_code&daily=temperature_2m_min,temperature_2m_max&timezone=Asia%2FShanghai&forecast_days=1",
          { signal: controller.signal },
        );
        if (!response.ok) throw new Error();
        const data = await response.json();
        if (!Number.isFinite(data.current?.temperature_2m)) throw new Error();
        const low = data.daily?.temperature_2m_min?.[0],
          high = data.daily?.temperature_2m_max?.[0];
        const range =
          Number.isFinite(low) && Number.isFinite(high)
            ? `，今日 ${Math.round(low)}–${Math.round(high)}℃`
            : "";
        const text = `湖区实时气温 ${Math.round(data.current.temperature_2m)}℃ ${weatherLabels[data.current.weather_code] || ""}${range}。`;
        recentWeather = { text, expires: Date.now() + 600_000 };
        if (active) setWeather(text);
      } catch {
        if (active) setWeather("暂时无法读取实时天气，可查看完整预报。");
      } finally {
        clearTimeout(timeout);
      }
    }
    void load();
    return () => {
      active = false;
      clearTimeout(timeout);
      controller.abort();
    };
  }, [open]);
  const services = [
    { id: "weather", title: "湖区天气", icon: CloudSun },
    { id: "ticketing", title: "官方购票", icon: Ticket },
    { id: "shop", title: "文旅商城", icon: ShoppingBag },
  ];
  const info = overview?.[open];
  const href = open === "weather" ? "https://m.baidu.com/s?word=泸沽湖风景区天气预报" : info?.url;
  const hint =
    open === "weather"
      ? weather
      : !overview
        ? "正在读取服务信息…"
        : info?.hint || info?.description || "服务信息暂未发布。";
  return (
    <section className="travel-services">
      <h2>出行服务</h2>
      <div className="service-options">
        {services.map(({ id, title, icon: Icon }) => (
          <button
            type="button"
            key={id}
            aria-expanded={open === id}
            onClick={() => setOpen(open === id ? "" : id)}
          >
            <Icon size={19} />
            {title}
            <ArrowDownRight size={15} />
          </button>
        ))}
      </div>
      {open && (
        <div className="service-detail" role="status">
          {hint}
          {/^https?:\/\//i.test(href || "") && (
            <a href={href} target="_blank" rel="noreferrer">
              {open === "weather" ? "查看完整预报" : "打开服务入口"} <ArrowUpRight size={14} />
            </a>
          )}
        </div>
      )}
    </section>
  );
}

export default function HomePage() {
  const location = useLocation();
  const panel = location.state?.openPanel || new URLSearchParams(location.search).get("openPanel");
  if (Object.hasOwn(legacyPaths, panel))
    return (
      <Navigate
        replace
        to={legacyPaths[panel]}
        state={location.state?.cultureSeed ? { cultureSeed: location.state.cultureSeed } : null}
      />
    );
  return (
    <div className="destination-home">
      <Hero />
      <nav className="theme-strip content-width" aria-label="主题导览">
        {themes.map(({ title, note, path, icon: Icon }) => (
          <Link key={path} to={path}>
            <span className="theme-icon">
              <Icon size={24} strokeWidth={1.45} />
            </span>
            <span>
              <strong>{title}</strong>
              <small>{note}</small>
            </span>
            <ArrowUpRight className="theme-arrow" size={14} />
          </Link>
        ))}
      </nav>
      <div className="content-width">
        <section className="featured-spots">
          <div className="section-heading">
            <div>
              <h2>环湖精选</h2>
              <span className="section-english" lang="en">
                Around the Lake
              </span>
            </div>
            <Link className="text-link" to="/explore">
              全部景点 <ArrowRight size={16} />
            </Link>
          </div>
          <div className="spot-grid">
            {featured.map((spot) => (
              <SpotCard
                key={spot.slug}
                spot={spot}
                image={`/images/${spot.slug}-cover.webp`}
                caption={spot.caption}
                fromPanel="home"
              />
            ))}
          </div>
        </section>
        <TravelServices />
        <footer className="destination-footer">
          <Compass size={16} />
          泸沽湖旅行指南 <span lang="en">Lugu Lake Travel Guide</span>
        </footer>
      </div>
    </div>
  );
}
