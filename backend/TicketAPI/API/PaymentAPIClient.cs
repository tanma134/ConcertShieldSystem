using System.Net.Http.Headers;
using System.Net.Http.Json;
using TicketAPI.API;
using TicketAPI.DTOs;

public class PaymentAPIClient : IPaymentAPIClient
{
    private readonly HttpClient _httpClient;
    private readonly ILogger<PaymentAPIClient> _logger;
    private readonly IHttpContextAccessor _httpContextAccessor;

    public PaymentAPIClient(
        HttpClient httpClient,
        ILogger<PaymentAPIClient> logger, IHttpContextAccessor httpContextAccessor)
    {
        _httpClient = httpClient;
        _logger = logger;
        _httpContextAccessor = httpContextAccessor;
    }

    public async Task<CreateVnPayPaymentResponseDto> CreateVnPayPaymentAsync(CreateVnPayPaymentRequestDto request)
    {
        try
        {
            using var response = await _httpClient.PostAsJsonAsync(
            "api/VnPay/create-payment",
            request);

            response.EnsureSuccessStatusCode();

            var result = await response.Content
                .ReadFromJsonAsync<CreateVnPayPaymentResponseDto>();

            if (string.IsNullOrWhiteSpace(result?.PaymentUrl))
                throw new InvalidOperationException("PaymentAPI returned no payment URL.");

            return result;
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Failed to create a VNPay payment URL through PaymentAPI");
            throw;
        }
    }

    public async Task<RefundOutcome> RefundAsync(int returnRequestId, int orderId, long amount, string? customerName = null, int? eventId = null, string? eventName = null, CancellationToken cancellationToken = default)
    {
        try
        {
            using var response = await _httpClient.PostAsJsonAsync(
                "api/internal/refunds",
                new { returnRequestId, orderId, amount, customerName, eventId, eventName },
                cancellationToken);

            if (!response.IsSuccessStatusCode)
            {
                _logger.LogWarning("PaymentAPI refund returned HTTP {Status} for return request {Id}", (int)response.StatusCode, returnRequestId);
                return new RefundOutcome(false, null, $"Payment service returned HTTP {(int)response.StatusCode}.");
            }

            var result = await response.Content.ReadFromJsonAsync<RefundResponse>(cancellationToken: cancellationToken);
            return result?.Status == "Refunded"
                ? new RefundOutcome(true, result.Reference, null)
                : new RefundOutcome(false, null, result?.Error ?? "Refund was not completed.");
        }
        catch (Exception ex) when (ex is not OperationCanceledException)
        {
            _logger.LogError(ex, "PaymentAPI refund call failed for return request {Id}", returnRequestId);
            return new RefundOutcome(false, null, "Payment service is unavailable. Please retry later.");
        }
    }

    public async Task<RefundOutcome> RecordManualRefundAsync(
        int returnRequestId,
        int orderId,
        long amount,
        string reference,
        int processedByUserId,
        string? customerName = null,
        int? eventId = null,
        string? eventName = null,
        string? reason = null,
        CancellationToken cancellationToken = default)
    {
        try
        {
            using var response = await _httpClient.PostAsJsonAsync(
                "api/internal/refunds/manual",
                new
                {
                    returnRequestId,
                    orderId,
                    amount,
                    reference,
                    processedByUserId,
                    customerName,
                    eventId,
                    eventName,
                    reason,
                    isSimulation = reference.StartsWith("SIM-", StringComparison.OrdinalIgnoreCase)
                },
                cancellationToken);

            if (!response.IsSuccessStatusCode)
            {
                _logger.LogWarning("PaymentAPI manual refund record returned HTTP {Status} for return request {Id}", (int)response.StatusCode, returnRequestId);
                return new RefundOutcome(false, null, $"Payment service returned HTTP {(int)response.StatusCode}.");
            }

            var result = await response.Content.ReadFromJsonAsync<RefundResponse>(cancellationToken: cancellationToken);
            return result?.Status == "Refunded"
                ? new RefundOutcome(true, result.Reference, null)
                : new RefundOutcome(false, null, result?.Error ?? "Manual refund record failed.");
        }
        catch (Exception ex) when (ex is not OperationCanceledException)
        {
            _logger.LogError(ex, "PaymentAPI manual refund record call failed for return request {Id}", returnRequestId);
            return new RefundOutcome(false, null, "Payment service is unavailable.");
        }
    }

    // Explicitly request simulation so a configuration change cannot send a cancellation payout to a real gateway.
    public async Task<RefundOutcome> SimulateCancellationRefundAsync(int returnRequestId, int orderId, long amount, string? customerName, int eventId, string? eventName, CancellationToken ct)
    {
        using var response = await _httpClient.PostAsJsonAsync("api/internal/refunds",
            new { returnRequestId, orderId, amount, customerName, eventId, eventName, simulationOnly = true }, ct);
        if (!response.IsSuccessStatusCode) return new(false, null, $"Payment service returned HTTP {(int)response.StatusCode}.");
        var result = await response.Content.ReadFromJsonAsync<RefundResponse>(cancellationToken: ct);
        return result?.Status == "Refunded" && result.Reference?.StartsWith("LEDGER-", StringComparison.Ordinal) == true
            ? new(true, result.Reference, null) : new(false, null, result?.Error ?? "Cancellation simulation was not completed.");
    }

    // Reserve the approved amount before accounting makes an external transfer.
    public async Task<RefundOutcome> ReserveManualRefundAsync(int returnRequestId, int orderId, long amount, int actorId, bool isSimulation,
        string? customerName, int eventId, string? eventName, CancellationToken ct = default)
    {
        try
        {
            using var response = await _httpClient.PostAsJsonAsync("api/internal/refunds/manual/reserve",
                new { returnRequestId, orderId, amount, processedByUserId = actorId, isSimulation, customerName, eventId, eventName }, ct);
            if (!response.IsSuccessStatusCode) return new(false, null, "The payout amount could not be reserved.");
            var result = await response.Content.ReadFromJsonAsync<RefundResponse>(cancellationToken: ct);
            return new(result?.Status is "Pending" or "Refunded", result?.Reference, result?.Error);
        }
        catch (HttpRequestException ex) { return new(false, null, ex.Message); }
    }

    private sealed class RefundResponse
    {
        public string? Status { get; set; }
        public string? Reference { get; set; }
        public string? Error { get; set; }
    }

    public async Task<ApplyVoucherResponseDto> ApplyVoucherAsync(ApplyVoucherRequestDto request)
    {
        try
        {
            using var httpRequest = new HttpRequestMessage(
                HttpMethod.Post,
                "api/v1/vouchers/apply")
            {
                Content = JsonContent.Create(request)
            };

            var bearerToken = _httpContextAccessor.HttpContext?
                .Request.Headers.Authorization.ToString();

            if (!string.IsNullOrWhiteSpace(bearerToken) &&
                AuthenticationHeaderValue.TryParse(bearerToken, out var authorization))
            {
                httpRequest.Headers.Authorization = authorization;
            }

            using var response = await _httpClient.SendAsync(
                httpRequest);

            response.EnsureSuccessStatusCode();

            var result = await response.Content
                .ReadFromJsonAsync<ApplyVoucherResponseDto>();

            return result ?? throw new InvalidOperationException("PaymentAPI returned no voucher result.");
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Failed to apply the voucher through PaymentAPI");
            throw;
        }
    }

    public async Task<int> CancelPendingPaymentsAsync(int orderId)
    {
        if (orderId <= 0)
            throw new ArgumentOutOfRangeException(nameof(orderId));

        try
        {
            using var response = await _httpClient.PostAsync(
                $"api/internal/payments/orders/{orderId}/cancel-pending",
                content: null);

            response.EnsureSuccessStatusCode();

            var result = await response.Content
                .ReadFromJsonAsync<CancelPendingPaymentsResponse>();

            return result?.CancelledCount
                ?? throw new InvalidOperationException(
                    "PaymentAPI returned no cancelled payment count.");
        }
        catch (Exception ex)
        {
            _logger.LogError(
                ex,
                "Failed to cancel pending payments for order {OrderId}",
                orderId);

            throw;
        }
    }

    private sealed class CancelPendingPaymentsResponse
    {
        public bool Success { get; set; }
        public int OrderId { get; set; }
        public int CancelledCount { get; set; }
    }
}
