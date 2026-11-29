using Npgsql;

namespace CheckinAPI.Repositories;

public sealed class TicketAdmissionRepository : ITicketAdmissionRepository
{
    // Recheck eligibility inside the update so a stale scan cannot revive a returned ticket.
    public async Task<bool> TryAdmitAsync(NpgsqlConnection connection, int ticketId, int staffUserId, string gate)
    {
        using var command = new NpgsqlCommand("""
            UPDATE tickets SET status = 'Used', checked_in_at = now(), checked_in_by = @staff,
                checked_in_gate = @gate, is_inside = true
            WHERE ticket_id = @ticket AND status = 'Active' AND checked_in_at IS NULL AND is_deleted = false
                AND EXISTS (SELECT 1 FROM orders o WHERE o.order_id = tickets.order_id
                    AND o.status = 'Paid' AND o.is_deleted = false)
            """, connection);
        command.Parameters.AddWithValue("ticket", ticketId);
        command.Parameters.AddWithValue("staff", staffUserId);
        command.Parameters.AddWithValue("gate", gate);
        return await command.ExecuteNonQueryAsync() == 1;
    }
}
