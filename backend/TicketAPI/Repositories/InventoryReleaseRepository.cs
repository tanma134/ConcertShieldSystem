using Microsoft.EntityFrameworkCore;
using TicketAPI.Models;

namespace TicketAPI.Repositories;

public sealed class InventoryReleaseRepository(TicketDbContext db)
{
    public Task<List<StatusHistory>> PendingAsync(CancellationToken ct) => db.StatusHistories
        .Where(row => row.Action == "INVENTORY_RELEASE_PENDING")
        .OrderBy(row => row.StatusHistoryId).Take(50).ToListAsync(ct);

    public Task CompleteAsync(StatusHistory row, CancellationToken ct)
    {
        row.Action = "INVENTORY_RELEASE_DELIVERED";
        return db.SaveChangesAsync(ct);
    }
}
