import { useEffect, useState } from "react";
import { useLocation, useParams } from "react-router-dom";
import { MapPin } from "lucide-react";
import { fetchLocationDetail, knowledgeBaseImageUrls } from "../api";
import { formatCategoryLabel } from "../labels";
import { ArticleStatus, BackLink, GuideLink, InfoSection, PhotoSpread, TextList } from "./GuideArticle";

interface LocationDetail {
  name: string;
  slug?: string;
  category?: string;
  description?: string;
  latitude?: number | string | null;
  longitude?: number | string | null;
  images?: { basePath?: string; files?: string[] };
  details?: {
    introduction?: string; highlights?: string[]; bestSeasonToVisit?: string;
    recommendedDuration?: string; accommodationTips?: string;
  };
  location?: { province?: string; city?: string; district?: string; address?: string };
  facilities?: Record<string, boolean>;
  ticketInfo?: {
    price?: number | string; currency?: string; openingHours?: string;
    bookingTips?: string; remark?: string; validDays?: number;
  };
  transportation?: { byAir?: string; byTrain?: string; byBus?: string; byBoat?: string };
  sections?: Record<string, string>;
}

const facilityLabels = {
  parking: "停车场", restroom: "卫生间", foodAndDrink: "餐饮", accommodation: "住宿", medicalService: "医疗服务",
};

function coordinate(value: LocationDetail["latitude"], limit: number) {
  if (value == null || (typeof value === "string" && !value.trim())) return null;
  const number = Number(value);
  return Number.isFinite(number) && Math.abs(number) <= limit ? Math.abs(number).toFixed(4) : null;
}

function LocationArticle({ id, panel }: { id: string; panel: string }) {
  const [item, setItem] = useState<LocationDetail | null | undefined>(undefined);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    setItem(undefined);
    fetchLocationDetail(id).then((result) => {
      if (active) setItem(result?.name ? result : null);
    }).catch(() => { if (active) setItem(null); });
    return () => { active = false; };
  }, [id, attempt]);
  if (!item) return <ArticleStatus title="景点详情" panel={panel} loading={item === undefined} retry={() => setAttempt((value) => value + 1)} />;

  const details = item.details || {};
  const location = item.location || {};
  const travel = item.transportation || {};
  const ticket = item.ticketInfo || {};
  const sections = item.sections || {};
  const { latitude, longitude } = item;
  const lat = coordinate(latitude, 90);
  const lon = coordinate(longitude, 180);
  const images: string[] = knowledgeBaseImageUrls(item.slug, item);
  const facilities: [string, string | undefined][] = Object.entries(facilityLabels).map(([key, label]) => {
    const available = item.facilities?.[key];
    return [label, typeof available === "boolean" ? (available ? "提供" : "未提供") : undefined];
  });
  const price = typeof ticket.price === "number"
    ? `${ticket.price} ${!ticket.currency || ticket.currency === "CNY" ? "元" : ticket.currency}`
    : ticket.price;

  return <article className="guide-paper">
    <BackLink panel={panel} />
    <div className={images.length ? "guide-spread" : "guide-spread guide-spread-text"}>
      <header className="guide-heading">
        <div className="guide-place-meta"><MapPin size={15} aria-hidden="true" />{formatCategoryLabel(item.category)}
          {location.district && <><span aria-hidden="true">/</span>{location.district}</>}
        </div>
        <h1>{item.name}</h1>
        {item.description && <p className="guide-intro">{item.description}</p>}
        {lat && lon && <p className="guide-coordinates" aria-label="纬度和经度">{lat}°{Number(latitude) < 0 ? "S" : "N"} &nbsp; {lon}°{Number(longitude) < 0 ? "W" : "E"}</p>}
      </header>
      {images.length > 0 && <PhotoSpread images={images} alt={`${item.name}的景点照片`} caption={item.name} title={sections.galleryTitle || "景点图片"} />}
    </div>
    {details.introduction && details.introduction !== item.description && <p className="guide-extra-intro">{details.introduction}</p>}
    <div className="guide-columns">
      {Array.isArray(details.highlights) && details.highlights.length > 0 && <section className="guide-section">
        <h2>{sections.highlightsTitle || "景点亮点"}</h2><TextList items={details.highlights} />
      </section>}
      <InfoSection title={sections.visitInfoTitle || "游览信息"} rows={[
        ["适游季节", details.bestSeasonToVisit], ["建议时长", details.recommendedDuration], ["住宿建议", details.accommodationTips],
      ]} />
      <InfoSection title={sections.locationTitle || "位置信息"} rows={[
        ["所在地区", [location.province, location.city, location.district].filter(Boolean).join(" · ")], ["地址", location.address],
      ]} />
      <InfoSection title={sections.transportationTitle || "交通方式"} rows={[
        ["飞机", travel.byAir], ["火车", travel.byTrain], ["大巴", travel.byBus], ["游船", travel.byBoat],
      ]} />
      <InfoSection title={sections.facilitiesTitle || "设施服务"} rows={facilities} />
      <InfoSection title={sections.ticketInfoTitle || sections.ticketTitle || "票务信息"} rows={[
        ["门票", price], ["开放时间", ticket.openingHours], ["有效期", ticket.validDays ? `${ticket.validDays} 天` : undefined],
        ["预订须知", ticket.bookingTips], ["备注", ticket.remark],
      ]} />
    </div>
    <GuideLink to="/guide">规划游览路线</GuideLink>
  </article>;
}

export default function LocationDetailPage() {
  const { id = "" } = useParams<{ id: string }>();
  const fromPanel = useLocation().state?.fromPanel;
  return <LocationArticle key={id} id={id} panel={fromPanel || "global"} />;
}
