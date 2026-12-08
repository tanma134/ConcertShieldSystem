import { Link, useNavigate } from "react-router-dom";
import { useAuth } from "../context/authContextValue";
import Header from "../components/Header";
import Footer from "../components/Footer";
import "../styles/theme-dark.css";
import "./NotFoundPage.css";

export default function UnauthorizedPage({ message, roleRequired }) {
  const navigate = useNavigate();
  const { roles, isAdmin, isOrganizer, isStaff, logout } = useAuth();

  const currentRole =
    roles && roles.length > 0
      ? roles.map((r) => r?.roleName || r?.name || r).join(", ")
      : "Guest";

  return (
    <div className="tb-app not-found-page">
      <Header />
      <main className="not-found-main">
        <section className="not-found-card" aria-labelledby="unauthorized-title">
          <div
            className="not-found-code"
            aria-hidden="true"
            style={{
              background: "linear-gradient(135deg, var(--tb-warning), var(--tb-danger))",
              WebkitBackgroundClip: "text",
              WebkitTextFillColor: "transparent",
            }}
          >
            403
          </div>
          <span className="not-found-eyebrow" style={{ color: "var(--tb-warning)" }}>
            ACCESS RESTRICTED
          </span>
          <h1 id="unauthorized-title">Permission Denied</h1>
          <p>
            {message ||
              "You do not have permission to access this page or perform this action. This section is reserved for authorized user roles (e.g., Customer accounts for ticket purchasing)."}
          </p>

          <div
            style={{
              marginTop: "16px",
              marginBottom: "28px",
              fontSize: "14px",
              color: "var(--tb-text-muted)",
              lineHeight: 1.6,
            }}
          >
            <div>
              Current account role:{" "}
              <strong style={{ color: "var(--tb-text-strong)" }}>{currentRole}</strong>
            </div>
            {roleRequired && (
              <div>
                Required role:{" "}
                <strong style={{ color: "var(--tb-success)" }}>{roleRequired}</strong>
              </div>
            )}
          </div>

          <div
            style={{
              display: "flex",
              gap: "12px",
              justifyContent: "center",
              flexWrap: "wrap",
            }}
          >
            <Link to="/" className="tb-btn tb-btn-outline" style={{ minHeight: "44px" }}>
              Back to Home
            </Link>

            {isAdmin && (
              <Link to="/admin" className="tb-btn tb-btn-primary" style={{ minHeight: "44px" }}>
                Admin Portal
              </Link>
            )}

            {isOrganizer && (
              <Link
                to="/organizer/dashboard"
                className="tb-btn tb-btn-primary"
                style={{ minHeight: "44px" }}
              >
                Organizer Dashboard
              </Link>
            )}

            {isStaff && (
              <Link
                to="/staff/gate-assignment"
                className="tb-btn tb-btn-primary"
                style={{ minHeight: "44px" }}
              >
                Staff Portal
              </Link>
            )}

            <button
              type="button"
              className="tb-btn tb-btn-ghost"
              style={{ minHeight: "44px", color: "var(--tb-danger)" }}
              onClick={() => {
                logout();
                navigate("/login");
              }}
            >
              Sign In with Different Account
            </button>
          </div>
        </section>
      </main>
      <Footer />
    </div>
  );
}
