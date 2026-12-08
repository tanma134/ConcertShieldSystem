import React, { useState, useEffect, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import checkinApi from "../api/checkinApi";
import offlineCheckinDb from "../utils/offlineCheckinDb";
import "./OfflineConflictModal.css";

export default function OfflineConflictModal({
  isOpen,
  onClose,
  eventId,
  hideIncidentReport = false,
}) {
  const navigate = useNavigate();
  const [conflicts, setConflicts] = useState([]);
  const [loading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const [scopeFilter, setScopeFilter] = useState("CURRENT"); // "CURRENT" or "ALL"
  const [statusFilter, setStatusFilter] = useState("ALL"); // "ALL", "PENDING", "RESOLVED"

  const fetchConflicts = useCallback(async () => {
    try {
      setLoading(true);
      setErrorMessage("");

      const params = {};
      if (scopeFilter === "CURRENT" && eventId && Number(eventId) > 0) {
        params.eventId = Number(eventId);
      }
      if (statusFilter && statusFilter !== "ALL") {
        params.status = statusFilter;
      }

      let serverList = [];
      let serverError = false;

      // 1. Fetch from server API
      try {
        const res = await checkinApi.getOfflineConflicts(params);
        const raw = res?.data?.data ?? res?.data;
        if (Array.isArray(raw)) {
          serverList = raw;
        } else if (raw && Array.isArray(raw.conflicts)) {
          serverList = raw.conflicts;
        }
      } catch (err) {
        console.warn("Server offline conflicts fetch failed (checking offline local queue):", err);
        serverError = true;
      }

      // 2. Fetch local offline duplicate conflicts from device IndexedDB
      let localList = [];
      try {
        const targetEventId = scopeFilter === "CURRENT" && eventId ? Number(eventId) : null;
        localList = await offlineCheckinDb.getOfflineConflicts(targetEventId);
      } catch (dbErr) {
        console.warn("Could not load local offline conflicts from IndexedDB:", dbErr);
      }

      // 3. Merge server and local duplicate conflicts
      const existingIds = new Set(serverList.map((c) => String(c.conflictId)));
      const merged = [...serverList];
      for (const loc of localList) {
        if (!existingIds.has(String(loc.conflictId))) {
          merged.unshift(loc);
        }
      }

      // If filtered by CURRENT event and nothing found, notify if server had an error
      if (serverError && merged.length === 0) {
        setErrorMessage("Could not connect to server and no local offline conflicts found. Click Refresh to retry.");
      }

      setConflicts(merged);
    } catch (err) {
      console.error("Failed to load offline conflicts:", err);
      setErrorMessage(err.response?.data?.message || err.message || "Failed to load conflicts.");
    } finally {
      setLoading(false);
    }
  }, [eventId, scopeFilter, statusFilter]);

  useEffect(() => {
    if (isOpen) {
      fetchConflicts();
    }
  }, [isOpen, fetchConflicts]);

  if (!isOpen) return null;

  const handleGoToIncidentReport = (conflict) => {
    if (onClose) onClose();
    navigate("/staff/incidents/new", {
      state: {
        prefillIncident: {
          eventId: conflict?.eventId || eventId,
          title: `Duplicate Ticket Conflict (Online/Offline Sync) - ${conflict?.attendeeName || "Attendee"}`,
          description: `Duplicate check-in detected between online and offline sync.\nAudit ID: ${conflict?.conflictId}\nAttendee: ${conflict?.attendeeName || "N/A"}\nZone/Seat: ${conflict?.zoneName || "General"} (${conflict?.seatNumber || "Standing"})\nEarlier Scan: ${conflict?.earlierMethod || "Online QR"} at ${conflict?.earlierGateName || "Gate A"} (${new Date(conflict?.earlierScannedAt || Date.now()).toLocaleString()})\nDuplicate Scan: ${conflict?.duplicateMethod || "Offline QR"} at ${conflict?.duplicateGateName || "Gate A"} (${new Date(conflict?.duplicateScannedAt || Date.now()).toLocaleString()})`,
        },
      },
    });
  };

  return (
    <div className="conflict-modal-overlay">
      <div className="conflict-modal-content">
        <header className="conflict-modal-header">
          <div className="header-title-area">
            <div>
              <h3>Online / Offline Sync Duplicate Ticket Conflicts</h3>
              <p>
                Review tickets flagged for duplicate check-in between online and offline operations.
              </p>
            </div>
          </div>
          <div className="header-actions">
            <span className={`pending-badge ${conflicts.length > 0 ? "has-pending" : ""}`}>
              {conflicts.length} Conflict(s)
            </span>
            <button className="btn-close-modal" onClick={onClose} title="Close">
              &times;
            </button>
          </div>
        </header>

        {/* Filter Controls Toolbar */}
        <div className="conflict-toolbar" style={{ justifyContent: "space-between", flexWrap: "wrap", gap: "10px" }}>
          <div style={{ display: "flex", gap: "12px", alignItems: "center", flexWrap: "wrap" }}>
            {/* Event Scope Filter */}
            <div style={{ display: "flex", gap: "4px", background: "var(--tb-surface-2)", padding: "3px", borderRadius: "8px" }}>
              <button
                type="button"
                style={{
                  border: "none",
                  padding: "5px 12px",
                  borderRadius: "6px",
                  fontSize: "12px",
                  fontWeight: 700,
                  cursor: "pointer",
                  background: scopeFilter === "CURRENT" ? "var(--tb-info)" : "transparent",
                  color: scopeFilter === "CURRENT" ? "var(--text-on-dark)" : "var(--text-secondary)",
                }}
                onClick={() => setScopeFilter("CURRENT")}
              >
                {eventId ? `Event #${eventId}` : "Current Event"}
              </button>
              <button
                type="button"
                style={{
                  border: "none",
                  padding: "5px 12px",
                  borderRadius: "6px",
                  fontSize: "12px",
                  fontWeight: 700,
                  cursor: "pointer",
                  background: scopeFilter === "ALL" ? "var(--tb-info)" : "transparent",
                  color: scopeFilter === "ALL" ? "var(--text-on-dark)" : "var(--text-secondary)",
                }}
                onClick={() => setScopeFilter("ALL")}
              >
                All Events
              </button>
            </div>

            {/* Status Filter */}
            <div style={{ display: "flex", gap: "4px", background: "var(--tb-surface-2)", padding: "3px", borderRadius: "8px" }}>
              {[
                { id: "ALL", label: "All Status" },
                { id: "PENDING", label: "Pending" },
                { id: "RESOLVED", label: "Resolved" },
              ].map((st) => (
                <button
                  key={st.id}
                  type="button"
                  style={{
                    border: "none",
                    padding: "5px 10px",
                    borderRadius: "6px",
                    fontSize: "12px",
                    fontWeight: 600,
                    cursor: "pointer",
                    background: statusFilter === st.id ? "var(--tb-surface)" : "transparent",
                    color: statusFilter === st.id ? "var(--text-primary)" : "var(--text-secondary)",
                    boxShadow: statusFilter === st.id ? "0 1px 3px rgba(0,0,0,0.1)" : "none",
                  }}
                  onClick={() => setStatusFilter(st.id)}
                >
                  {st.label}
                </button>
              ))}
            </div>

            <div style={{ fontSize: "13px", color: 'var(--text-secondary)', fontWeight: 600 }}>
              Showing {conflicts.length} conflict record(s)
            </div>
          </div>

          <div style={{ display: "flex", gap: "8px" }}>
            <button
              type="button"
              className="btn-refresh-conflicts"
              onClick={fetchConflicts}
              disabled={loading}
            >
              {loading ? <span className="app-loading-spinner" role="status" aria-label="Loading" /> : "Refresh List"}
            </button>
            {!hideIncidentReport && (
              <button
                type="button"
                style={{
                  background: "var(--tb-pink)",
                  color: "var(--text-on-dark)",
                  border: "none",
                  borderRadius: "6px",
                  padding: "7px 14px",
                  fontSize: "13px",
                  fontWeight: 700,
                  cursor: "pointer",
                }}
                onClick={() => handleGoToIncidentReport(null)}
              >
                Report On-site Incident
              </button>
            )}
          </div>
        </div>

        {errorMessage && (
          <div style={{ background: "var(--tb-danger-soft)", color: "var(--tb-danger)", padding: "10px 20px", fontSize: "13px", borderBottom: "1px solid var(--tb-danger)", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <span>{errorMessage}</span>
            <button
              type="button"
              onClick={fetchConflicts}
              style={{ background: "var(--tb-danger)", color: "var(--text-on-dark)", border: "none", borderRadius: "4px", padding: "3px 10px", fontSize: "12px", cursor: "pointer" }}
            >
              Retry
            </button>
          </div>
        )}

        <div className="conflict-list-body">
          {loading && conflicts.length === 0 ? (
            <div className="conflict-empty-state">
              <span className="app-loading-spinner" role="status" aria-label="Loading" />
              <p style={{ marginTop: "12px", color: 'var(--text-muted)' }}>Loading duplicate ticket conflicts...</p>
            </div>
          ) : conflicts.length === 0 ? (
            <div className="conflict-empty-state">
              <h4>No Online / Offline Duplicate Ticket Conflicts Found</h4>
              <p style={{ color: 'var(--text-muted)', maxWidth: "480px", margin: "8px auto" }}>
                {scopeFilter === "CURRENT" && eventId
                  ? `No duplicate ticket conflicts recorded for Event #${eventId}. You can switch to 'All Events' above to see conflicts across other events.`
                  : "All synchronized check-in records are consistent with no duplicate collisions."}
              </p>
              {scopeFilter === "CURRENT" && (
                <button
                  type="button"
                  onClick={() => setScopeFilter("ALL")}
                  style={{
                    marginTop: "12px",
                    background: "var(--tb-surface-3)",
                    border: "none",
                    borderRadius: "6px",
                    padding: "8px 16px",
                    fontSize: "13px",
                    fontWeight: 700,
                    color: 'var(--text-secondary)',
                    cursor: "pointer",
                  }}
                >
                  View Conflicts Across All Events
                </button>
              )}
            </div>
          ) : (
            conflicts.map((c) => (
              <div
                key={c.conflictId}
                className={`conflict-card ${c.status === "RESOLVED" ? "resolved" : "pending"}`}
              >
                <div className="conflict-card-header">
                  <div className="conflict-meta">
                    <span className="conflict-id">ID: {c.conflictId}</span>
                    <span className="attendee-name" style={{ color: 'var(--text-primary)', fontWeight: 700, fontSize: "15px" }}>
                      {c.attendeeName || "Attendee"}
                    </span>
                    {c.zoneName && <span className="zone-tag">{c.zoneName}</span>}
                    {c.ticketCode && (
                      <span style={{ fontSize: "12px", color: 'var(--text-muted)', fontFamily: "monospace" }}>
                        Ticket: {c.ticketCode}
                      </span>
                    )}
                    {c.seatNumber && (
                      <span style={{ fontSize: "12px", color: 'var(--text-muted)' }}>
                        Seat: {c.seatNumber}
                      </span>
                    )}
                    {c.eventId && (
                      <span style={{ fontSize: "11px", background: "var(--tb-surface-2)", padding: "2px 6px", borderRadius: "4px", color: 'var(--text-secondary)' }}>
                        Event #{c.eventId}
                      </span>
                    )}
                  </div>
                  <div style={{ display: "flex", gap: "6px", alignItems: "center" }}>
                    {c.isLocalOffline && (
                      <span style={{ fontSize: "11px", fontWeight: 700, background: "var(--tb-warning-soft)", color: "var(--tb-warning)", padding: "4px 8px", borderRadius: "999px", border: "1px solid var(--tb-warning)" }}>
                        Local Offline (Pending Sync)
                      </span>
                    )}
                    <span className={`status-pill ${c.status === "RESOLVED" ? "resolved" : "pending"}`}>
                      {c.status === "RESOLVED" ? "Resolved" : "Online / Offline Duplicate Conflict"}
                    </span>
                  </div>
                </div>

                <div className="conflict-reason-banner">
                  <strong>Conflict Details:</strong> This ticket was scanned multiple times due to an online and offline check-in synchronization conflict.
                </div>

                {/* Dual Stream Side-by-Side Comparison */}
                <div className="dual-scan-comparison">
                  <div className="scan-stream-card stream-earlier">
                    <div className="stream-badge earlier-badge">
                      <span>First Scan (Scan 1)</span>
                      <span className="tag-recommended">Initial Scan</span>
                    </div>
                    <div className="stream-details">
                      <div className="detail-row">
                        <span className="lbl">Method:</span>
                        <span className="val">{c.earlierMethod || "Online Dynamic QR"}</span>
                      </div>
                      <div className="detail-row">
                        <span className="lbl">Entrance Gate:</span>
                        <span className="val font-bold">{c.earlierGateName || c.earlierGateId || "Gate A"}</span>
                      </div>
                      <div className="detail-row">
                        <span className="lbl">Scan Timestamp:</span>
                        <span className="val highlight">
                          {new Date(c.earlierScannedAt || Date.now()).toLocaleString()}
                        </span>
                      </div>
                      <div className="detail-row">
                        <span className="lbl">Operating Staff:</span>
                        <span className="val">{c.earlierStaffName || "Online Gate Staff"}</span>
                      </div>
                    </div>
                  </div>

                  <div className="comparison-divider">
                    <div className="time-delta-pill">
                      Duplicate Ticket
                    </div>
                  </div>

                  <div className="scan-stream-card stream-later">
                    <div className="stream-badge later-badge">
                      <span>Second Scan (Scan 2)</span>
                      <span className="tag-warning">Offline / Duplicate Scan</span>
                    </div>
                    <div className="stream-details">
                      <div className="detail-row">
                        <span className="lbl">Method:</span>
                        <span className="val">{c.duplicateMethod || "Offline QR Scan"}</span>
                      </div>
                      <div className="detail-row">
                        <span className="lbl">Entrance Gate:</span>
                        <span className="val font-bold">{c.duplicateGateName || c.duplicateGateId || "Gate A"}</span>
                      </div>
                      <div className="detail-row">
                        <span className="lbl">Scan Timestamp:</span>
                        <span className="val highlight warning">
                          {new Date(c.duplicateScannedAt || Date.now()).toLocaleString()}
                        </span>
                      </div>
                      <div className="detail-row">
                        <span className="lbl">Operating Staff:</span>
                        <span className="val">{c.duplicateStaffName || "Offline Staff"}</span>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Simple button to navigate to Incident / Support Report (Hidden in Organizer read-only view) */}
                {!hideIncidentReport && (
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      flexWrap: "wrap",
                      gap: "10px",
                      background: "rgba(245, 158, 11, 0.08)",
                      border: "1px solid rgba(245, 158, 11, 0.25)",
                      borderRadius: "8px",
                      padding: "12px 14px",
                    }}
                  >
                    <span style={{ fontSize: "0.85rem", color: "var(--tb-warning)", fontWeight: 600 }}>
                      Submit an incident report for this duplicate ticket conflict:
                    </span>
                    <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                      <button
                        type="button"
                        style={{
                          background: "var(--tb-pink)",
                          color: "var(--text-on-dark)",
                          border: "none",
                          borderRadius: "6px",
                          padding: "8px 16px",
                          fontSize: "12.5px",
                          fontWeight: 700,
                          cursor: "pointer",
                        }}
                        onClick={() => handleGoToIncidentReport(c)}
                      >
                        Report to Incident Support
                      </button>
                    </div>
                  </div>
                )}
              </div>
            ))
          )}
        </div>

        <footer className="conflict-modal-footer">
          <div className="footer-legend">
            <span>
              {hideIncidentReport
                ? "Duplicate ticket conflict records are displayed for organizer review and verification."
                : "Duplicate ticket conflict records are displayed for verification and incident reporting."}
            </span>
          </div>
          <button className="btn-footer-close" onClick={onClose}>
            Close Window
          </button>
        </footer>
      </div>
    </div>
  );
}
