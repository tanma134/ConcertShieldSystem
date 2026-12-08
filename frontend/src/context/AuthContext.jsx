import { useEffect, useRef, useState } from "react";
import authApi from "../api/authApi";
import { AuthContext } from "./authContextValue";

// The context object and the useAuth hook live in ./authContextValue so this
// module only exports the component (required by React Fast Refresh).
export function AuthProvider({ children }) {
  const initialRoleRefreshStarted = useRef(false);
  const accountStatusCheckInProgress = useRef(false);
  const profileSynced = useRef(false);
  // =========================
  // USER
  // =========================
  // isAuthenticated tracks whether an accessToken exists — as reactive state
  // so components using useAuth() re-render on login/logout.
  const [isAuthenticated, setIsAuthenticated] = useState(
    () => !!localStorage.getItem("accessToken")
  );
  const [authReady, setAuthReady] = useState(
    () => !!localStorage.getItem("accessToken") || !localStorage.getItem("refreshToken")
  );

  const [user, setUser] = useState(() => {
    const saved = localStorage.getItem("user");

    try {
      return saved ? JSON.parse(saved) : null;
    } catch {
      localStorage.removeItem("user");
      return null;
    }
  });

  // =========================
  // ROLES
  // =========================
  const [roles, setRoles] = useState(() => {
    const saved = localStorage.getItem("roles");

    try {
      return saved ? JSON.parse(saved) : [];
    } catch {
      localStorage.removeItem("roles");
      return [];
    }
  });

  // =========================
  // LOGIN
  // LoginResponseDTO:
  // {
  //   user,
  //   accessToken,
  //   refreshToken,
  //   roles
  // }
  // =========================
  const login = (loginData) => {
    if (!loginData) return;
    profileSynced.current = false; // a new session must re-read the profile
    const accessToken = loginData.accessToken || loginData.AccessToken;
    const refreshToken = loginData.refreshToken || loginData.RefreshToken;
    const user = loginData.user || loginData.User;
    const newRoles = loginData.roles || loginData.Roles || [];

    // Access Token
    if (accessToken) {
      localStorage.setItem("accessToken", accessToken);
      setIsAuthenticated(true);
    }
    setAuthReady(true);

    // Refresh Token
    if (refreshToken) {
      localStorage.setItem("refreshToken", refreshToken);
    } else {
      localStorage.removeItem("refreshToken");
    }

    // User
    if (user) {
      localStorage.setItem("user", JSON.stringify(user));
      setUser(user);
    }

    // Roles
    localStorage.setItem("roles", JSON.stringify(newRoles));
    setRoles(newRoles);
  };

  // =========================
  // LOGOUT
  // =========================
  const logout = () => {
    localStorage.removeItem("accessToken");
    localStorage.removeItem("refreshToken");
    localStorage.removeItem("user");
    localStorage.removeItem("roles");

    setUser(null);
    setRoles([]);
    setIsAuthenticated(false);
    setAuthReady(true);
    profileSynced.current = false; // the next login starts from a clean slate
  };

  const updateUser = (nextUser) => {
    if (!nextUser) return;
    localStorage.setItem("user", JSON.stringify(nextUser));
    setUser(nextUser);
  };

  // Pull the latest profile (e.g. after an eKYC submission) so the header badge
  // and other `user` consumers see the new EkycStatus without a full page reload.
  const refreshUser = async () => {
    const profileResponse = await authApi.getMe();
    const nextUser = { ...(user || {}), ...profileResponse.data };
    localStorage.setItem("user", JSON.stringify(nextUser));
    setUser(nextUser);
    return nextUser;
  };

  // Rotate the refresh token and receive a new JWT whose role claims are read
  // from the database now (not from the old access token).
  const refreshRoles = async () => {
    const refreshToken = localStorage.getItem("refreshToken");
    if (!refreshToken) throw new Error("No refresh token available.");

    const refreshResponse = await authApi.refresh({ refreshToken });
    const refreshed = refreshResponse.data;
    localStorage.setItem("accessToken", refreshed.accessToken);
    if (refreshed.refreshToken) {
      localStorage.setItem("refreshToken", refreshed.refreshToken);
    }

    const profileResponse = await authApi.getMe();
    const profile = profileResponse.data;
    const latestRoles = refreshed.roles || profile.roles ||
      (profile.roleName ? [profile.roleName] : []);

    localStorage.setItem("roles", JSON.stringify(latestRoles));
    setRoles(latestRoles);

    const nextUser = { ...(user || {}), ...profile };
    localStorage.setItem("user", JSON.stringify(nextUser));
    setUser(nextUser);
    setIsAuthenticated(true);
    return latestRoles;
  };

  useEffect(() => {
    if (initialRoleRefreshStarted.current) return;
    if (!localStorage.getItem("refreshToken")) return;
    initialRoleRefreshStarted.current = true;
    // refreshRoles() below already re-reads the profile, so mark the one-off
    // profile sync done to avoid a duplicate GET /auth/me on startup.
    profileSynced.current = true;
    // This startup refresh synchronizes persisted credentials with React state.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    refreshRoles().catch(() => {
      // Keep the current session state. The normal 401 interceptor will handle
      // an actually expired/revoked session on the next protected request.
      profileSynced.current = false;
    }).finally(() => setAuthReady(true));
    // Run once on application startup; the ref also protects React StrictMode.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Pull the current profile once per session after the credentials are ready.
  // The login payload does not carry every profile field (e.g. EkycStatus), so
  // `user` is rehydrated from localStorage and could stay stale otherwise.
  // Doing it here (not in Header) keeps it to one request per session instead
  // of one per page that renders the header.
  useEffect(() => {
    if (!authReady || !isAuthenticated) return;
    if (profileSynced.current) return;
    profileSynced.current = true;
    refreshUser().catch(() => {
      // 401/network: keep the persisted user; the interceptor handles auth.
      profileSynced.current = false; // allow a retry on the next auth transition
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authReady, isAuthenticated]);

  useEffect(() => {
    if (!isAuthenticated) return undefined;

    const checkAccountStatus = async () => {
      if (accountStatusCheckInProgress.current || !localStorage.getItem("accessToken")) return;
      accountStatusCheckInProgress.current = true;
      try {
        const response = await authApi.getProfile();
        if (response.data?.isActive === false) {
          logout();
          window.location.replace("/login?reason=account-blocked");
        }
      } catch {
        // Transient network errors do not invalidate the current session.
      } finally {
        accountStatusCheckInProgress.current = false;
      }
    };

    const timer = window.setInterval(checkAccountStatus, 5000);
    return () => window.clearInterval(timer);
  }, [isAuthenticated]);

  // =========================
  // ROLE CHECK
  // =========================
  const normalizedRoles = roles.map((role) =>
    String(role?.roleName || role?.name || role).toLowerCase()
  );

  const isAdmin = normalizedRoles.includes("admin");

  const isOrganizer = normalizedRoles.includes("organizer");

  const isStaff = normalizedRoles.some(
    (role) =>
      role.includes("staff") ||
      role.includes("validator") ||
      role.includes("checkin")
  );

  // =========================
  // PROVIDER
  // =========================
  return (
    <AuthContext.Provider
      value={{
        user,
        roles,

        login,
        logout,
        updateUser,
        refreshUser,
        refreshRoles,

        isAuthenticated,
        authReady,
        isAdmin,
        isOrganizer,
        isStaff,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}
