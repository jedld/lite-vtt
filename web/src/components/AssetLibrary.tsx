import { useMemo, useState } from "react";
import type { Asset } from "../types";

type Props = {
  assets: Asset[];
  onAdd: (assetId: string, layerId?: string) => void;
};

const AssetLibrary = ({ assets, onAdd }: Props) => {
  const [query, setQuery] = useState("");

  const normalizedQuery = query.trim().toLowerCase();

  const filteredAssets = useMemo(() => {
    if (!normalizedQuery) {
      return assets;
    }

    return assets.filter((asset) => {
      const nameMatch = asset.name.toLowerCase().includes(normalizedQuery);
      const tagMatch = asset.tags?.some((tag) => tag.toLowerCase().includes(normalizedQuery));
      return nameMatch || Boolean(tagMatch);
    });
  }, [assets, normalizedQuery]);

  if (!assets.length) {
    return <p>Loading manifest…</p>;
  }

  return (
    <div>
      <div style={{ marginBottom: "0.75rem" }}>
        <input
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search assets by name or tag"
          style={{ width: "100%", padding: "0.35rem 0.5rem", borderRadius: 4, border: "1px solid #cbd5f5" }}
        />
      </div>

      {!filteredAssets.length ? <p>No assets match that search.</p> : null}

      {filteredAssets.map((asset: Asset) => (
        <div className="asset-card" key={asset.id}>
          <img src={asset.src} alt={asset.name} />
          <div style={{ flex: 1 }}>
            <strong>{asset.name}</strong>
            <p style={{ margin: 0, fontSize: "0.8rem", color: "#94a3b8" }}>
              {asset.width}×{asset.height}px
            </p>
            {asset.tags?.length ? (
              <p style={{ margin: "0.2rem 0", fontSize: "0.75rem", color: "#0f172a" }}>
                {asset.tags.map((tag) => (
                  <span
                    key={tag}
                    style={{
                      display: "inline-block",
                      background: "#e2e8f0",
                      borderRadius: 999,
                      padding: "0.05rem 0.4rem",
                      marginRight: 4,
                    }}
                  >
                    #{tag}
                  </span>
                ))}
              </p>
            ) : null}
            {asset.backSrc ? (
              <p style={{ margin: 0, fontSize: "0.75rem", color: "#38bdf8" }}>Double-sided</p>
            ) : null}
          </div>
          <button onClick={() => onAdd(asset.id)}>Place</button>
        </div>
      ))}
    </div>
  );
};

export default AssetLibrary;
