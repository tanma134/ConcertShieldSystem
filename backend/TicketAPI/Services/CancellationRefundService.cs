using TicketAPI.Repositories;

namespace TicketAPI.Services;

public sealed class CancellationRefundService(ICancellationRefundRepository repository)
{
    // Check eligibility without cancelling tickets or executing money movements from a read endpoint.
    public Task<bool> IsDirectRefundEligibleAsync(int orderId, CancellationToken ct)
    {
        if (orderId <= 0) throw new ArgumentException("A valid order is required.");
        return repository.IsDirectRefundEligibleAsync(orderId, ct);
    }
}
