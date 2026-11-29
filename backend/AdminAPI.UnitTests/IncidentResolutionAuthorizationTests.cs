using IncidentAPI.Controllers;
using IncidentAPI.Data;
using IncidentAPI.DTOs;
using IncidentAPI.Models;
using IncidentAPI.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging.Abstractions;

namespace AdminAPI.UnitTests;

public class IncidentResolutionAuthorizationTests
{
    [Fact]
    public void ResolutionEndpointRequiresTheAdminPolicy()
    {
        var policies = typeof(IncidentController).GetMethod(nameof(IncidentController.Resolve))!
            .GetCustomAttributes(typeof(AuthorizeAttribute), true).Cast<AuthorizeAttribute>();
        Assert.Contains(policies, policy => policy.Policy == "CanResolveIncident");
    }

    [Theory]
    [InlineData("Resolved", false)]
    [InlineData("Closed", false)]
    [InlineData("Resolved", true)]
    [InlineData("Closed", true)]
    public async Task StaffCannotBypassResolutionThroughAnUpdate(string status, bool updateDetails)
    {
        using var db = new IncidentDbContext(new DbContextOptionsBuilder<IncidentDbContext>()
            .UseInMemoryDatabase(Guid.NewGuid().ToString()).Options);
        var incident = new Incident
        {
            EventId = 10, ReporterId = 201, ReporterName = "Staff",
            Title = "Gate incident", Category = "Security", Severity = "Medium",
            Location = "Gate A", Description = "A test incident", Status = "Reported"
        };
        db.Incidents.Add(incident);
        await db.SaveChangesAsync();
        var service = new IncidentService(db, NullLogger<IncidentService>.Instance);

        var error = await Assert.ThrowsAsync<IncidentServiceException>(() => updateDetails
            ? service.UpdateIncidentAsync(incident.Id, new UpdateIncidentRequest { Status = status }, 201, "Staff", false)
            : service.UpdateStatusAsync(incident.Id, new UpdateStatusRequest { Status = status }, 201, "Staff", false));

        Assert.Equal(403, error.StatusCode);
        Assert.Equal("Reported", incident.Status);
        Assert.Empty(db.IncidentUpdates);
    }
}
