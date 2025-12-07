import { useState, FormEvent } from "react";
import { LogIn } from "lucide-react";

type Props = {
  onLogin: (username: string, password: string) => Promise<void>;
  error?: string;
  inviteError?: string | null;
  onClearInviteError?: () => void;
};

const LoginScreen = ({ onLogin, error, inviteError, onClearInviteError }: Props) => {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setLocalError(null);
    if (onClearInviteError) onClearInviteError();
    
    if (!username || !password) {
      setLocalError("Please enter both username and password");
      return;
    }

    setIsLoading(true);
    try {
      await onLogin(username, password);
    } catch (err: any) {
      setLocalError(err.message || "Login failed");
    } finally {
      setIsLoading(false);
    }
  };

  const displayError = error || localError || inviteError;

  return (
    <div className="login-screen">
      <div className="login-container">
        <div className="login-header">
          <img 
            src="/logo.png" 
            alt="Lite VTT Logo" 
            className="login-logo"
          />
          <h1>Lite VTT</h1>
          <p>Virtual Tabletop</p>
        </div>
        
        <form onSubmit={handleSubmit} className="login-form">
          {displayError && (
            <div className="login-error">
              {displayError}
            </div>
          )}
          
          <div className="form-group">
            <label htmlFor="username">Username</label>
            <input
              id="username"
              type="text"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              autoComplete="username"
              autoFocus
              disabled={isLoading}
            />
          </div>
          
          <div className="form-group">
            <label htmlFor="password">Password</label>
            <input
              id="password"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete="current-password"
              disabled={isLoading}
            />
          </div>
          
          <button
            type="submit"
            className="login-button"
            disabled={isLoading}
          >
            {isLoading ? (
              "Logging in..."
            ) : (
              <>
                <LogIn size={20} />
                Log In
              </>
            )}
          </button>
        </form>
      </div>
    </div>
  );
};

export default LoginScreen;

