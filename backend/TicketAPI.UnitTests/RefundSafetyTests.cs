using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging.Abstractions;
using Moq;
using TicketAPI.API;
using TicketAPI.Domain;
using TicketAPI.DTOs;
using TicketAPI.Models;
using TicketAPI.Repositories;
using TicketAPI.Services;
using Xunit;

namespace TicketAPI.UnitTests;

public class RefundSafetyTests
{
    // Build a discounted order whose three original attendees retain stable refund allocations.
    internal static Order DiscountedOrder()
    {
        var order = new Order
        {
            CustomerId = 7,
            EventId = 12,
            FullName = "Nguyen Van An",
            EventName = "Refund test",
            Status = "Paid",
            TotalAmount = 300_000,
            DiscountAmount = 1_000,
            FinalAmount = 299_000,
            OrderDate = DateTime.UtcNow,
            StartsAt = DateTime.UtcNow.AddDays(30),
            RefundPolicyJson = RefundPolicySnapshot.Capture(new[] { new RefundTier(24, 100) })
        };
        order.OrderDetails.Add(new OrderDetail { TicketTypeId = 9, TicketTypeName = "Seated", Quantity = 3, UnitPrice = 100_000 });
        for (var i = 1; i <= 3; i++)
        {
            var attendee = new OrderAttendee { AttendeeId = i, TicketTypeId = 9, FullName = $"Attendee {i}" };
            order.OrderAttendees.Add(attendee);
            order.Tickets.Add(new Ticket
            {
                TicketId = i,
                TicketCode = Guid.NewGuid(),
                EventId = 12,
                TicketTypeId = 9,
                OwnerUserId = 7,
                Order = order,
                OrderAttendeeId = i,
                Status = "Active",
                SeatId = i,
                OwnerName = attendee.FullName
            });
        }
        return order;
    }

    // In-memory tests exercise domain decisions; PostgreSQL tests cover locking separately.
    private static TicketDbContext Database() => new(new DbContextOptionsBuilder<TicketDbContext>()
        .UseInMemoryDatabase(Guid.NewGuid().ToString()).Options);

    // Wire real services and repositories while avoiding outbound bank or notification calls.
    internal static TicketReturnService Service(TicketDbContext db)
    {
        var events = new Mock<IEventApiClient>();
        events.Setup(e => e.GetRefundTiersAsync(It.IsAny<int>())).ReturnsAsync(new[] { new RefundTier(24, 100) });
        var notifier = new TicketReturnNotifier(Mock.Of<IHttpClientFactory>(), NullLogger<TicketReturnNotifier>.Instance);
        return new(new TicketReturnRepository(db), NullLogger<TicketReturnService>.Instance, events.Object,
            new ConfigurationBuilder().Build(), Mock.Of<IPaymentAPIClient>(), notifier);
    }

    [Fact]
    public void AllocationPreservesEveryDongAndDoesNotDependOnReturnOrder()
    {
        var order = DiscountedOrder();
        var amounts = order.Tickets.Select(TicketRefundAmounts.NetPaid).ToArray();
        Assert.Equal(order.FinalAmount, amounts.Sum());
        Assert.All(amounts, amount => Assert.InRange(amount, 99_666, 99_667));
        Assert.Equal(order.FinalAmount, order.Tickets.Reverse().Sum(TicketRefundAmounts.NetPaid));
    }

    [Theory]
    [InlineData(0, 1_200_000)]
    [InlineData(900_000, 960_000)]
    [InlineData(4_500_000, 0)]
    public async Task EightyPercentRefundUsesActualPaymentAfterVoucher(long discount, long expectedRefund)
    {
        using var db = Database();
        var order = DiscountedOrder();
        order.OrderDetails.Single().UnitPrice = 1_500_000;
        order.TotalAmount = 4_500_000;
        order.DiscountAmount = discount;
        order.FinalAmount = order.TotalAmount - discount;
        order.RefundPolicyJson = RefundPolicySnapshot.Capture(new[] { new RefundTier(72, 80) });
        db.Add(order);
        await db.SaveChangesAsync();

        var result = await Service(db).SubmitAsync(7, new()
        {
            TicketId = order.Tickets.First().TicketId,
            Reason = "Unable to attend the concert",
            BankName = "Demo bank",
            BankAccountName = "Nguyen Van An",
            BankAccountNumber = "123456789"
        });

        Assert.Equal(expectedRefund, result.RefundAmount);
        Assert.Equal(order.FinalAmount, order.Tickets.Sum(TicketRefundAmounts.NetPaid));
    }

    [Theory]
    [InlineData(0, false)]
    [InlineData(50, true)]
    [InlineData(100, true)]
    public void ZeroPercentPoliciesCannotInvalidateCustomerTickets(decimal percent, bool eligible)
    {
        var result = TicketReturnPolicy.Evaluate(new("Active", "Paid", null, DateTime.UtcNow.AddDays(10), false),
            DateTime.UtcNow, new[] { new RefundTier(24, percent) });
        Assert.Equal(eligible, result.IsEligible);
    }

    [Fact]
    public async Task ConfirmingOneOfTwoReturnsDoesNotCompleteTheOrder()
    {
        using var db = Database();
        var order = DiscountedOrder(); db.Orders.Add(order); await db.SaveChangesAsync();
        foreach (var ticket in order.Tickets) ticket.Status = "Returned";
        var tickets = order.Tickets.ToArray();
        db.TicketReturnRequests.AddRange(tickets.Select((ticket, i) => new TicketReturnRequest
        {
            Ticket = ticket,
            OrderId = order.OrderId,
            EventId = 12,
            RequesterUserId = 7,
            Reason = "Test return request",
            Status = i == 0 ? "Refunded" : "Approved",
            RefundAmount = TicketRefundAmounts.NetPaid(ticket),
            RefundReference = i == 0 ? "FT-ONE" : null
        }));
        await db.SaveChangesAsync();
        await new TicketReturnRepository(db).SyncOrderRefundStatusAsync(order.OrderId);
        Assert.Equal("Paid", order.Status);
        Assert.Equal("PartiallyRefunded", order.RefundState);
    }

    [Fact]
    public async Task ARemainingActiveTicketKeepsTheOrderPaid()
    {
        using var db = Database(); var order = DiscountedOrder(); db.Add(order); await db.SaveChangesAsync();
        var ticket = order.Tickets.First(); ticket.Status = "Returned";
        db.TicketReturnRequests.Add(new()
        {
            Ticket = ticket,
            OrderId = order.OrderId,
            Reason = "Test returned ticket",
            Status = "Refunded",
            RefundReference = "FT-COMPLETED",
            RefundAmount = TicketRefundAmounts.NetPaid(ticket)
        });
        await db.SaveChangesAsync(); await new TicketReturnRepository(db).SyncOrderRefundStatusAsync(order.OrderId);
        Assert.Equal("Paid", order.Status);
    }

    [Fact]
    public async Task ReturnedSeatsOpenButReplacementTicketsContinueToHoldTheirSeat()
    {
        using var db = Database(); var order = DiscountedOrder(); db.Add(order); await db.SaveChangesAsync();
        var tickets = order.Tickets.ToArray(); tickets[0].Status = "Returned"; tickets[1].Status = "Revoked";
        db.Tickets.Add(new()
        {
            Order = order,
            EventId = 12,
            TicketTypeId = 9,
            SeatId = tickets[1].SeatId,
            TicketCode = Guid.NewGuid(),
            Status = "Active",
            OwnerName = "Replacement"
        });
        await db.SaveChangesAsync(); var seats = await new OrderRepository(db).GetBookedSeatIdsAsync(12);
        Assert.DoesNotContain(1, seats); Assert.Contains(2, seats); Assert.Contains(3, seats);
    }

    [Fact]
    public async Task ExpiredChangeWindowFallsBackToThePurchasePolicy()
    {
        using var db = Database(); var order = DiscountedOrder(); db.Add(order); await db.SaveChangesAsync();
        var change = new AppliedEventChange
        {
            ChangeId = 123,
            EventId = 12,
            Type = "Reschedule",
            ScheduleVersion = 1,
            AppliedAt = DateTime.UtcNow.AddDays(-8),
            Reason = "Changed schedule",
            Title = "Refund test",
            Slug = "refund-test"
        };
        db.Add(change); db.Add(new AffectedTicket
        {
            ChangeId = 123,
            TicketId = order.Tickets.First().TicketId,
            OrderId = order.OrderId,
            CustomerId = 7
        }); await db.SaveChangesAsync();
        var result = await Service(db).SubmitAsync(7, new()
        {
            TicketId = order.Tickets.First().TicketId,
            Reason = "Unable to attend the concert",
            BankName = "Demo bank",
            BankAccountName = "Nguyen Van An",
            BankAccountNumber = "123456789"
        });
        Assert.Equal("Pending", result.Status); Assert.Equal(99_666, result.RefundAmount);
    }


    [Fact]
    public void SnapshotRemainsUnchangedWhenOrganizerChangesTheirPolicy()
    {
        var json = RefundPolicySnapshot.Capture(new[] { new RefundTier(24, 100) });
        var later = new[] { new RefundTier(24, 25) };
        Assert.Equal(100, Assert.Single(RefundPolicySnapshot.Read(json)!).RefundPercent);
        Assert.Equal(25, later[0].RefundPercent);
    }

    [Fact]
    public async Task InvalidBankDetailsCannotFreezeTheTicket()
    {
        using var db = Database(); var order = DiscountedOrder(); db.Add(order); await db.SaveChangesAsync();
        var ticket = order.Tickets.First();
        await Assert.ThrowsAsync<ArgumentException>(() => Service(db).SubmitAsync(7, new()
        {
            TicketId = ticket.TicketId,
            Reason = "Unable to attend this event",
            BankName = "Demo bank",
            BankAccountName = new string('A', 101),
            BankAccountNumber = "123456789"
        }));
        Assert.Equal("Active", ticket.Status);
        Assert.Empty(await db.TicketReturnRequests.ToListAsync());
    }

    [Fact]
    public async Task CancellationRestoresUseButDoesNotReviveAnOldQr()
    {
        using var db = Database(); var order = DiscountedOrder(); db.Add(order); await db.SaveChangesAsync();
        var ticket = order.Tickets.First();
        ticket.TicketQrTokens.Add(new() { QrToken = "original-qr", IssuedAt = DateTime.UtcNow, ExpiresAt = DateTime.UtcNow.AddHours(1) });
        await db.SaveChangesAsync(); var service = Service(db);
        var request = await service.SubmitAsync(7, new()
        {
            TicketId = ticket.TicketId,
            Reason = "Unable to attend this event",
            BankName = "Demo bank",
            BankAccountName = "Nguyen Van An",
            BankAccountNumber = "123456789"
        });
        await service.CancelAsync(7, request.TicketReturnRequestId);
        Assert.Equal("Active", ticket.Status);
        Assert.True(Assert.Single(ticket.TicketQrTokens).IsRevoked);
        Assert.Equal("None", order.RefundState);
    }

    [Fact]
    public async Task AZeroValueTicketCompletesWithoutAReservedBankTransfer()
    {
        using var db = Database(); var order = DiscountedOrder(); order.FinalAmount = 0;
        db.Add(order); await db.SaveChangesAsync(); var ticket = order.Tickets.First(); var service = Service(db);
        var request = await service.SubmitAsync(7, new()
        {
            TicketId = ticket.TicketId,
            Reason = "Unable to attend this event",
            BankName = "Demo bank",
            BankAccountName = "Nguyen Van An",
            BankAccountNumber = "123456789"
        });
        var approved = await service.ReviewAsync(1, request.TicketReturnRequestId, new() { Approve = true });
        Assert.Equal("Refunded", approved.Status); Assert.StartsWith("NO-MONEY-", approved.RefundReference);
        Assert.Equal("Returned", ticket.Status);
    }
}
