using TicketAPI.Models;

namespace TicketAPI.Domain;

public static class TicketRefundAmounts
{
    // Allocate the actual paid total cumulatively, preserving every VND across all original attendees.
    public static long NetPaid(Ticket ticket)
    {
        var order = ticket.Order;
        var details = order.OrderDetails.ToDictionary(d => d.TicketTypeId);
        var attendees = order.OrderAttendees.OrderBy(a => a.AttendeeId).ToList();
        var gross = order.OrderDetails.Sum(d => d.UnitPrice * d.Quantity);
        if (gross <= 0) return 0;
        var net = Math.Clamp(order.FinalAmount, 0, gross);
        if (attendees.Count == order.OrderDetails.Sum(d => d.Quantity) && ticket.OrderAttendeeId.HasValue)
        {
            decimal cumulative = 0;
            foreach (var attendee in attendees)
            {
                var price = attendee.TicketTypeId.HasValue && details.TryGetValue(attendee.TicketTypeId.Value, out var detail) ? detail.UnitPrice : 0;
                var before = (long)Math.Floor(cumulative * net / gross);
                cumulative += price;
                if (attendee.AttendeeId == ticket.OrderAttendeeId)
                    return (long)Math.Floor(cumulative * net / gross) - before;
            }
        }
        // Legacy tickets without attendee links use a conservative allocation instead of inventing history.
        var unitPrice = details.GetValueOrDefault(ticket.TicketTypeId)?.UnitPrice ?? 0;
        return TicketReturnPolicy.RefundAmount(unitPrice, gross, gross - net);
    }
}
