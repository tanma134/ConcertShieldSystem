using Microsoft.AspNetCore.Mvc;
using System.Security.Claims;

namespace TicketAPI.Controllers
{
    // Shared helpers for the controllers added for and     [ApiController]
    public abstract class TicketApiControllerBase : ControllerBase
    {
        // Id of the signed-in user, read from the JWT.
        protected int CurrentUserId
        {
            get
            {
                var raw = User.FindFirstValue(ClaimTypes.NameIdentifier) ?? User.FindFirstValue("sub");

                if (!int.TryParse(raw, out var id))
                    throw new UnauthorizedAccessException("Missing or invalid user id in the token.");

                return id;
            }
        }

        // True when the caller holds the Admin role.
        protected bool IsAdmin => User.IsInRole("Admin");

        // actor_type for audit logs, matching the values used by AuthenticationAPI.
        protected string AuditActorType =>
            IsAdmin ? "admin" : User.IsInRole("Staff") ? "staff" : User.IsInRole("Organizer") ? "organizer" : "user";

        protected string? ClientIp => HttpContext.Connection.RemoteIpAddress?.ToString();

        // The caller's raw JWT, forwarded to EventAPI to prove event ownership.
        protected string? BearerToken
        {
            get
            {
                var header = Request.Headers.Authorization.ToString();
                const string prefix = "Bearer ";

                if (string.IsNullOrWhiteSpace(header))
                    return null;

                return header.StartsWith(prefix, StringComparison.OrdinalIgnoreCase)
                    ? header[prefix.Length..].Trim()
                    : header.Trim();
            }
        }

        // Wraps a successful result in the { success, message, data } shape used by the other APIs.
        protected IActionResult Success(object? data, string message = "Success")
        {
            return Ok(new { success = true, message, data });
        }

        // Maps a service exception to the matching HTTP status and the standard error body.
        protected IActionResult Fail(Exception ex)
        {
            var (status, message) = ex switch
            {
                KeyNotFoundException => (404, ex.Message),
                UnauthorizedAccessException => (403, ex.Message),
                InvalidOperationException => (409, ex.Message),
                Microsoft.EntityFrameworkCore.DbUpdateConcurrencyException => (409, "The ticket changed during processing. Reload its current state before trying again."),
                ArgumentException => (400, ex.Message),
                _ => (500, "Unexpected server error.")
            };

            return StatusCode(status, new { success = false, message });
        }
    }
}
