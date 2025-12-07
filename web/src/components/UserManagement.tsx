import { useState, useEffect, FormEvent } from "react";
import { Users, UserPlus, Edit, Trash2, Shield, ShieldOff, X, Key, Link, Copy, Check } from "lucide-react";
import { useAuth } from "../contexts/AuthContext";

type User = {
  id: number;
  username: string;
  is_admin: number;
  created_at: string;
  updated_at: string;
};

type Props = {
  isOpen: boolean;
  onClose: () => void;
};

const UserManagement = ({ isOpen, onClose }: Props) => {
  const { user: currentUser } = useAuth();
  const [users, setUsers] = useState<User[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [editingUser, setEditingUser] = useState<User | null>(null);
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [formData, setFormData] = useState({ username: "", password: "", is_admin: false });
  const [resettingPasswordFor, setResettingPasswordFor] = useState<number | null>(null);
  const [resetPasswordData, setResetPasswordData] = useState({ password: "", confirmPassword: "" });
  const [inviteData, setInviteData] = useState<{ userId: number; username: string; url: string; expiresAt: string } | null>(null);
  const [inviteCopied, setInviteCopied] = useState(false);

  const loadUsers = async () => {
    setIsLoading(true);
    setError(null);
    try {
      const response = await fetch("/api/users", {
        credentials: "include",
      });
      if (!response.ok) throw new Error("Failed to load users");
      const data = await response.json();
      setUsers(data.users);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    if (isOpen) {
      loadUsers();
    }
  }, [isOpen]);

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      const response = await fetch("/api/users", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify(formData),
      });
      if (!response.ok) {
        const data = await response.json();
        throw new Error(data.error || "Failed to create user");
      }
      setShowCreateForm(false);
      setFormData({ username: "", password: "", is_admin: false });
      loadUsers();
    } catch (err: any) {
      setError(err.message);
    }
  };

  const handleUpdate = async (userId: number, updates: { password?: string; is_admin?: boolean }) => {
    setError(null);
    try {
      const response = await fetch(`/api/users/${userId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify(updates),
      });
      if (!response.ok) {
        const data = await response.json();
        throw new Error(data.error || "Failed to update user");
      }
      setEditingUser(null);
      loadUsers();
    } catch (err: any) {
      setError(err.message);
    }
  };

  const handleDelete = async (userId: number) => {
    if (!confirm("Are you sure you want to delete this user?")) return;
    setError(null);
    try {
      const response = await fetch(`/api/users/${userId}`, {
        method: "DELETE",
        credentials: "include",
      });
      if (!response.ok) {
        const data = await response.json();
        throw new Error(data.error || "Failed to delete user");
      }
      loadUsers();
    } catch (err: any) {
      setError(err.message);
    }
  };

  const handleResetPassword = async (e: FormEvent) => {
    e.preventDefault();
    if (!resettingPasswordFor) return;
    
    setError(null);
    
    if (!resetPasswordData.password || !resetPasswordData.confirmPassword) {
      setError("Both password fields are required");
      return;
    }
    
    if (resetPasswordData.password.length < 6) {
      setError("Password must be at least 6 characters");
      return;
    }
    
    if (resetPasswordData.password !== resetPasswordData.confirmPassword) {
      setError("Passwords do not match");
      return;
    }
    
    try {
      const response = await fetch(`/api/users/${resettingPasswordFor}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ password: resetPasswordData.password }),
      });
      
      if (!response.ok) {
        const data = await response.json();
        throw new Error(data.error || "Failed to reset password");
      }
      
      setResettingPasswordFor(null);
      setResetPasswordData({ password: "", confirmPassword: "" });
      loadUsers();
    } catch (err: any) {
      setError(err.message);
    }
  };

  const handleGenerateInvite = async (userId: number, username: string) => {
    setError(null);
    try {
      const response = await fetch(`/api/users/${userId}/invite`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ expiresInHours: 24 }),
      });
      
      if (!response.ok) {
        const data = await response.json();
        throw new Error(data.error || "Failed to generate invite");
      }
      
      const data = await response.json();
      setInviteData({
        userId,
        username,
        url: data.inviteUrl,
        expiresAt: data.expiresAt,
      });
      setInviteCopied(false);
    } catch (err: any) {
      setError(err.message);
    }
  };

  const handleGenerateSignupInvite = async () => {
    setError(null);
    try {
      const response = await fetch(`/api/users/signup-invite`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ expiresInHours: 24 }),
      });
      
      if (!response.ok) {
        const data = await response.json();
        throw new Error(data.error || "Failed to generate sign-up invite");
      }
      
      const data = await response.json();
      setInviteData({
        userId: 0,
        username: "New User",
        url: data.inviteUrl,
        expiresAt: data.expiresAt,
      });
      setInviteCopied(false);
    } catch (err: any) {
      setError(err.message);
    }
  };

  const handleCopyInvite = async () => {
    if (!inviteData) return;
    try {
      await navigator.clipboard.writeText(inviteData.url);
      setInviteCopied(true);
      setTimeout(() => setInviteCopied(false), 2000);
    } catch (err) {
      setError("Failed to copy to clipboard");
    }
  };

  if (!isOpen) return null;

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-content user-management-modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div className="header-title">
            <h2>User Management</h2>
            <p>Manage user accounts and permissions</p>
          </div>
          <button className="icon-only close-button" onClick={onClose}>
            <X size={24} />
          </button>
        </div>

        {error && (
          <div className="error-message" style={{ margin: "1rem", padding: "0.75rem", background: "rgba(248, 113, 113, 0.1)", border: "1px solid rgba(248, 113, 113, 0.3)", borderRadius: "0.5rem", color: "#fca5a5" }}>
            {error}
          </div>
        )}

        <div className="user-management-content">
          <div className="user-management-header">
            <button
              className="icon-text-button"
              onClick={() => {
                setShowCreateForm(true);
                setEditingUser(null);
                setError(null);
              }}
            >
              <UserPlus size={20} />
              Create User
            </button>
            <button
              className="icon-text-button"
              onClick={handleGenerateSignupInvite}
              title="Generate Sign-Up Invite Link"
            >
              <Link size={20} />
              Sign-Up Invite
            </button>
          </div>

          {showCreateForm && (
            <div className="user-form">
              <h3>Create New User</h3>
              <form onSubmit={handleCreate}>
                <div className="form-group">
                  <label>Username</label>
                  <input
                    type="text"
                    value={formData.username}
                    onChange={(e) => setFormData({ ...formData, username: e.target.value })}
                    required
                    minLength={3}
                  />
                </div>
                <div className="form-group">
                  <label>Password</label>
                  <input
                    type="password"
                    value={formData.password}
                    onChange={(e) => setFormData({ ...formData, password: e.target.value })}
                    required
                    minLength={6}
                  />
                </div>
                <div className="form-group">
                  <label>
                    <input
                      type="checkbox"
                      checked={formData.is_admin}
                      onChange={(e) => setFormData({ ...formData, is_admin: e.target.checked })}
                    />
                    Admin
                  </label>
                </div>
                <div className="form-actions">
                  <button type="submit">Create</button>
                  <button type="button" onClick={() => {
                    setShowCreateForm(false);
                    setFormData({ username: "", password: "", is_admin: false });
                  }}>
                    Cancel
                  </button>
                </div>
              </form>
            </div>
          )}

          {resettingPasswordFor && (
            <div className="user-form">
              <h3>Reset Password for {users.find(u => u.id === resettingPasswordFor)?.username}</h3>
              <form onSubmit={handleResetPassword}>
                <div className="form-group">
                  <label>New Password</label>
                  <input
                    type="password"
                    value={resetPasswordData.password}
                    onChange={(e) => setResetPasswordData({ ...resetPasswordData, password: e.target.value })}
                    required
                    minLength={6}
                    autoFocus
                  />
                </div>
                <div className="form-group">
                  <label>Confirm New Password</label>
                  <input
                    type="password"
                    value={resetPasswordData.confirmPassword}
                    onChange={(e) => setResetPasswordData({ ...resetPasswordData, confirmPassword: e.target.value })}
                    required
                    minLength={6}
                  />
                </div>
                <div className="form-actions">
                  <button type="submit">Reset Password</button>
                  <button type="button" onClick={() => {
                    setResettingPasswordFor(null);
                    setResetPasswordData({ password: "", confirmPassword: "" });
                    setError(null);
                  }}>
                    Cancel
                  </button>
                </div>
              </form>
            </div>
          )}

          {inviteData && (
            <div className="user-form" style={{ background: "rgba(56, 189, 248, 0.1)", border: "1px solid rgba(56, 189, 248, 0.3)" }}>
              <h3>{inviteData.userId === 0 ? "Sign-Up Invite Link" : `Invite Link for ${inviteData.username}`}</h3>
              <p style={{ color: "#94a3b8", fontSize: "0.875rem", marginBottom: "1rem" }}>
                {inviteData.userId === 0 
                  ? "Share this link with new users to allow them to create an account. It will expire in 24 hours and can only be used once."
                  : "Share this link with the user. It will expire in 24 hours and can only be used once."}
              </p>
              <div style={{ display: "flex", gap: "0.5rem", marginBottom: "1rem" }}>
                <input
                  type="text"
                  value={inviteData.url}
                  readOnly
                  style={{ flex: 1, fontFamily: "monospace", fontSize: "0.75rem" }}
                  onClick={(e) => (e.target as HTMLInputElement).select()}
                />
                <button
                  type="button"
                  onClick={handleCopyInvite}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: "0.25rem",
                    padding: "0.5rem 1rem",
                    background: inviteCopied ? "#22c55e" : "#38bdf8",
                    color: inviteCopied ? "#fff" : "#0f172a",
                    border: "none",
                    borderRadius: "0.5rem",
                    cursor: "pointer",
                    fontWeight: 600,
                  }}
                >
                  {inviteCopied ? <Check size={16} /> : <Copy size={16} />}
                  {inviteCopied ? "Copied!" : "Copy"}
                </button>
              </div>
              <p style={{ color: "#64748b", fontSize: "0.75rem" }}>
                Expires: {new Date(inviteData.expiresAt).toLocaleString()}
              </p>
              <div className="form-actions">
                <button type="button" onClick={() => setInviteData(null)}>
                  Close
                </button>
              </div>
            </div>
          )}

          <div className="user-list">
            <h3>Users</h3>
            {isLoading ? (
              <div>Loading...</div>
            ) : (
              <table className="user-table">
                <thead>
                  <tr>
                    <th>Username</th>
                    <th>Role</th>
                    <th>Created</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {users.map((user) => (
                    <tr key={user.id}>
                      <td>{user.username}</td>
                      <td>
                        {user.is_admin ? (
                          <span className="badge admin-badge">
                            <Shield size={14} />
                            Admin
                          </span>
                        ) : (
                          <span className="badge user-badge">User</span>
                        )}
                      </td>
                      <td>{new Date(user.created_at).toLocaleDateString()}</td>
                      <td>
                        <div className="action-buttons">
                          <button
                            className="icon-only"
                            onClick={() => handleGenerateInvite(user.id, user.username)}
                            title="Generate Invite Link"
                          >
                            <Link size={16} />
                          </button>
                          <button
                            className="icon-only"
                            onClick={() => {
                              setResettingPasswordFor(user.id);
                              setResetPasswordData({ password: "", confirmPassword: "" });
                              setError(null);
                            }}
                            title="Reset Password"
                          >
                            <Key size={16} />
                          </button>
                          {user.id !== currentUser?.id && (
                            <>
                              <button
                                className="icon-only"
                                onClick={() => handleUpdate(user.id, { is_admin: !user.is_admin })}
                                title={user.is_admin ? "Remove Admin" : "Make Admin"}
                              >
                                {user.is_admin ? <ShieldOff size={16} /> : <Shield size={16} />}
                              </button>
                              <button
                                className="icon-only danger"
                                onClick={() => handleDelete(user.id)}
                                title="Delete User"
                              >
                                <Trash2 size={16} />
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

export default UserManagement;

