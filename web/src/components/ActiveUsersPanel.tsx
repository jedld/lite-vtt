import { useState } from "react";
import { Users, CreditCard, ChevronDown, ChevronUp, Eye, X } from "lucide-react";

export type UserViewport = {
  x: number;
  y: number;
  zoom: number;
  rotation: number;
};

export type ActiveUser = {
  username: string;
  handCount: number;
  viewport?: UserViewport | null;
};

type Props = {
  users: ActiveUser[];
  currentUsername?: string;
  spectatingUser: string | null;
  onSpectate: (username: string | null) => void;
};

const ActiveUsersPanel: React.FC<Props> = ({ users, currentUsername, spectatingUser, onSpectate }) => {
  const [isMinimized, setIsMinimized] = useState(false);

  // Sort: current user first, then alphabetically
  const sortedUsers = [...users].sort((a, b) => {
    if (a.username === currentUsername) return -1;
    if (b.username === currentUsername) return 1;
    return a.username.localeCompare(b.username);
  });

  const handleUserClick = (username: string) => {
    // Can't spectate yourself
    if (username === currentUsername) return;
    
    // Toggle spectate or start spectating
    if (spectatingUser === username) {
      onSpectate(null);
    } else {
      onSpectate(username);
    }
  };

  return (
    <div className={`active-users-panel ${isMinimized ? "minimized" : ""} ${spectatingUser ? "spectating" : ""}`}>
      {spectatingUser && (
        <div className="spectator-banner">
          <Eye size={14} />
          <span>Spectating {spectatingUser}</span>
          <button 
            className="spectator-exit"
            onClick={() => onSpectate(null)}
            title="Exit spectator mode"
          >
            <X size={14} />
          </button>
        </div>
      )}
      <div 
        className="active-users-header"
        onClick={() => setIsMinimized(!isMinimized)}
        style={{ cursor: "pointer" }}
      >
        <Users size={16} />
        <span>Active Players {users.length > 0 ? `(${users.length})` : ""}</span>
        <button 
          className="active-users-toggle"
          title={isMinimized ? "Expand" : "Minimize"}
        >
          {isMinimized ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
        </button>
      </div>
      {!isMinimized && (
        users.length === 0 ? (
          <div className="active-users-empty">
            No other players in room
          </div>
        ) : (
          <div className="active-users-list">
            {sortedUsers.map((user) => {
              const isCurrentUser = user.username === currentUsername;
              const isSpectating = spectatingUser === user.username;
              return (
                <div 
                  key={user.username} 
                  className={`active-user-item ${isCurrentUser ? "current-user" : "spectatable"} ${isSpectating ? "being-spectated" : ""}`}
                  onClick={() => handleUserClick(user.username)}
                  title={isCurrentUser ? undefined : (isSpectating ? "Click to exit spectator mode" : "Click to spectate this player")}
                >
                  <span className="active-user-name">
                    {!isCurrentUser && (
                      <Eye size={12} className="spectate-icon" />
                    )}
                    {user.username}
                    {isCurrentUser && <span className="you-badge">(you)</span>}
                  </span>
                  <span className="active-user-hand" title="Cards in hand">
                    <CreditCard size={14} />
                    {user.handCount}
                  </span>
                </div>
              );
            })}
          </div>
        )
      )}
    </div>
  );
};

export default ActiveUsersPanel;
