import { ArrowUpRight, ImageOff } from "lucide-react";
import { Link, useLocation } from "react-router-dom";
import { useState } from "react";
import { formatCategoryLabel } from "../labels";
import { knowledgeBaseImageUrls } from "../api";

export function SpotCard({ spot, image, caption, fromPanel = "global", onSelect }) {
  const [failed, setFailed] = useState(false);
  const { search } = useLocation();
  const photo = image || knowledgeBaseImageUrls(spot.slug, spot)[0];
  return (
    <Link
      id={`spot-${spot.slug || spot.id}`}
      onClick={onSelect}
      to={`/locations/${encodeURIComponent(spot.slug || spot.id)}`}
      state={{ fromPanel, fromSearch: search }}
      className="spot-card"
    >
      <div className="spot-cover">
        {photo && !failed ? (
          <img
            src={photo}
            alt=""
            loading="lazy"
            decoding="async"
            width="512"
            height="384"
            onError={() => setFailed(true)}
          />
        ) : (
          <ImageOff size={24} aria-hidden="true" />
        )}
      </div>
      <div className="spot-caption">
        <div>
          <span>{caption || formatCategoryLabel(spot.category)}</span>
          <h3>{spot.name}</h3>
        </div>
        <ArrowUpRight size={20} aria-hidden="true" />
      </div>
    </Link>
  );
}
