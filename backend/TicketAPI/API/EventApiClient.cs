using BookingAPI.DTOS;
using System.Text.Json;
using System.Text.Json.Serialization;
using static TicketAPI.DTOs.ConfirmEventSaleDto;

namespace TicketAPI.API
{
    public class EventApiClient : IEventApiClient
    {
        private readonly HttpClient _httpClient;
        private readonly ILogger<EventApiClient> _logger;

        public EventApiClient(HttpClient httpClient, ILogger<EventApiClient> logger)
        {
            _httpClient = httpClient;
            _logger = logger;
        }

        public async Task<EventApiResponseDto?> GetEventByIdAsync(int eventId)
        {
            try
            {
                var response = await _httpClient.GetAsync($"api/events/{eventId}");

                if (!response.IsSuccessStatusCode)
                {
                    _logger.LogError("Cannot get event info for EventId {EventId}. Status: {StatusCode}", eventId, response.StatusCode);
                    return null;
                }

                var json = await response.Content.ReadAsStringAsync();
                var options = new JsonSerializerOptions { PropertyNameCaseInsensitive = true };

                using var jsonDoc = JsonDocument.Parse(json);
                if (jsonDoc.RootElement.TryGetProperty("data", out JsonElement dataElement))
                {
                    return JsonSerializer.Deserialize<EventApiResponseDto>(dataElement.GetRawText(), options);
                }

                return null;
            }
            catch (Exception ex)
            {
                _logger.LogError(ex, "Error fetching event with ID {EventId}", eventId);
                return null;
            }
        }

        // Reads an event through the caller's own token (api/events/mine/{id}), so EventAPI
        // itself decides whether the caller owns it. Returns null when it cannot be read.
        public async Task<EventApiResponseDto?> GetOwnedEventAsync(int eventId, string? bearerToken)
        {
            if (string.IsNullOrWhiteSpace(bearerToken))
                return null;

            try
            {
                using var request = new HttpRequestMessage(HttpMethod.Get, $"api/events/mine/{eventId}");
                request.Headers.Authorization = new System.Net.Http.Headers.AuthenticationHeaderValue("Bearer", bearerToken);

                using var response = await _httpClient.SendAsync(request);
                if (!response.IsSuccessStatusCode)
                    return null;

                var json = await response.Content.ReadAsStringAsync();
                var options = new JsonSerializerOptions { PropertyNameCaseInsensitive = true };

                using var jsonDoc = JsonDocument.Parse(json);
                return jsonDoc.RootElement.TryGetProperty("data", out var data)
                    ? JsonSerializer.Deserialize<EventApiResponseDto>(data.GetRawText(), options)
                    : null;
            }
            catch (Exception ex)
            {
                _logger.LogError(ex, "Error checking ownership of event {EventId}", eventId);
                return null;
            }
        }

        public async Task<bool> ConfirmPaidOrderSaleAsync(int eventId, ConfirmEventSaleRequestDto request)
        {
            try
            {
                using var response = await _httpClient.PutAsJsonAsync(
                    $"api/events/{eventId}/orders/{request.OrderId}/confirm-sale",
                    request);

                if (response.IsSuccessStatusCode)
                    return true;

                var body = await response.Content.ReadAsStringAsync();

                _logger.LogError(
                    "EventAPI could not update sold tickets for order {OrderId}. Status: {StatusCode}, Body: {Body}",
                    request.OrderId,
                    response.StatusCode,
                    body);

                return false;
            }
            catch (Exception ex)
            {
                _logger.LogError(
                    ex,
                    "Failed to update sold tickets through EventAPI for order {OrderId}",
                    request.OrderId);

                return false;
            }
        }

        public async Task<bool> ReleaseReturnedTicketAsync(int eventId, int ticketTypeId, int quantity)
            => (await TryReleaseReturnedTicketAsync(eventId, ticketTypeId, quantity)).Success;

        public async Task<InventoryReleaseOutcome> TryReleaseReturnedTicketAsync(int eventId, int ticketTypeId, int quantity)
            => await ReleaseInventoryAsync(eventId, ticketTypeId, quantity, null);

        // A stable ticket key prevents inventory from being released twice after a lost response.
        public Task<InventoryReleaseOutcome> ReleaseTicketOnceAsync(int eventId, int ticketTypeId, int quantity, int ticketId)
            => ReleaseInventoryAsync(eventId, ticketTypeId, quantity, $"ticket-{ticketId}");

        // Send an authenticated inventory operation and distinguish missing inventory from transport failures.
        private async Task<InventoryReleaseOutcome> ReleaseInventoryAsync(int eventId, int ticketTypeId, int quantity, string? releaseKey)
        {
            try
            {
                using var response = await _httpClient.PutAsync(
                    $"api/events/{eventId}/ticket-types/{ticketTypeId}/release-returned?quantity={quantity}&releaseKey={Uri.EscapeDataString(releaseKey ?? "")}", null);
                if (response.IsSuccessStatusCode)
                    return new InventoryReleaseOutcome(true, false, null);

                if (response.StatusCode == System.Net.HttpStatusCode.NotFound)
                {
                    _logger.LogWarning("EventAPI has no ticket type {TicketTypeId} for event {EventId}; nothing to release.", ticketTypeId, eventId);
                    return new InventoryReleaseOutcome(false, true, $"Ticket type {ticketTypeId} of event {eventId} was not found in EventAPI.");
                }

                _logger.LogError("EventAPI failed to release returned ticket. Event {EventId}, type {TicketTypeId}, status {Status}", eventId, ticketTypeId, response.StatusCode);

                if (response.StatusCode == System.Net.HttpStatusCode.Unauthorized)
                    return new InventoryReleaseOutcome(false, false,
                        "EventAPI rejected the internal API key (TicketAPI InternalApiKey must equal EventAPI EventApi:InternalApiKey).");

                return new InventoryReleaseOutcome(false, false, $"EventAPI returned HTTP {(int)response.StatusCode}.");
            }
            catch (Exception ex)
            {
                _logger.LogError(ex, "EventAPI release-returned call failed for event {EventId}, type {TicketTypeId}", eventId, ticketTypeId);
                return new InventoryReleaseOutcome(false, false,
                    $"EventAPI is not reachable at {_httpClient.BaseAddress} ({ex.GetType().Name}: {ex.Message}).");
            }
        }

        // Reads the organizer's refund policies for an event and keeps the active ones.
        // Returns null when the policies could not be read at all, so callers can tell
        // "this event offers no refunds" (empty list) apart from "we do not know"
        // (null) instead of blocking the customer with a misleading reason.
        public async Task<IReadOnlyList<TicketAPI.Domain.RefundTier>?> GetRefundTiersAsync(int eventId)
        {
            try
            {
                using var response = await _httpClient.GetAsync($"api/refundpolicies/event/{eventId}");
                if (!response.IsSuccessStatusCode)
                {
                    _logger.LogWarning("Cannot read refund policies for event {EventId}. Status: {Status}", eventId, response.StatusCode);
                    return null;
                }

                using var doc = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
                if (!doc.RootElement.TryGetProperty("data", out var data) || data.ValueKind != JsonValueKind.Array)
                    return null;

                var tiers = new List<TicketAPI.Domain.RefundTier>();
                foreach (var item in data.EnumerateArray())
                {
                    var active = !item.TryGetProperty("isActive", out var a) || a.ValueKind != JsonValueKind.False;
                    if (!active) continue;
                    if (!item.TryGetProperty("deadlineBeforeEventHours", out var h) || !h.TryGetInt32(out var hours)) continue;
                    if (!item.TryGetProperty("refundPercent", out var p) || !p.TryGetDecimal(out var percent)) continue;
                    tiers.Add(new TicketAPI.Domain.RefundTier(hours, percent));
                }

                return tiers;
            }
            catch (Exception ex)
            {
                _logger.LogError(ex, "Error reading refund policies for event {EventId}", eventId);
                return null;
            }
        }

        public async Task<IReadOnlyList<int>> GetReturnReviewEventIdsAsync(int staffUserId)
        {
            try
            {
                using var response = await _httpClient.GetAsync($"api/internal/staff/{staffUserId}/return-review-events");
                if (!response.IsSuccessStatusCode)
                {
                    _logger.LogWarning("Cannot read return-review events for staff {StaffId}. Status: {Status}", staffUserId, response.StatusCode);
                    return Array.Empty<int>();
                }

                using var doc = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
                if (!doc.RootElement.TryGetProperty("data", out var data) || data.ValueKind != JsonValueKind.Array)
                    return Array.Empty<int>();

                var ids = new List<int>();
                foreach (var item in data.EnumerateArray())
                    if (item.TryGetInt32(out var id)) ids.Add(id);
                return ids;
            }
            catch (Exception ex)
            {
                _logger.LogError(ex, "Error reading return-review events for staff {StaffId}", staffUserId);
                return Array.Empty<int>();
            }
        }

        public async Task<List<TicketAPI.DTOs.EventSelectionDTO>> GetDisruptedEventsForGovernanceAsync()
        {
            try
            {
                using var response = await _httpClient.GetAsync("api/internal/governance/candidate-events");
                if (!response.IsSuccessStatusCode)
                {
                    _logger.LogWarning("Failed to fetch candidate governance events from EventAPI. Status: {StatusCode}", response.StatusCode);
                    return new List<TicketAPI.DTOs.EventSelectionDTO>();
                }

                var json = await response.Content.ReadAsStringAsync();
                using var jsonDoc = JsonDocument.Parse(json);
                if (jsonDoc.RootElement.TryGetProperty("data", out var dataElement) && dataElement.ValueKind == JsonValueKind.Array)
                {
                    var options = new JsonSerializerOptions { PropertyNameCaseInsensitive = true };
                    return JsonSerializer.Deserialize<List<TicketAPI.DTOs.EventSelectionDTO>>(dataElement.GetRawText(), options)
                           ?? new List<TicketAPI.DTOs.EventSelectionDTO>();
                }
                return new List<TicketAPI.DTOs.EventSelectionDTO>();
            }
            catch (Exception ex)
            {
                _logger.LogError(ex, "Error fetching candidate governance events from EventAPI");
                return new List<TicketAPI.DTOs.EventSelectionDTO>();
            }
        }

        public async Task<List<EventGateDto>> GetEventGatesAsync(int eventId)
        {
            try
            {
                using var response = await _httpClient.GetAsync($"api/events/{eventId}/gates");
                if (!response.IsSuccessStatusCode)
                {
                    _logger.LogWarning("EventAPI returned status {StatusCode} when fetching gates for event {EventId}", response.StatusCode, eventId);
                    return new List<EventGateDto>();
                }

                var json = await response.Content.ReadAsStringAsync();
                using var doc = JsonDocument.Parse(json);
                if (doc.RootElement.TryGetProperty("data", out var data) && data.ValueKind == JsonValueKind.Array)
                {
                    var options = new JsonSerializerOptions { PropertyNameCaseInsensitive = true };
                    return JsonSerializer.Deserialize<List<EventGateDto>>(data.GetRawText(), options) ?? new List<EventGateDto>();
                }

                return new List<EventGateDto>();
            }
            catch (Exception ex)
            {
                _logger.LogError(ex, "Error fetching gates from EventAPI for event {EventId}", eventId);
                return new List<EventGateDto>();
            }
        }
    }
}
