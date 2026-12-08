import { useEffect, useState } from "react";
import ticketReturnApi from "../../api/ticketReturnApi";
import { maskAccountNumber } from "../../utils/refundPolicy";
import { apiErrorMessage } from "../../utils/apiError";
import { useAuth } from "../../context/authContextValue";
import { useToast } from "../../components/ToastProvider";
import AdminShell from "./AdminShell";
import StaffShell from "../staff/StaffShell";
import { formatPrice } from "../../utils/format";
import "../../styles/reportPages.css";
import "./TicketReturnReviewPage.css";
import RefundAccountVerificationModal from "../../components/refund/RefundAccountVerificationModal";
import EvidenceUploader from "../../components/EvidenceUploader";

// Staff only see the ticket return queue and home link.

const MIN_REJECT_NOTE = 5;

function openEvidenceInNewTab(url) {
  if (!url) return;
  if (url.startsWith("data:")) {
    try {
      const [header, base64] = url.split(",");
      const mimeMatch = header.match(/data:([^;]+)/);
      const mime = mimeMatch ? mimeMatch[1] : "application/octet-stream";
      const binary = atob(base64);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i += 1) {
        bytes[i] = binary.charCodeAt(i);
      }
      const blob = new Blob([bytes], { type: mime });
      const blobUrl = URL.createObjectURL(blob);
      window.open(blobUrl, "_blank", "noopener,noreferrer");
      setTimeout(() => URL.revokeObjectURL(blobUrl), 60000);
    } catch {
      window.open(url, "_blank", "noopener,noreferrer");
    }
    return;
  }
  window.open(url, "_blank", "noopener,noreferrer");
}

function getReturnStatusBadge(status) {
  const base = {
    display: "inline-block",
    padding: "3px 10px",
    borderRadius: "6px",
    fontWeight: 700,
    fontSize: "11.5px",
    whiteSpace: "normal",
    maxWidth: "100%",
    boxSizing: "border-box",
    overflowWrap: "anywhere",
  };
  switch (status) {
    case "Approved":
    case "ApprovedPendingManualRefund":
      return (
        <span style={{ ...base, background: "var(--tb-warning-soft)", color: "var(--tb-warning)", border: "1px solid var(--tb-warning-soft)" }}>
          Accounting review / transfer
        </span>
      );
    case "Refunded":
      return (
        <span style={{ ...base, background: "var(--tb-success-soft)", color: "var(--tb-success)", border: "1px solid var(--tb-success-soft)" }}>
          Refunded
        </span>
      );
    case "Pending":
      return (
        <span style={{ ...base, background: "var(--tb-info-soft)", color: "var(--tb-info)", border: "1px solid var(--tb-info-soft)" }}>
          Pending Review
        </span>
      );
    case "RefundProcessing":
      return (
        <span style={{ ...base, background: "var(--tb-surface-3)", color: "var(--tb-primary-dark)", border: "1px solid var(--tb-primary-2)" }}>
          Processing Transfer
        </span>
      );
    case "RefundFailed":
      return (
        <span style={{ ...base, background: "var(--tb-danger-soft)", color: "var(--tb-danger)", border: "1px solid var(--tb-danger-soft)" }}>
          Transfer Failed
        </span>
      );
    case "RefundInfoRequired":
      return (
        <span style={{ ...base, background: "var(--tb-warning-soft)", color: "var(--tb-warning)", border: "1px solid var(--tb-warning-soft)" }}>
          Awaiting customer account
        </span>
      );
    case "Rejected":
      return (
        <span style={{ ...base, background: "var(--tb-danger-soft)", color: "var(--tb-danger)", border: "1px solid var(--tb-danger-soft)" }}>
          Rejected
        </span>
      );
    case "Simulated":
      return (
        <span style={{ ...base, background: "var(--tb-surface-3)", color: "var(--tb-primary-dark)", border: "1px solid var(--tb-primary-2)" }}>
          Simulated
        </span>
      );
    case "Cancelled":
      return (
        <span style={{ ...base, background: "var(--tb-surface-2)", color: 'var(--text-muted)', border: "1px solid var(--tb-border)" }}>
          Cancelled
        </span>
      );
    default:
      return <span>{status}</span>;
  }
}

function formatProcessor(userId, { currentUserId, isAdmin, forceAdmin = false } = {}) {
  if (!userId) return "—";
  if (
    forceAdmin ||
    Number(userId) === 1 ||
    (isAdmin && currentUserId && Number(userId) === Number(currentUserId))
  ) {
    return `Admin (#${userId})`;
  }
  return `Staff (#${userId})`;
}

// Two-step refund workflow: Staff or Admin approve and revoke the ticket first, then Admin confirms the manual bank transfer.
function ReturnQueue({ isAdmin, currentUserId }) {
  const toast = useToast();
  const [rows, setRows] = useState([]);
  const [status, setStatus] = useState("Pending");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [decision, setDecision] = useState(null); // { row, approve, note, error, busy }
  const [payoutModal, setPayoutModal] = useState(null); // { row, reference, amount, note, error, busy }
  const [inspectItem, setInspectItem] = useState(null);
  const [inspectBankDetails, setInspectBankDetails] = useState(null);
  const inspectRequestId = inspectItem?.ticketReturnRequestId;
  useEffect(() => {
    let cancelled = false;
    if (isAdmin && inspectRequestId) {
      ticketReturnApi.bankDetails(inspectRequestId).then(response => {
        if (!cancelled) setInspectBankDetails({ ...response.data.data, requestId: inspectRequestId });
      }).catch(failure => {
        if (!cancelled) toast.error(apiErrorMessage(failure, "Could not retrieve the full bank account."));
      });
    }
    return () => { cancelled = true; };
  }, [isAdmin, inspectRequestId, toast]);
  const fullInspectAccount = isAdmin && inspectRequestId != null && inspectBankDetails?.requestId === inspectRequestId
    ? inspectBankDetails?.bankAccountNumber : null;
  const [activeEvidence, setActiveEvidence] = useState(null);
  const [informationRequest, setInformationRequest] = useState(null);
  const [verificationItem, setVerificationItem] = useState(null);

  const load = async () => {
    setLoading(true);
    setError("");
    try {
      const r = await ticketReturnApi.reviewQueue(status);
      setRows(r.data?.data || []);
    } catch (e) {
      setError(apiErrorMessage(e, "Could not load return requests."));
    } finally {
      setLoading(false);
    }
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { load(); }, [status]);

  // Load the audited destination before accounting records the transfer.
  const confirmManualRefund = async (row) => {
    if (!isAdmin || !row.isBankAccountVerified) {
      toast.error("Accounting must verify the receiving account before a transfer can be confirmed.");
      return;
    }
    // Step 1: Reveal the full (unmasked) destination account — required to show Admin before transfer.
    let destination;
    try {
      const response = await ticketReturnApi.bankDetails(row.ticketReturnRequestId);
      destination = response.data.data;
    } catch (failure) {
      toast.error(apiErrorMessage(failure, "Could not retrieve destination bank account."));
      return;
    }
    // Step 2: Reserve a payout slot in the ledger (idempotent — safe to retry).
    let reservation;
    try {
      reservation = (await ticketReturnApi.beginManualRefund(row.ticketReturnRequestId)).data.data;
    } catch (failure) {
      toast.error(apiErrorMessage(failure, "Could not reserve this refund. Do not transfer money; retry the reservation."));
      return;
    }
    setPayoutModal({
      row,
      destination,
      reference: reservation?.manualRefundReference || "",
      amount: String(row.refundAmount || 0),
      note: "",
      receipt: "",
      existingTransfer: reservation?.manualRefundReference || null,
      error: "",
      busy: false,
    });
  };

  const submitManualRefund = async () => {
    if (!payoutModal) return;
    const { row, reference, amount, note, receipt } = payoutModal;
    const trimmedRef = reference.trim();
    const numAmount = Number(amount);

    if (!trimmedRef) {
      setPayoutModal((p) => ({ ...p, error: "Please enter the bank transfer reference / FT code." }));
      return;
    }
    if (!receipt) {
      setPayoutModal(p => ({ ...p, error: "Attach the bank transfer receipt before confirming." }));
      return;
    }
    if (!Number.isFinite(numAmount) || numAmount !== Number(row.refundAmount || 0)) {
      setPayoutModal((p) => ({ ...p, error: `Transferred amount must match ${formatPrice(row.refundAmount || 0)}.` }));
      return;
    }

    setPayoutModal((p) => ({ ...p, busy: true, error: "" }));
    try {
      await ticketReturnApi.confirmManualRefund(row.ticketReturnRequestId, {
        reference: trimmedRef,
        amount: numAmount,
        note: note.trim() || undefined,
        transferReceipt: receipt,
        isSimulation: row.bankVerification?.isSimulation === true,
      });
      toast.success(row.bankVerification?.isSimulation ? `Return #${row.ticketReturnRequestId}: simulated refund recorded. No money transferred.` : `Return #${row.ticketReturnRequestId} marked as refunded.`);
      setPayoutModal(null);
      await load();
    } catch (e) {
      const msg = apiErrorMessage(e, "Could not confirm the bank transfer.");
      setPayoutModal((p) => ({ ...p, busy: false, error: msg }));
      toast.error(msg);
    }
  };

  const openDecision = (row, approve) => setDecision({ row, approve, note: "", error: "", busy: false });

  // Rejections require a customer-facing reason; approval notes are optional.
  const confirmDecision = async () => {
    const { row, approve, note } = decision;
    if (!approve && note.trim().length < MIN_REJECT_NOTE) {
      setDecision((d) => ({ ...d, error: `Please give a reason (at least ${MIN_REJECT_NOTE} characters) so the customer knows why.` }));
      return;
    }
    setDecision((d) => ({ ...d, busy: true, error: "" }));
    try {
      await ticketReturnApi.review(row.ticketReturnRequestId, approve, note.trim());
      if (!approve) toast.success(`Return #${row.ticketReturnRequestId} rejected.`);
      else toast.success(`Return #${row.ticketReturnRequestId} approved. Accounting must check the receiving account before confirming a transfer.`);
      setDecision(null);
      await load();
    } catch (e) {
      const message = apiErrorMessage(e, "Could not review this request.");
      setDecision((d) => ({ ...d, busy: false, error: message }));
      toast.error(message);
    }
  };

  const submitInformationRequest = async () => {
    if (!informationRequest) return;
    const { row, note } = informationRequest;
    if (!note || note.trim().length < 10) {
      setInformationRequest(prev => ({ ...prev, error: "Please provide a correction note containing at least 10 characters." }));
      return;
    }
    if (note.trim().length > 500) {
      setInformationRequest(prev => ({ ...prev, error: "Note cannot exceed 500 characters." }));
      return;
    }
    setInformationRequest(prev => ({ ...prev, busy: true, error: "" }));
    try {
      await ticketReturnApi.requestInformation(row.ticketReturnRequestId, note.trim());
      toast.success(`Requested updated bank account from customer for Request #${row.ticketReturnRequestId}.`);
      setInformationRequest(null);
      await load();
    } catch (e) {
      const msg = apiErrorMessage(e, "Could not request account correction.");
      setInformationRequest(prev => ({ ...prev, busy: false, error: msg }));
      toast.error(msg);
    }
  };

  return (
    <div className="rp-wrap">
      <div className="od-head">
        <div>
          <p className="od-eyebrow">{isAdmin ? "ADMIN · OVERSIGHT" : "SUPPORT · RETURNS"}</p>
          <h1>Ticket return requests</h1>
        </div>
      </div>
      <div className="rp-section">
        <div className="od-section-head">
          <div>
            <h2>Review queue</h2>
            <p className="ow-hint">
              Two-step workflow: (1) Ticketing/Support Staff review eligibility and approve return to release seat inventory; (2) Accounting/Admin execute manual bank payout and log transfer reference.
              {isAdmin
                ? " As Admin, you can oversee both steps, reassign tasks, or confirm payouts directly."
                : " Showing requests assigned for your operational events. Reviewing requires reason and audit accountability."}
            </p>
          </div>
          <select
            className="modern-select"
            value={status}
            onChange={(e) => setStatus(e.target.value)}
          >
            <option value="">All Statuses</option>
            <option value="Pending">Pending Review</option>
            <option value="Approved">Accounting verification / transfer</option>
            <option value="RefundInfoRequired">Awaiting customer account update</option>
            <option value="Refunded">Refund completed (including simulations)</option>
            <option value="Rejected">Rejected</option>
          </select>
        </div>
        {error && <div className="tb-error">{error}</div>}
        {loading ? (
          <div className="tb-loading"><span className="app-loading-spinner" role="status" aria-label="Loading" /></div>
        ) : rows.length === 0 ? (
          <div className="tb-empty">No return requests.</div>
        ) : (
          <div className="od-table-wrap refund-review-table-wrap" tabIndex={0} aria-label="Ticket returns; scroll horizontally to view all columns">
            <table className="ow-table">
              <thead>
                <tr>
                  <th>Request</th>
                  <th>Event</th>
                  <th>Ticket</th>
                  <th>Customer</th>
                  <th>Reason</th>
                  <th style={{ whiteSpace: "nowrap" }}>Refund</th>
                  <th style={{ whiteSpace: "nowrap" }}>Status</th>
                  <th style={{ whiteSpace: "nowrap" }}>Processed By</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.ticketReturnRequestId}>
                    <td style={{ whiteSpace: "nowrap" }}>#{r.ticketReturnRequestId}</td>
                    <td style={{ minWidth: "135px" }}>
                      <strong>{r.eventName || `Event #${r.eventId}`}</strong>
                      <div className="ow-hint">ID #{r.eventId}</div>
                    </td>
                    <td style={{ whiteSpace: "nowrap" }}>#{r.ticketId} · {r.ticketTypeName}</td>
                    <td style={{ minWidth: "105px" }}>
                      <strong>{r.customerName || `User #${r.requesterUserId}`}</strong>
                      {r.customerName && <div className="ow-hint">ID #{r.requesterUserId}</div>}
                    </td>
                    <td style={{ minWidth: "150px", maxWidth: "210px" }}>
                      <div>{r.reason}</div>
                    </td>
                    <td style={{ whiteSpace: "nowrap", fontWeight: 600 }}>{formatPrice(r.refundAmount || 0)}</td>
                    <td style={{ whiteSpace: "nowrap" }}>
                      {getReturnStatusBadge((r.isSimulation || r.bankVerification?.isSimulation) && r.status === "Refunded" ? "Simulated" : r.status)}
                      {r.bankVerification?.isSimulation && <div style={{ color: "var(--tb-primary-dark)", fontWeight: 700 }}>SIMULATION - no money transferred</div>}
                      {["Approved", "RefundFailed", "RefundProcessing"].includes(r.status) && <div className="ow-hint">{r.executionMode === "Ledger" ? "Automatic cancellation simulation" : r.isBankAccountVerified ? "Account checks recorded" : "Awaiting account verification"}</div>}
                      {r.status === "RefundFailed" && r.refundError && <div className="ow-hint" style={{ color: "var(--tb-danger)", marginTop: "4px", whiteSpace: "normal", maxWidth: "170px" }}>{r.refundError}</div>}
                      {r.status === "Refunded" && (r.refundReference || r.manualRefundReference) && <div className="ow-hint" style={{ marginTop: "4px" }}>Ref {r.refundReference || r.manualRefundReference}</div>}
                    </td>
                    <td style={{ whiteSpace: "nowrap" }}>
                      <div style={{ fontSize: "12px", lineHeight: 1.45 }}>
                        {r.reviewedBy ? (
                          <div><span style={{ color: 'var(--text-muted)' }}>Review:</span> <strong>{formatProcessor(r.reviewedBy, { currentUserId, isAdmin })}</strong></div>
                        ) : null}
                        {r.manualRefundProcessedBy ? (
                          <div style={{ color: "var(--tb-success)" }}><span style={{ color: 'var(--text-muted)' }}>Payout:</span> <strong>{formatProcessor(r.manualRefundProcessedBy, { currentUserId, isAdmin, forceAdmin: true })}</strong></div>
                        ) : null}
                        {!r.reviewedBy && !r.manualRefundProcessedBy && <span className="ow-hint">—</span>}
                      </div>
                    </td>
                    <td style={{ whiteSpace: "nowrap", paddingRight: "14px", verticalAlign: "middle" }}>
                      <div style={{ display: "flex", flexDirection: "column", gap: "6px", width: "160px" }}>
                        {r.executionMode === "Ledger" ? (
                          <span className="ow-hint">{r.status === "Refunded" ? "Simulation completed" : "Automatic simulation queued"}</span>
                        ) : r.status === "Pending" ? (
                          <div style={{ display: "flex", gap: "6px" }}>
                            <button
                              className="tb-btn tb-btn-primary"
                              style={{ flex: 1, padding: "5px 0", fontSize: "12px", justifyContent: "center" }}
                              onClick={() => openDecision(r, true)}
                            >
                              Approve
                            </button>
                            <button
                              className="tb-btn tb-btn-outline"
                              style={{ flex: 1, padding: "5px 0", fontSize: "12px", justifyContent: "center" }}
                              onClick={() => openDecision(r, false)}
                            >
                              Reject
                            </button>
                          </div>
                        ) : (r.status === "Approved" || r.status === "ApprovedPendingManualRefund" || r.status === "RefundProcessing" || r.status === "RefundFailed") ? (
                          <>
                            {isAdmin && !r.isBankAccountVerified && (
                              <button
                                className="tb-btn tb-btn-primary"
                                style={{ width: "100%", padding: "5px 8px", fontSize: "11.5px", justifyContent: "center" }}
                                onClick={() => setVerificationItem(r)}
                              >
                                Verify receiving account
                              </button>
                            )}
                            {isAdmin && r.isBankAccountVerified && (
                              <button
                                className="tb-btn tb-btn-primary"
                                style={{ width: "100%", padding: "5px 8px", fontSize: "11.5px", justifyContent: "center" }}
                                onClick={() => confirmManualRefund(r)}
                              >
                                {r.bankVerification?.isSimulation ? "Record simulated transfer" : "Confirm Transfer"}
                              </button>
                            )}
                            {isAdmin && r.executionMode !== "Ledger" && (
                              <button
                                type="button"
                                className="tb-btn tb-btn-outline"
                                style={{
                                  width: "100%",
                                  padding: "5px 8px",
                                  fontSize: "11.5px",
                                  justifyContent: "center",
                                  borderColor: "var(--tb-warning)",
                                  color: "var(--tb-warning)",
                                  backgroundColor: "var(--tb-warning-soft)"
                                }}
                                onClick={() => setInformationRequest({ row: r, note: "", busy: false, error: "" })}
                                title="Request customer to update invalid or inactive receiving bank account"
                              >
                                Request new account
                              </button>
                            )}
                          </>
                        ) : r.status === "RefundInfoRequired" ? (
                          <div style={{ textAlign: "center", padding: "4px 0", fontSize: "11px", color: "var(--tb-warning)", fontWeight: 600 }}>
                            Awaiting customer update
                          </div>
                        ) : null}

                        <button
                          type="button"
                          className="tb-btn tb-btn-outline"
                          style={{ width: "100%", padding: "4px 8px", fontSize: "11.5px", justifyContent: "center" }}
                          onClick={() => { setInspectBankDetails(null); setInspectItem(r); }}
                          title="View complete return request details"
                        >
                          Details
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {rows.length > 0 && <p className="ow-hint" style={{ marginTop: 8 }}>{rows.length} request(s)</p>}
      </div>

      {inspectItem && (
        <div className="rp-modal-backdrop" onClick={() => setInspectItem(null)}>
          <div className="rp-modal" style={{ maxWidth: "580px" }} onClick={(e) => e.stopPropagation()}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "14px", borderBottom: "1px solid var(--tb-border)", paddingBottom: "10px" }}>
              <h3 style={{ margin: 0, fontSize: "18px", fontWeight: 700 }}>
                Return Request #{inspectItem.ticketReturnRequestId}
              </h3>
              <div>{getReturnStatusBadge(inspectItem.status)}</div>
            </div>

            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px", marginBottom: "14px", fontSize: "13px" }}>
              <div style={{ background: "var(--tb-surface-2)", padding: "10px 12px", borderRadius: "8px", border: "1px solid var(--tb-border)" }}>
                <span style={{ color: 'var(--text-muted)', display: "block", fontSize: "11px", fontWeight: 700 }}>EVENT</span>
                <strong>{inspectItem.eventName || `Event #${inspectItem.eventId}`}</strong>
                <div style={{ color: 'var(--text-muted)', fontSize: "12px" }}>ID: #{inspectItem.eventId}</div>
              </div>

              <div style={{ background: "var(--tb-surface-2)", padding: "10px 12px", borderRadius: "8px", border: "1px solid var(--tb-border)" }}>
                <span style={{ color: 'var(--text-muted)', display: "block", fontSize: "11px", fontWeight: 700 }}>TICKET DETAILS</span>
                <strong>Ticket #{inspectItem.ticketId}</strong>
                <div style={{ color: 'var(--text-muted)', fontSize: "12px" }}>Tier: {inspectItem.ticketTypeName || "Standard"}</div>
              </div>

              <div style={{ background: "var(--tb-surface-2)", padding: "10px 12px", borderRadius: "8px", border: "1px solid var(--tb-border)" }}>
                <span style={{ color: 'var(--text-muted)', display: "block", fontSize: "11px", fontWeight: 700 }}>ORDER & CUSTOMER</span>
                <strong>{inspectItem.customerName || `Order #${inspectItem.orderId}`}</strong>
                <div style={{ color: 'var(--text-muted)', fontSize: "12px" }}>Order #{inspectItem.orderId} · User #{inspectItem.requesterUserId}</div>
              </div>

              <div style={{ background: "var(--tb-surface-2)", padding: "10px 12px", borderRadius: "8px", border: "1px solid var(--tb-border)" }}>
                <span style={{ color: 'var(--text-muted)', display: "block", fontSize: "11px", fontWeight: 700 }}>REFUND AMOUNT</span>
                <strong style={{ color: "var(--tb-primary-dark)", fontSize: "15px" }}>{formatPrice(inspectItem.refundAmount || 0)}</strong>
                <div style={{ color: 'var(--text-muted)', fontSize: "12px" }}>Calculated per pro-rata policy</div>
              </div>
            </div>

            <div style={{ marginBottom: "14px", background: "var(--tb-surface-2)", padding: "8px 12px", borderRadius: "8px", border: "1px solid var(--tb-border)", display: "flex", justifyContent: "space-between", fontSize: "12px" }}>
              <div>
                <span style={{ color: 'var(--text-muted)', display: "block", fontSize: "10.5px", fontWeight: 700 }}>STEP 1: STAFF REVIEW</span>
                <span>{inspectItem.reviewedBy ? <strong>Approved by {formatProcessor(inspectItem.reviewedBy, { currentUserId, isAdmin })}</strong> : <span style={{ color: "var(--tb-warning)" }}>Pending Staff Review</span>}</span>
              </div>
              <div style={{ textAlign: "right" }}>
                <span style={{ color: 'var(--text-muted)', display: "block", fontSize: "10.5px", fontWeight: 700 }}>STEP 2: BANK PAYOUT (ACCOUNTING)</span>
                <span>{inspectItem.manualRefundProcessedBy ? <strong style={{ color: "var(--tb-success)" }}>Paid by {formatProcessor(inspectItem.manualRefundProcessedBy, { currentUserId, isAdmin, forceAdmin: true })}</strong> : <span style={{ color: 'var(--text-muted)' }}>Awaiting Bank Payout</span>}</span>
              </div>
            </div>

            {inspectItem.manualRefundReference && (
              <p role="alert">The ledger already recorded transfer {inspectItem.manualRefundReference}.</p>
            )}
            <div style={{ marginBottom: "14px", background: "var(--tb-success-soft)", border: "1px solid var(--tb-success-soft)", borderRadius: "8px", padding: "10px 14px" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "6px" }}>
                <span style={{ fontSize: "11px", fontWeight: 700, color: "var(--tb-success)" }}>CUSTOMER BANK ACCOUNT FOR MANUAL TRANSFER</span>
                {isAdmin && fullInspectAccount && (
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard.writeText(fullInspectAccount)
                        .then(() => toast.success("Account number copied."))
                        .catch(() => toast.error("Clipboard access failed."));
                    }}
                    style={{
                      fontSize: "11.5px",
                      padding: "3px 10px",
                      background: "var(--tb-surface)",
                      border: "1px solid var(--tb-success-soft)",
                      borderRadius: "6px",
                      color: "var(--tb-success)",
                      cursor: "pointer",
                      fontWeight: 600
                    }}
                  >
                    Copy Account No.
                  </button>
                )}
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "1.2fr 1fr 1fr", gap: "10px", fontSize: "12.5px" }}>
                <div>
                  <span style={{ color: "var(--tb-success)", fontSize: "11px", display: "block" }}>Bank Name</span>
                  <strong style={{ color: 'var(--text-primary)' }}>{inspectItem.bankName || "—"}</strong>
                </div>
                <div>
                  <span style={{ color: "var(--tb-success)", fontSize: "11px", display: "block" }}>Account Number</span>
                      <strong style={{ fontFamily: "monospace", letterSpacing: "0.5px", color: 'var(--text-primary)' }}>{fullInspectAccount || maskAccountNumber(inspectItem.bankAccountNumber) || "—"}</strong>
                </div>
                <div>
                  <span style={{ color: "var(--tb-success)", fontSize: "11px", display: "block" }}>Account Holder</span>
                  <strong style={{ color: 'var(--text-primary)' }}>{inspectItem.bankAccountName || "—"}</strong>
                </div>
              </div>
            </div>

            <div style={{ marginBottom: "14px" }}>
              <label style={{ display: "block", fontSize: "11px", fontWeight: 700, color: 'var(--text-secondary)', marginBottom: "4px" }}>CUSTOMER REASON / EXPLANATION</label>
              <div style={{ padding: "10px 12px", background: "var(--tb-surface-2)", borderRadius: "8px", fontSize: "13px", lineHeight: 1.5, whiteSpace: "pre-wrap", border: "1px solid var(--tb-border)" }}>
                {inspectItem.reason}
              </div>
            </div>

            <div style={{ marginBottom: "14px" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "6px" }}>
                <label style={{ fontSize: "11px", fontWeight: 700, color: 'var(--text-secondary)', margin: 0 }}>SUPPORTING EVIDENCE</label>
                {inspectItem.proofUrl && (
                  <button
                    type="button"
                    onClick={() => setActiveEvidence(inspectItem.proofUrl)}
                    style={{
                      background: "none",
                      border: "none",
                      color: "var(--tb-info)",
                      fontSize: "12px",
                      fontWeight: 600,
                      cursor: "pointer",
                      padding: 0
                    }}
                  >
                    View in Full Lightbox
                  </button>
                )}
              </div>

              {inspectItem.proofUrl ? (
                <div style={{ background: "var(--tb-surface-2)", border: "1px solid var(--tb-border-strong)", borderRadius: "8px", padding: "10px" }}>
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "8px" }}>
                    <span style={{ fontSize: "12px", color: 'var(--text-secondary)', fontWeight: 500 }}>
                      Attached Document
                    </span>
                    <button
                      type="button"
                      onClick={() => openEvidenceInNewTab(inspectItem.proofUrl)}
                      style={{ background: "none", border: "none", padding: 0, cursor: "pointer", color: "var(--tb-info)", fontSize: "12px", fontWeight: 600, textDecoration: "underline" }}
                    >
                      Open in new tab
                    </button>
                  </div>

                  {inspectItem.proofUrl.startsWith("data:image") || /\.(jpg|jpeg|png|webp|gif)(\?.*)?$/i.test(inspectItem.proofUrl) ? (
                    <div
                      onClick={() => setActiveEvidence(inspectItem.proofUrl)}
                      style={{
                        border: "1px solid var(--tb-border)",
                        borderRadius: "6px",
                        overflow: "hidden",
                        maxHeight: "180px",
                        display: "flex",
                        justifyContent: "center",
                        background: "var(--tb-surface)",
                        cursor: "zoom-in"
                      }}
                      title="Click to view full image in Lightbox"
                    >
                      <img src={inspectItem.proofUrl} alt="Evidence preview" style={{ maxWidth: "100%", maxHeight: "180px", objectFit: "contain" }} />
                    </div>
                  ) : inspectItem.proofUrl.startsWith("data:application/pdf") || inspectItem.proofUrl.endsWith(".pdf") ? (
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", background: "var(--tb-surface)", padding: "10px 12px", borderRadius: "6px", border: "1px solid var(--tb-border)" }}>
                      <span style={{ fontSize: "12px", fontWeight: 600, color: 'var(--text-secondary)' }}>[PDF DOCUMENT ATTACHED]</span>
                      <button
                        type="button"
                        className="tb-btn tb-btn-outline"
                        style={{ padding: "4px 10px", fontSize: "12px" }}
                        onClick={() => setActiveEvidence(inspectItem.proofUrl)}
                      >
                        Preview PDF
                      </button>
                    </div>
                  ) : (
                    <div style={{ fontSize: "12.5px", color: "var(--tb-info)", wordBreak: "break-all" }}>
                      {inspectItem.proofUrl}
                    </div>
                  )}
                </div>
              ) : (
                <div style={{ color: 'var(--text-muted)', fontSize: "13px", fontStyle: "italic", background: "var(--tb-surface-2)", padding: "10px 12px", borderRadius: "8px", border: "1px dashed var(--tb-border-strong)" }}>
                  No supporting documents were attached with this request (Optional submission).
                </div>
              )}
            </div>

            {inspectItem.bankVerification && <div style={{ margin: "14px 0", padding: 12, background: "var(--tb-surface-2)", borderRadius: 8 }}>
              <strong>{inspectItem.bankVerification.isSimulation ? "SIMULATION — sample account checks" : "Accounting account checks"}</strong>
              <p>Identity: {inspectItem.bankVerification.identityName}<br />Bank lookup: {inspectItem.bankVerification.bankReportedName}<br />Checked by user #{inspectItem.bankVerification.verifiedBy} · {new Date(inspectItem.bankVerification.verifiedAt).toLocaleString()}</p>
              <p>{inspectItem.bankVerification.notes}</p>
              {[['Identity evidence', inspectItem.bankVerification.identityEvidence], ['Bank lookup evidence', inspectItem.bankVerification.bankEvidence], ['Customer confirmation', inspectItem.bankVerification.customerConfirmationEvidence], ['Transfer receipt', inspectItem.bankVerification.transferReceipt]].filter(([, url]) => url).map(([label, url]) => <button key={label} type="button" className="tb-btn tb-btn-outline ow-btn-sm" onClick={() => openEvidenceInNewTab(url)}>{label}</button>)}
            </div>}
            {inspectItem.reviewNote && (
              <div style={{ marginBottom: "14px", padding: "10px 12px", background: "var(--tb-warning-soft)", borderRadius: "8px", border: "1px solid var(--tb-warning-soft)" }}>
                <span style={{ display: "block", fontSize: "11px", fontWeight: 700, color: "var(--tb-warning)" }}>REVIEW NOTE</span>
                <span style={{ fontSize: "13px", color: "var(--tb-warning)" }}>{inspectItem.reviewNote}</span>
              </div>
            )}

            <div className="rp-modal-actions" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", borderTop: "1px solid var(--tb-border)", paddingTop: "12px", marginTop: "16px" }}>
              <button type="button" className="tb-btn tb-btn-outline" onClick={() => setInspectItem(null)}>
                Close
              </button>

              {inspectItem.status === "Pending" && (
                <div style={{ display: "flex", gap: "8px" }}>
                  <button
                    type="button"
                    className="tb-btn tb-btn-outline"
                    onClick={() => {
                      const item = inspectItem;
                      setInspectItem(null);
                      openDecision(item, false);
                    }}
                  >
                    Reject
                  </button>
                  <button
                    type="button"
                    className="tb-btn tb-btn-primary"
                    onClick={() => {
                      const item = inspectItem;
                      setInspectItem(null);
                      openDecision(item, true);
                    }}
                  >
                    Approve Request
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {verificationItem && <RefundAccountVerificationModal row={verificationItem} onClose={() => setVerificationItem(null)} onSaved={async () => { setVerificationItem(null); await load(); }} />}
      {decision && (
        <div className="rp-modal-backdrop" onClick={() => !decision.busy && setDecision(null)}>
          <div className="rp-modal" onClick={(e) => e.stopPropagation()}>
            <h3>{decision.approve ? "Approve" : "Reject"} return #{decision.row.ticketReturnRequestId}</h3>
            <p className="rp-muted">
              {decision.row.eventName} · {decision.row.ticketTypeName}
              <br />
              Refund: <strong>{formatPrice(decision.row.refundAmount || 0)}</strong>
            </p>
            <label className="ow-field">
              <span>{decision.approve ? "Note (optional)" : "Reason for rejection *"}</span>
              <textarea
                rows={3}
                value={decision.note}
                maxLength={500}
                aria-invalid={!!decision.error}
                onChange={(e) => setDecision((d) => ({ ...d, note: e.target.value, error: "" }))}
              />
              {decision.error && <span className="ow-field-error">{decision.error}</span>}
            </label>
            <div className="rp-modal-actions">
              <button className="tb-btn tb-btn-outline" disabled={decision.busy} onClick={() => setDecision(null)}>Cancel</button>
              <button className="tb-btn tb-btn-primary" disabled={decision.busy} onClick={confirmDecision}>
                {decision.busy ? <span className="app-loading-spinner" role="status" aria-label="Loading" /> : decision.approve ? "Approve return" : "Reject"}
              </button>
            </div>
          </div>
        </div>
      )}

      {payoutModal && (
        <div className="rp-modal-backdrop" onClick={() => !payoutModal.busy && setPayoutModal(null)}>
          <div className="rp-modal" style={{ maxWidth: "560px", maxHeight: "88vh", overflowY: "auto" }} onClick={(e) => e.stopPropagation()}>
            <h3 style={{ margin: "0 0 8px", fontSize: "18px", fontWeight: 700 }}>
              {payoutModal.row.bankVerification?.isSimulation ? "Record simulated transfer" : "Confirm Bank Transfer"} - #{payoutModal.row.ticketReturnRequestId}
            </h3>
            <p className="rp-muted" style={{ marginBottom: "12px" }}>
              {payoutModal.row.eventName || `Event #${payoutModal.row.eventId}`} · {payoutModal.row.ticketTypeName}
              <br />
              Customer: <strong>{payoutModal.row.customerName || `User #${payoutModal.row.requesterUserId}`}</strong>
            </p>

            {payoutModal.existingTransfer && (
              <p role="alert">The ledger already recorded transfer {payoutModal.existingTransfer}. Do not transfer again. Attach its existing receipt to finish synchronizing this request.</p>
            )}
            <div style={{ marginBottom: "14px", background: "var(--tb-success-soft)", border: "1px solid var(--tb-success-soft)", borderRadius: "8px", padding: "10px 12px", fontSize: "12.5px" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "6px" }}>
                <span style={{ fontSize: "11px", fontWeight: 700, color: "var(--tb-success)" }}>DESTINATION BANK ACCOUNT</span>
                {payoutModal.row.bankAccountNumber && (
                  <button
                    type="button"
                    onClick={() => {
                      // The accounting-only endpoint audited access before revealing this account.
                      navigator.clipboard.writeText(payoutModal.destination?.bankAccountNumber || payoutModal.row.bankAccountNumber).then(() => toast.success("Account number copied.")).catch(() => toast.error("Clipboard access failed."));
                    }}
                    style={{ fontSize: "11px", padding: "2px 8px", background: "var(--tb-surface)", border: "1px solid var(--tb-success-soft)", borderRadius: "5px", color: "var(--tb-success)", cursor: "pointer", fontWeight: 600 }}
                  >
                    Copy No.
                  </button>
                )}
              </div>
              <div><strong>{payoutModal.row.bankName || "—"}</strong> · <span style={{ fontFamily: "monospace", fontWeight: 700 }}>{payoutModal.destination?.bankAccountNumber || maskAccountNumber(payoutModal.row.bankAccountNumber) || "—"}</span></div>
              <div style={{ color: "var(--tb-success)", fontSize: "12px" }}>{payoutModal.row.bankAccountName || "—"}</div>
            </div>

            <label className="ow-field" style={{ marginBottom: "10px" }}>
              <span>Bank Transfer Reference (FT Code) *</span>
              <input
                type="text"
                placeholder="e.g. FT2411258899"
                value={payoutModal.reference}
                maxLength={100}
                onChange={(e) => setPayoutModal((p) => ({ ...p, reference: e.target.value, error: "" }))}
              />
            </label>

            <p className="ow-hint">Account checks recorded by user #{payoutModal.row.bankVerification?.verifiedBy}. {payoutModal.row.bankVerification?.isSimulation ? "SIMULATION: this records a test refund and does not transfer money." : "Only confirm after the bank reports a successful transfer."}</p>
            <EvidenceUploader label="Bank transfer receipt" optional={false} maxSizeMb={2} allowedTypes={["application/pdf", "image/png", "image/jpeg"]} value={payoutModal.receipt} onChange={receipt => setPayoutModal(p => ({ ...p, receipt }))} hint={payoutModal.row.bankVerification?.isSimulation ? "Attach a clearly marked simulation receipt." : "Attach the successful bank transfer receipt matching the approved amount and destination."} />

            <label className="ow-field" style={{ marginBottom: "10px" }}>
              <span>Transferred Amount (VND) *</span>
              <input
                type="number"
                value={payoutModal.amount}
                onChange={(e) => setPayoutModal((p) => ({ ...p, amount: e.target.value, error: "" }))}
              />
              <span className="ow-hint">Must match approved refund: <strong>{formatPrice(payoutModal.row.refundAmount || 0)}</strong></span>
            </label>

            <label className="ow-field">
              <span>Transfer Note (optional)</span>
              <input
                type="text"
                placeholder="e.g. Transferred via Vietcombank"
                value={payoutModal.note}
                maxLength={300}
                onChange={(e) => setPayoutModal((p) => ({ ...p, note: e.target.value }))}
              />
            </label>

            {payoutModal.error && <div className="ow-field-error" style={{ marginTop: "8px" }}>{payoutModal.error}</div>}

            <div className="rp-modal-actions" style={{ marginTop: "16px" }}>
              <button type="button" className="tb-btn tb-btn-outline" disabled={payoutModal.busy} onClick={() => setPayoutModal(null)}>
                Cancel
              </button>
              <button type="button" className="tb-btn tb-btn-primary" disabled={payoutModal.busy || !payoutModal.receipt} onClick={submitManualRefund}>
                {payoutModal.busy ? "Confirming..." : payoutModal.row.bankVerification?.isSimulation ? "Record simulated transfer" : "Confirm Transfer"}
              </button>
            </div>
          </div>
        </div>
      )}

      {informationRequest && (
        <div className="rp-modal-backdrop" onClick={() => !informationRequest.busy && setInformationRequest(null)}>
          <div className="rp-modal" style={{ maxWidth: "520px" }} onClick={(e) => e.stopPropagation()}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "12px", borderBottom: "1px solid var(--tb-border)", paddingBottom: "10px" }}>
              <h3 style={{ margin: 0, fontSize: "17px", fontWeight: 700 }}>
                Request Account Correction
              </h3>
              <span style={{ fontSize: "12px", color: 'var(--text-muted)' }}>
                Request #{informationRequest.row.ticketReturnRequestId}
              </span>
            </div>

            <p className="ow-hint" style={{ marginBottom: "12px" }}>
              Notify the customer that their current receiving bank account is inactive or invalid, and request them to submit corrected account details in My Tickets.
            </p>

            <div style={{ marginBottom: "14px", background: "var(--tb-surface-2)", border: "1px solid var(--tb-border)", borderRadius: "8px", padding: "10px 12px", fontSize: "12.5px" }}>
              <span style={{ fontSize: "11px", fontWeight: 700, color: 'var(--text-muted)', display: "block", marginBottom: "4px" }}>CURRENT ACCOUNT ON FILE</span>
              <div><strong>{informationRequest.row.bankName || "—"}</strong> · <span style={{ fontFamily: "monospace", fontWeight: 600 }}>{maskAccountNumber(informationRequest.row.bankAccountNumber) || "—"}</span></div>
              <div style={{ color: 'var(--text-muted)', fontSize: "12px", marginTop: "2px" }}>Holder: {informationRequest.row.bankAccountName || "—"}</div>
            </div>

            <label className="ow-field" style={{ marginBottom: "12px" }}>
              <span>Reason / Instruction for Customer *</span>
              <textarea
                rows={4}
                style={{ width: "100%", padding: "8px 10px", borderRadius: "6px", border: "1px solid var(--tb-border-strong)", fontSize: "13px", resize: "vertical" }}
                placeholder="e.g. Bank reported account number is closed or does not match beneficiary name. Please provide an active bank account under your name."
                value={informationRequest.note}
                maxLength={500}
                onChange={(e) => setInformationRequest(prev => ({ ...prev, note: e.target.value }))}
              />
              <div style={{ display: "flex", justifyContent: "space-between", marginTop: "4px" }}>
                <span className="ow-hint" style={{ color: informationRequest.note.trim().length < 10 ? "var(--tb-warning)" : "var(--text-secondary)" }}>
                  Minimum 10 characters ({informationRequest.note.trim().length}/10)
                </span>
                <span className="ow-hint">{informationRequest.note.length}/500</span>
              </div>
            </label>

            {informationRequest.error && (
              <div className="ow-field-error" style={{ marginBottom: "12px" }}>
                {informationRequest.error}
              </div>
            )}

            <div className="rp-modal-actions" style={{ marginTop: "14px", display: "flex", justifyContent: "flex-end", gap: "8px" }}>
              <button
                type="button"
                className="tb-btn tb-btn-outline"
                disabled={informationRequest.busy}
                onClick={() => setInformationRequest(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="tb-btn tb-btn-primary"
                disabled={informationRequest.busy || informationRequest.note.trim().length < 10}
                onClick={submitInformationRequest}
              >
                {informationRequest.busy ? "Sending..." : "Send Request to Customer"}
              </button>
            </div>
          </div>
        </div>
      )}

      {activeEvidence && (
        <div
          className="rp-modal-backdrop"
          style={{ zIndex: 9999, background: "var(--overlay-scrim-strong)" }}
          onClick={() => setActiveEvidence(null)}
        >
          <div
            className="rp-modal"
            style={{
              maxWidth: "920px",
              width: "95vw",
              maxHeight: "92vh",
              display: "flex",
              flexDirection: "column",
              padding: 0,
              overflow: "hidden"
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "14px 20px", borderBottom: "1px solid var(--tb-border)", background: "var(--tb-surface-2)" }}>
              <strong style={{ fontSize: "15px", color: 'var(--text-primary)' }}>
                Evidence Document Viewer
              </strong>
              <div style={{ display: "flex", gap: "10px", alignItems: "center" }}>
                <button
                  type="button"
                  onClick={() => openEvidenceInNewTab(activeEvidence)}
                  className="tb-btn tb-btn-outline"
                  style={{ padding: "4px 12px", fontSize: "12px" }}
                >
                  Open in New Window
                </button>
                <button
                  type="button"
                  className="tb-btn tb-btn-outline"
                  style={{ padding: "4px 12px", fontSize: "12px" }}
                  onClick={() => setActiveEvidence(null)}
                >
                  Close
                </button>
              </div>
            </div>

            <div style={{ flex: 1, overflowY: "auto", padding: "16px", display: "flex", justifyContent: "center", alignItems: "center", background: "var(--tb-surface-2)", minHeight: "400px" }}>
              {activeEvidence.startsWith("data:application/pdf") || activeEvidence.endsWith(".pdf") ? (
                <iframe
                  src={activeEvidence}
                  title="PDF Evidence Document"
                  style={{ width: "100%", height: "70vh", border: "none", borderRadius: "8px", background: "var(--tb-surface)" }}
                />
              ) : (
                <img
                  src={activeEvidence}
                  alt="Full evidence document"
                  style={{ maxWidth: "100%", maxHeight: "72vh", objectFit: "contain", borderRadius: "8px", boxShadow: "0 4px 12px rgba(0,0,0,0.15)", background: "var(--tb-surface)" }}
                />
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default function TicketReturnReviewPage() {
  const { isAdmin, isStaff, user } = useAuth();
  const currentUserId = user?.userId ?? user?.id;

  if (isAdmin) {
    return <AdminShell title="Ticket Returns / Refunds"><ReturnQueue isAdmin currentUserId={currentUserId} /></AdminShell>;
  }
    if (isStaff) {
    return (
      <StaffShell title="Process Full/Partial Refund - Return Requests">
        <ReturnQueue isAdmin={false} currentUserId={currentUserId} />
      </StaffShell>
    );
  }
  return <div className="tb-empty" style={{ margin: 40 }}>Only Staff or Admin can review ticket returns.</div>;
}
