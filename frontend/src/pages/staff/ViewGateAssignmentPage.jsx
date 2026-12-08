import { useEffect, useState } from "react";
import { useParams, useNavigate } from "react-router-dom";
import checkinApi from "../../api/checkinApi";
import staffApi from "../../api/staffApi";
import { useAuth } from "../../context/authContextValue";
import StaffShell from "./StaffShell";
import "./ViewGateAssignmentPage.css";

export default function ViewGateAssignmentPage() {
  const { eventId } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();

  const [assignedEvents, setAssignedEvents] = useState([]);
  const [assignment, setAssignment] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [shiftDeniedModal, setShiftDeniedModal] = useState(false);

  const currentEventId = eventId ? Number(eventId) : (assignedEvents.length > 0 ? assignedEvents[0].eventId : null);

  // Load events assigned to this staff member from event_staff table
  useEffect(() => {
    loadAssignedEvents();
  }, [user?.userId, user?.id]);

  const loadAssignedEvents = async () => {
    try {
      setLoading(true);
      const staffId = user?.userId ?? user?.id ?? user?.UserId ?? 0;
      const res = await staffApi.getMyAssignments(staffId);
      const list = res.data?.data || [];
      setAssignedEvents(list);

      if (list.length > 0) {
        const isCurrentAssigned = list.some((e) => e.eventId === Number(currentEventId));
        if (!isCurrentAssigned && !eventId) {
          navigate(`/staff/gate-assignment/${list[0].eventId}`, { replace: true });
        }
      } else {
        setLoading(false);
      }
    } catch (err) {
      console.warn("Could not load staff assignments from event_staff:", err);
      setLoading(false);
    }
  };

  useEffect(() => {
    if (currentEventId) {
      fetchGateAssignment();
    } else {
      setAssignment(null);
      setLoading(false);
    }
  }, [currentEventId]);

  const fetchGateAssignment = async () => {
    if (!currentEventId) return;
    try {
      setLoading(true);
      setError("");
      const staffId = user?.userId ?? user?.id ?? user?.UserId ?? 0;
      const res = await checkinApi.getGateAssignment(currentEventId, staffId);
      const assignmentData = res.data?.data || res.data;
      if (assignmentData) {
        setAssignment(assignmentData);
      } else {
        setError("Could not retrieve gate assignment information.");
      }
    } catch (err) {
      console.error("Failed to load gate assignment:", err);
      setError("Unable to connect to server. Please try again later.");
    } finally {
      setLoading(false);
    }
  };

  const currentAssignedEvent = assignedEvents.find((e) => e.eventId === currentEventId);
  const eventTitle = currentAssignedEvent?.eventTitle
    || (assignment?.eventTitle && !assignment.eventTitle.startsWith("Concert") && !assignment.eventTitle.startsWith("Event") ? assignment.eventTitle : null)
    || assignment?.eventName
    || (currentEventId ? `Event #${currentEventId}` : "");

  const rawStart = (assignment?.shiftStartTime || currentAssignedEvent?.shiftStartTime || "").trim();
  const rawEnd = (assignment?.shiftEndTime || currentAssignedEvent?.shiftEndTime || "").trim();
  const rawDate = assignment?.shiftDate || currentAssignedEvent?.shiftDate || "";
  const rawEndDate = assignment?.shiftEndDate || currentAssignedEvent?.shiftEndDate || "";
  const sDate = rawDate ? String(rawDate).substring(0, 10) : "";
  const eDate = rawEndDate ? String(rawEndDate).substring(0, 10) : sDate;
  const sTime = rawStart ? rawStart.substring(0, 5) : "";
  const eTime = rawEnd ? rawEnd.substring(0, 5) : "";

  const fmtDate = (dStr) => {
    if (!dStr) return "";
    const parts = dStr.split("-");
    if (parts.length === 3) return `${parts[2]}/${parts[1]}/${parts[0]}`;
    return new Date(dStr).toLocaleDateString("vi-VN");
  };

  const shiftFromDisplay = sDate && sTime ? `${fmtDate(sDate)} ${sTime}` : (sTime || "All Day");
  const shiftToDisplay = eDate && eTime ? `${fmtDate(eDate)} ${eTime}` : (eTime || "All Day");

  const checkShiftActive = () => {
    try {
      const now = new Date();
      if (sDate) {
        const startDt = new Date(`${sDate}T${sTime || "00:00"}:00`);
        const endDt = new Date(`${eDate}T${eTime || "23:59"}:00`);
        if (eDate === sDate && sTime && eTime && eTime < sTime) {
          endDt.setDate(endDt.getDate() + 1);
        }
        if (!isNaN(startDt.getTime()) && !isNaN(endDt.getTime())) {
          return now >= startDt && now <= endDt;
        }
      }
      if (sTime && eTime) {
        const nowMins = now.getHours() * 60 + now.getMinutes();
        const [sh, sm] = sTime.split(":").map(Number);
        const [eh, em] = eTime.split(":").map(Number);
        const startMins = sh * 60 + sm;
        const endMins = eh * 60 + em;
        return endMins >= startMins
          ? nowMins >= startMins && nowMins <= endMins
          : nowMins >= startMins || nowMins <= endMins;
      }
      return assignment?.isShiftActive !== false;
    } catch {
      return assignment?.isShiftActive !== false;
    }
  };

  const isShiftActive = checkShiftActive();

  const handleOpenScanner = () => {
    if (!isShiftActive) {
      setShiftDeniedModal(true);
      return;
    }
    const targetEventId = assignment?.eventId || currentEventId;
    if (targetEventId) {
      navigate(`/staff/checkin/${targetEventId}`);
    } else {
      navigate("/staff/checkin");
    }
  };

  const formatEventTime = () => {
    if (currentAssignedEvent?.startsAt && currentAssignedEvent?.endsAt) {
      const s = new Date(currentAssignedEvent.startsAt);
      const e = new Date(currentAssignedEvent.endsAt);
      return `${s.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })} · ${s.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit" })} - ${e.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit" })}`;
    }
    return "";
  };

  const hasAssignment = assignedEvents.length > 0 || assignment?.isAssigned;

  return (
    <StaffShell title="My Shift & Gate Assignment">
    <div className="gate-assignment-page-wrapper">
      <div className="gate-assignment-container">
        {/* Header */}
        <div className="gate-assignment-header">
          <div>
            <h1 className="gate-main-title">Gate Assignment & Shift Schedule</h1>
            <p className="gate-subtitle">
              View your assigned concert, physical gate location, and shift operational schedule.
            </p>
          </div>
          <div className="event-picker-box">
            <span className="picker-label">Select Event:</span>
            <select
              value={currentEventId || ""}
              onChange={(e) => navigate(`/staff/gate-assignment/${e.target.value}`)}
              className="event-select-dropdown"
              disabled={assignedEvents.length === 0}
            >
              {assignedEvents.length > 0 ? (
                assignedEvents.map((ev) => (
                  <option key={ev.eventId} value={ev.eventId}>
                    {ev.eventTitle} ({ev.gateName || "Main Gate"})
                  </option>
                ))
              ) : (
                <option value="">No events assigned</option>
              )}
            </select>
          </div>
        </div>

        {loading ? (
          <div className="gate-loading-card">
            <span className="app-loading-spinner" role="status" aria-label="Loading" />
          </div>
        ) : error ? (
          <div className="gate-error-banner">
            {error}
            <button className="btn-retry" onClick={fetchGateAssignment}>Retry</button>
          </div>
        ) : !hasAssignment ? (
          /* Empty State when Staff is Not Assigned to Any Event */
          <div style={{ textAlign: "center", padding: "56px 24px", background: "var(--tb-surface-2)", borderRadius: "14px", border: "1px dashed var(--tb-border-strong)", margin: "24px 0" }}>
            <h2 style={{ color: "var(--text-primary)", fontSize: "1.35rem", fontWeight: 700, marginBottom: "8px" }}>
              No Event Assigned Yet
            </h2>
            <p style={{ color: 'var(--text-muted)', maxWidth: "520px", margin: "0 auto", fontSize: "0.95rem", lineHeight: "1.6" }}>
              Your staff account has not been assigned to any concert or admission gate yet. Please contact your Event Organizer to be assigned to a shift schedule and gate.
            </p>
          </div>
        ) : (
          <div className="gate-content-layout">
            {/* Top Event Banner Card */}
            <div className="event-banner-card">
              <div className="banner-left">
                <h2 className="event-name-pink">{eventTitle}</h2>
                {formatEventTime() && <div className="event-date-sub">{formatEventTime()}</div>}
              </div>
              <div className="banner-right">
                <span className="event-status-active">
                  Assigned Event
                </span>
              </div>
            </div>

            {/* Detail Grid Cards based on Database Fields */}
            <div className="details-grid-2x2">
              {/* Card 1: Assigned Gate */}
              <div className="detail-dark-card">
                <div className="card-label-gray">Assigned Gate</div>
                <div className="card-value-white">
                  {assignment?.gateName || currentAssignedEvent?.gateName || "Unassigned"}
                </div>
                <div className="card-meta-line">
                  Assigned Event: <strong>{eventTitle}</strong>
                </div>
              </div>

              {/* Card 2: Shift & Operational Hours */}
              <div className="detail-dark-card">
                <div className="card-label-gray">Shift Operational Hours (From – To)</div>
                {sTime && eTime ? (
                  <div style={{ display: "flex", flexDirection: "column", gap: "6px", margin: "8px 0" }}>
                    <div className="card-meta-line" style={{ fontSize: "1rem" }}>
                      From: <strong style={{ color: 'var(--text-primary)' }}>{shiftFromDisplay}</strong>
                    </div>
                    <div className="card-meta-line" style={{ fontSize: "1rem" }}>
                      To: <strong style={{ color: 'var(--text-primary)' }}>{shiftToDisplay}</strong>
                    </div>
                  </div>
                ) : (
                  <div className="card-value-white">All Day / Flexible</div>
                )}
                <div className="card-meta-line">
                  Shift Status:{" "}
                  <strong style={{ color: isShiftActive ? "var(--tb-success)" : "var(--tb-danger)" }}>
                    {isShiftActive ? "Active / In Progress" : "Inactive (Outside Shift Window)"}
                  </strong>
                </div>
                {!isShiftActive && (
                  <div style={{ fontSize: "0.78rem", color: "var(--tb-danger)", marginTop: "6px", lineHeight: 1.4, fontWeight: 500 }}>
                    * Check-in terminal entry is only allowed during your scheduled shift (From: {shiftFromDisplay} – To: {shiftToDisplay}).
                  </div>
                )}
              </div>

              {/* Card 3: Staff Officer Assignment */}
              <div className="detail-dark-card">
                <div className="card-label-gray">Staff Member</div>
                <div className="card-value-white">
                  {user?.fullName || user?.email || "Check-in Staff"}
                </div>
                <div className="card-meta-line">
                  Email: <strong>{user?.email || "N/A"}</strong>
                </div>
                <div className="card-meta-line">
                  Scanned in Shift:{" "}
                  <strong style={{ color: "var(--tb-pink)" }}>
                    {assignment?.totalScannedInShift ?? 0} scans
                  </strong>
                </div>
              </div>

              {/* Card 4: Allowed Ticket Categories */}
              <div className="detail-dark-card">
                <div className="card-label-gray">Permitted Admission Tiers</div>
                <div className="card-value-white" style={{ fontSize: "1.1rem", color: "var(--tb-info)" }}>
                  {assignment?.allowedTicketTiers && assignment.allowedTicketTiers.length > 0
                    ? assignment.allowedTicketTiers.join(", ")
                    : "All Ticket Types (Open Gate)"}
                </div>
                <div className="card-meta-line">
                  Gate Rule:{" "}
                  <strong style={{ color: "var(--tb-warning)" }}>
                    {assignment?.allowedTicketTiers && assignment.allowedTicketTiers.length > 0
                      ? `Gate accepts ticket tier(s): ${assignment.allowedTicketTiers.join(", ")}`
                      : "All valid ticket types accepted at this entrance"}
                  </strong>
                </div>
              </div>
            </div>

            {/* Bottom Button */}
            <div className="gate-footer-action">
              <button className="btn-open-terminal-pink" onClick={handleOpenScanner}>
                Open Check-in Terminal
              </button>
            </div>
          </div>
        )}
      </div>

      {/* English Popup Modal when trying to enter Check-in Terminal outside assigned shift */}
      {shiftDeniedModal && (
        <div
          style={{
            position: "fixed",
            inset: 0,
            background: "var(--overlay-scrim)",
            backdropFilter: "var(--overlay-blur)",
            zIndex: 10000,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: "20px",
          }}
          onClick={() => setShiftDeniedModal(false)}
        >
          <div
            style={{
              background: "var(--tb-surface)",
              borderRadius: "14px",
              maxWidth: "460px",
              width: "100%",
              padding: "24px",
              boxShadow: "var(--shadow-modal)",
              borderTop: "4px solid var(--tb-danger)",
              color: 'var(--text-primary)',
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "12px" }}>
              <h3 style={{ margin: 0, fontSize: "18px", fontWeight: 700, color: "var(--tb-danger)" }}>
                Outside Assigned Shift Hours
              </h3>
              <button
                type="button"
                onClick={() => setShiftDeniedModal(false)}
                style={{
                  background: "none",
                  border: "none",
                  fontSize: "20px",
                  cursor: "pointer",
                  color: 'var(--text-muted)',
                  fontWeight: 700,
                }}
              >
                ×
              </button>
            </div>
            <p style={{ margin: "0 0 18px", fontSize: "14px", lineHeight: 1.6, color: 'var(--text-primary)' }}>
              You cannot enter the Check-in Scan Terminal right now because you are outside your assigned shift schedule (<strong>From: {shiftFromDisplay} – To: {shiftToDisplay}</strong>). Check-in terminal access is only permitted during your scheduled shift hours.
            </p>
            <div style={{ display: "flex", justifyContent: "flex-end" }}>
              <button
                type="button"
                onClick={() => setShiftDeniedModal(false)}
                style={{
                  background: "var(--tb-danger)",
                  color: "var(--text-on-dark)",
                  border: "none",
                  borderRadius: "8px",
                  padding: "9px 18px",
                  fontSize: "13.5px",
                  fontWeight: 700,
                  cursor: "pointer",
                }}
              >
                OK, I Understand
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
    </StaffShell>
  );
}
