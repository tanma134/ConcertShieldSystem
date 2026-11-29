using System.Collections.Generic;

namespace NotificationAPI.Models
{
    // Single source of truth for notification categories.
    // Must stay in sync with ck_notifications_category in notification_db
    // (see database/notification_db.sql and database/notification_category_fix.sql).
    public static class NotificationCategories
    {
        public static readonly IReadOnlySet<string> Allowed = new HashSet<string>
        {
            "general",
            "event_new",
            "event_approved",
            "event_change",
            "event_cancelled",
            "event_compliance",
            "event_disruption",
            "account",
            "organizer_request_submitted",
            "organizer_approved",
            "organizer_rejected",
            "organizer_verification",
            "voucher_new",
            "support_assignment",
            "support_status",
            "support_note",
            "incident_escalated",
            "admin_change_request",
            "ticket_revocation",
            "ticket_return",
            "fraud_risk",
        };

        public const string Default = "event_new";

        public static string Normalize(string? category)
            => string.IsNullOrWhiteSpace(category) ? Default : category.Trim();
    }
}
