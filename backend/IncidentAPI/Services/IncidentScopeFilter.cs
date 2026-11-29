using System.Net.Http.Headers;
using System.Security.Claims;
using System.Text.Json;
using IncidentAPI.DTOs;
using IncidentAPI.Repositories;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.Filters;

namespace IncidentAPI.Services;

// Apply the authenticated staff member's event assignments to every incident resource.
public sealed class IncidentScopeFilter(IIncidentRepository incidents, IHttpClientFactory clients,
    ILogger<IncidentScopeFilter> logger) : IAsyncActionFilter
{
    public async Task OnActionExecutionAsync(ActionExecutingContext context, ActionExecutionDelegate next)
    {
        if (context.HttpContext.User.IsInRole("Admin")) { await next(); return; }
        var user = context.HttpContext.User;
        var rawId = (user.FindFirst("userId") ?? user.FindFirst(ClaimTypes.NameIdentifier))?.Value;
        if (!int.TryParse(rawId, out var userId)) { context.Result = new UnauthorizedResult(); return; }
        var ct = context.HttpContext.RequestAborted;
        HashSet<int> allowed;
        try
        {
            using var request = new HttpRequestMessage(HttpMethod.Get, $"api/events/staff/{userId}");
            if (!AuthenticationHeaderValue.TryParse(context.HttpContext.Request.Headers.Authorization, out var auth))
            { context.Result = new UnauthorizedResult(); return; }
            request.Headers.Authorization = auth;
            using var response = await clients.CreateClient("IncidentEventAccess").SendAsync(request, ct);
            response.EnsureSuccessStatusCode();
            using var payload = JsonDocument.Parse(await response.Content.ReadAsStringAsync(ct));
            allowed = payload.RootElement.GetProperty("data").EnumerateArray()
                .Where(row => (row.TryGetProperty("canManageIncidents", out var duty) && duty.ValueKind == JsonValueKind.True)
                    || (row.TryGetProperty("canCheckin", out var checkin) && checkin.ValueKind == JsonValueKind.True))
                .Select(row => row.GetProperty("eventId").GetInt32()).ToHashSet();
        }
        catch (Exception ex) when (!ct.IsCancellationRequested)
        {
            logger.LogWarning(ex, "Unable to verify incident event access for staff {UserId}", userId);
            context.Result = new ObjectResult(new { message = "Event assignments could not be verified. Please try again." }) { StatusCode = 503 };
            return;
        }

        int? eventId = null;
        foreach (var value in context.ActionArguments.Values)
        {
            if (value is CreateIncidentRequest create) eventId = create.EventId;
            if (value is IncidentQuery query)
            {
                eventId = query.EventId;
                query.AccessibleEventIds = allowed;
            }
        }
        context.ActionArguments.TryGetValue("id", out var id);
        if (context.ActionArguments.TryGetValue("incidentId", out var evidenceId)) id = evidenceId;
        if (id is int incidentId)
        {
            var incident = await incidents.GetIncidentByIdAsync(incidentId, ct);
            if (incident == null) { context.Result = new NotFoundResult(); return; }
            eventId = incident.EventId;
        }
        if (eventId.HasValue && !allowed.Contains(eventId.Value))
        { context.Result = new ForbidResult(); return; }
        if (!eventId.HasValue && allowed.Count == 0)
        { context.Result = new OkObjectResult(Array.Empty<IncidentListItemDto>()); return; }

        var executed = await next();
        if (executed.Result is OkObjectResult result && result.Value is List<IncidentListItemDto> rows)
            result.Value = rows.Where(row => allowed.Contains(row.EventId)).ToList();
    }
}
