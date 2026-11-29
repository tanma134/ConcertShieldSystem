using TicketAPI.Repositories;
using Microsoft.EntityFrameworkCore;
using TicketAPI.Domain;
using TicketAPI.API;
using TicketAPI.DTOs;
using TicketAPI.Models;
using Npgsql;

namespace TicketAPI.Services
{
    public class TicketReturnService : ITicketReturnService
    {
        private readonly ITicketReturnRepository _returnRepository;
        private readonly ILogger<TicketReturnService> _logger;
        private readonly IEventApiClient _eventApiClient;
        private readonly IConfiguration _configuration;
        private readonly IPaymentAPIClient _paymentClient;
        private readonly TicketReturnNotifier _notifier;

        [Microsoft.Extensions.DependencyInjection.ActivatorUtilitiesConstructor]
        public TicketReturnService(ITicketReturnRepository returnRepository, ILogger<TicketReturnService> logger, IEventApiClient eventApiClient, IConfiguration configuration,
            IPaymentAPIClient paymentClient, TicketReturnNotifier notifier)
        {
            _returnRepository = returnRepository;
            _logger = logger;
            _eventApiClient = eventApiClient;
            _configuration = configuration;
            _paymentClient = paymentClient;
            _notifier = notifier;
        }

        public TicketReturnService(TicketDbContext context, ILogger<TicketReturnService> logger, IEventApiClient eventApiClient, IConfiguration configuration,
            IPaymentAPIClient paymentClient, TicketReturnNotifier notifier)
            : this(new TicketReturnRepository(context), logger, eventApiClient, configuration, paymentClient, notifier)
        {
        }

        // Project ticket eligibility using the purchase policy and the latest return decision.
        public async Task<List<MyTicketDto>> ListMyTicketsAsync(int userId)
        {
            var now = DateTime.UtcNow;

            var tickets = await _returnRepository.GetPaidTicketsByOwnerAsync(userId);

            // Do not touch the return-request table when this account owns no paid tickets.
            // This also makes Staff/Admin accounts correctly receive [] instead of failing.
            if (tickets.Count == 0)
                return new List<MyTicketDto>();

            var ticketIds = tickets.Select(t => t.TicketId).ToList();

            // One call per event: the organizer's refund tiers decide the window and the percentage.
            // The value stays null when the policy could not be read, so the eligibility check
            // can report "cannot be checked" instead of "this event offers no refunds".
            var tiersByEvent = new Dictionary<int, IReadOnlyList<RefundTier>?>();
            foreach (var eventId in tickets.Select(t => t.EventId).Distinct())
                tiersByEvent[eventId] = await _eventApiClient.GetRefundTiersAsync(eventId);

            var requests = await _returnRepository.GetRequestsByTicketIdsAsync(ticketIds);
            var latestChanges = await _returnRepository.GetLatestChangesByTicketIdsAsync(ticketIds);

            return tickets
                .OrderByDescending(t => t.Order.StartsAt)
                .ThenBy(t => t.TicketId)
                .Select(ticket =>
                {
                    var latest = requests
                        .Where(r => r.TicketId == ticket.TicketId)
                        .OrderByDescending(r => r.CreatedAt)
                        .FirstOrDefault();

                    var hasOpen = latest != null && ReturnRequestStatuses.IsOpen(latest.Status);
                    var tiers = RefundPolicySnapshot.Read(ticket.Order.RefundPolicyJson) ?? tiersByEvent[ticket.EventId];
                    var eligibility = EvaluatePolicy(ticket, hasOpen, now, tiers, latestChanges.GetValueOrDefault(ticket.TicketId));
                    var percent = ResolvePercent(eligibility, tiers);

                    return new MyTicketDto
                    {
                        TicketId = ticket.TicketId,
                        TicketCode = ticket.TicketCode,
                        OrderId = ticket.OrderId,
                        EventId = ticket.EventId,
                        EventName = ticket.Order.EventName,
                        PosterUrl = ticket.Order.PosterUrl,
                        StartsAt = ticket.Order.StartsAt,
                        TicketTypeName = ticket.TicketTypeName,
                        SeatId = ticket.SeatId,
                        Status = ticket.Status ?? TicketStatuses.Active,
                        CheckedInAt = ticket.CheckedInAt,
                        CanReturn = eligibility.IsEligible,
                        ReturnCode = eligibility.Code,
                        ReturnMessage = eligibility.Message,
                        RefundEstimate = ComputeRefund(ticket, percent),
                        RefundPercent = percent,
                        LatestReturn = latest == null ? null : MapRequest(latest, ticket)
                    };
                })
                .ToList();
        }

        // validates the ticket and the reason, then opens a Pending request
        // and moves the ticket to ReturnPending so its QR stops working.
        public async Task<TicketReturnDto> SubmitAsync(int userId, SubmitTicketReturnDto dto)
        {
            await using var operation = await _returnRepository.BeginOperationAsync(dto.TicketId, true);
            var reason = TicketReturnPolicy.ValidateReason(dto.Reason);
            if (!reason.IsValid)
                throw new ArgumentException(reason.Error);
            if (!string.IsNullOrWhiteSpace(dto.ProofUrl))
                RefundAccountVerification.ValidateEvidence(dto.ProofUrl, "Return request evidence");

            var ticket = await _returnRepository.GetTicketForReturnAsync(dto.TicketId, userId)
                ?? throw new KeyNotFoundException("Ticket not found.");

            var hasOpen = await _returnRepository.HasPendingRequestForTicketAsync(ticket.TicketId);

            var now = DateTime.UtcNow;
            var tiers = RefundPolicySnapshot.Read(ticket.Order.RefundPolicyJson) ?? await _eventApiClient.GetRefundTiersAsync(ticket.EventId);
            var change = await _returnRepository.GetLatestChangeForTicketAsync(ticket.TicketId);
            var eligibility = EvaluatePolicy(ticket, hasOpen, now, tiers, change);
            if (!eligibility.IsEligible)
                throw new InvalidOperationException(eligibility.Message);

            var request = new TicketReturnRequest
            {
                TicketId = ticket.TicketId,
                OrderId = ticket.OrderId,
                EventId = ticket.EventId,
                RequesterUserId = userId,
                Reason = reason.Reason,
                BankAccountName = RequiredBankField(dto.BankAccountName, "Bank account name", 100),
                BankAccountNumber = RequiredBankField(dto.BankAccountNumber, "Bank account number", 30),
                BankName = RequiredBankField(dto.BankName, "Bank name", 100),
                ProofUrl = string.IsNullOrWhiteSpace(dto.ProofUrl) ? null : dto.ProofUrl.Trim(),
                Status = ReturnRequestStatuses.Pending,
                // The percentage is frozen at submission, so a later policy change cannot alter this request.
                RefundAmount = ComputeRefund(ticket, eligibility.RefundPercent),
                CreatedAt = now,
                UpdatedAt = now
            };

            ticket.Status = TicketStatuses.ReturnPending;
            ticket.Order.RefundState = "Pending";
            RevokeQrTokens(ticket, now);
            await _returnRepository.AddRequestAsync(request);

            try
            {
                await _returnRepository.SaveChangesAsync();
                if (operation != null) await operation.CommitAsync();
            }
            catch (DbUpdateException ex) when (ex.InnerException is PostgresException
            { SqlState: PostgresErrorCodes.UniqueViolation, ConstraintName: "uq_ticket_return_requests_open" })
            {
                // The unique index allows one open request per ticket, so a double click lands here.
                _logger.LogWarning(ex, "Return request for ticket {TicketId} was rejected by the database.", ticket.TicketId);
                throw new InvalidOperationException("A return request for this ticket is already waiting for review.");
            }

            return MapRequest(request, ticket);
        }

        // Return only requests owned by the authenticated customer.
        public async Task<List<TicketReturnDto>> ListMineAsync(int userId, string? status)
        {
            var requests = await _returnRepository.ListMineAsync(userId, status);
            return requests.Select(r => MapRequest(r, r.Ticket)).ToList();
        }

        // Hide requests that do not belong to the authenticated customer.
        public async Task<TicketReturnDto> GetMineAsync(int userId, int requestId)
        {
            var request = await _returnRepository.GetMineAsync(userId, requestId)
                ?? throw new KeyNotFoundException("Return request not found.");

            return MapRequest(request, request.Ticket);
        }

        // Withdraw a pending request atomically while leaving revoked QR tokens invalid.
        public async Task<TicketReturnDto> CancelAsync(int userId, int requestId)
        {
            await using var operation = await _returnRepository.BeginOperationAsync(requestId);
            var request = await _returnRepository.GetMineForCancelAsync(userId, requestId)
                ?? throw new KeyNotFoundException("Return request not found.");

            if (!TicketReturnPolicy.CanCancel(request.Status))
                throw new InvalidOperationException("Only a request that is still waiting for review can be cancelled.");

            var now = DateTime.UtcNow;
            request.Status = ReturnRequestStatuses.Cancelled;
            request.CancelledAt = now;
            request.UpdatedAt = now;

            if (request.Ticket.Status == TicketStatuses.ReturnPending)
                request.Ticket.Status = TicketStatuses.Active;

            await _returnRepository.SyncOrderRefundStatusAsync(request.OrderId);
            await _returnRepository.SaveChangesAsync();
            if (operation != null) await operation.CommitAsync();

            return MapRequest(request, request.Ticket);
        }

        // Staff/Admin queue of return requests. eventScope limits Staff to the events they were assigned.
        public async Task<List<TicketReturnDto>> ListForReviewAsync(string? status, IReadOnlyCollection<int>? eventScope = null)
        {
            var requests = await _returnRepository.ListForReviewAsync(status, eventScope);
            return requests.Select(r => MapRequest(r, r.Ticket)).ToList();
        }

        // Staff/Admin approves or rejects a pending request. Approval only schedules a manual payout.
        public async Task<TicketReturnDto> ReviewAsync(int reviewerUserId, int requestId, ReviewTicketReturnDto dto, IReadOnlyCollection<int>? eventScope = null)
        {
            await using var operation = await _returnRepository.BeginOperationAsync(requestId);
            var request = await LoadForReviewAsync(requestId, eventScope);

            if (request.Status != ReturnRequestStatuses.Pending)
                throw new InvalidOperationException("Only a pending return request can be reviewed.");

            if (dto.ReviewNote?.Length > 500) throw new ArgumentException("Review notes cannot exceed 500 characters.");
            if (!dto.Approve && (dto.ReviewNote?.Trim().Length ?? 0) < 5) throw new ArgumentException("A rejection reason must contain at least five characters.");
            if (dto.Approve && (request.Ticket.Status != TicketStatuses.ReturnPending || request.Ticket.CheckedInAt.HasValue))
                throw new InvalidOperationException("This ticket can no longer be approved for return.");
            var now = DateTime.UtcNow;
            request.Status = dto.Approve ? ReturnRequestStatuses.Approved : ReturnRequestStatuses.Rejected;
            request.ReviewedBy = reviewerUserId;
            request.ReviewedAt = now;
            request.UpdatedAt = now;
            request.ReviewNote = string.IsNullOrWhiteSpace(dto.ReviewNote) ? null : dto.ReviewNote.Trim();

            if (dto.Approve)
            {
                // Commit a durable delivery before releasing inventory in the background.
                await _returnRepository.QueueInventoryAsync(request.Ticket);

                request.Ticket.Status = TicketStatuses.Returned;
                RevokeQrTokens(request.Ticket, now);
            }
            else if (request.Ticket.Status == TicketStatuses.ReturnPending)
            {
                request.Ticket.Status = TicketStatuses.Active;
            }

            if (dto.Approve && request.RefundAmount == 0)
            {
                request.Status = ReturnRequestStatuses.Refunded;
                request.RefundReference = $"NO-MONEY-{requestId}";
                request.RefundedAt = now;
            }
            await _returnRepository.SyncOrderRefundStatusAsync(request.OrderId);

            // Save the decision before touching money, so a payment problem can never undo it.
            await _returnRepository.SaveChangesAsync();
            if (operation != null) await operation.CommitAsync();

            if (!dto.Approve)
            {
                await _notifier.NotifyCustomerAsync(request.RequesterUserId, request.TicketReturnRequestId, "rejected",
                    "Return request rejected",
                    $"Your return request for {request.Ticket.Order?.EventName ?? "your ticket"} was rejected." +
                    (request.ReviewNote == null ? "" : " Reason: " + request.ReviewNote));
                return MapRequest(request, request.Ticket);
            }

            if (request.RefundAmount == 0)
            {
                await _notifier.NotifyCustomerAsync(request.RequesterUserId, requestId, "refunded",
                    "Ticket return completed", "Your ticket was returned. Its paid value was zero, so no transfer is required.");
                return MapRequest(request, request.Ticket);
            }
            await _notifier.NotifyCustomerAsync(request.RequesterUserId, request.TicketReturnRequestId, "approved",
                "Ticket return approved - awaiting refund",
                $"Your ticket return was approved. Refund amount: {request.RefundAmount:N0} VND. Accounting must check the receiving account before confirming payment. No transfer has been confirmed yet.");
            return MapRequest(request, request.Ticket);
        }

        // Record immutable beneficiary and identity evidence before a manual payout.
        public async Task<TicketReturnDto> VerifyRefundAccountAsync(int reviewerUserId, int requestId, VerifyRefundAccountDto dto)
        {
            await using var operation = await _returnRepository.BeginOperationAsync(requestId);
            if (await _returnRepository.HasCancellationJobAsync(requestId))
                throw new InvalidOperationException("Cancellation simulations are handled automatically and cannot use the manual payout path.");
            var request = await LoadForReviewAsync(requestId, null);
            if (request.Status != ReturnRequestStatuses.Approved && request.Status != ReturnRequestStatuses.RefundFailed)
                throw new InvalidOperationException("Approve the return request before the accounting account checks.");
            if (RefundAccountVerification.Read(request) != null)
                throw new InvalidOperationException("Account checks are already recorded. They cannot be overwritten.");
            if (dto.DestinationFingerprint != RefundAccountVerification.GetDestinationFingerprint(request))
                throw new ArgumentException("Reveal the current receiving account again before recording its verification evidence.");
            var check = RefundAccountVerification.Verify(request, dto, reviewerUserId,
                _configuration.GetValue("ManualRefund:AllowSimulation", false));
            request.BankVerificationJson = System.Text.Json.JsonSerializer.Serialize(check);
            request.UpdatedAt = DateTime.UtcNow;
            await _returnRepository.SaveChangesAsync();
            if (operation != null) await operation.CommitAsync();
            return MapRequest(request, request.Ticket);
        }

        // Reserve both the request and its financial balance before an external transfer begins.
        public async Task<TicketReturnDto> BeginManualRefundAsync(int reviewerUserId, int requestId)
        {
            await using var operation = await _returnRepository.BeginOperationAsync(requestId);
            var request = await LoadForReviewAsync(requestId, null);
            if (request.ExecutionMode != "Manual" || request.Status is not (ReturnRequestStatuses.Approved or ReturnRequestStatuses.RefundFailed or ReturnRequestStatuses.RefundProcessing))
                throw new InvalidOperationException("Only an approved manual refund can reserve a transfer.");
            if (request.PayoutClaimedBy.HasValue && request.PayoutClaimedBy != reviewerUserId)
                throw new InvalidOperationException("Another administrator is handling this transfer.");
            var check = RefundAccountVerification.Read(request) ?? throw new InvalidOperationException("Verify the receiving account before reserving a transfer.");
            if (check.IsSimulation && !_configuration.GetValue("ManualRefund:AllowSimulation", false))
                throw new InvalidOperationException("Refund simulation is disabled.");
            request.PayoutClaimedBy = reviewerUserId;
            request.PayoutClaimedAt ??= DateTime.UtcNow;
            request.Status = ReturnRequestStatuses.RefundProcessing;
            request.UpdatedAt = DateTime.UtcNow;
            await _returnRepository.SaveChangesAsync();
            if (operation != null) await operation.CommitAsync();
            // Commit the claim first so a lost reservation response cannot expose it to cancellation or correction.
            var result = await _paymentClient.ReserveManualRefundAsync(requestId, request.OrderId, request.RefundAmount, reviewerUserId,
                check.IsSimulation, request.Ticket.Order.FullName, request.EventId, request.Ticket.Order.EventName);
            if (!result.Success) throw new InvalidOperationException("Do not transfer money: the payout reservation failed. Retry this reservation with the same request. " + result.Error);
            var response = MapRequest(request, request.Ticket);
            if (!string.IsNullOrWhiteSpace(result.Reference))
            {
                response.ManualRefundReference = result.Reference;
                response.RefundError = "The ledger already recorded this transfer. Do not transfer again; finish recording its existing receipt and reference.";
            }
            return response;
        }

        // Record a reserved transfer using the same amount, beneficiary and bank reference on replay.
        public async Task<TicketReturnDto> ConfirmManualRefundAsync(int reviewerUserId, int requestId, ConfirmManualRefundDto dto, IReadOnlyCollection<int>? eventScope = null)
        {
            await using var operation = await _returnRepository.BeginOperationAsync(requestId);
            if (await _returnRepository.HasCancellationJobAsync(requestId))
                throw new InvalidOperationException("Cancellation simulations cannot be confirmed as manual transfers.");
            var request = await LoadForReviewAsync(requestId, eventScope);

            if (request.Status == ReturnRequestStatuses.Refunded)
            {
                var expectedReference = dto.IsSimulation ? $"SIM-RFD-{requestId:D6}" : dto.Reference?.Trim();
                if (request.RefundAmount != dto.Amount || request.ManualRefundReference != expectedReference)
                    throw new InvalidOperationException("The return already has different refund details.");
                return MapRequest(request, request.Ticket);
            }
            if (request.Status != ReturnRequestStatuses.RefundProcessing || (request.PayoutClaimedBy.HasValue && request.PayoutClaimedBy != reviewerUserId))
                throw new InvalidOperationException("Reserve this verified transfer before confirming payment.");
            if (dto.Note?.Length > 500) throw new ArgumentException("Refund notes cannot exceed 500 characters.");
            if (dto.Amount != request.RefundAmount || string.IsNullOrWhiteSpace(dto.Reference))
                throw new ArgumentException("The transferred amount must match the approved refund and include a bank reference.");
            if (dto.Reference.Trim().Length > 100)
                throw new ArgumentException("The transfer reference cannot exceed 100 characters.");
            var check = RefundAccountVerification.Read(request)
                ?? throw new InvalidOperationException("Accounting must record the beneficiary, buyer identity and registered-contact checks before confirming a transfer.");
            if (dto.IsSimulation != check.IsSimulation)
                throw new InvalidOperationException("Simulation checks cannot be used to confirm a real bank transfer.");
            if (dto.IsSimulation && !_configuration.GetValue("ManualRefund:AllowSimulation", false))
                throw new InvalidOperationException("Refund simulation is disabled in this environment.");
            RefundAccountVerification.ValidateEvidence(dto.TransferReceipt, "Bank transfer receipt");
            var reference = dto.Reference.Trim();
            if (dto.IsSimulation) reference = $"SIM-RFD-{request.TicketReturnRequestId:D6}";
            if (!dto.IsSimulation && reference.StartsWith("SIM-", StringComparison.OrdinalIgnoreCase))
                throw new ArgumentException("A simulation reference cannot confirm a real bank transfer.");
            if (reference.Length > 100) throw new ArgumentException("The transfer reference is too long.");

            // Do not show a completed refund when the accounting ledger failed to record it.
            var outcome = await _paymentClient.RecordManualRefundAsync(
                request.TicketReturnRequestId, request.OrderId, request.RefundAmount, reference,
                reviewerUserId, request.Ticket.Order?.FullName, request.Ticket.Order?.EventId,
                request.Ticket.Order?.EventName, request.Reason);
            if (!outcome.Success)
                throw new InvalidOperationException("The transfer could not be recorded. Do not transfer again; retry recording the same bank reference after reconciliation. " + outcome.Error);

            request.Status = ReturnRequestStatuses.Refunded;
            request.ManualRefundReference = reference;
            request.BankVerificationJson = System.Text.Json.JsonSerializer.Serialize(check with { TransferReceipt = dto.TransferReceipt });
            request.ManualRefundProcessedBy = reviewerUserId;
            request.ManualRefundProcessedAt = DateTime.UtcNow;
            request.RefundReference = request.ManualRefundReference;
            request.RefundedAt = request.ManualRefundProcessedAt;
            request.ReviewNote = string.IsNullOrWhiteSpace(dto.Note) ? request.ReviewNote : dto.Note.Trim();
            request.UpdatedAt = DateTime.UtcNow;
            if (request.Ticket.Status is "Cancelled" or "Revoked")
                await _returnRepository.QueueCancellationRemainderAsync(request.Ticket);
            await _returnRepository.SyncOrderRefundStatusAsync(request.OrderId);
            await _returnRepository.SaveChangesAsync();
            if (operation != null) await operation.CommitAsync();

            await _notifier.NotifyCustomerAsync(request.RequesterUserId, request.TicketReturnRequestId,
                dto.IsSimulation ? "simulated" : "refunded",
                dto.IsSimulation ? "Refund simulation completed - no money transferred" : "Refund transfer recorded",
                dto.IsSimulation
                    ? $"SIMULATION: your refund of {request.RefundAmount:N0} VND was recorded for testing. No real money was transferred. Reference: {request.ManualRefundReference}."
                    : $"Accounting recorded a successful refund transfer of {request.RefundAmount:N0} VND. Reference: {request.ManualRefundReference}.");
            return MapRequest(request, request.Ticket);
        }

        // Validate bank fields against the actual database column limits.
        private static string RequiredBankField(string? value, string field, int maxLength)
        {
            if (string.IsNullOrWhiteSpace(value)) throw new ArgumentException($"{field} is required.");
            var result = value.Trim();
            if (result.Length > maxLength) throw new ArgumentException($"{field} cannot exceed {maxLength} characters.");
            return result;
        }

        // Loads a request for review. A request outside the reviewer's events looks like "not found".
        // Reveal the destination only through the separately authorized accounting endpoint.
        public async Task<RefundBankDetailsDto> GetRefundBankDetailsAsync(int requestId, int actorId)
        {
            var request = await LoadForReviewAsync(requestId, null);
            await _returnRepository.RecordBankAccessAsync(requestId, actorId);
            return new(request.BankName, request.BankAccountName, request.BankAccountNumber,
                RefundAccountVerification.GetDestinationFingerprint(request));
        }

        // Stop payout until the customer supplies corrected receiving information.
        public async Task<TicketReturnDto> RequestRefundInformationAsync(int reviewerUserId, int requestId, string note)
        {
            if (string.IsNullOrWhiteSpace(note) || note.Trim().Length < 10 || note.Length > 500)
                throw new ArgumentException("Provide a correction note containing 10 to 500 characters.");
            await using var operation = await _returnRepository.BeginOperationAsync(requestId);
            var request = await LoadForReviewAsync(requestId, null);
            if (request.Status is not (ReturnRequestStatuses.Approved or ReturnRequestStatuses.RefundFailed))
                throw new InvalidOperationException("Only an unpaid approved return can request corrections.");
            if (await _returnRepository.HasCancellationJobAsync(requestId))
                throw new InvalidOperationException("Automatic cancellation simulations do not require receiving-account corrections.");
            await _returnRepository.ArchiveBankDetailsAsync(request, reviewerUserId);
            request.Status = ReturnRequestStatuses.RefundInfoRequired;
            request.BankVerificationJson = null;
            request.ReviewNote = note.Trim();
            request.UpdatedAt = DateTime.UtcNow;
            await _returnRepository.SaveChangesAsync();
            if (operation != null) await operation.CommitAsync();
            await _notifier.NotifyCustomerAsync(request.RequesterUserId, requestId, "information-required",
                "Refund information required", note.Trim());
            return MapRequest(request, request.Ticket);
        }

        // Replace unverified bank details without changing the approved amount or reviving the ticket.
        public async Task<TicketReturnDto> UpdateRefundInformationAsync(int userId, int requestId, UpdateRefundInformationDto dto)
        {
            await using var operation = await _returnRepository.BeginOperationAsync(requestId);
            var request = await _returnRepository.GetMineForCancelAsync(userId, requestId)
                ?? throw new KeyNotFoundException("Return request not found.");
            if (request.Status != ReturnRequestStatuses.RefundInfoRequired)
                throw new InvalidOperationException("Account details can only change after accounting requests corrections.");
            await _returnRepository.ArchiveBankDetailsAsync(request, userId);
            request.BankName = RequiredBankField(dto.BankName, "Bank name", 100);
            request.BankAccountName = RequiredBankField(dto.BankAccountName, "Bank account name", 100);
            request.BankAccountNumber = RequiredBankField(dto.BankAccountNumber, "Bank account number", 30);
            request.BankVerificationJson = null;
            request.Status = ReturnRequestStatuses.Approved;
            request.UpdatedAt = DateTime.UtcNow;
            await _returnRepository.SaveChangesAsync();
            if (operation != null) await operation.CommitAsync();
            return MapRequest(request, request.Ticket);
        }

        private async Task<TicketReturnRequest> LoadForReviewAsync(int requestId, IReadOnlyCollection<int>? eventScope)
        {
            var request = await _returnRepository.GetForReviewAsync(requestId)
                ?? throw new KeyNotFoundException("Return request not found.");

            if (eventScope != null && !eventScope.Contains(request.EventId))
                throw new KeyNotFoundException("Return request not found.");

            return request;
        }

        // Only tickets included in the snapshot receive the reschedule policy; do not open it to the whole event.
        private ReturnEligibility EvaluatePolicy(Ticket ticket, bool hasOpen, DateTime now, IReadOnlyList<RefundTier>? tiers, AppliedEventChange? change)
        {
            if (change != null && change.Type != "Cancel")
            {
                var changed = EventChangeReturnPolicy.Evaluate(ticket.Status, ticket.Order.Status, ticket.CheckedInAt, hasOpen, now, change.AppliedAt,
                    Math.Clamp(_configuration.GetValue("Governance:ChangeReturnWindowHours", 168), 1, 720),
                    _configuration.GetValue<decimal>("Governance:ChangeRefundPercent", 100));
                if (changed.Code != "CHANGE_RETURN_WINDOW_CLOSED") return changed;
            }
            if (!ticket.Order.StartsAt.HasValue) return new(false, "SCHEDULE_UNAVAILABLE", "The current schedule cannot be verified.", 0);
            return TicketReturnPolicy.Evaluate(BuildFacts(ticket, hasOpen), now, tiers);
        }

        // Collect immutable inputs for the refund eligibility rules.
        private static TicketReturnFacts BuildFacts(Ticket ticket, bool hasOpenRequest)
        {
            return new TicketReturnFacts(
                ticket.Status,
                ticket.Order.Status,
                ticket.CheckedInAt,
                ToUtc(ticket.Order.StartsAt!.Value),
                hasOpenRequest);
        }

        // Event times arrive without a kind from the database; treat them as UTC.
        private static DateTime ToUtc(DateTime value)
        {
            return value.Kind switch
            {
                DateTimeKind.Utc => value,
                DateTimeKind.Local => value.ToUniversalTime(),
                _ => DateTime.SpecifyKind(value, DateTimeKind.Utc)
            };
        }

        // Percentage shown to the customer: the applicable tier while returnable,
        // otherwise what the best tier would pay (so the card still shows the policy).
        // An unreadable policy shows 0 because no amount can be promised.
        private static decimal ResolvePercent(ReturnEligibility eligibility, IReadOnlyList<RefundTier>? tiers)
        {
            if (eligibility.IsEligible)
                return eligibility.RefundPercent;

            return tiers is { Count: > 0 } ? tiers.Max(t => t.RefundPercent) : 0m;
        }

        // Refund for one ticket: its unit price minus its share of the order discount,
        // then the organizer's refund percentage.
        private static long ComputeRefund(Ticket ticket, decimal refundPercent)
        {
            return TicketReturnPolicy.ApplyPercent(TicketRefundAmounts.NetPaid(ticket), refundPercent);
        }

        // A ticket waiting for a return decision must not be scannable.
        private static void RevokeQrTokens(Ticket ticket, DateTime now)
        {
            foreach (var token in ticket.TicketQrTokens.Where(t => !t.IsRevoked))
            {
                token.IsRevoked = true;
                token.RevokedAt = now;
            }
        }

        // Expose masked bank details and distinguish simulations from recorded transfers.
        private TicketReturnDto MapRequest(TicketReturnRequest request, Ticket ticket)
        {
            return new TicketReturnDto
            {
                CanSimulateManualRefund = _configuration.GetValue("ManualRefund:AllowSimulation", false),
                IsSimulation = request.RefundReference?.StartsWith("LEDGER-", StringComparison.Ordinal) == true ||
                    request.RefundReference?.StartsWith("SIM-", StringComparison.Ordinal) == true,
                ExecutionMode = request.ExecutionMode,
                PayoutClaimedBy = request.PayoutClaimedBy,
                TicketReturnRequestId = request.TicketReturnRequestId,
                TicketId = request.TicketId,
                OrderId = request.OrderId,
                EventId = request.EventId,
                RequesterUserId = request.RequesterUserId,
                CustomerName = ticket.Order?.FullName,
                EventName = ticket.Order?.EventName,
                TicketTypeName = ticket.TicketTypeName,
                Reason = request.Reason,
                Status = request.Status,
                RefundAmount = request.RefundAmount,
                CreatedAt = request.CreatedAt,
                UpdatedAt = request.UpdatedAt,
                CancelledAt = request.CancelledAt,
                ReviewedAt = request.ReviewedAt,
                ReviewedBy = request.ReviewedBy,
                ReviewNote = request.ReviewNote,
                CanCancel = TicketReturnPolicy.CanCancel(request.Status),
                RefundedAt = request.RefundedAt,
                RefundReference = request.RefundReference,
                RefundError = request.RefundError,
                CanRetryRefund = request.Status == ReturnRequestStatuses.RefundFailed
                ,
                BankAccountName = request.BankAccountName
                ,
                BankAccountNumber = RefundAccountVerification.MaskAccountNumber(request.BankAccountNumber)
                ,
                BankName = request.BankName
                ,
                ManualRefundReference = request.ManualRefundReference
                ,
                ManualRefundProcessedBy = request.ManualRefundProcessedBy
                ,
                ManualRefundProcessedAt = request.ManualRefundProcessedAt
                ,
                BankVerification = RefundAccountVerification.Read(request)
                ,
                IsBankAccountVerified = RefundAccountVerification.Read(request) != null
                ,
                ProofUrl = request.ProofUrl
            };
        }
    }
}

