using Microsoft.EntityFrameworkCore;
using PaymentAPI.Data;

namespace PaymentAPI.Repositories;

// A session lock spans committed reservation writes and the external gateway call.
public sealed class RefundOrderLock(PaymentDbContext db, int orderId) : IAsyncDisposable
{
    // Release the session lock before returning its connection to the pool.
    public async ValueTask DisposeAsync()
    {
        try { await db.Database.ExecuteSqlInterpolatedAsync($"SELECT pg_advisory_unlock(7432, {orderId})"); }
        finally { await db.Database.CloseConnectionAsync(); }
    }
}
