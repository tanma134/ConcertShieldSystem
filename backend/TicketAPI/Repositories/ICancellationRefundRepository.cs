namespace TicketAPI.Repositories;

public interface ICancellationRefundRepository
{
    Task<bool> IsDirectRefundEligibleAsync(int orderId, CancellationToken ct);
}
