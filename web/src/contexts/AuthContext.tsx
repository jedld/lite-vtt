import { createContext, useContext, useState, useEffect, useCallback, useRef, ReactNode } from "react";

type User = {
  id: number;
  username: string;
  is_admin: boolean;
};

export type UserPreferences = {
  zoom?: number;
  pan?: { x: number; y: number };
  boardRotation?: number;
  highlightColor?: string;
  theme?: 'light' | 'dark';
  bookmarks?: Array<{
    id: string;
    name: string;
    label: string;
    objectId: string;
    zoom: number;
    boardRotation: number;
    hotkey?: string;
  }>;
};

type AuthContextType = {
  user: User | null;
  isLoading: boolean;
  preferences: UserPreferences;
  preferencesLoaded: boolean;
  inviteError: string | null;
  needsPasswordSetup: boolean;
  signupToken: string | null;
  login: (username: string, password: string) => Promise<void>;
  loginWithInvite: (token: string) => Promise<void>;
  signUpWithInvite: (token: string, username: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  checkAuth: () => Promise<void>;
  updatePreferences: (updates: Partial<UserPreferences>) => void;
  clearInviteError: () => void;
  setInitialPassword: (password: string) => Promise<void>;
};

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth must be used within an AuthProvider");
  }
  return context;
};

type Props = {
  children: ReactNode;
};

export const AuthProvider = ({ children }: Props) => {
  const [user, setUser] = useState<User | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [preferences, setPreferences] = useState<UserPreferences>({});
  const [preferencesLoaded, setPreferencesLoaded] = useState(false);
  const [inviteError, setInviteError] = useState<string | null>(null);
  const [needsPasswordSetup, setNeedsPasswordSetup] = useState(false);
  const [signupToken, setSignupToken] = useState<string | null>(null);
  const saveTimeoutRef = useRef<number | null>(null);
  const pendingUpdatesRef = useRef<Partial<UserPreferences>>({});

  const loadPreferences = async () => {
    try {
      const response = await fetch("/api/auth/preferences", {
        credentials: "include",
      });
      if (response.ok) {
        const data = await response.json();
        setPreferences(data);
      }
    } catch (error) {
      console.error("Failed to load preferences", error);
    } finally {
      setPreferencesLoaded(true);
    }
  };

  const savePreferencesToServer = useCallback(async (updates: Partial<UserPreferences>) => {
    try {
      await fetch("/api/auth/preferences", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify(updates),
      });
    } catch (error) {
      console.error("Failed to save preferences", error);
    }
  }, []);

  const updatePreferences = useCallback((updates: Partial<UserPreferences>) => {
    // Update local state immediately
    setPreferences((prev) => ({ ...prev, ...updates }));
    
    // Accumulate updates
    pendingUpdatesRef.current = { ...pendingUpdatesRef.current, ...updates };
    
    // Debounce saves to server (500ms)
    if (saveTimeoutRef.current) {
      clearTimeout(saveTimeoutRef.current);
    }
    saveTimeoutRef.current = window.setTimeout(() => {
      const pendingUpdates = pendingUpdatesRef.current;
      pendingUpdatesRef.current = {};
      savePreferencesToServer(pendingUpdates);
    }, 500);
  }, [savePreferencesToServer]);

  const checkAuth = async () => {
    try {
      const response = await fetch("/api/auth/me", {
        credentials: "include",
      });
      
      if (response.ok) {
        const data = await response.json();
        setUser(data.user);
        // Load preferences after confirming auth
        await loadPreferences();
      } else {
        setUser(null);
        setPreferencesLoaded(true);
      }
    } catch (error) {
      console.error("Failed to check auth", error);
      setUser(null);
      setPreferencesLoaded(true);
    } finally {
      setIsLoading(false);
    }
  };

  const login = async (username: string, password: string) => {
    const response = await fetch("/api/auth/login", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      credentials: "include",
      body: JSON.stringify({ username, password }),
    });

    if (!response.ok) {
      const error = await response.json();
      throw new Error(error.error || "Login failed");
    }

    const data = await response.json();
    setUser(data.user);
    // Load preferences after login
    await loadPreferences();
  };

  const loginWithInvite = async (token: string) => {
    setIsLoading(true);
    setInviteError(null);
    try {
      const response = await fetch(`/api/auth/invite/${token}`, {
        method: "POST",
        credentials: "include",
      });

      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.error || "Invalid or expired invite link");
      }

      const data = await response.json();
      
      // Handle sign-up invites
      if (data.type === 'signup') {
        setSignupToken(token);
        setIsLoading(false); // Clear loading state to show sign-up screen
        // Clear the invite path from URL, replace with signup
        window.history.replaceState({}, document.title, `/signup/${token}`);
        return;
      }
      
      // Handle login invites
      setUser(data.user);
      
      // Check if user needs to set their password
      if (data.needsPasswordSetup) {
        setNeedsPasswordSetup(true);
      } else {
        // Load preferences after login (only if no password setup needed)
        await loadPreferences();
      }
      
      // Clear the invite path from URL
      window.history.replaceState({}, document.title, "/");
    } catch (error: any) {
      setInviteError(error.message);
      throw error;
    } finally {
      setIsLoading(false);
    }
  };

  const signUpWithInvite = async (token: string, username: string, password: string) => {
    setIsLoading(true);
    setInviteError(null);
    try {
      const response = await fetch(`/api/auth/signup/${token}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ username, password }),
      });

      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.error || "Failed to create account");
      }

      const data = await response.json();
      setUser(data.user);
      setSignupToken(null);
      
      // Load preferences after sign-up
      await loadPreferences();
      
      // Clear the signup path from URL
      window.history.replaceState({}, document.title, "/");
    } catch (error: any) {
      setInviteError(error.message);
      throw error;
    } finally {
      setIsLoading(false);
    }
  };

  const clearInviteError = () => {
    setInviteError(null);
  };

  const setInitialPassword = async (password: string) => {
    const response = await fetch("/api/auth/set-initial-password", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({ newPassword: password }),
    });

    if (!response.ok) {
      const error = await response.json();
      throw new Error(error.error || "Failed to set password");
    }

    // Password set successfully, clear the flag and load preferences
    setNeedsPasswordSetup(false);
    await loadPreferences();
  };

  const logout = async () => {
    // Flush any pending preference saves
    if (saveTimeoutRef.current) {
      clearTimeout(saveTimeoutRef.current);
      saveTimeoutRef.current = null;
    }
    if (Object.keys(pendingUpdatesRef.current).length > 0) {
      await savePreferencesToServer(pendingUpdatesRef.current);
      pendingUpdatesRef.current = {};
    }
    
    try {
      await fetch("/api/auth/logout", {
        method: "POST",
        credentials: "include",
      });
    } catch (error) {
      console.error("Logout error", error);
    } finally {
      setUser(null);
      setPreferences({});
      setPreferencesLoaded(false);
    }
  };

  useEffect(() => {
    // Check if we're on an invite URL
    const path = window.location.pathname;
    const inviteMatch = path.match(/^\/invite\/([a-f0-9]+)$/i);
    const signupMatch = path.match(/^\/signup\/([a-f0-9]+)$/i);
    
    if (inviteMatch) {
      const token = inviteMatch[1];
      loginWithInvite(token).catch(() => {
        // Error is already set in state
        setIsLoading(false); // Ensure loading is cleared on error
      });
    } else if (signupMatch) {
      const token = signupMatch[1];
      setSignupToken(token);
      setIsLoading(false); // Clear loading state for sign-up screen
    } else {
      checkAuth();
    }
  }, []);

  // Cleanup timeout on unmount
  useEffect(() => {
    return () => {
      if (saveTimeoutRef.current) {
        clearTimeout(saveTimeoutRef.current);
      }
    };
  }, []);

  return (
    <AuthContext.Provider value={{ user, isLoading, preferences, preferencesLoaded, inviteError, needsPasswordSetup, signupToken, login, loginWithInvite, signUpWithInvite, logout, checkAuth, updatePreferences, clearInviteError, setInitialPassword }}>
      {children}
    </AuthContext.Provider>
  );
};

