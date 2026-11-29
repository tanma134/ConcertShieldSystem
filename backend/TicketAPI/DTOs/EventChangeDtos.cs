namespace TicketAPI.DTOs;

public record ApplyChangeInput(long ChangeId, int EventId, string Type, DateTime? StartsAt, DateTime? EndsAt,
    int ScheduleVersion, string Reason, string Title, string Slug);

public record AffectedRow(int OrderId, int TicketId, int CustomerId, string TicketCode, string TicketStatus,
    long PaidAmount, bool Notified, string? ReturnStatus, long RefundedAmount, long SimulatedRefundedAmount = 0);
