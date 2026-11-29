using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using PaymentAPI.DTOs;
using System.Security.Claims;
using TicketAPI.API;
using TicketAPI.DTOs;
using TicketAPI.Risk;
using TicketAPI.Services;

namespace TicketAPI.Controllers
{
    [Route("api/[controller]")]
    [ApiController]
    public class OrdersController : ControllerBase
    {
        private readonly IOrderService _orderService;
        private readonly ILogger<OrdersController> _logger;
        private readonly IPaymentAPIClient _paymentApiClient;
        private readonly ITicketRiskService _risk;
        private readonly IAuditLogClient _auditLog;

        public OrdersController(IOrderService orderService, ILogger<OrdersController> logger, IPaymentAPIClient paymentApiClient, ITicketRiskService risk, IAuditLogClient auditLog)
        {
            _auditLog = auditLog;
            _risk = risk;
            _orderService = orderService;
            _logger = logger;
            _paymentApiClient = paymentApiClient;
        }

        [Authorize(Roles = "Customer")]
        [EnableRateLimiting(TicketRateLimitPolicies.Order)]
        [HttpPost("create")]
        public async Task<IActionResult> CreateOrder([FromBody] CreateOrderDTO dto)
        {
            if (!ModelState.IsValid)
                return BadRequest(new { success = false, message = "Invalid data.", errors = ModelState });

            var userIdClaim = User.FindFirst(ClaimTypes.NameIdentifier) ?? User.FindFirst("sub");
            if (userIdClaim == null || !int.TryParse(userIdClaim.Value, out int userId))
                return Unauthorized(new { success = false, message = "Invalid token." });

            // Risk Engine: check blocks and record suspicious rules (fail-open if AdminAPI errors).
            var verdict = await _risk.CheckOrderAsync(HttpContext, userId, dto);
            if (!verdict.Allowed) return verdict.ToActionResult();

            TimeZoneInfo vietnamTimeZone = TimeZoneInfo.FindSystemTimeZoneById("SE Asia Standard Time");

            DateTime nowVn = TimeZoneInfo.ConvertTimeFromUtc(DateTime.UtcNow, vietnamTimeZone);

            try
            {
                int orderId = await _orderService.Add(dto, userId);

                var order = await _orderService.GetOrderByOrderIdForPayment(orderId);

                if (order == null) return NotFound("Order not found");

                if (order.FinalAmount <= 0) return BadRequest("Invalid amount");

                var rc = RiskRequestContext.From(HttpContext);
                order.UserId = userId;
                order.ClientIp = rc.Ip ?? "127.0.0.1";
                order.DeviceFp = rc.DeviceFp;
                order.SessionId = rc.SessionId;

                var paymentUrl = await _paymentApiClient.CreateVnPayPaymentAsync(order);

                return Ok(new
                {
                    success = true,
                    message = "Order created. Continue to payment.",
                    orderId,
                    paymentUrl.PaymentUrl
                });

            }
            catch (Exception ex)
            {
                _logger.LogWarning(ex, "Failed to create an order for user {UserId}", userId);

                return BadRequest(new
                {
                    success = false,
                    message = ex.Message
                });
            }
        }

        [AllowAnonymous]
        [HttpGet("events/{eventId}/booked-seats")]
        public async Task<IActionResult> GetBookedSeatIds(int eventId)
        {
            if (eventId <= 0)
                return BadRequest(new { success = false, message = "Invalid event ID." });

            var seatIds = await _orderService.GetBookedSeatIdsAsync(eventId);

            return Ok(new
            {
                success = true,
                data = seatIds
            });
        }

        [Authorize(Roles = "Customer,Admin,Staff,SupportStaff,SecurityStaff,Organizer")]
        [HttpGet("{orderId}")]
        public async Task<IActionResult> GetOrderById(int orderId)
        {
            var userIdClaim =
                User.FindFirst(ClaimTypes.NameIdentifier) ??
                User.FindFirst("sub");

            if (userIdClaim == null ||
                !int.TryParse(userIdClaim.Value, out var userId))
            {
                return Unauthorized(new
                {
                    success = false,
                    message = "Invalid token."
                });
            }

            var roles = User.FindAll(ClaimTypes.Role)
                .Concat(User.FindAll("role"))
                .Select(c => c.Value)
                .ToHashSet(StringComparer.OrdinalIgnoreCase);

            var isPrivileged = roles.Contains("Admin") ||
                               roles.Contains("Staff") ||
                               roles.Contains("SupportStaff") ||
                               roles.Contains("SecurityStaff") ||
                               roles.Contains("Organizer") ||
                               User.IsInRole("Admin") ||
                               User.IsInRole("Staff") ||
                               User.IsInRole("SupportStaff") ||
                               User.IsInRole("SecurityStaff") ||
                               User.IsInRole("Organizer");

            var order = isPrivileged
                ? await _orderService.GetOrderByOrderId(orderId)
                : await _orderService.GetOrderByOrderId(orderId, userId);

            if (order == null)
            {
                return NotFound(new
                {
                    success = false,
                    message = "Order not found."
                });
            }

            return Ok(new
            {
                success = true,
                data = new
                {
                    order.OrderId,
                    order.CustomerId,
                    order.FullName,
                    order.Email,
                    order.Phone,
                    order.EventId,
                    order.EventName,
                    order.PosterUrl,
                    order.OrderDate,
                    order.TotalAmount,
                    order.DiscountAmount,
                    order.FinalAmount,
                    order.PaymentMethod,
                    order.Status,
                    order.ExpiresAt,
                    orderDetails = order.OrderDetails.Select(detail => new
                    {
                        detail.OrderDetailId,
                        detail.TicketTypeId,
                        detail.TicketTypeName,
                        detail.Quantity,
                        detail.UnitPrice,
                        detail.SeatIds
                    })
                }
            });
        }

        [AllowAnonymous]
        [HttpPut("{orderId}/confirm-payment")]
        public async Task<IActionResult> ConfirmPayment(
            int orderId,
            [FromBody] ConfirmOrderPaymentRequestDTO request,
            [FromHeader(Name = "X-Internal-Api-Key")] string apiKey,
            [FromServices] IConfiguration configuration)
        {
            var expectedKey = configuration["InternalApiKey"];

            if (string.IsNullOrWhiteSpace(expectedKey) ||
                !string.Equals(apiKey, expectedKey, StringComparison.Ordinal))
            {
                return Unauthorized(new
                {
                    success = false,
                    message = "Invalid service credentials."
                });
            }

            if (orderId <= 0 ||
                request.Amount <= 0 ||
                string.IsNullOrWhiteSpace(request.TransactionRef))
            {
                return BadRequest(new
                {
                    success = false,
                    message = "Invalid payment confirmation."
                });
            }

            try
            {
                await _orderService.ConfirmPaymentAsync(
                    orderId,
                    request.Amount,
                    request.TransactionRef);

                await _auditLog.LogAsync(null, "system", "ORDER_PAYMENT_CONFIRMED", "Order", orderId.ToString(),
                    newValue: new { status = "Paid", amount = request.Amount }, ipAddress: HttpContext.Connection.RemoteIpAddress?.ToString());

                return Ok(new
                {
                    success = true,
                    message = "Order payment confirmed."
                });
            }
            catch (KeyNotFoundException ex)
            {
                return NotFound(new { success = false, message = ex.Message });
            }
            catch (InvalidOperationException ex)
            {
                return Conflict(new { success = false, message = ex.Message });
            }
        }

        [Authorize(Roles = "Customer")]
        [HttpPost("tickets/{ticketId:int}/qr/rotate")]
        public async Task<IActionResult> RotateTicketQr(int ticketId)
        {
            var claim = User.FindFirst(ClaimTypes.NameIdentifier)
                        ?? User.FindFirst("sub");

            if (claim == null || !int.TryParse(claim.Value, out var userId))
                return Unauthorized();

            try
            {
                var result = await _orderService.RotateTicketQrAsync(ticketId, userId);

                return Ok(new
                {
                    success = true,
                    data = result
                });
            }
            catch (KeyNotFoundException ex)
            {
                return NotFound(new { success = false, message = ex.Message });
            }
            catch (InvalidOperationException ex)
            {
                return Conflict(new { success = false, message = ex.Message });
            }
        }

        [Authorize(Roles = "Customer")]
        [HttpGet("my-orders")]
        public async Task<IActionResult> GetMyOrderHistory()
        {
            var customerIdValue =
                User.FindFirst(ClaimTypes.NameIdentifier)?.Value ??
                User.FindFirst("sub")?.Value;

            if (!int.TryParse(customerIdValue, out var customerId))
            {
                return Unauthorized();
            }

            var orders = await _orderService.GetOrderHistoryAsync(customerId);

            return Ok(new
            {
                success = true,
                data = orders
            });
        }

        [AllowAnonymous]
        [HttpGet("{orderId:int}/reconciliation-info")]
        public async Task<IActionResult> GetReconciliationInfo(
    int orderId,
    [FromHeader(Name = "X-Internal-Api-Key")] string apiKey,
    [FromServices] IConfiguration configuration)
        {
            var expectedKey = configuration["InternalApiKey"];

            if (string.IsNullOrWhiteSpace(expectedKey) ||
                !string.Equals(apiKey, expectedKey, StringComparison.Ordinal))
            {
                return Unauthorized(new { success = false, message = "Invalid service credentials." });
            }

            var info = await _orderService.GetOrderReconciliationInfoAsync(orderId);

            if (info == null)
                return NotFound(new { success = false, message = "Order not found." });

            return Ok(new { success = true, data = info });
        }

        [AllowAnonymous]
        [HttpPost("{orderId:int}/repair-paid-artifacts")]
        public async Task<IActionResult> RepairPaidArtifacts(
            int orderId,
            [FromBody] ConfirmOrderPaymentRequestDTO request,
            [FromHeader(Name = "X-Internal-Api-Key")] string apiKey,
            [FromServices] IConfiguration configuration)
        {
            var expectedKey = configuration["InternalApiKey"];

            if (string.IsNullOrWhiteSpace(expectedKey) ||
                !string.Equals(apiKey, expectedKey, StringComparison.Ordinal))
            {
                return Unauthorized(new { success = false, message = "Invalid service credentials." });
            }

            try
            {
                await _orderService.RepairPaidOrderArtifactsAsync(
                    orderId,
                    request.Amount,
                    request.TransactionRef);

                return Ok(new { success = true, message = "Ticket artifacts repaired." });
            }
            catch (KeyNotFoundException ex)
            {
                return NotFound(new { success = false, message = ex.Message });
            }
            catch (InvalidOperationException ex)
            {
                return Conflict(new { success = false, message = ex.Message });
            }
            catch (ArgumentException ex)
            {
                return BadRequest(new { success = false, message = ex.Message });
            }
        }

        [AllowAnonymous]
        [HttpPost("{orderId:int}/cancel-pending")]
        public async Task<IActionResult> CancelPendingOrder(
            int orderId,
            [FromHeader(Name = "X-Internal-Api-Key")] string apiKey,
            [FromServices] IConfiguration configuration)
        {
            var expectedKey = configuration["InternalApiKey"];

            if (string.IsNullOrWhiteSpace(expectedKey) ||
                !string.Equals(apiKey, expectedKey, StringComparison.Ordinal))
            {
                return Unauthorized(new
                {
                    success = false,
                    message = "Invalid service credentials."
                });
            }

            try
            {
                await _orderService.CancelPendingOrderAsync(orderId);

                return Ok(new
                {
                    success = true,
                    orderId,
                    message = "Pending order cancelled and hold released."
                });
            }
            catch (KeyNotFoundException ex)
            {
                return NotFound(new { success = false, message = ex.Message });
            }
            catch (InvalidOperationException ex)
            {
                return Conflict(new { success = false, message = ex.Message });
            }
        }

        [AllowAnonymous]
        [HttpGet("{orderId}/voucher-info")]
        public async Task<IActionResult> GetVoucherInfo(
            int orderId,
            [FromHeader(Name = "X-Internal-Api-Key")] string apiKey,
            [FromServices] IConfiguration configuration)
        {
            var expectedKey = configuration["InternalApiKey"];

            if (string.IsNullOrWhiteSpace(expectedKey) ||
                !string.Equals(apiKey, expectedKey, StringComparison.Ordinal))
            {
                return Unauthorized(new
                {
                    success = false,
                    message = "Invalid service credentials."
                });
            }

            var info = await _orderService.GetOrderVoucherInfoAsync(orderId);

            if (info == null)
                return NotFound();

            return Ok(info);
        }
    }
}
