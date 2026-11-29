using TicketAPI.Models;
using TicketAPI.DTOs;

namespace TicketAPI.Repositories;

public interface IEventChangeRepository
{
    Task LockEventAsync(int eventId, CancellationToken ct);
    Task ApplyAsync(ApplyChangeInput input, CancellationToken ct);
    Task AttachLatePaymentAsync(Order order, List<Ticket> tickets, CancellationToken ct);
    Task<object> ReadAsync(long? changeId, int? eventId, string tab, string? status, string? orderCode, int? userId, int page, int pageSize, CancellationToken ct);
}
