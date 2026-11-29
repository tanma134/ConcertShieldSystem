using Microsoft.AspNetCore.Mvc;
using TicketAPI.Services;

namespace TicketAPI.Controllers;

[ApiController]
[Route("api/internal/cancellation-refunds")]
public sealed class InternalCancellationRefundsController(CancellationRefundService service, IConfiguration config) : ControllerBase
{
    // Only PaymentAPI may inspect whether the direct finance path can handle this cancellation.
    [HttpGet("{orderId:int}/eligibility")]
    public async Task<IActionResult> Eligibility(int orderId, CancellationToken ct)
    {
        var expected = config["InternalApiKey"];
        if (string.IsNullOrWhiteSpace(expected) || Request.Headers["X-Internal-Api-Key"].ToString() != expected) return Unauthorized();
        return Ok(new { eligible = await service.IsDirectRefundEligibleAsync(orderId, ct) });
    }
}
