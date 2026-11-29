import { createContext, useContext, useState, useEffect, useMemo, useCallback, useRef } from 'react';
import axios from 'axios';
import { setTrackerAuth } from '../utils/tracker';

const AuthContext = createContext(null);

const API = `${process.env.REACT_APP_BACKEND_URL || ''}/api`;

// The session lives in an httpOnly cookie set by the server; scripts never see the token
axios.defaults.withCredentials = true;

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

  const version=useRef(0);

  const logout = useCallback(async () => {
    const stamp=++version.current;
    try { await axios.post(`${API}/auth/logout`); } finally { if(stamp===version.current)setUser(null); }
  }, []);

  const fetchUser = useCallback(async () => {
    const stamp=version.current;
    try {
      const res = await axios.get(`${API}/auth/me`);
      if(stamp===version.current)setUser(res.data);
    } catch (err) {
      if(stamp===version.current)setUser(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    localStorage.removeItem('token');
    fetchUser();
  }, [fetchUser]);

  useEffect(() => { setTrackerAuth(!!user && user.role !== 'partner'); }, [user]);
  useEffect(() => {
    if (user?.role !== 'partner') return;
    window.addEventListener('focus',fetchUser);
    const timer=setInterval(fetchUser,15000);
    return () => {window.removeEventListener('focus',fetchUser);clearInterval(timer);};
  },[user?.role,fetchUser]);

  // Intercept 401 responses to auto-logout on invalid/expired sessions
  useEffect(() => {
    const request = axios.interceptors.request.use(config=>{config.avoptAuthVersion=version.current;return config;});
    const interceptor = axios.interceptors.response.use(
      (response) => response,
      (error) => {
        if (error.response?.status === 401 && user && error.config?.avoptAuthVersion===version.current && !String(error.config?.url).endsWith('/auth/login')) {
          setUser(null);
        }
        return Promise.reject(error);
      }
    );
    return () => {axios.interceptors.response.eject(interceptor);axios.interceptors.request.eject(request);};
  }, [user, logout]);

  const startSession = useCallback((data) => {
    version.current++;
    setUser(data.user);
    return data;
  }, []);

  const login = useCallback(async (email, password) => startSession((await axios.post(`${API}/auth/login`, { email, password })).data), [startSession]);

  const register = useCallback(async (data) => startSession((await axios.post(`${API}/auth/register`, data)).data), [startSession]);

  const refreshUser = useCallback(async () => {
    if (user) {
      await fetchUser();
    }
  }, [user, fetchUser]);

  // Memoize so context value has a stable reference — avoids re-rendering all consumers on every parent render.
  const value = useMemo(
    () => ({ user, loading, login, register, logout, refreshUser }),
    [user, loading, login, register, logout, refreshUser]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within AuthProvider');
  }
  return context;
};
