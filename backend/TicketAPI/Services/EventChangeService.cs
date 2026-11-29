using TicketAPI.Models;
using TicketAPI.Repositories;
using TicketAPI.DTOs;
using TicketAPI.Domain;
namespace TicketAPI.Services;

public class EventChangeService(IEventChangeRepository repository)
{
    // Preserve the DbContext constructor used by existing integration fixtures.
    public EventChangeService(TicketDbContext db) : this(new EventChangeRepository(db)) { }

    // Coordinate payment completion with cancellation before either writes ticket state.
    public Task LockEventAsync(int eventId, CancellationToken ct) => repository.LockEventAsync(eventId, ct);

    // Validate the event-change command before delegating atomic persistence.
    public Task ApplyAsync(ApplyChangeInput input, CancellationToken ct)
    {
        if (input.EventId <= 0 || input.ScheduleVersion < 1 || input.Type is not ("Cancel" or "Postpone" or "Reschedule"))
            throw new ArgumentException("Invalid event change.");
        return repository.ApplyAsync(input, ct);
    }

    // Attach callbacks that arrive after the original affected-ticket snapshot.
    public Task AttachLatePaymentAsync(Order order, List<Ticket> tickets, CancellationToken ct)
        => repository.AttachLatePaymentAsync(order, tickets, ct);

    // Validate impact filters before returning the read-only projection.
    public Task<object> ReadAsync(long? changeId, int? eventId, string tab, string? status, string? orderCode, int? userId, int page, int pageSize, CancellationToken ct)
    {
        AffectedFilterRules.Validate(tab, status, orderCode, userId, page, pageSize);
        return repository.ReadAsync(changeId, eventId, tab, status, orderCode, userId, page, pageSize, ct);
    }
}
