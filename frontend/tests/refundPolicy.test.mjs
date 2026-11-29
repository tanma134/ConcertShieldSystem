import test from "node:test";
import assert from "node:assert/strict";
import { getCustomerRefundWarning, getRefundDeadlineHours } from "../src/utils/refundPolicy.js";

// A zero-percent tier must not extend the customer return window shown before purchase.
test("refund warnings ignore zero-percent and disabled policies", () => {
  assert.equal(getRefundDeadlineHours([
    { deadlineBeforeEventHours: 0, refundPercent: 0, isActive: true },
    { deadlineBeforeEventHours: 12, refundPercent: 100, isActive: false },
    { deadlineBeforeEventHours: 48, refundPercent: 50, isActive: true },
  ]), 48);
  assert.equal(getRefundDeadlineHours([{ deadlineBeforeEventHours: 0, refundPercent: 0 }]), null);
});

// The exact cutoff remains eligible, matching the backend's inclusive deadline rule.
test("the purchase warning appears only after the last refundable cutoff", () => {
  const event = { startsAt: "2027-01-10T12:00:00Z", refundPolicies: [{ deadlineBeforeEventHours: 48, refundPercent: 100 }] };
  const cutoff = Date.parse("2027-01-08T12:00:00Z");
  assert.equal(getCustomerRefundWarning(event, cutoff), null);
  assert.match(getCustomerRefundWarning(event, cutoff + 1), /48 hours/);
});
