using Microsoft.EntityFrameworkCore;
using TicketAPI.Domain;
using TicketAPI.Models;

namespace TicketAPI.Repositories
{
    public class TicketReturnRepository : ITicketReturnRepository
    {
        private readonly TicketDbContext _context;

        public TicketReturnRepository(TicketDbContext context)
        {
            _context = context;
        }

        // Persist inventory delivery alongside the return decision using the shared context.
        public Task QueueInventoryAsync(Ticket ticket)
        {
            _context.StatusHistories.Add(new StatusHistory
            {
                TargetType = "Ticket", TargetId = ticket.TicketId,
                EventId = ticket.EventId, TicketId = ticket.TicketId, TicketTypeId = ticket.TicketTypeId,
                OrderId = ticket.OrderId, Quantity = 1, Action = "INVENTORY_RELEASE_PENDING",
                ActorRole = "System", CreatedAt = DateTime.UtcNow
            });
            return Task.CompletedTask;
        }

        // Finish cancellation handling after a previously reserved manual transfer has been recorded.
        public Task QueueCancellationRemainderAsync(Ticket ticket)
        {
            _context.StatusHistories.Add(new StatusHistory
            {
                TargetType = "Ticket",
                TargetId = ticket.TicketId,
                Action = "CANCELLATION_REFUND_QUEUED",
                OldStatus = ticket.Status,
                NewStatus = "Revoked",
                ActorRole = "System",
                CreatedAt = DateTime.UtcNow
            });
            return Task.CompletedTask;
        }

        // Store sensitive-data access durably in status_histories before returning an unmasked account to accounting.
        public async Task RecordBankAccessAsync(int requestId, int actorId)
        {
            _context.StatusHistories.Add(new StatusHistory
            {
                TargetType = "TicketReturnRequest",
                TargetId = requestId,
                Action = "BANK_ACCESS_READ",
                ActorUserId = actorId,
                ActorRole = "Admin",
                CreatedAt = DateTime.UtcNow
            });
            await _context.SaveChangesAsync();
        }

        // Preserve previous verification evidence and masked destination details before corrections invalidate them.
        public Task ArchiveBankDetailsAsync(TicketReturnRequest request, int actorId)
        {
            var snapshot = System.Text.Json.JsonSerializer.Serialize(new
            {
                request.BankName,
                request.BankAccountName,
                BankAccountNumber = RefundAccountVerification.MaskAccountNumber(request.BankAccountNumber),
                request.BankVerificationJson,
                request.ReviewNote
            });
            _context.StatusHistories.Add(new StatusHistory
            {
                TargetType = "TicketReturnRequest",
                TargetId = request.TicketReturnRequestId,
                Action = "BANK_ACCOUNT_ARCHIVED",
                ActorUserId = actorId,
                ActorRole = "Customer",
                Metadata = snapshot,
                CreatedAt = DateTime.UtcNow
            });
            return Task.CompletedTask;
        }

        // Cancellation jobs own their simulation payouts and must not be converted into manual transfers.
        public Task<bool> HasCancellationJobAsync(int requestId) => _context.StatusHistories
            .AnyAsync(h => h.TargetType == "TicketReturnRequest" && h.TargetId == requestId && h.Action == "CANCELLATION_REFUND_QUEUED");

        // Serialize returns with event changes and lock the ticket against concurrent admission.
        public async Task<ReturnOperation?> BeginOperationAsync(int id, bool isTicket = false)
        {
            if (!_context.Database.IsRelational()) return null;
            var ticketId = isTicket ? id : await _context.TicketReturnRequests.AsNoTracking()
                .Where(r => r.TicketReturnRequestId == id).Select(r => r.TicketId).FirstOrDefaultAsync();
            var eventId = await _context.Tickets.AsNoTracking().Where(t => t.TicketId == ticketId)
                .Select(t => t.EventId).FirstOrDefaultAsync();
            var tx = await _context.Database.BeginTransactionAsync();
            try
            {
                await _context.Database.ExecuteSqlInterpolatedAsync($"SELECT pg_advisory_xact_lock(7421, {eventId})");
                await _context.Database.ExecuteSqlInterpolatedAsync($"SELECT ticket_id FROM tickets WHERE ticket_id = {ticketId} FOR UPDATE");
                return new ReturnOperation(tx);
            }
            catch { await tx.DisposeAsync(); throw; }
        }

        // Include historical paid tickets so completed and cancelled returns remain visible.
        public async Task<List<Ticket>> GetPaidTicketsByOwnerAsync(int userId)
        {
            return await _context.Tickets
                .AsNoTracking()
                .Include(t => t.Order).ThenInclude(o => o.OrderDetails)
                .Include(t => t.Order).ThenInclude(o => o.OrderAttendees)
                .Where(t => t.OwnerUserId == userId && !t.IsDeleted && (t.Order.Status == "Paid" || t.Order.Status == "Refunded" || t.Order.Status == "Cancelled"))
                .ToListAsync();
        }

        // Load the return history for the selected ticket identities.
        public async Task<List<TicketReturnRequest>> GetRequestsByTicketIdsAsync(IEnumerable<int> ticketIds)
        {
            return await _context.TicketReturnRequests
                .AsNoTracking()
                .Where(r => ticketIds.Contains(r.TicketId))
                .ToListAsync();
        }

        public async Task<Dictionary<int, AppliedEventChange>> GetLatestChangesByTicketIdsAsync(IEnumerable<int> ticketIds)
        {
            var changes = await (from affected in _context.Set<AffectedTicket>().AsNoTracking()
                                 join change in _context.Set<AppliedEventChange>().AsNoTracking() on affected.ChangeId equals change.ChangeId
                                 where ticketIds.Contains(affected.TicketId)
                                 select new { affected.TicketId, Change = change }).ToListAsync();

            return changes.GroupBy(x => x.TicketId)
                .ToDictionary(g => g.Key, g => g.OrderByDescending(x => x.Change.ScheduleVersion).First().Change);
        }

        // Find the latest event change that included this ticket.
        public async Task<AppliedEventChange?> GetLatestChangeForTicketAsync(int ticketId)
        {
            return await (from affected in _context.Set<AffectedTicket>().AsNoTracking()
                          join applied in _context.Set<AppliedEventChange>().AsNoTracking() on affected.ChangeId equals applied.ChangeId
                          where affected.TicketId == ticketId
                          orderby applied.ScheduleVersion descending
                          select applied).FirstOrDefaultAsync();
        }

        // Load ownership, payment facts and QR tokens before evaluating a return.
        public async Task<Ticket?> GetTicketForReturnAsync(int ticketId, int userId)
        {
            return await _context.Tickets
                .Include(t => t.Order).ThenInclude(o => o.OrderDetails)
                .Include(t => t.Order).ThenInclude(o => o.OrderAttendees)
                .Include(t => t.TicketQrTokens)
                .FirstOrDefaultAsync(t => t.TicketId == ticketId && t.OwnerUserId == userId && !t.IsDeleted);
        }

        // Load owned tickets and their original pricing facts for a return operation.
        public async Task<List<Ticket>> GetTicketsForReturnAsync(IEnumerable<int> ticketIds, int userId)
        {
            return await _context.Tickets
                .Include(t => t.Order).ThenInclude(o => o.OrderDetails)
                .Include(t => t.Order).ThenInclude(o => o.OrderAttendees)
                .Include(t => t.TicketQrTokens)
                .Where(t => ticketIds.Contains(t.TicketId) && t.OwnerUserId == userId && !t.IsDeleted)
                .ToListAsync();
        }

        // Read the latest submission time for return-rate checks.
        public async Task<DateTime?> GetLatestRequestCreatedAtByUserAsync(int userId)
        {
            return await _context.TicketReturnRequests
                .AsNoTracking()
                .Where(r => r.RequesterUserId == userId)
                .OrderByDescending(r => r.CreatedAt)
                .Select(r => (DateTime?)r.CreatedAt)
                .FirstOrDefaultAsync();
        }

        // Check the database for an existing pending review.
        public async Task<bool> HasPendingRequestForTicketAsync(int ticketId)
        {
            return await _context.TicketReturnRequests
                .AnyAsync(r => r.TicketId == ticketId && r.Status == ReturnRequestStatuses.Pending);
        }

        // Track one return request in the current unit of work.
        public async Task AddRequestAsync(TicketReturnRequest request)
        {
            await _context.TicketReturnRequests.AddAsync(request);
        }

        // Track a batch of return requests without committing a partial decision.
        public async Task AddRequestsAsync(IEnumerable<TicketReturnRequest> requests)
        {
            await _context.TicketReturnRequests.AddRangeAsync(requests);
        }

        // Return only requests owned by the authenticated customer.
        public async Task<List<TicketReturnRequest>> ListMineAsync(int userId, string? status)
        {
            var query = _context.TicketReturnRequests
                .AsNoTracking()
                .Include(r => r.Ticket).ThenInclude(t => t.Order)
                .Where(r => r.RequesterUserId == userId);

            if (!string.IsNullOrWhiteSpace(status))
            {
                if (status == ReturnRequestStatuses.Approved)
                    query = query.Where(r => r.Status == ReturnRequestStatuses.Approved || r.Status == "ApprovedPendingManualRefund");
                else
                    query = query.Where(r => r.Status == status);
            }

            return await query.OrderByDescending(r => r.CreatedAt).ToListAsync();
        }

        // Hide requests that do not belong to the authenticated customer.
        public async Task<TicketReturnRequest?> GetMineAsync(int userId, int requestId)
        {
            return await _context.TicketReturnRequests
                .AsNoTracking()
                .Include(r => r.Ticket).ThenInclude(t => t.Order)
                .FirstOrDefaultAsync(r => r.TicketReturnRequestId == requestId && r.RequesterUserId == userId);
        }

        // Load an owned request for a serialized cancellation or account correction.
        public async Task<TicketReturnRequest?> GetMineForCancelAsync(int userId, int requestId)
        {
            return await _context.TicketReturnRequests
                .Include(r => r.Ticket).ThenInclude(t => t.Order)
                .FirstOrDefaultAsync(r => r.TicketReturnRequestId == requestId && r.RequesterUserId == userId);
        }

        public async Task<List<TicketReturnRequest>> ListForReviewAsync(string? status, IReadOnlyCollection<int>? eventScope = null)
        {
            var query = _context.TicketReturnRequests
                .AsNoTracking()
                .Include(r => r.Ticket).ThenInclude(t => t.Order)
                .AsQueryable();

            if (eventScope != null)
            {
                var ids = eventScope.ToList();
                query = query.Where(r => ids.Contains(r.EventId));
            }

            if (!string.IsNullOrWhiteSpace(status))
            {
                if (status == ReturnRequestStatuses.Approved)
                    query = query.Where(r => r.Status == ReturnRequestStatuses.Approved || r.Status == "ApprovedPendingManualRefund");
                else
                    query = query.Where(r => r.Status == status);
            }

            return await query.OrderByDescending(r => r.CreatedAt).ToListAsync();
        }

        // Load the ticket and QR tokens needed to persist an accounting or review decision.
        public async Task<TicketReturnRequest?> GetForReviewAsync(int requestId)
        {
            return await _context.TicketReturnRequests
                .Include(r => r.Ticket).ThenInclude(t => t.Order)
                .Include(r => r.Ticket).ThenInclude(t => t.Order).ThenInclude(o => o.OrderDetails)
                .Include(r => r.Ticket).ThenInclude(t => t.Order).ThenInclude(o => o.OrderAttendees)
                .Include(r => r.Ticket).ThenInclude(t => t.TicketQrTokens)
                .FirstOrDefaultAsync(r => r.TicketReturnRequestId == requestId);
        }

        public async Task SyncOrderRefundStatusAsync(int orderId)
        {
            // Preserve sales status while independently tracking completed and outstanding refund obligations.
            var requests = await _context.TicketReturnRequests.Where(r => r.OrderId == orderId).ToListAsync();
            var tickets = await _context.Tickets.Where(t => t.OrderId == orderId && !t.IsDeleted).ToListAsync();
            var order = await _context.Orders.FirstOrDefaultAsync(o => o.OrderId == orderId);
            if (order == null) return;
            var obligations = requests.Where(r => r.Status != ReturnRequestStatuses.Rejected && r.Status != ReturnRequestStatuses.Cancelled).ToList();
            bool RealCompleted(TicketReturnRequest r) => r.Status == ReturnRequestStatuses.Refunded &&
                r.RefundReference != null && !r.RefundReference.StartsWith("SIM-", StringComparison.OrdinalIgnoreCase) &&
                !r.RefundReference.StartsWith("LEDGER-", StringComparison.OrdinalIgnoreCase);
            var completed = obligations.Where(RealCompleted).ToList();
            var allClosed = tickets.Count > 0 && tickets.All(t => t.Status is "Returned" or "Revoked" or "Cancelled");
            var allReal = allClosed && obligations.Count > 0 && obligations.All(RealCompleted) &&
                tickets.All(t => completed.Any(r => r.TicketId == t.TicketId));
            order.RefundState = allReal ? "Refunded" : completed.Count > 0 ? "PartiallyRefunded" :
                obligations.Any(r => r.Status == ReturnRequestStatuses.Refunded) ? "Simulated" :
                obligations.Count > 0 ? "Pending" : "None";
            if (allReal) order.Status = "Refunded";
        }

        // Persist tracked changes in the transaction owned by the calling service.
        public async Task SaveChangesAsync()
        {
            await _context.SaveChangesAsync();
        }
    }
}

