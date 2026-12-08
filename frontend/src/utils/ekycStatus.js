// Maps the raw `ekycStatus` returned by the profile API (ProfileDTO.EkycStatus)
// to the badge shown in the header account pill.
//
// Backend values (AuthenticationAPI):
//   NotSubmitted  – user never sent an eKYC request
//   Pending       – submitted, waiting for the automated/liveness check
//   ManualReview  – submitted, needs a human reviewer
//   Passed        – verified
//   Failed        – rejected
//
// Colour rule requested by the product owner:
//   chưa nộp  → đỏ   (tone "missing")
//   đã nộp    → xanh (tone "ok")
// The label still states the exact state, so "Submitted" is never shown as
// "Verified".

const normalize = (value) => String(value ?? "").trim().toLowerCase();

export function getEkycBadge(ekycStatus) {
  const status = normalize(ekycStatus);

  if (status === "passed") {
    return {
      verified: true,
      label: "eKYC Verified",
      tone: "ok",
      title: "Your identity has been verified.",
    };
  }

  if (["pending", "manualreview", "manual_review", "processing", "underreview"].includes(status)) {
    return {
      verified: false,
      label: "eKYC Submitted",
      tone: "ok",
      title: "Your eKYC submission was received and is being reviewed.",
    };
  }

  if (status === "failed" || status === "rejected") {
    // A rejected submission was still submitted: keep it green per the colour
    // rule, and let the label carry the negative outcome.
    return {
      verified: false,
      label: "eKYC Rejected",
      tone: "ok",
      title: "Your eKYC was not accepted. Please submit again on the eKYC page.",
    };
  }

  return {
    verified: false,
    label: "eKYC Not Submitted",
    tone: "missing",
    title: "You have not completed eKYC verification yet.",
  };
}

export default getEkycBadge;
