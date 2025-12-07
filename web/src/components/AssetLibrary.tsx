import { useMemo, useState, type DragEvent } from "react";
import { Eye, MapPin, RectangleVertical, Edit, Copy, ArrowDownAZ, ArrowUpAZ, ChevronDown, ChevronRight, Upload, Download, Trash2 } from "lucide-react";
import type { Asset } from "../types";

type Props = {
  assets: Asset[];
  onAdd: (assetId: string, options?: { layerId?: string; kind?: "token" | "card" }) => void;
  onPreview?: (assetId: string) => void;
  onEditAsset?: (asset: Asset) => void;
  onDuplicateAsset?: (asset: Asset) => void;
  onImport?: () => void;
  isAdmin?: boolean;
};

type SortField = "name" | "id";
type SortDirection = "asc" | "desc";

const DEFAULT_GAME = "Uncategorized";

const AssetLibrary = ({ assets, onAdd, onPreview, onEditAsset, onDuplicateAsset, onImport, isAdmin }: Props) => {
  const [query, setQuery] = useState("");
  const [sortField, setSortField] = useState<SortField>("name");
  const [sortDirection, setSortDirection] = useState<SortDirection>("asc");
  const [expandedGames, setExpandedGames] = useState<Set<string>>(new Set());
  const [uploadProgress, setUploadProgress] = useState(0);
  const [uploadStage, setUploadStage] = useState<"idle" | "uploading" | "processing" | "complete" | "error">("idle");
  const [currentXhr, setCurrentXhr] = useState<XMLHttpRequest | null>(null);

  const handleImportFile = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;

    setUploadStage("uploading");
    setUploadProgress(0);

    try {
      const formData = new FormData();
      formData.append("file", file);

      // Use XMLHttpRequest for progress tracking
      const result = await new Promise<any>((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        setCurrentXhr(xhr);

        // Track upload progress
        xhr.upload.addEventListener("progress", (e) => {
          if (e.lengthComputable) {
            const percentComplete = (e.loaded / e.total) * 100;
            setUploadProgress(percentComplete);
          }
        });

        // Handle completion
        xhr.addEventListener("load", () => {
          if (xhr.status >= 200 && xhr.status < 300) {
            try {
              const response = JSON.parse(xhr.responseText);
              resolve(response);
            } catch (e) {
              reject(new Error("Failed to parse response"));
            }
          } else {
            try {
              const error = JSON.parse(xhr.responseText);
              reject(new Error(error.error || "Import failed"));
            } catch (e) {
              reject(new Error(`Import failed with status ${xhr.status}`));
            }
          }
        });

        // Handle errors
        xhr.addEventListener("error", () => {
          reject(new Error("Network error during upload"));
        });

        xhr.addEventListener("abort", () => {
          reject(new Error("Upload cancelled"));
        });

        // Send request
        xhr.open("POST", "/api/assets/import");
        xhr.send(formData);
      });

      // Processing stage
      setUploadStage("processing");
      setUploadProgress(100);

      // Short delay to show processing state
      await new Promise(resolve => setTimeout(resolve, 500));

      setUploadStage("complete");
      alert(`Import successful! Created: ${result.created}, Updated: ${result.updated}, Errors: ${result.errors}`);

      // Trigger refresh
      if (onImport) onImport();
      else window.location.reload();

    } catch (error: any) {
      console.error("Import error:", error);
      setUploadStage("error");
      if (error.message !== "Upload cancelled") {
        alert("Import failed: " + error.message);
      }
    } finally {
      setCurrentXhr(null);
      // Reset after a delay
      setTimeout(() => {
        setUploadStage("idle");
        setUploadProgress(0);
      }, 2000);
      // Reset input
      event.target.value = "";
    }
  };

  const handleCancelUpload = () => {
    if (currentXhr) {
      currentXhr.abort();
      setCurrentXhr(null);
    }
  };

  const handleDragStart = (event: DragEvent<HTMLElement>, asset: Asset, kind: "token" | "card") => {
    if (!event.dataTransfer) {
      return;
    }
    const payload = JSON.stringify({ assetId: asset.id, kind });
    event.dataTransfer.setData("application/x-lite-vtt-asset", payload);
    event.dataTransfer.setData("text/plain", payload);
    event.dataTransfer.effectAllowed = "copy";

    // Use the image as the drag ghost instead of the whole card
    const target = event.currentTarget as HTMLElement;
    const img = target.querySelector("img");
    if (img) {
      const rect = img.getBoundingClientRect();
      event.dataTransfer.setDragImage(img, rect.width / 2, rect.height / 2);
    }
  };

  const handleDeleteCategory = async (game: string, count: number) => {
    if (!confirm(`Are you sure you want to delete the category "${game}" and all ${count} assets in it?\n\nThis action cannot be undone.`)) {
      return;
    }

    try {
      const response = await fetch(`/api/assets/category/${encodeURIComponent(game)}`, {
        method: 'DELETE',
      });

      if (response.ok) {
        const result = await response.json();
        alert(`Category deleted successfully. Removed ${result.deletedAssets} assets.`);
        if (onImport) onImport(); // Trigger refresh
        else window.location.reload();
      } else {
        const error = await response.json();
        alert(`Failed to delete category: ${error.error}`);
      }
    } catch (error) {
      console.error("Delete category error:", error);
      alert("Failed to delete category");
    }
  };

  const normalizedQuery = query.trim().toLowerCase();

  const filteredAndSortedAssets = useMemo(() => {
    let result = assets;

    if (normalizedQuery) {
      result = assets.filter((asset) => {
        const nameMatch = asset.name.toLowerCase().includes(normalizedQuery);
        const tagMatch = asset.tags?.some((tag) => tag.toLowerCase().includes(normalizedQuery));
        const gameMatch = (asset.game || DEFAULT_GAME).toLowerCase().includes(normalizedQuery);
        return nameMatch || Boolean(tagMatch) || gameMatch;
      });
    }

    return [...result].sort((a, b) => {
      const valA = (a[sortField] || "").toLowerCase();
      const valB = (b[sortField] || "").toLowerCase();
      if (valA < valB) return sortDirection === "asc" ? -1 : 1;
      if (valA > valB) return sortDirection === "asc" ? 1 : -1;
      return 0;
    });
  }, [assets, normalizedQuery, sortField, sortDirection]);

  // Group assets by game
  const assetsByGame = useMemo(() => {
    const groups: Record<string, Asset[]> = {};
    for (const asset of filteredAndSortedAssets) {
      const game = asset.game || DEFAULT_GAME;
      if (!groups[game]) {
        groups[game] = [];
      }
      groups[game].push(asset);
    }
    // Sort game names alphabetically, but put "Uncategorized" last
    const sortedGames = Object.keys(groups).sort((a, b) => {
      if (a === DEFAULT_GAME) return 1;
      if (b === DEFAULT_GAME) return -1;
      return a.localeCompare(b);
    });
    return { groups, sortedGames };
  }, [filteredAndSortedAssets]);

  const toggleGameCollapse = (game: string) => {
    setExpandedGames(prev => {
      const next = new Set(prev);
      if (next.has(game)) {
        next.delete(game);
      } else {
        next.add(game);
      }
      return next;
    });
  };

  // Removed early return to allow importing when empty
  // if (!assets.length) {
  //   return <p>Loading manifest…</p>;
  // }

  return (
    <div className="asset-library-container">
      <div className="search-container">
        <input
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search assets…"
          className="asset-search-input"
        />
      </div>

      <div className="sort-controls" style={{ display: 'flex', gap: '0.5rem', padding: '0 0.25rem' }}>
        <select
          value={sortField}
          onChange={(e) => setSortField(e.target.value as SortField)}
          style={{ flex: 1, fontSize: '0.8rem', padding: '0.2rem' }}
        >
          <option value="name">Name</option>
          <option value="id">ID</option>
        </select>
        <button
          className="icon-only secondary"
          onClick={() => setSortDirection(prev => prev === "asc" ? "desc" : "asc")}
          title={`Sort ${sortDirection === "asc" ? "Ascending" : "Descending"}`}
        >
          {sortDirection === "asc" ? <ArrowDownAZ size={16} /> : <ArrowUpAZ size={16} />}
        </button>
        {onImport && (
          <label className={`icon-only secondary button ${uploadStage !== "idle" ? "disabled" : ""}`} title="Import Asset Package" style={{ cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center" }}>
            <input
              type="file"
              accept=".zip"
              onChange={handleImportFile}
              style={{ display: "none" }}
              disabled={uploadStage !== "idle"}
            />
            <Upload size={16} />
          </label>
        )}
      </div>

      {/* Upload Progress Bar */}
      {uploadStage !== "idle" && (
        <div style={{ padding: "0.5rem", backgroundColor: "#f5f5f5", borderRadius: "4px", margin: "0.5rem 0.25rem" }}>
          <div style={{ display: "flex", justifyContent: "space-between", marginBottom: "0.25rem", fontSize: "0.85rem" }}>
            <span>
              {uploadStage === "uploading" && "Uploading..."}
              {uploadStage === "processing" && "Processing package..."}
              {uploadStage === "complete" && "✓ Complete!"}
              {uploadStage === "error" && "✗ Error"}
            </span>
            <div style={{ display: "flex", gap: "0.5rem", alignItems: "center" }}>
              <span>{Math.round(uploadProgress)}%</span>
              {uploadStage === "uploading" && (
                <button
                  onClick={handleCancelUpload}
                  style={{ fontSize: "0.75rem", padding: "0.1rem 0.3rem" }}
                  className="secondary"
                >
                  Cancel
                </button>
              )}
            </div>
          </div>
          <div style={{ width: "100%", height: "8px", backgroundColor: "#ddd", borderRadius: "4px", overflow: "hidden" }}>
            <div
              style={{
                width: `${uploadProgress}%`,
                height: "100%",
                backgroundColor: uploadStage === "error" ? "#e74c3c" : uploadStage === "complete" ? "#27ae60" : "#3498db",
                transition: "width 0.3s ease, background-color 0.3s ease"
              }}
            />
          </div>
        </div>
      )}

      {!assets.length ? (
        <p className="empty-state">No assets found. Import a package to get started.</p>
      ) : !filteredAndSortedAssets.length ? (
        <p className="empty-state">No assets match that search.</p>
      ) : null}

      <div className="asset-game-groups">
        {assetsByGame.sortedGames.map((game) => {
          const gameAssets = assetsByGame.groups[game];
          const isExpanded = expandedGames.has(game);

          return (
            <div key={game} className="asset-game-group">
              <div className="asset-game-header-row">
                <button
                  className="asset-game-header"
                  onClick={() => toggleGameCollapse(game)}
                >
                  {isExpanded ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                  <span className="game-name">{game}</span>
                  <span className="game-count">{gameAssets.length}</span>
                </button>
                {isAdmin && (
                  <>
                    <button
                      className="icon-only secondary"
                      title="Download Asset Pack"
                      onClick={(e) => {
                        e.stopPropagation();
                        window.open(`/api/assets/export/${encodeURIComponent(game)}`, "_blank");
                      }}
                    >
                      <Download size={16} />
                    </button>
                    <button
                      className="icon-only danger"
                      title="Delete Category"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleDeleteCategory(game, gameAssets.length);
                      }}
                    >
                      <Trash2 size={16} />
                    </button>
                  </>
                )}
              </div>

              {isExpanded && (
                <div className="asset-grid">
                  {gameAssets.map((asset: Asset) => (
                    <div
                      className="asset-card compact"
                      key={asset.id}
                      draggable
                      onDragStart={(event) => handleDragStart(event, asset, "token")}
                      title="Drag to place on board"
                      style={{ cursor: 'grab' }}
                    >
                      <div className="asset-row-top">
                        <div className="asset-thumb">
                          <img
                            src={asset.thumbnailSrc || asset.src}
                            alt={asset.name}
                            loading="lazy"
                          />
                          {asset.backSrc && <span className="badge-corner" title="Double-sided">DS</span>}
                        </div>

                        <div className="asset-info">
                          <div className="asset-header">
                            <strong title={asset.name}>{asset.name}</strong>
                            <span className="asset-meta">{asset.width}×{asset.height}</span>
                          </div>
                          <div className="asset-id-row">{asset.id}</div>

                          {asset.tags?.length ? (
                            <div className="asset-tags">
                              {asset.tags.slice(0, 3).map(tag => (
                                <span key={tag} className="tag">#{tag}</span>
                              ))}
                              {asset.tags.length > 3 && <span className="tag">+{asset.tags.length - 3}</span>}
                            </div>
                          ) : null}
                        </div>
                      </div>

                      <div className="asset-actions">
                        {onPreview && (
                          <button
                            className="icon-only secondary"
                            onClick={() => onPreview(asset.id)}
                            title="Preview Asset"
                          >
                            <Eye size={14} />
                          </button>
                        )}
                        {onEditAsset && (
                          <button
                            className="icon-only secondary"
                            onClick={() => onEditAsset(asset)}
                            title="Edit Asset"
                          >
                            <Edit size={14} />
                          </button>
                        )}
                        {onDuplicateAsset && (
                          <button
                            className="icon-only secondary"
                            onClick={() => onDuplicateAsset(asset)}
                            title="Duplicate Asset"
                          >
                            <Copy size={14} />
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};

export default AssetLibrary;
