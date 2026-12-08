import { useEffect, useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { useAuth } from "../context/authContextValue";
import eventApi from "../api/eventApi";
import notificationApi from "../api/notificationApi";
import { getEkycBadge } from "../utils/ekycStatus";
import "./Header.css";

// Quick-pick keywords shown under the search box so users can tap instead
const POPULAR_SEARCHES = ["Live Music", "EDM Festival", "K-Pop", "Jazz Night", "Acoustic"];

export default function Header() {
  const navigate = useNavigate();
  const { user, logout, isAuthenticated, isAdmin, isOrganizer, isStaff } = useAuth();
  const [searchParams] = useSearchParams();
  const [keyword, setKeyword] = useState(searchParams.get("q") || "");
  const [menuOpen, setMenuOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [suggestions, setSuggestions] = useState([]);
  const [suggestLoading, setSuggestLoading] = useState(false);

  // Notification Bell Dropdown state
  const [notifOpen, setNotifOpen] = useState(false);
  const [notifications, setNotifications] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);

  const accountRef = useRef(null);
  const searchRef = useRef(null);
  const notifRef = useRef(null);
  const debounceRef = useRef(null);

  const runSearch = (term) => {
    const trimmed = term.trim();
    setSearchOpen(false);
    navigate(trimmed ? `/?q=${encodeURIComponent(trimmed)}` : "/");
  };

  const handleSearch = (e) => {
    e.preventDefault();
    runSearch(keyword);
  };

  const handlePickSuggestion = (term) => {
    setKeyword(term);
    runSearch(term);
  };

  const handleLogout = () => {
    logout();
    setMenuOpen(false);
    setNotifOpen(false);
    setNotifications([]);
    setUnreadCount(0);
    navigate("/");
  };

  const currentUid = user?.userId ?? user?.id;

  const fetchHeaderNotifications = () => {
    // Guests have no bell
    if (!isAuthenticated) return;

    notificationApi
      .getNotifications()
      .then((res) => {
        const rawItems = res.data?.items || res.data?.Items || res.data?.data?.items || res.data?.data?.Items || [];
        // 1. Deduplicate by title + message
        const seen = new Set();
        const mapped = [];
        for (const n of rawItems) {
          const title = n.title || n.Title || "";
          const message = n.message || n.Message || n.content || "";
          const key = `${title}::${message}`;
          if (seen.has(key)) continue;
          seen.add(key);

          // 2. Filter internal staff/admin notifications for customer accounts
          if (!isStaff) {
            const lowerTitle = title.toLowerCase();
            if (
              lowerTitle.startsWith("staff note on") ||
              lowerTitle.startsWith("admin note on") ||
              lowerTitle.startsWith("assigned to case")
            ) {
              continue;
            }
          }

          mapped.push({
            notificationId: n.notificationId ?? n.NotificationId ?? n.id ?? 0,
            title,
            message,
            category: n.category || n.Category || "event_new",
            targetUrl: n.targetUrl || n.TargetUrl || "",
            isRead: n.isRead ?? n.IsRead ?? false,
            createdAt: n.createdAt || n.CreatedAt,
          });
        }

        // 3. Merge locally stored notifications for this user (resilience for cross-tab notifications)
        if (currentUid) {
          try {
            const userNotifsKey = `cs_user_notifs_${currentUid}`;
            const localSaved = JSON.parse(localStorage.getItem(userNotifsKey) || "[]");
            let localChanged = false;
            for (const item of localSaved) {
              const matched = mapped.find((n) => n.title === item.title && n.message === item.message);
              if (!matched) {
                mapped.unshift(item);
              } else {
                if (matched.isRead && !item.isRead) {
                  item.isRead = true;
                  localChanged = true;
                } else if (!matched.isRead && item.isRead) {
                  matched.isRead = true;
                }
              }
            }
            if (localChanged) {
              localStorage.setItem(userNotifsKey, JSON.stringify(localSaved));
            }
          } catch { /* Notification persistence is optional when browser storage or the API is unavailable. */ }
        }

        setNotifications(mapped);
        const actualUnread = mapped.filter((n) => !n.isRead).length;
        setUnreadCount(actualUnread);
      })
      .catch(() => {
        // Fallback when NotificationAPI is offline or starting up
        if (currentUid) {
          try {
            const localSaved = JSON.parse(localStorage.getItem(`cs_user_notifs_${currentUid}`) || "[]");
            setNotifications(localSaved);
            setUnreadCount(localSaved.filter((n) => !n.isRead).length);
          } catch { /* Notification persistence is optional when browser storage or the API is unavailable. */ }
        }
      });
  };

  useEffect(() => {
    if (!isAuthenticated) return;

    fetchHeaderNotifications();

    // Real-time polling every 6 seconds for notifications
    const intervalId = setInterval(fetchHeaderNotifications, 6000);

    const handleUpdate = () => fetchHeaderNotifications();
    window.addEventListener("notification-updated", handleUpdate);
    window.addEventListener("focus", handleUpdate);

    const handleStorage = (e) => {
      if (e.key === "cs_latest_notification" || e.key?.startsWith("cs_user_notifs_")) {
        fetchHeaderNotifications();
      }
    };
    window.addEventListener("storage", handleStorage);

    let channel = null;
    try {
      channel = new BroadcastChannel("concertshield_notifications");
      channel.onmessage = () => {
        fetchHeaderNotifications();
      };
    } catch { /* Notification persistence is optional when browser storage or the API is unavailable. */ }

    return () => {
      clearInterval(intervalId);
      window.removeEventListener("notification-updated", handleUpdate);
      window.removeEventListener("focus", handleUpdate);
      window.removeEventListener("storage", handleStorage);
      if (channel) channel.close();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAuthenticated, isAdmin]);

  // Live suggestions as the user types (debounced).
  // State is only written from the timer callback, never synchronously in the
  // effect body; an empty keyword hides the list in render instead.
  useEffect(() => {
    const trimmed = keyword.trim();
    if (debounceRef.current) clearTimeout(debounceRef.current);
    if (!trimmed) return;

    debounceRef.current = setTimeout(() => {
      setSuggestLoading(true);
      eventApi
        .getList({ search: trimmed, page: 1, pageSize: 5 })
        .then((res) => setSuggestions(res.data?.data?.items || []))
        .catch(() => setSuggestions([]))
        .finally(() => setSuggestLoading(false));
    }, 300);

    return () => clearTimeout(debounceRef.current);
  }, [keyword]);

  // Stale results from the previous keyword must not leak into the empty state.
  const hasKeyword = keyword.trim().length > 0;
  const shownSuggestions = hasKeyword ? suggestions : [];
  const shownSuggestLoading = hasKeyword && suggestLoading;

  // The profile (and with it `EkycStatus`) is refreshed by AuthProvider once per
  // session, so a freshly upgraded eKYC status shows up here without a reload.

  // Close dropdowns on outside click or Esc
  useEffect(() => {
    if (!menuOpen && !searchOpen && !notifOpen) return;

    const handleClickOutside = (e) => {
      if (accountRef.current && !accountRef.current.contains(e.target)) {
        setMenuOpen(false);
      }
      if (searchRef.current && !searchRef.current.contains(e.target)) {
        setSearchOpen(false);
      }
      if (notifRef.current && !notifRef.current.contains(e.target)) {
        setNotifOpen(false);
      }
    };
    const handleEsc = (e) => {
      if (e.key === "Escape") {
        setMenuOpen(false);
        setSearchOpen(false);
        setNotifOpen(false);
      }
    };

    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("keydown", handleEsc);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("keydown", handleEsc);
    };
  }, [menuOpen, searchOpen, notifOpen]);

  const closeMenu = () => setMenuOpen(false);

  // Account pill: label, initials, and the eKYC badge. `ekycStatus` is absent
  // from the login payload, so until the first /auth/me sync it reads as
  // NotSubmitted — which is the correct "red" state for a brand-new account.
  const accountLabel = user?.fullName || user?.email || "Account";
  const accountInitials = accountLabel
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0])
    .join("")
    .toUpperCase();
  const ekycBadge = getEkycBadge(user?.ekycStatus ?? user?.EkycStatus);

  return (
    <header className="tb-header">
      <div className="tb-header-top tb-container">
        <Link to={isAdmin ? "/admin" : "/"} className="tb-logo">
          <span className="tb-logo-mark">
            <svg viewBox="0 0 24 24" width="22" height="22" fill="none">
              <path
                d="M12 2 3 6v6c0 5 3.8 8.7 9 10 5.2-1.3 9-5 9-10V6l-9-4Z"
                fill="url(#tb-shield-grad)"
              />
              <path
                d="M8.5 12.3 11 14.8l4.7-5.4"
                stroke="#fff"
                strokeWidth="1.6"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <defs>
                <linearGradient id="tb-shield-grad" x1="3" y1="2" x2="21" y2="22">
                  <stop offset="0" stopColor="#a855f7" />
                  <stop offset="0.55" stopColor="#c026d3" />
                  <stop offset="1" stopColor="#e8439c" />
                </linearGradient>
              </defs>
            </svg>
          </span>
          <span className="tb-logo-text">
            <span className="tb-logo-name">
              Concert<span>Shield</span>
            </span>
            <span className="tb-logo-tagline">Fair Ticketing</span>
          </span>
        </Link>

        <div className="tb-search-wrap" ref={searchRef}>
          <form className="tb-search" onSubmit={handleSearch}>
            <svg
              className="tb-search-icon"
              viewBox="0 0 20 20"
              width="16"
              height="16"
              fill="none"
            >
              <circle cx="9" cy="9" r="6.5" stroke="currentColor" strokeWidth="1.6" />
              <path
                d="m18 18-4-4"
                stroke="currentColor"
                strokeWidth="1.6"
                strokeLinecap="round"
              />
            </svg>
            <input
              type="text"
              placeholder="Search concerts, artists..."
              value={keyword}
              onChange={(e) => setKeyword(e.target.value)}
              onFocus={() => setSearchOpen(true)}
            />
            <button type="submit">Search</button>
          </form>

          {searchOpen && (
            <div className="dropdown__menu tb-search-dropdown">
              {keyword.trim() && (
                <div className="tb-search-section">
                  <span className="tb-search-section-label">Suggestions</span>
                  {shownSuggestLoading && (
                    <div className="tb-search-hint"><span className="app-loading-spinner" role="status" aria-label="Loading" /></div>
                  )}
                  {!shownSuggestLoading && shownSuggestions.length === 0 && (
                    <div className="tb-search-hint">No matching events</div>
                  )}
                  {!shownSuggestLoading &&
                    shownSuggestions.map((ev) => (
                      <Link
                        key={ev.eventId}
                        to={`/events/${ev.slug}`}
                        className="dropdown__item tb-search-suggestion"
                        onClick={() => setSearchOpen(false)}
                      >
                        {ev.title}
                      </Link>
                    ))}
                </div>
              )}

              <div className="tb-search-section">
                <span className="tb-search-section-label">Popular searches</span>
                <div className="tb-search-chips">
                  {POPULAR_SEARCHES.map((term) => (
                    <button
                      type="button"
                      key={term}
                      className="tb-search-chip"
                      onClick={() => handlePickSuggestion(term)}
                    >
                      {term}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>

        <div className="tb-header-actions">
          {/* Organizer: Create Event button */}
          {isAuthenticated && !isAdmin && isOrganizer && (
            <button
              type="button"
              className="tb-btn tb-btn-outline tb-create-btn"
              onClick={() => navigate("/organizer/events/new")}
            >
              <svg viewBox="0 0 20 20" width="15" height="15" fill="none">
                <path
                  d="M10 4v12M4 10h12"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                />
              </svg>
              <span>Create Event</span>
            </button>
          )}

          {/* Customer (no organizer role): Become Organizer button */}
          {isAuthenticated && !isAdmin && !isOrganizer && (
            <button
              type="button"
              className="tb-btn tb-btn-outline tb-become-org-btn"
              onClick={() => navigate("/organizer/request")}
            >
              <svg viewBox="0 0 20 20" width="15" height="15" fill="none">
                <path
                  d="M10 3a7 7 0 1 1 0 14A7 7 0 0 1 10 3Zm0 4v3.5l2.5 1.5"
                  stroke="currentColor"
                  strokeWidth="1.7"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
              <span>Become Organizer</span>
            </button>
          )}

          {/* Organizer: Dashboard & Vouchers links */}
          {isAuthenticated && !isAdmin && isOrganizer && (
            <>
              <Link to="/organizer/dashboard" className="tb-header-link">
                Dashboard
              </Link>
              <Link to="/organizer/vouchers" className="tb-header-link">
                Vouchers
              </Link>
            </>
          )}

          {isAuthenticated && !isAdmin && (
            <Link to="/my-tickets" className="tb-header-link">
              My Tickets
            </Link>
          )}

          {isStaff && (
            <Link to="/staff/gate-assignment" className="tb-header-link" style={{ color: "var(--tb-success)", fontWeight: 600 }}>
              Staff Portal
            </Link>
          )}

          {isAdmin && (
            <Link to="/admin" className="tb-header-link">
              Admin
            </Link>
          )}

          {isAuthenticated && (isStaff || isAdmin) && (
            <Link to={isAdmin ? "/admin/incidents" : "/staff/incidents"} className="tb-header-link">
              Incidents
            </Link>
          )}

          {/* Notification Bell Dropdown (Chỉ icon chuông, đặt bên trái User Account Menu) */}
          {isAuthenticated && (
            <div className="tb-notif-wrap" ref={notifRef}>
              <button
                type="button"
                className="tb-notif-btn tb-notif-icon-only"
                aria-haspopup="true"
                aria-expanded={notifOpen}
                onClick={() => {
                  const next = !notifOpen;
                  setNotifOpen(next);
                  if (next) fetchHeaderNotifications();
                }}
                title="Notifications"
                aria-label="Notifications"
              >
                <svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" />
                  <path d="M13.73 21a2 2 0 0 1-3.46 0" />
                </svg>
                {unreadCount > 0 && (
                  <span className="tb-notif-badge">{unreadCount > 99 ? "99+" : unreadCount}</span>
                )}
              </button>

              {notifOpen && (
                <div className="dropdown__menu dropdown--right tb-notif-dropdown">
                  <div className="tb-notif-header">
                    <strong>Notifications</strong>
                    {unreadCount > 0 && (
                      <button
                        type="button"
                        className="tb-notif-mark-all"
                        onClick={async () => {
                          setUnreadCount(0);
                          setNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })));
                          if (currentUid) {
                            try {
                              const userNotifsKey = `cs_user_notifs_${currentUid}`;
                              const localSaved = JSON.parse(localStorage.getItem(userNotifsKey) || "[]");
                              const updatedLocal = localSaved.map((n) => ({ ...n, isRead: true }));
                              localStorage.setItem(userNotifsKey, JSON.stringify(updatedLocal));
                            } catch { /* Notification persistence is optional when browser storage or the API is unavailable. */ }
                          }
                          try {
                            await notificationApi.markAllAsRead();
                          } catch { /* Notification persistence is optional when browser storage or the API is unavailable. */ }
                          window.dispatchEvent(new Event("notification-updated"));
                        }}
                      >
                        Mark all read
                      </button>
                    )}
                  </div>

                  <div className="tb-notif-list">
                    {notifications.length === 0 ? (
                      <div className="tb-notif-empty">No new notifications.</div>
                    ) : (
                      notifications.slice(0, 6).map((notif) => (
                        <div
                          key={notif.notificationId}
                          className={`dropdown__item tb-notif-item ${!notif.isRead ? "unread" : ""}`}
                          onClick={async () => {
                            if (!notif.isRead) {
                              setNotifications((prev) =>
                                prev.map((n) =>
                                  n.notificationId === notif.notificationId ? { ...n, isRead: true } : n
                                )
                              );
                              setUnreadCount((prev) => Math.max(0, prev - 1));
                              if (currentUid) {
                                try {
                                  const userNotifsKey = `cs_user_notifs_${currentUid}`;
                                  const localSaved = JSON.parse(localStorage.getItem(userNotifsKey) || "[]");
                                  const updatedLocal = localSaved.map((n) =>
                                    n.notificationId === notif.notificationId || (n.title === notif.title && n.message === notif.message)
                                      ? { ...n, isRead: true }
                                      : n
                                  );
                                  localStorage.setItem(userNotifsKey, JSON.stringify(updatedLocal));
                                } catch { /* Notification persistence is optional when browser storage or the API is unavailable. */ }
                              }
                              try {
                                await notificationApi.markAsRead(notif.notificationId);
                              } catch { /* Notification persistence is optional when browser storage or the API is unavailable. */ }
                              window.dispatchEvent(new Event("notification-updated"));
                            }
                            setNotifOpen(false);
                            if (notif.targetUrl) {
                              navigate(notif.targetUrl);
                            }
                          }}
                        >
                          <div className="tb-notif-item-content">
                            <div className="tb-notif-item-title">{notif.title}</div>
                            <div className="tb-notif-item-msg">{notif.message}</div>
                          </div>
                          <button
                            type="button"
                            className="tb-notif-item-delete"
                            title="Dismiss notification"
                            aria-label="Dismiss notification"
                            onClick={async (e) => {
                              e.stopPropagation();
                              const targetId = notif.notificationId;
                              setNotifications((prev) => prev.filter((n) => n.notificationId !== targetId));
                              if (!notif.isRead) {
                                setUnreadCount((prev) => Math.max(0, prev - 1));
                              }
                              try {
                                await notificationApi.deleteNotification(targetId);
                              } catch { /* Notification persistence is optional when browser storage or the API is unavailable. */ }
                              window.dispatchEvent(new Event("notification-updated"));
                            }}
                          >
                            Close
                          </button>
                        </div>
                      ))
                    )}
                  </div>

                  <div className="tb-notif-footer">
                    <Link to="/notifications" onClick={() => setNotifOpen(false)}>
                      View all notifications ➔
                    </Link>
                  </div>
                </div>
              )}
            </div>
          )}

          <div className="tb-account" ref={accountRef}>
            {isAuthenticated ? (
              <>
                <button
                  type="button"
                  className="tb-header-link tb-account-toggle"
                  aria-haspopup="true"
                  aria-expanded={menuOpen}
                  onClick={() => setMenuOpen((v) => !v)}
                >
                  <span className="tb-account-avatar" aria-hidden="true">
                    {accountInitials}
                  </span>
                  <span className="tb-account-info">
                    <span className="tb-account-name">{accountLabel}</span>
                    <span
                      className={`tb-account-sub tb-account-sub--${ekycBadge.tone}`}
                      title={ekycBadge.title}
                    >
                      <svg viewBox="0 0 20 20" width="11" height="11" fill="none">
                        <circle cx="10" cy="10" r="7.5" stroke="currentColor" strokeWidth="1.5" />
                        {ekycBadge.verified ? (
                          <path d="m6.8 10.2 2 2 4.4-4.6" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                        ) : (
                          <path d="M10 6.5v4.2M10 13.4v.1" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
                        )}
                      </svg>
                      {ekycBadge.label}
                    </span>
                  </span>
                  <svg
                    viewBox="0 0 20 20"
                    width="12"
                    height="12"
                    fill="none"
                    className={"tb-account-caret" + (menuOpen ? " open" : "")}
                  >
                    <path
                      d="m5 7 5 6 5-6"
                      stroke="currentColor"
                      strokeWidth="1.6"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                </button>
                {menuOpen && (
                  <div className="dropdown__menu dropdown--right tb-account-menu">
                    <Link to="/profile" className="dropdown__item" onClick={closeMenu}>
                      My Profile
                    </Link>

                    {isStaff && (
                      <>
                        <Link to="/staff/gate-assignment" className="dropdown__item" onClick={closeMenu}>
                          Gate Assignment
                        </Link>
                        <Link to="/staff/checkin/1" className="dropdown__item" onClick={closeMenu}>
                          Check-in Scanner Terminal
                        </Link>
                      </>
                    )}

                    {isOrganizer && (
                      <Link to="/organizer/dashboard" className="dropdown__item" onClick={closeMenu}>
                        Organizer Dashboard
                      </Link>
                    )}

                    {(isStaff || isAdmin) && (
                      <Link to={isAdmin ? "/admin/incidents" : "/staff/incidents"} className="dropdown__item" onClick={closeMenu}>
                        Incident Command
                      </Link>
                    )}

                    {isAdmin && (
                      <Link to="/admin/vouchers" className="dropdown__item" onClick={closeMenu}>
                        Vouchers Admin
                      </Link>
                    )}

                    <Link to="/my-orders" className="dropdown__item" onClick={closeMenu}>
                      Order History
                    </Link>

                    <button type="button" className="dropdown__item" onClick={handleLogout}>
                      Log Out
                    </button>
                  </div>
                )}
              </>
            ) : (
              <Link to="/login" className="tb-btn tb-btn-primary tb-login-btn">
                Log In
              </Link>
            )}
          </div>
        </div>
      </div>
    </header>
  );
}
