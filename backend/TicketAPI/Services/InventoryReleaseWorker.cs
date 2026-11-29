using TicketAPI.API;
using TicketAPI.Repositories;

namespace TicketAPI.Services;

// The return transaction stores delivery intent; stable ticket keys make retries safe.
public sealed class InventoryReleaseWorker(IServiceScopeFactory scopes, ILogger<InventoryReleaseWorker> logger) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        while (!stoppingToken.IsCancellationRequested)
        {
            try
            {
                using var scope = scopes.CreateScope();
                var repository = scope.ServiceProvider.GetRequiredService<InventoryReleaseRepository>();
                var events = scope.ServiceProvider.GetRequiredService<IEventApiClient>();
                foreach (var row in await repository.PendingAsync(stoppingToken))
                {
                    stoppingToken.ThrowIfCancellationRequested();
                    if (row.TicketId is not int ticketId || row.TicketTypeId is not int typeId)
                        throw new InvalidOperationException("Inventory delivery has no ticket identity.");
                    var result = await events.ReleaseTicketOnceAsync(row.EventId, typeId, 1, ticketId);
                    if (result.Success) await repository.CompleteAsync(row, stoppingToken);
                    else logger.LogWarning("Inventory release for ticket {TicketId} remains pending: {Error}", ticketId, result.Error);
                }
            }
            catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested) { break; }
            catch (Exception ex) { logger.LogWarning(ex, "Inventory delivery failed; retrying persisted requests."); }
            try { await Task.Delay(TimeSpan.FromSeconds(10), stoppingToken); }
            catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested) { break; }
        }
    }
}
