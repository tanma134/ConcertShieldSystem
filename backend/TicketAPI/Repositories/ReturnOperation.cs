using Microsoft.EntityFrameworkCore.Storage;

namespace TicketAPI.Repositories;

// Owns a database transaction until the service explicitly commits its decision.
public sealed class ReturnOperation(IDbContextTransaction transaction) : IAsyncDisposable
{
    // Commit only after all ticket, QR and request changes have been saved.
    public Task CommitAsync() => transaction.CommitAsync();

    // Disposing an uncommitted operation rolls back failed decisions.
    public ValueTask DisposeAsync() => transaction.DisposeAsync();
}
