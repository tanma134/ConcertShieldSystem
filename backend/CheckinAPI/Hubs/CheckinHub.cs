using System;
using System.Linq;
using System.Security.Claims;
using System.Threading.Tasks;
using CheckinAPI.API;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.SignalR;
using Microsoft.Extensions.Logging;

namespace CheckinAPI.Hubs
{
    /// <summary>
    /// Real-time feed of check-in events for one event's live monitor (BR-395/BR-397).
    ///
    /// Access rule (mirrors CheckinMonitorController.GetMonitorStatus / BR-398):
    ///   admin may join any event; an organizer may join only the event they own.
    /// The group name is derived server-side from the validated event id, and the
    /// ownership check runs before the connection is added, so a caller cannot
    /// subscribe to another organizer's live ticket codes and customer names.
    /// </summary>
    [Authorize]
    public class CheckinHub : Hub
    {
        private readonly IEventApiClient _eventApiClient;
        private readonly ILogger<CheckinHub> _logger;

        public CheckinHub(IEventApiClient eventApiClient, ILogger<CheckinHub> logger)
        {
            _eventApiClient = eventApiClient;
            _logger = logger;
        }

        private string? GetClaim(string type, string fallbackClaim)
            => Context.User?.FindFirst(type)?.Value ?? Context.User?.FindFirst(fallbackClaim)?.Value;

        private int GetUserId()
        {
            var value = GetClaim(ClaimTypes.NameIdentifier, "sub")
                     ?? Context.User?.FindFirst("userId")?.Value;
            return int.TryParse(value, out var id) ? id : 0;
        }

        private bool IsAdmin()
        {
            var user = Context.User;
            if (user == null) return false;

            if (user.IsInRole("Admin") || user.IsInRole("admin")) return true;

            return user.Claims.Any(c =>
                c.Type == ClaimTypes.Role &&
                string.Equals(c.Value, "Admin", StringComparison.OrdinalIgnoreCase));
        }

        private async Task<bool> CanMonitorEventAsync(int eventId)
        {
            if (eventId <= 0) return false;
            if (IsAdmin()) return true;

            var userId = GetUserId();
            if (userId <= 0) return false;

            var eventInfo = await _eventApiClient.GetEventInfoAsync(eventId);

            // Unknown event, or an event with no organizer on record: refuse rather
            // than fall open. GetMonitorStatusAsync treats OrganizerId <= 0 as
            // "no ownership check", which is not acceptable for a data push.
            if (eventInfo == null || eventInfo.OrganizerId <= 0) return false;

            return eventInfo.OrganizerId == userId;
        }

        public async Task JoinEventMonitorGroup(int eventId)
        {
            if (eventId <= 0)
            {
                throw new HubException("A valid eventId is required.");
            }

            if (!await CanMonitorEventAsync(eventId))
            {
                _logger.LogWarning(
                    "Rejected real-time check-in subscription: user {UserId} is not allowed to monitor event {EventId}.",
                    GetUserId(), eventId);
                throw new HubException("You are not authorized to monitor this event.");
            }

            await Groups.AddToGroupAsync(Context.ConnectionId, $"event_monitor_{eventId}");
        }

        public async Task LeaveEventMonitorGroup(int eventId)
        {
            if (eventId <= 0) return;
            await Groups.RemoveFromGroupAsync(Context.ConnectionId, $"event_monitor_{eventId}");
        }
    }
}
