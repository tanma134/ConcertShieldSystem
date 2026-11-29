using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using TicketAPI.API;
using TicketAPI.DTOs;
using TicketAPI.Risk;
using TicketAPI.Services;

namespace TicketAPI.Controllers
{
    [Route("api/ticket-returns")]
    [Authorize]
    public class TicketReturnsController : TicketApiControllerBase
    {
        private readonly ITicketReturnService _service;

        private readonly IEventApiClient _eventApiClient;
        private readonly ITicketRiskService _risk;
        private readonly IAuditLogClient _auditLog;
        private readonly IStatusHistoryService _statusHistoryService;

        public TicketReturnsController(
            ITicketReturnService service,
            IEventApiClient eventApiClient,
            ITicketRiskService risk,
            IAuditLogClient auditLog,
            IStatusHistoryService statusHistoryService)
        {
            _auditLog = auditLog;
            _risk = risk;
            _service = service;
            _eventApiClient = eventApiClient;
            _statusHistoryService = statusHistoryService;
        }

        [HttpGet("status-histories")]
        [Authorize(Roles = "Staff,Admin")]
        public async Task<IActionResult> GetStatusHistories(
            [FromQuery] int? eventId,
            [FromQuery] string? targetType,
            [FromQuery] DateTime? from,
            [FromQuery] DateTime? to,
            [FromQuery] int page = 1,
            [FromQuery] int pageSize = 20)
        {
            try
            {
                var result = await _statusHistoryService.GetAdminHistoryAsync(
                    eventId,
                    targetType,
                    from,
                    to,
                    page,
                    pageSize);

                return Ok(new
                {
                    success = true,
                    data = result
                });
            }
            catch (Exception ex)
            {
                return Fail(ex);
            }
        }

        // Admin sees every event (null). Staff only see events whose organizer gave them the
        // return-review duty; with no assignment the list is empty and nothing can be reviewed.
        private async Task<IReadOnlyCollection<int>?> ReviewScopeAsync()
        {
            if (IsAdmin) return null;
            return (await _eventApiClient.GetReturnReviewEventIdsAsync(CurrentUserId)).ToList();
        }

        [HttpPost]
        // Run the return-risk checks before submitting the customer request.
        public async Task<IActionResult> Submit([FromBody] SubmitTicketReturnDto dto)
        {
            // Check Risk Engine FRD_T02 fraud block before creating the return request.
            var verdict = await _risk.CheckReturnAsync(HttpContext, CurrentUserId, dto.TicketId);
            if (!verdict.Allowed) return verdict.ToActionResult();

            try
            {
                var result = await _service.SubmitAsync(CurrentUserId, dto);
                return Success(result, "Return request submitted.");
            }
            catch (Exception ex)
            {
                return Fail(ex);
            }
        }

        [HttpGet]
        // List the authenticated customer return requests.
        public async Task<IActionResult> List([FromQuery] string? status)
        {
            try
            {
                return Success(await _service.ListMineAsync(CurrentUserId, status));
            }
            catch (Exception ex)
            {
                return Fail(ex);
            }
        }

        [HttpGet("{id:int}")]
        // Read a return only through the authenticated owner scope.
        public async Task<IActionResult> GetById(int id)
        {
            try
            {
                return Success(await _service.GetMineAsync(CurrentUserId, id));
            }
            catch (Exception ex)
            {
                return Fail(ex);
            }
        }

        [HttpPost("{id:int}/cancel")]
        // Delegate pending-request withdrawal to the transactional service.
        public async Task<IActionResult> Cancel(int id)
        {
            try
            {
                var result = await _service.CancelAsync(CurrentUserId, id);
                return Success(result, "Return request cancelled.");
            }
            catch (Exception ex)
            {
                return Fail(ex);
            }
        }

        [HttpGet("review")]
        [Authorize(Roles = "Staff,Admin")]
        // Apply the staff event-assignment scope before loading the review queue.
        public async Task<IActionResult> ReviewQueue([FromQuery] string? status)
        {
            try
            {
                return Success(await _service.ListForReviewAsync(status, await ReviewScopeAsync()));
            }
            catch (Exception ex)
            {
                return Fail(ex);
            }
        }

        [HttpPost("{id:int}/review")]
        [Authorize(Roles = "Staff,Admin")]
        // Persist the authorized review decision and record its audit event.
        public async Task<IActionResult> Review(int id, [FromBody] ReviewTicketReturnDto dto)
        {
            try
            {
                var result = await _service.ReviewAsync(CurrentUserId, id, dto, await ReviewScopeAsync());

                await _auditLog.LogAsync(CurrentUserId, AuditActorType, "TICKET_RETURN_REVIEWED", "TicketReturn", id.ToString(),
                    newValue: new { approved = dto.Approve, reviewNote = dto.ReviewNote }, ipAddress: ClientIp);

                return Success(result,
                    dto.Approve ? "Return request approved." : "Return request rejected.");
            }
            catch (Exception ex)
            {
                return Fail(ex);
            }
        }

        [HttpPost("{id:int}/confirm-manual-refund")]
        [Authorize(Roles = "Admin")]
        // Record the verified and reserved transfer through the accounting service.
        public async Task<IActionResult> ConfirmManualRefund(int id, [FromBody] ConfirmManualRefundDto dto)
        {
            try
            {
                var result = await _service.ConfirmManualRefundAsync(CurrentUserId, id, dto, await ReviewScopeAsync());

                await _auditLog.LogAsync(CurrentUserId, AuditActorType, "MANUAL_REFUND_CONFIRMED", "TicketReturn", id.ToString(),
                    newValue: new { amount = dto.Amount }, ipAddress: ClientIp);

                return Success(result,
                    "Manual bank refund confirmed.");
            }
            catch (Exception ex)
            {
                return Fail(ex);
            }
        }

        [HttpPost("{id:int}/verify-refund-account")]
        [Authorize(Roles = "Admin")]
        // Accept account verification evidence only from an administrator.
        public async Task<IActionResult> VerifyRefundAccount(int id, [FromBody] VerifyRefundAccountDto dto)
        {
            try { return Success(await _service.VerifyRefundAccountAsync(CurrentUserId, id, dto), "Manual account checks recorded. This is not automatic bank ownership verification."); }
            catch (Exception ex) { return Fail(ex); }
        }

        // Reserve the verified transfer before accounting makes an external payment.
        [HttpPost("{id:int}/begin-manual-refund")]
        [Authorize(Roles = "Admin")]
        public async Task<IActionResult> BeginManualRefund(int id)
        {
            try
            {
                var result = await _service.BeginManualRefundAsync(CurrentUserId, id);
                await _auditLog.LogAsync(CurrentUserId, AuditActorType, "MANUAL_REFUND_RESERVED", "TicketReturn", id.ToString(), ipAddress: ClientIp);
                return Success(result, "Transfer amount reserved. Keep the same bank reference when recording payment.");
            }
            catch (Exception ex) { return Fail(ex); }
        }

        // Record sensitive-data access before exposing the full beneficiary account.
        [HttpGet("{id:int}/bank-details")]
        [Authorize(Roles = "Admin")]
        // Reveal beneficiary details only after accounting access is durably audited.
        public async Task<IActionResult> BankDetails(int id)
        {
            try
            {
                var result = await _service.GetRefundBankDetailsAsync(id, CurrentUserId);
                await _auditLog.LogAsync(CurrentUserId, AuditActorType, "REFUND_BANK_DETAILS_VIEWED", "TicketReturn", id.ToString(), ipAddress: ClientIp);
                Response.Headers.CacheControl = "no-store";
                return Success(result);
            }
            catch (Exception ex) { return Fail(ex); }
        }

        // Request corrected information without cancelling the approved return.
        [HttpPost("{id:int}/request-information")]
        [Authorize(Roles = "Admin")]
        public async Task<IActionResult> RequestInformation(int id, [FromBody] RequestRefundInformationDto dto)
        {
            try
            {
                var result = await _service.RequestRefundInformationAsync(CurrentUserId, id, dto.Note);
                await _auditLog.LogAsync(CurrentUserId, AuditActorType, "REFUND_INFORMATION_REQUESTED", "TicketReturn", id.ToString(), ipAddress: ClientIp);
                return Success(result);
            }
            catch (Exception ex) { return Fail(ex); }
        }

        // Accept corrections only from the owner of the affected request.
        [HttpPut("{id:int}/bank-details")]
        public async Task<IActionResult> UpdateInformation(int id, [FromBody] UpdateRefundInformationDto dto)
        {
            try
            {
                var result = await _service.UpdateRefundInformationAsync(CurrentUserId, id, dto);
                await _auditLog.LogAsync(CurrentUserId, AuditActorType, "REFUND_INFORMATION_UPDATED", "TicketReturn", id.ToString(), ipAddress: ClientIp);
                return Success(result);
            }
            catch (Exception ex) { return Fail(ex); }
        }
    }
}
