using System.Text.Json;

namespace TicketAPI.Domain;

public static class RefundPolicySnapshot
{
    // Read the purchase-time policy; a missing legacy snapshot is never fabricated as historical data.
    public static IReadOnlyList<RefundTier>? Read(string? json)
    {
        if (string.IsNullOrWhiteSpace(json)) return null;
        try { return JsonSerializer.Deserialize<List<RefundTier>>(json); }
        catch (JsonException) { throw new InvalidOperationException("The purchase refund policy snapshot is invalid."); }
    }

    // Freeze valid organizer tiers as part of the payment-completion transaction.
    public static string Capture(IReadOnlyList<RefundTier>? tiers)
        => JsonSerializer.Serialize(tiers ?? throw new InvalidOperationException("The refund policy could not be captured. Retry payment synchronization."));
}
