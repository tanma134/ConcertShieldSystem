using Microsoft.EntityFrameworkCore;
using TicketAPI.Models;

namespace TicketAPI.Repositories;

public sealed class CancellationRefundRepository(TicketDbContext db) : ICancellationRefundRepository
{
    // Direct finance refunds are limited to closed legacy cancellations with no competing return workflow.
    public async Task<bool> IsDirectRefundEligibleAsync(int orderId, CancellationToken ct)
    {
        if (!await db.Orders.AnyAsync(o => o.OrderId == orderId && !o.IsDeleted && o.Status == "Cancelled", ct)) return false;
        var tickets = await db.Tickets.AsNoTracking().Where(t => t.OrderId == orderId).ToListAsync(ct);
        if (tickets.Count == 0 || tickets.Any(t => t.CheckedInAt.HasValue || t.Status is not ("Cancelled" or "Revoked" or "Returned"))) return false;
        return !await db.TicketReturnRequests.AnyAsync(r => r.OrderId == orderId, ct);
    }
}
