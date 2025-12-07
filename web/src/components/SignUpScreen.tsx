import { useState, FormEvent } from "react";
import { UserPlus, Lock } from "lucide-react";

type Props = {
  token: string;
  onSignUp: (username: string, password: string) => Promise<void>;
  error?: string;
};

const SignUpScreen = ({ token, onSignUp, error }: Props) => {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setLocalError(null);
    
    if (!username || !password || !confirmPassword) {
      setLocalError("Please fill in all fields");
      return;
    }
    
    if (username.length < 3) {
      setLocalError("Username must be at least 3 characters");
      return;
    }
    
    if (password.length < 6) {
      setLocalError("Password must be at least 6 characters");
      return;
    }
    
    if (password !== confirmPassword) {
      setLocalError("Passwords do not match");
      return;
    }

    setIsLoading(true);
    try {
      await onSignUp(username, password);
    } catch (err: any) {
      setLocalError(err.message || "Sign up failed");
    } finally {
      setIsLoading(false);
    }
  };

  const displayError = error || localError;

  return (
    <div className="login-screen">
      <div className="login-container">
        <div className="login-header">
          <img 
            src="/logo.png" 
            alt="Lite VTT Logo" 
            className="login-logo"
          />
          <h1>Create Account</h1>
          <p>Sign up for Lite VTT</p>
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
              minLength={3}
              required
            />
          </div>
          
          <div className="form-group">
            <label htmlFor="password">Password</label>
            <input
              id="password"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete="new-password"
              disabled={isLoading}
              minLength={6}
              required
            />
          </div>
          
          <div className="form-group">
            <label htmlFor="confirmPassword">Confirm Password</label>
            <input
              id="confirmPassword"
              type="password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              autoComplete="new-password"
              disabled={isLoading}
              minLength={6}
              required
            />
          </div>
          
          <button
            type="submit"
            className="login-button"
            disabled={isLoading}
          >
            {isLoading ? (
              "Creating Account..."
            ) : (
              <>
                <UserPlus size={20} />
                Create Account
              </>
            )}
          </button>
        </form>
      </div>
    </div>
  );
};

export default SignUpScreen;

