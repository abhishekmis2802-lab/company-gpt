import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { authApi, refreshSession, setAccessToken, setAuthLostHandler } from '../services/api.js';

const AuthContext = createContext(null);
export const useAuth = () => useContext(AuthContext);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

  const clear = useCallback(() => { setAccessToken(null); setUser(null); }, []);

  useEffect(() => {
    setAuthLostHandler(clear);
    // Restore session from the httpOnly refresh cookie
    refreshSession().then((d) => setUser(d.user)).catch(clear).finally(() => setLoading(false));
  }, [clear]);

  const login = async (email, password) => {
    const d = await authApi.login(email, password);
    setAccessToken(d.accessToken);
    setUser(d.user);
    return d.user;
  };
  const changePassword = async (currentPassword, newPassword) => {
    const d = await authApi.changePassword(currentPassword, newPassword);
    setAccessToken(d.accessToken);
    setUser(d.user);
  };
  const logout = async () => { try { await authApi.logout(); } finally { clear(); } };

  return <AuthContext.Provider value={{ user, loading, login, logout, changePassword }}>{children}</AuthContext.Provider>;
}

export const isStaff = (u) => ['employee', 'manager', 'hr', 'admin'].includes(u?.role);
export const isAdmin = (u) => u?.role === 'admin';
