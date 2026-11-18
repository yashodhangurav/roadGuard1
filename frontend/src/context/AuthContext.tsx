import React, { createContext, useContext, useState, useEffect } from 'react';

export type UserRole = 'citizen' | 'admin';

export interface UserProfile {
  id: string;
  name: string;
  email: string;
  mobile?: string;
  role: UserRole;
  avatar?: string;
  joinedAt: string;
  isVerified: boolean;
  reportsCount?: number;
  department?: string;
  badgeNumber?: string;
  title?: string;
}

// Backward-compatible alias for existing citizen code
export type CitizenUser = UserProfile;

interface AuthContextType {
  user: UserProfile | null;
  role: UserRole | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  login: (
    email: string,
    password: string,
    rememberMe?: boolean,
    explicitRole?: UserRole
  ) => Promise<{ success: boolean; error?: string; role?: UserRole }>;
  signup: (data: {
    name: string;
    email: string;
    mobile: string;
    password: string;
  }) => Promise<{ success: boolean; error?: string }>;
  logout: () => void;
  loginAsDemoCitizen: () => void;
  loginAsDemoAdmin: () => void;
  loginAsDemoUser: () => void; // alias for demo citizen
}

const STORAGE_KEY = 'roadguard_auth_user';
const LEGACY_CITIZEN_KEY = 'roadguard_citizen_auth';
const LEGACY_ADMIN_KEY = 'roadguard_admin_auth';

export const DEFAULT_DEMO_CITIZEN: UserProfile = {
  id: 'CIT-2026-9041',
  name: 'Marcus Vance',
  email: 'citizen@roadguard.ai',
  mobile: '+1 (555) 392-8172',
  role: 'citizen',
  joinedAt: 'January 2026',
  isVerified: true,
  reportsCount: 4,
};

export const DEFAULT_DEMO_ADMIN: UserProfile = {
  id: 'ADM-2026-001',
  name: 'Chief Engineer Sarah Lin',
  email: 'admin@roadguard.ai',
  role: 'admin',
  title: 'Senior Municipal Infrastructure Supervisor',
  department: 'Department of Public Works',
  badgeNumber: 'DPW-8419',
  joinedAt: 'January 2026',
  isVerified: true,
};

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  // Sync state to legacy storage keys for seamless multi-service compatibility
  const persistUserSession = (sessionUser: UserProfile | null, remember = true) => {
    if (!sessionUser) {
      localStorage.removeItem(STORAGE_KEY);
      sessionStorage.removeItem(STORAGE_KEY);
      localStorage.removeItem(LEGACY_CITIZEN_KEY);
      sessionStorage.removeItem(LEGACY_CITIZEN_KEY);
      localStorage.removeItem(LEGACY_ADMIN_KEY);
      sessionStorage.removeItem(LEGACY_ADMIN_KEY);
      return;
    }

    const json = JSON.stringify(sessionUser);
    const targetStorage = remember ? localStorage : sessionStorage;

    targetStorage.setItem(STORAGE_KEY, json);
    if (sessionUser.role === 'admin') {
      targetStorage.setItem(LEGACY_ADMIN_KEY, json);
      localStorage.removeItem(LEGACY_CITIZEN_KEY);
    } else {
      targetStorage.setItem(LEGACY_CITIZEN_KEY, json);
      localStorage.removeItem(LEGACY_ADMIN_KEY);
    }
  };

  // Initialize from storage on load
  useEffect(() => {
    try {
      const stored =
        localStorage.getItem(STORAGE_KEY) ||
        sessionStorage.getItem(STORAGE_KEY) ||
        localStorage.getItem(LEGACY_ADMIN_KEY) ||
        localStorage.getItem(LEGACY_CITIZEN_KEY);

      if (stored) {
        const parsed = JSON.parse(stored);
        // Ensure role is explicitly set
        if (!parsed.role) {
          parsed.role = parsed.email?.includes('admin') || parsed.badgeNumber ? 'admin' : 'citizen';
        }
        setUser(parsed);
      }
    } catch (e) {
      console.warn('Could not read auth state from storage', e);
    } finally {
      setIsLoading(false);
    }
  }, []);

  const login = async (
    email: string,
    password: string,
    rememberMe = true,
    explicitRole?: UserRole
  ): Promise<{ success: boolean; error?: string; role?: UserRole }> => {
    setIsLoading(true);
    await new Promise((resolve) => setTimeout(resolve, 500)); // realistic network latency

    const cleanEmail = email.trim().toLowerCase();

    if (!cleanEmail || !cleanEmail.includes('@')) {
      setIsLoading(false);
      return { success: false, error: 'Please enter a valid email address.' };
    }

    if (!password || password.length < 6) {
      setIsLoading(false);
      return { success: false, error: 'Password must be at least 6 characters.' };
    }

    // Role resolution: Admin vs Citizen
    const isAdminTarget =
      explicitRole === 'admin' ||
      cleanEmail === 'admin@roadguard.ai' ||
      cleanEmail === 'admin@city.gov' ||
      cleanEmail.includes('admin') ||
      cleanEmail.endsWith('@city.gov');

    let sessionUser: UserProfile;

    if (isAdminTarget) {
      // Validate Admin Credentials
      if (cleanEmail === 'admin@roadguard.ai' && password !== 'admin2026') {
        setIsLoading(false);
        return { success: false, error: 'Invalid admin credentials. Use admin@roadguard.ai / admin2026.' };
      }

      sessionUser = {
        ...DEFAULT_DEMO_ADMIN,
        email: cleanEmail,
        name: cleanEmail.includes('admin')
          ? 'Chief Engineer Sarah Lin'
          : cleanEmail.split('@')[0].replace(/[._]/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()),
      };
    } else {
      // Citizen User
      sessionUser = {
        id: `CIT-${Math.floor(1000 + Math.random() * 9000)}`,
        name: cleanEmail.split('@')[0].replace(/[._]/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()),
        email: cleanEmail,
        mobile: '+1 (555) 481-9023',
        role: 'citizen',
        joinedAt: 'November 2026',
        isVerified: true,
        reportsCount: 0,
      };
    }

    setUser(sessionUser);
    persistUserSession(sessionUser, rememberMe);
    setIsLoading(false);

    return { success: true, role: sessionUser.role };
  };

  const signup = async (data: {
    name: string;
    email: string;
    mobile: string;
    password: string;
  }): Promise<{ success: boolean; error?: string }> => {
    setIsLoading(true);
    await new Promise((resolve) => setTimeout(resolve, 600));

    if (!data.name || data.name.trim().length < 2) {
      setIsLoading(false);
      return { success: false, error: 'Full name is required (min 2 characters).' };
    }

    const cleanEmail = data.email.trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      setIsLoading(false);
      return { success: false, error: 'A valid email address is required.' };
    }

    // Security Constraint: Public signup is strictly CITIZEN only. Cannot self-assign ADMIN role.
    if (cleanEmail.includes('admin') || cleanEmail.endsWith('@city.gov')) {
      setIsLoading(false);
      return { success: false, error: 'Administrator accounts must be provisioned by the city authority.' };
    }

    if (!data.mobile || data.mobile.trim().length < 8) {
      setIsLoading(false);
      return { success: false, error: 'Please enter a valid mobile number.' };
    }

    if (!data.password || data.password.length < 6) {
      setIsLoading(false);
      return { success: false, error: 'Password must be at least 6 characters.' };
    }

    const newUser: UserProfile = {
      id: `CIT-${Math.floor(2000 + Math.random() * 8000)}`,
      name: data.name.trim(),
      email: cleanEmail,
      mobile: data.mobile.trim(),
      role: 'citizen',
      joinedAt: new Date().toLocaleDateString('en-US', { month: 'long', year: 'numeric' }),
      isVerified: true,
      reportsCount: 0,
    };

    setUser(newUser);
    persistUserSession(newUser, true);
    setIsLoading(false);
    return { success: true };
  };

  const logout = () => {
    setUser(null);
    persistUserSession(null);
  };

  const loginAsDemoCitizen = () => {
    setUser(DEFAULT_DEMO_CITIZEN);
    persistUserSession(DEFAULT_DEMO_CITIZEN, true);
  };

  const loginAsDemoAdmin = () => {
    setUser(DEFAULT_DEMO_ADMIN);
    persistUserSession(DEFAULT_DEMO_ADMIN, true);
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        role: user?.role || null,
        isAuthenticated: !!user,
        isLoading,
        login,
        signup,
        logout,
        loginAsDemoCitizen,
        loginAsDemoAdmin,
        loginAsDemoUser: loginAsDemoCitizen,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};
