import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowLeft, ArrowRight, Leaf } from "lucide-react";
import {
  fetchKnowledgeBaseCommonModule,
  fetchKnowledgeBaseCommonPage,
  fetchKnowledgeBaseLocationsIndex,
  fetchMyFootprints,
  getUserToken,
} from "../api";
import { clearUserSession } from "../auth";

function TextList({ items }) {
  return (
    Array.isArray(items) &&
    items.length > 0 && (
      <ul className="eco-list">
        {items.map((text, i) => (
          <li key={i}>{text}</li>
        ))}
      </ul>
    )
  );
}
function Species({ title, items }) {
  if (!items?.length) return null;
  return (
    <section className="eco-section">
      <h2>{title}</h2>
      {items.map((item) => (
        <details className="eco-species" key={item.name}>
          <summary>
            <span>{item.name}</span>
            <small>{item.scientificName}</small>
          </summary>
          <div>
            {item.protectionLevel && (
              <p>
                {item.protectionLevel} · {item.habitat}
              </p>
            )}
            <p>{item.introduction}</p>
            <TextList items={item.benefits?.environment} />
            <TextList items={item.benefits?.human} />
          </div>
        </details>
      ))}
    </section>
  );
}

function EcoFootprints() {
  const [recent, setRecent] = useState(null);
  const [failed, setFailed] = useState(false);
  const token = getUserToken();
  useEffect(() => {
    if (!token) return;
    let active = true;
    fetchMyFootprints(token)
      .then((list) => {
        if (active) setRecent(Array.isArray(list) ? list : []);
      })
      .catch((error) => {
        if (!active) return;
        if (error?.response?.status === 401) clearUserSession();
        setFailed(true);
      });
    return () => {
      active = false;
    };
  }, [token]);
  return (
    <section className="eco-section">
      <h2>我的生态足迹</h2>
      {!token ? (
        <p>
          登录后可查看已记录的景点和照片。{" "}
          <Link className="text-link" to="/me">
            前往登录 <ArrowRight size={15} />
          </Link>
        </p>
      ) : failed ? (
        <p>暂时无法读取足迹。</p>
      ) : recent === null ? (
        <p role="status">正在读取足迹…</p>
      ) : (
        <>
          <p>
            {recent.length} 条记录 ·{" "}
            {new Set(recent.map((item) => item.location_id).filter(Boolean)).size} 处景点 ·{" "}
            {recent.filter((item) => item.photo_url || item.media?.length).length} 条附图记录
          </p>
          <TextList
            items={recent.slice(0, 3).map((item) => item.location_name || item.title || "环湖足迹")}
          />
          <Link className="text-link" to="/checkin">
            记录新足迹 <ArrowRight size={15} />
          </Link>
        </>
      )}
    </section>
  );
}
export default function EcologyPage() {
  const [data, setData] = useState(null);
  const [spots, setSpots] = useState([]);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    setData(null);
    async function load() {
      try {
        const page = await fetchKnowledgeBaseCommonPage("eco-guide");
        if (!page) throw new Error();
        const modules = await Promise.all(
          Object.entries(page.moduleFiles || {}).map(async ([key, file]) => [
            key,
            await fetchKnowledgeBaseCommonModule(file).catch(() => null),
          ]),
        );
        if (active)
          setData({
            page,
            ...Object.fromEntries(modules),
            partial: modules.some(([, value]) => !value),
          });
      } catch {
        if (active) setData({ error: true });
      }
    }
    void load();
    fetchKnowledgeBaseLocationsIndex()
      .then((items) => {
        if (active)
          setSpots(
            (items || [])
              .filter((item) => /nature|natural|wetland|自然/.test(item.category))
              .slice(0, 4),
          );
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [attempt]);
  const sections = data?.page?.sections || {};
  return (
    <article className="editorial-page eco-page content-width">
      <Link className="return-link" to="/home">
        <ArrowLeft size={15} />
        目的地首页
      </Link>
      <div className="eco-hero">
        <img
          src="/knowledge-base/locations/caohai-wetland/images/1.jpeg"
          alt="群山与湿地环抱的湖面"
          width="512"
          height="384"
        />
        <div>
          <Leaf size={27} />
          <h1>生态手记</h1>
          <p>{data?.page?.subtitle || "珍稀动植物与湖区共生系统"}</p>
        </div>
      </div>
      {data === null && (
        <p className="page-status" role="status">
          正在读取生态导览…
        </p>
      )}
      {(data?.error || data?.partial) && (
        <div role="status" className="load-note">
          部分生态资料暂时无法读取。{" "}
          <button type="button" className="text-link" onClick={() => setAttempt((a) => a + 1)}>
            重新加载
          </button>
        </div>
      )}
      {data?.page && (
        <div className="eco-columns">
          <div>
            <section className="eco-section">
              <h2>{sections.scienceTitle || "生态科普"}</h2>
              <p>{data.science?.introduction || data.page.description}</p>
            </section>
            <Species title={sections.rareFaunaTitle || "珍稀动物"} items={data.rareFauna?.items} />
            <Species title={sections.rareFloraTitle || "珍稀植物"} items={data.rareFlora?.items} />
            {data.ecosystemBenefits && (
              <section className="eco-section">
                <h2>{sections.benefitsTitle || "生态价值"}</h2>
                <TextList items={data.ecosystemBenefits.environment} />
                <TextList items={data.ecosystemBenefits.human} />
              </section>
            )}
            {data.wellnessRoute?.items?.length > 0 && (
              <section className="eco-section">
                <h2>{sections.wellnessRouteTitle || "康养路线"}</h2>
                {data.wellnessRoute.items.map((item, index) => (
                  <div key={index} className="eco-route-stop">
                    <h3>
                      {item.period}　{item.time}
                    </h3>
                    <p>{item.activity}</p>
                    <small>{item.benefit}</small>
                  </div>
                ))}
                <p>{data.wellnessRoute.routeNote}</p>
              </section>
            )}
          </div>
          <aside>
            {data.observationTips && (
              <section className="eco-section">
                <h2>{sections.tipsTitle || "观察守则"}</h2>
                <TextList items={data.observationTips.items} />
              </section>
            )}
            {spots.length > 0 && (
              <section className="eco-section">
                <h2>沿途自然景点</h2>
                {spots.map((item) => (
                  <Link
                    className="eco-spot-link"
                    key={item.slug}
                    to={`/locations/${item.slug}`}
                    state={{ fromPanel: "eco" }}
                  >
                    {item.name}
                    <ArrowRight size={15} />
                  </Link>
                ))}
              </section>
            )}
            <EcoFootprints />
          </aside>
        </div>
      )}
    </article>
  );
}
