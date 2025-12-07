import { useState, useEffect, useMemo, useCallback } from "react";
import { Plus, Edit2, Trash2, LogIn, Users, X, LogOut, User, Copy, Search, Grid, List, SortAsc, SortDesc } from "lucide-react";
import type { Room } from "../types";
import RoomPreview from "./RoomPreview";

type Props = {
  isAdmin: boolean;
  onSelectRoom: (room: Room) => void;
  onLogout: () => void;
  username: string;
};

type RoomFormData = {
  label: string;
  description: string;
  allowed_games: string[];
  scaleFactor: number;
  enableTapping: boolean;
};

type ViewMode = "grid" | "list";
type SortField = "label" | "created_at" | "updated_at";
type SortOrder = "asc" | "desc";

// Active users per room: { [roomId]: Array<{ username, handCount }> }
type RoomUser = { username: string; handCount: number };
type RoomUsersMap = Record<number, RoomUser[]>;

const RoomSelector = ({ isAdmin, onSelectRoom, onLogout, username }: Props) => {
  const [rooms, setRooms] = useState<Room[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [editingRoom, setEditingRoom] = useState<Room | null>(null);
  const [cloningRoom, setCloningRoom] = useState<Room | null>(null);
  const [cloneLabel, setCloneLabel] = useState("");
  const [availableGames, setAvailableGames] = useState<string[]>([]);
  const [roomUsers, setRoomUsers] = useState<RoomUsersMap>({});
  const [formData, setFormData] = useState<RoomFormData>({
    label: "",
    description: "",
    allowed_games: [],
    scaleFactor: 1.0,
    enableTapping: true,
  });

  // Search and filtering
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedGameFilter, setSelectedGameFilter] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<ViewMode>("grid");
  const [sortField, setSortField] = useState<SortField>("label");
  const [sortOrder, setSortOrder] = useState<SortOrder>("asc");

  // Fetch active users in all rooms
  const fetchRoomUsers = useCallback(async () => {
    try {
      const res = await fetch("/api/room-users", { credentials: "include" });
      if (res.ok) {
        const data = await res.json();
        setRoomUsers(data);
      }
    } catch (err) {
      console.error("Failed to fetch room users:", err);
    }
  }, []);

  const fetchRooms = async () => {
    try {
      const res = await fetch("/api/rooms", { credentials: "include" });
      if (!res.ok) throw new Error("Failed to fetch rooms");
      const data = await res.json();
      setRooms(data);
      setError(null);
    } catch (err) {
      setError("Failed to load rooms");
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  // Fetch available game categories from manifest
  const fetchGames = async () => {
    try {
      const res = await fetch("/api/manifest", { credentials: "include" });
      if (!res.ok) return;
      const assets = await res.json();
      const games = new Set<string>();
      assets.forEach((asset: { game?: string }) => {
        if (asset.game) games.add(asset.game);
      });
      setAvailableGames(Array.from(games).sort());
    } catch (err) {
      console.error("Failed to fetch games:", err);
    }
  };

  useEffect(() => {
    fetchRooms();
    fetchGames();
    fetchRoomUsers();

    // Poll for room users every 10 seconds
    const interval = setInterval(fetchRoomUsers, 10000);
    return () => clearInterval(interval);
  }, [fetchRoomUsers]);

  const handleCreateRoom = async () => {
    try {
      const res = await fetch("/api/rooms", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify(formData),
      });
      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error || "Failed to create room");
      }
      await fetchRooms();
      setShowCreateModal(false);
      setFormData({ label: "", description: "", allowed_games: [], scaleFactor: 1.0, enableTapping: true });
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to create room");
    }
  };

  const handleUpdateRoom = async () => {
    if (!editingRoom) return;
    try {
      const res = await fetch(`/api/rooms/${editingRoom.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify(formData),
      });
      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error || "Failed to update room");
      }
      await fetchRooms();
      setEditingRoom(null);
      setFormData({ label: "", description: "", allowed_games: [], scaleFactor: 1.0, enableTapping: true });
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to update room");
    }
  };

  const handleDeleteRoom = async (roomId: number) => {
    if (!confirm("Are you sure you want to delete this room? This action cannot be undone.")) {
      return;
    }
    try {
      const res = await fetch(`/api/rooms/${roomId}`, {
        method: "DELETE",
        credentials: "include",
      });
      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error || "Failed to delete room");
      }
      await fetchRooms();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to delete room");
    }
  };

  const handleCloneRoom = async () => {
    if (!cloningRoom || !cloneLabel.trim()) return;
    try {
      const res = await fetch(`/api/rooms/${cloningRoom.id}/clone`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ label: cloneLabel.trim() }),
      });
      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error || "Failed to clone room");
      }
      await fetchRooms();
      closeCloneModal();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to clone room");
    }
  };

  const openCloneModal = (room: Room) => {
    setCloningRoom(room);
    setCloneLabel(`${room.label} (Copy)`);
  };

  const closeCloneModal = () => {
    setCloningRoom(null);
    setCloneLabel("");
  };

  const openEditModal = (room: Room) => {
    setEditingRoom(room);
    setFormData({
      label: room.label,
      description: room.description || "",
      allowed_games: room.allowed_games || [],
      scaleFactor: room.scaleFactor || 1.0,
      enableTapping: room.enableTapping !== false, // distinct check or default to true
    });
  };

  const closeModal = () => {
    setShowCreateModal(false);
    setEditingRoom(null);
    setFormData({ label: "", description: "", allowed_games: [], scaleFactor: 1.0, enableTapping: true });
  };

  const toggleGame = (game: string) => {
    setFormData(prev => ({
      ...prev,
      allowed_games: prev.allowed_games.includes(game)
        ? prev.allowed_games.filter(g => g !== game)
        : [...prev.allowed_games, game],
    }));
  };

  // Format user list for display (max 5 names + "X others")
  const formatUserList = (users: RoomUser[] | undefined): string => {
    if (!users || users.length === 0) return "";
    const MAX_DISPLAY = 5;
    const names = users.map(u => u.username);
    if (names.length <= MAX_DISPLAY) {
      return names.join(", ");
    }
    const displayed = names.slice(0, MAX_DISPLAY).join(", ");
    const remaining = names.length - MAX_DISPLAY;
    return `${displayed} +${remaining} other${remaining > 1 ? "s" : ""}`;
  };

  // Filter and sort rooms
  const filteredAndSortedRooms = useMemo(() => {
    let result = [...rooms];

    // Apply search filter
    if (searchQuery.trim()) {
      const query = searchQuery.toLowerCase();
      result = result.filter(room =>
        room.label.toLowerCase().includes(query) ||
        (room.description && room.description.toLowerCase().includes(query)) ||
        (room.allowed_games && room.allowed_games.some(g => g.toLowerCase().includes(query)))
      );
    }

    // Apply game filter
    if (selectedGameFilter) {
      result = result.filter(room =>
        room.allowed_games && room.allowed_games.includes(selectedGameFilter)
      );
    }

    // Apply sorting
    result.sort((a, b) => {
      let comparison = 0;
      switch (sortField) {
        case "label":
          comparison = a.label.localeCompare(b.label);
          break;
        case "created_at":
          comparison = new Date(a.created_at).getTime() - new Date(b.created_at).getTime();
          break;
        case "updated_at":
          comparison = new Date(a.updated_at).getTime() - new Date(b.updated_at).getTime();
          break;
      }
      return sortOrder === "asc" ? comparison : -comparison;
    });

    return result;
  }, [rooms, searchQuery, selectedGameFilter, sortField, sortOrder]);

  const toggleSortOrder = () => {
    setSortOrder(prev => prev === "asc" ? "desc" : "asc");
  };

  if (loading) {
    return (
      <div className="room-selector-container">
        <div className="room-selector-loading">Loading rooms...</div>
      </div>
    );
  }

  return (
    <div className="room-selector-container">
      <div className="room-selector-header">
        <h1><Users size={28} /> Game Rooms</h1>
        <p>Select a room to join or create a new one</p>
      </div>

      <div className="room-user-info">
        <User size={16} />
        <span>{username}</span>
        {isAdmin && <span className="admin-badge">Admin</span>}
        <button className="secondary small" onClick={onLogout}>
          <LogOut size={14} /> Log Out
        </button>
      </div>

      {error && (
        <div className="room-selector-error">
          {error}
          <button onClick={() => setError(null)}><X size={16} /></button>
        </div>
      )}

      {isAdmin && (
        <div className="room-selector-actions">
          <button className="primary" onClick={() => setShowCreateModal(true)}>
            <Plus size={18} /> Create Room
          </button>
        </div>
      )}

      {/* Search and Filter Bar */}
      <div className="room-search-bar">
        <div className="room-search-input-wrapper">
          <Search size={18} />
          <input
            type="text"
            placeholder="Search rooms by name, description, or game..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="room-search-input"
          />
          {searchQuery && (
            <button
              className="room-search-clear"
              onClick={() => setSearchQuery("")}
            >
              <X size={16} />
            </button>
          )}
        </div>

        <div className="room-filter-controls">
          {availableGames.length > 0 && (
            <select
              value={selectedGameFilter || ""}
              onChange={(e) => setSelectedGameFilter(e.target.value || null)}
              className="room-game-filter"
            >
              <option value="">All Games</option>
              {availableGames.map(game => (
                <option key={game} value={game}>{game}</option>
              ))}
            </select>
          )}

          <select
            value={sortField}
            onChange={(e) => setSortField(e.target.value as SortField)}
            className="room-sort-select"
          >
            <option value="label">Sort by Name</option>
            <option value="created_at">Sort by Created</option>
            <option value="updated_at">Sort by Updated</option>
          </select>

          <button
            className="icon-only secondary room-sort-order"
            onClick={toggleSortOrder}
            title={sortOrder === "asc" ? "Ascending" : "Descending"}
          >
            {sortOrder === "asc" ? <SortAsc size={18} /> : <SortDesc size={18} />}
          </button>

          <div className="room-view-toggle">
            <button
              className={`icon-only secondary ${viewMode === "grid" ? "active" : ""}`}
              onClick={() => setViewMode("grid")}
              title="Grid View"
            >
              <Grid size={18} />
            </button>
            <button
              className={`icon-only secondary ${viewMode === "list" ? "active" : ""}`}
              onClick={() => setViewMode("list")}
              title="List View"
            >
              <List size={18} />
            </button>
          </div>
        </div>
      </div>

      {/* Results summary */}
      {(searchQuery || selectedGameFilter) && (
        <div className="room-results-summary">
          Showing {filteredAndSortedRooms.length} of {rooms.length} rooms
          {searchQuery && <span> matching "{searchQuery}"</span>}
          {selectedGameFilter && <span> in {selectedGameFilter}</span>}
        </div>
      )}

      <div className={`room-list ${viewMode === "grid" ? "room-list-grid" : "room-list-list"}`}>
        {filteredAndSortedRooms.length === 0 ? (
          <div className="room-empty-state">
            {rooms.length === 0 ? (
              <>
                <p>No rooms available.</p>
                {isAdmin && <p>Create a room to get started!</p>}
              </>
            ) : (
              <>
                <p>No rooms match your search.</p>
                <button className="secondary" onClick={() => { setSearchQuery(""); setSelectedGameFilter(null); }}>
                  Clear Filters
                </button>
              </>
            )}
          </div>
        ) : (
          filteredAndSortedRooms.map(room => (
            <div
              key={room.id}
              className={`room-card ${viewMode === "list" ? "room-card-list" : ""}`}
            >
              <div className="room-card-preview">
                <RoomPreview roomId={room.id} />
              </div>
              <div className="room-card-content">
                <div className="room-card-header">
                  <h3>{room.label}</h3>
                  {room.allowed_games && room.allowed_games.length > 0 && (
                    <div className="room-games">
                      {room.allowed_games.map(game => (
                        <span key={game} className="room-game-tag">{game}</span>
                      ))}
                    </div>
                  )}
                </div>
                {room.description && (
                  <p className="room-description">{room.description}</p>
                )}
                {roomUsers[room.id] && roomUsers[room.id].length > 0 && (
                  <div className="room-active-users">
                    <Users size={14} />
                    <span>{formatUserList(roomUsers[room.id])}</span>
                  </div>
                )}
                <div className="room-card-footer">
                  <span className="room-creator">
                    Created {new Date(room.created_at).toLocaleDateString()}
                  </span>
                  <div className="room-card-actions">
                    {isAdmin && (
                      <>
                        <button
                          className="icon-only secondary"
                          onClick={() => openEditModal(room)}
                          title="Edit Room"
                        >
                          <Edit2 size={16} />
                        </button>
                        <button
                          className="icon-only secondary"
                          onClick={() => openCloneModal(room)}
                          title="Clone Room"
                        >
                          <Copy size={16} />
                        </button>
                        <button
                          className="icon-only secondary danger"
                          onClick={() => handleDeleteRoom(room.id)}
                          title="Delete Room"
                        >
                          <Trash2 size={16} />
                        </button>
                      </>
                    )}
                    <button
                      className="primary"
                      onClick={() => onSelectRoom(room)}
                    >
                      <LogIn size={16} /> Join
                    </button>
                  </div>
                </div>
              </div>
            </div>
          ))
        )}
      </div>

      {/* Clone Modal */}
      {cloningRoom && (
        <div className="modal-overlay" onClick={closeCloneModal}>
          <div className="modal-content room-modal" onClick={e => e.stopPropagation()}>
            <div className="modal-header">
              <h2>Clone Room</h2>
              <button className="icon-only secondary" onClick={closeCloneModal}>
                <X size={20} />
              </button>
            </div>
            <div className="modal-body">
              <p style={{ marginBottom: '1rem', color: '#94a3b8' }}>
                Create a copy of "{cloningRoom.label}" with all its objects and settings.
              </p>
              <div className="form-group">
                <label htmlFor="clone-label">New Room Name</label>
                <input
                  id="clone-label"
                  type="text"
                  value={cloneLabel}
                  onChange={e => setCloneLabel(e.target.value)}
                  placeholder="Enter name for the cloned room..."
                  autoFocus
                />
              </div>
            </div>
            <div className="modal-footer">
              <button className="secondary" onClick={closeCloneModal}>Cancel</button>
              <button
                className="primary"
                onClick={handleCloneRoom}
                disabled={!cloneLabel.trim()}
              >
                <Copy size={16} /> Clone Room
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Create/Edit Modal */}
      {(showCreateModal || editingRoom) && (
        <div className="modal-overlay" onClick={closeModal}>
          <div className="modal-content room-modal" onClick={e => e.stopPropagation()}>
            <div className="modal-header">
              <h2>{editingRoom ? "Edit Room" : "Create Room"}</h2>
              <button className="icon-only secondary" onClick={closeModal}>
                <X size={20} />
              </button>
            </div>
            <div className="modal-body">
              <div className="form-group">
                <label htmlFor="room-label">Room Name</label>
                <input
                  id="room-label"
                  type="text"
                  value={formData.label}
                  onChange={e => setFormData(prev => ({ ...prev, label: e.target.value }))}
                  placeholder="Enter room name..."
                />
              </div>
              <div className="form-group">
                <label htmlFor="room-description">Description</label>
                <textarea
                  id="room-description"
                  value={formData.description}
                  onChange={e => setFormData(prev => ({ ...prev, description: e.target.value }))}
                  placeholder="Enter room description..."
                  rows={3}
                />
              </div>
              <div className="form-group">
                <label>Allowed Asset Categories</label>
                <p className="form-help">Select which game assets will be available in this room (leave empty for all)</p>
                {availableGames.length > 0 ? (
                  <div className="game-checkbox-list">
                    {availableGames.map(game => (
                      <label key={game} className="checkbox-label">
                        <input
                          type="checkbox"
                          checked={formData.allowed_games.includes(game)}
                          onChange={() => toggleGame(game)}
                        />
                        <span>{game}</span>
                      </label>
                    ))}
                  </div>
                ) : (
                  <p className="form-help" style={{ fontStyle: 'italic' }}>
                    No game categories found. Add 'game' property to assets in the manifest.
                  </p>
                )}
              </div>
              <div className="form-group">
                <label htmlFor="room-scaleFactor">Global Scale Factor</label>
                <p className="form-help">Assets dropped in this room will be scaled by this factor (1.0 = 100%)</p>
                <p className="form-help">Assets dropped in this room will be scaled by this factor (1.0 = 100%)</p>
                <div style={{ display: 'flex', gap: '2rem', flexWrap: 'wrap' }}>
                  <div>
                    <input
                      id="room-scaleFactor"
                      type="number"
                      min="0.01"
                      max="10"
                      step="0.01"
                      value={formData.scaleFactor}
                      onChange={e => {
                        const val = parseFloat(e.target.value);
                        setFormData(prev => ({ ...prev, scaleFactor: isNaN(val) ? 1.0 : val }));
                      }}
                      style={{ width: '100px' }}
                    />
                  </div>
                  <div>
                    <label className="checkbox-label" style={{ fontWeight: 500 }}>
                      <input
                        type="checkbox"
                        checked={formData.enableTapping}
                        onChange={e => setFormData(prev => ({ ...prev, enableTapping: e.target.checked }))}
                      />
                      <span>Enable Card Tapping</span>
                    </label>
                    <p className="form-help" style={{ marginTop: '0.25rem' }}>Allow objects to be rotated 90 degrees</p>
                  </div>
                </div>

              </div>
            </div>
            <div className="modal-footer">
              <button className="secondary" onClick={closeModal}>Cancel</button>
              <button
                className="primary"
                onClick={editingRoom ? handleUpdateRoom : handleCreateRoom}
                disabled={!formData.label.trim()}
              >
                {editingRoom ? "Save Changes" : "Create Room"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default RoomSelector;
