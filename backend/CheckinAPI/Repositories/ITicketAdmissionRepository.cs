using Npgsql;

namespace CheckinAPI.Repositories;

public interface ITicketAdmissionRepository
{
    Task<bool> TryAdmitAsync(NpgsqlConnection connection, int ticketId, int staffUserId, string gate);
}
