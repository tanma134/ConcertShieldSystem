using System.Net;
using System.Security.Claims;
using IncidentAPI.Data;
using IncidentAPI.DTOs;
using IncidentAPI.Repositories;
using IncidentAPI.Services;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.Abstractions;
using Microsoft.AspNetCore.Mvc.Filters;
using Microsoft.AspNetCore.Routing;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging.Abstractions;

namespace AdminAPI.UnitTests;

public class IncidentScopeTests
{
    private sealed class AssignmentHandler(string json, HttpStatusCode status) : HttpMessageHandler
    {
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct)
            => Task.FromResult(new HttpResponseMessage(status) { Content = new StringContent(json) });
    }

    private sealed class Clients(string json, HttpStatusCode status) : IHttpClientFactory
    {
        public HttpClient CreateClient(string name) => new(new AssignmentHandler(json, status))
            { BaseAddress = new Uri("https://events.test/") };
    }

    [Theory]
    [InlineData("[]", false, 403)]
    [InlineData("[{\"eventId\":12,\"canManageIncidents\":true}]", false, 200)]
    [InlineData("[{\"eventId\":99,\"canManageIncidents\":true}]", false, 403)]
    [InlineData("[{\"eventId\":12,\"canManageIncidents\":false,\"canCheckin\":false}]", false, 403)]
    [InlineData("[]", true, 503)]
    public async Task StaffCannotCreateIncidentsOutsideTheirEventDuties(string assignments, bool unavailable, int expected)
    {
        using var db = new IncidentDbContext(new DbContextOptionsBuilder<IncidentDbContext>()
            .UseInMemoryDatabase(Guid.NewGuid().ToString()).Options);
        var filter = new IncidentScopeFilter(new IncidentRepository(db),
            new Clients("{\"data\":" + assignments + "}", unavailable ? HttpStatusCode.ServiceUnavailable : HttpStatusCode.OK),
            NullLogger<IncidentScopeFilter>.Instance);
        var http = new DefaultHttpContext();
        http.User = new ClaimsPrincipal(new ClaimsIdentity(new[]
        {
            new Claim(ClaimTypes.NameIdentifier, "201"), new Claim(ClaimTypes.Role, "Staff")
        }, "Test"));
        http.Request.Headers.Authorization = "Bearer test-token";
        var context = new ActionExecutingContext(new ActionContext(http, new RouteData(), new ActionDescriptor()),
            new List<IFilterMetadata>(), new Dictionary<string, object?> { ["req"] = new CreateIncidentRequest { EventId = 12 } }, new object());
        var executed = false;
        await filter.OnActionExecutionAsync(context, () =>
        {
            executed = true;
            return Task.FromResult(new ActionExecutedContext(context, context.Filters, context.Controller) { Result = new OkResult() });
        });
        var actual = context.Result switch
        {
            ForbidResult => 403,
            ObjectResult result => result.StatusCode,
            _ => executed ? 200 : 500
        };
        Assert.Equal(expected, actual);
        Assert.Equal(expected == 200, executed);
    }
}
