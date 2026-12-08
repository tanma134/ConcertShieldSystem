import { useState } from "react";
import ticketReturnApi from "../../api/ticketReturnApi";
import "../../styles/reportPages.css";

// Submit corrected receiving details only after accounting requests new information.
export default function RefundInformationModal({ request, onClose, onSaved }) {
  const [form, setForm] = useState({
    bankName: request.bankName || "",
    bankAccountName: request.bankAccountName || "",
    bankAccountNumber: "",
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const update = (name, value) =>
    setForm((previous) => ({ ...previous, [name]: value }));

  const submit = async (event) => {
    event.preventDefault();
    if (
      !form.bankName.trim() ||
      !form.bankAccountName.trim() ||
      !form.bankAccountNumber.trim()
    ) {
      setError("Please fill in all bank details.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      await ticketReturnApi.updateInformation(request.ticketReturnRequestId, form);
      await onSaved();
    } catch (failure) {
      setError(
        failure.response?.data?.message || "Could not update receiving details."
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="rp-modal-backdrop" onClick={() => !busy && onClose()}>
      <form
        className="rp-modal"
        style={{ maxWidth: "480px" }}
        onClick={(e) => e.stopPropagation()}
        onSubmit={submit}
      >
        <div
          style={{
            marginBottom: "14px",
            borderBottom: "1px solid var(--tb-border)",
            paddingBottom: "10px",
          }}
        >
          <h3
            style={{
              margin: "0 0 4px",
              fontSize: "17px",
              fontWeight: 700,
              color: 'var(--text-primary)',
            }}
          >
            Update Bank Account for Refund
          </h3>
          <span style={{ fontSize: "12px", color: 'var(--text-muted)' }}>
            Return Request #{request.ticketReturnRequestId}
          </span>
        </div>

        {request.reviewNote && (
          <div
            style={{
              marginBottom: "16px",
              padding: "10px 12px",
              background: "var(--tb-warning-soft)",
              border: "1px solid var(--tb-warning)",
              borderRadius: "8px",
              fontSize: "13px",
              color: "var(--tb-warning)",
              lineHeight: 1.5,
            }}
          >
            <strong>Admin Note:</strong> {request.reviewNote}
          </div>
        )}

        <label className="ow-field" style={{ marginBottom: "12px" }}>
          <span>Bank Name *</span>
          <input
            required
            maxLength={100}
            placeholder="e.g. Vietcombank, Techcombank, MB Bank"
            value={form.bankName}
            onChange={(e) => update("bankName", e.target.value)}
          />
        </label>

        <label className="ow-field" style={{ marginBottom: "12px" }}>
          <span>Account Holder Name *</span>
          <input
            required
            maxLength={100}
            placeholder="e.g. NGUYEN VAN A"
            value={form.bankAccountName}
            onChange={(e) =>
              update("bankAccountName", e.target.value.toUpperCase())
            }
          />
        </label>

        <label className="ow-field" style={{ marginBottom: "14px" }}>
          <span>Account Number *</span>
          <input
            required
            maxLength={30}
            autoComplete="off"
            placeholder="Enter new active bank account number"
            value={form.bankAccountNumber}
            onChange={(e) =>
              update("bankAccountNumber", e.target.value.replace(/\s+/g, ""))
            }
          />
        </label>

        {error && (
          <div className="ow-field-error" style={{ marginBottom: "12px" }}>
            {error}
          </div>
        )}

        <div
          className="rp-modal-actions"
          style={{
            display: "flex",
            justifyContent: "flex-end",
            gap: "10px",
            marginTop: "16px",
          }}
        >
          <button
            type="button"
            className="tb-btn tb-btn-outline"
            disabled={busy}
            onClick={onClose}
          >
            Cancel
          </button>
          <button type="submit" className="tb-btn tb-btn-primary" disabled={busy}>
            {busy ? (
              <span
                className="app-loading-spinner"
                role="status"
                aria-label="Loading"
              />
            ) : (
              "Save New Account"
            )}
          </button>
        </div>
      </form>
    </div>
  );
}
