import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigationType, useSearchParams } from "react-router-dom";
import { ArrowLeft, Search, X } from "lucide-react";
import {
  fetchKnowledgeBaseHotels,
  fetchKnowledgeBaseLocationsIndex,
  fetchKnowledgeBaseNearbySpots,
  fetchLocations,
} from "../api";
import { formatCategoryLabel } from "../labels";
import { SpotCard } from "../components/SpotCard";

let lastSelection;

function NearbyPlaces() {
  const [open, setOpen] = useState(false);
  const [lists, setLists] = useState(null);
  useEffect(() => {
    if (!open || lists) return;
    let active = true;
    Promise.allSettled([fetchKnowledgeBaseNearbySpots(), fetchKnowledgeBaseHotels()]).then((results) => {
      if (active) setLists(results.map((result) => (Array.isArray(result.value) ? result.value : [])));
    });
    return () => {
      active = false;
    };
  }, [open, lists]);
  return (
    <details className="nearby-details" open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>周边景点与住宿</summary>
      {!lists ? (
        <p role="status">正在读取周边信息…</p>
      ) : (
        lists.map((items, index) => (
          <section key={index}>
            <h3>{index === 0 ? "周边景点" : "周边住宿"}</h3>
            {items.length ? (
              items.map((item, i) => (
                <p key={i}>
                  <strong>{item.name}</strong>　{item.distance || item.price}　{item.description}
                </p>
              ))
            ) : (
              <p>暂无收录信息。</p>
            )}
          </section>
        ))
      )}
    </details>
  );
}

export default function DirectoryPage() {
  const [params, setParams] = useSearchParams();
  const { search, state } = useLocation();
  const navigationType = useNavigationType();
  const restore = useRef(navigationType === "POP" || state?.returnToDirectory);
  const query = params.get("q") || "";
  const category = params.get("category") || "";
  const [spots, setSpots] = useState(null);
  const [attempt, setAttempt] = useState(0);
  const [failed, setFailed] = useState(false);
  useLayoutEffect(() => {
    if (!spots || !restore.current) return;
    restore.current = false;
    if (lastSelection?.search !== search) return;
    const card = document.getElementById(lastSelection.id);
    if (!card) return;
    window.scrollTo(0, lastSelection.top);
    card.focus({ preventScroll: true });
  }, [spots, search]);
  useEffect(() => {
    let active = true;
    setSpots(null);
    setFailed(false);
    async function load() {
      try {
        const catalog = await fetchKnowledgeBaseLocationsIndex();
        const list = catalog?.length ? catalog : await fetchLocations();
        if (active)
          setSpots(Array.isArray(list) ? list.filter((item) => item && (item.slug || item.id)) : []);
      } catch {
        if (active) {
          setFailed(true);
          setSpots([]);
        }
      }
    }
    void load();
    return () => {
      active = false;
    };
  }, [attempt]);
  function changeFilter(key, value) {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    setParams(next, { replace: true });
  }
  const categories = [...new Set((spots || []).map((item) => formatCategoryLabel(item.category)))];
  const visible = (spots || []).filter(
    (item) =>
      (!category || formatCategoryLabel(item.category) === category) &&
      (item.name + (item.description || "")).includes(query.trim()),
  );
  return (
    <div className="editorial-page content-width">
      <Link className="return-link" to="/home">
        <ArrowLeft size={15} />
        目的地首页
      </Link>
      <div className="editorial-heading">
        <h1>环湖景点</h1>
        <p>从湖湾、湿地到村落，寻找下一站。</p>
      </div>
      <div className="directory-toolbar">
        <div className="directory-filters" aria-label="按景点类别筛选">
          {["", ...categories].map((value) => (
            <button
              key={value}
              type="button"
              aria-pressed={category === value}
              onClick={() => changeFilter("category", value)}
            >
              {value || "全部"}
            </button>
          ))}
        </div>
        <label className="directory-search">
          <Search size={17} />
          <input
            aria-label="搜索景点"
            placeholder="搜索景点"
            value={query}
            onChange={(e) => changeFilter("q", e.target.value)}
          />
          {query && (
            <button type="button" aria-label="清空搜索" onClick={() => changeFilter("q", "")}>
              <X size={15} />
            </button>
          )}
        </label>
      </div>
      <p role="status" className="results-count">
        {spots === null
          ? "正在读取景点…"
          : failed
            ? "景点目录暂时无法读取。"
            : `共 ${visible.length} 处景点`}
      </p>
      {visible.length > 0 ? (
        <div className="spot-grid">
          {visible.map((spot) => (
            <SpotCard key={spot.slug || spot.id} spot={spot} onSelect={(event) => {
              lastSelection = { search, top: window.scrollY, id: event.currentTarget.id };
            }} />
          ))}
        </div>
      ) : (
        spots !== null && (
          <div className="page-status">
            <h2>
              {failed ? "暂时无法加载" : query || category ? "没有找到匹配的景点" : "景点目录待更新"}
            </h2>
            {failed ? (
              <button className="lake-action" onClick={() => setAttempt((a) => a + 1)}>
                重新加载
              </button>
            ) : (
              (query || category) && (
                <button className="lake-action" onClick={() => setParams({}, { replace: true })}>
                  清除筛选
                </button>
              )
            )}
          </div>
        )
      )}
      <NearbyPlaces />
    </div>
  );
}
