using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;
using Moq;
using PaymentAPI.Controllers;
using PaymentAPI.Data;
using PaymentAPI.Models;
using PaymentAPI.Repositories;
using PaymentAPI.Services;
using Xunit;

namespace PaymentAPI.UnitTests;

public class RefundSafetyTests
{
    // Keep each failure-path test isolated from other financial records.
    private static (RefundService Service, PaymentDbContext Db) Create()
    {
        var db = new PaymentDbContext(new DbContextOptionsBuilder<PaymentDbContext>().UseInMemoryDatabase(Guid.NewGuid().ToString()).Options);
        var payments = new Mock<IPaymentTransactionRepository>();
        payments.Setup(p => p.GetLatestByOrderIdAsync(42, "VNPay")).ReturnsAsync(new PaymentTransaction { Status = "Success", Amount = 1_000 });
        var config = new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string, string?> { ["Refund:Mode"] = "Ledger" }).Build();
        return (new RefundService(db, payments.Object, Mock.Of<IHttpClientFactory>(), Options.Create(new VnPayConfig()), config, NullLogger<RefundService>.Instance), db);
    }

    [Theory]
    [InlineData("ProcessRefund")]
    [InlineData("RetryRefund")]
    public void MoneyExecutionEndpointsRequireAdmin(string method)
    {
        var attributes = typeof(RefundsController).GetMethod(method)!.GetCustomAttributes(typeof(Microsoft.AspNetCore.Authorization.AuthorizeAttribute), true)
            .Cast<Microsoft.AspNetCore.Authorization.AuthorizeAttribute>();
        Assert.Contains(attributes, a => a.Roles == "Admin");
    }

    [Theory]
    [InlineData("Pending")]
    [InlineData("Uncertain")]
    public async Task AnUnresolvedPayoutCannotBeRetried(string status)
    {
        var rig = Create(); using var db = rig.Db;
        var row = new PaymentRefund { OrderId = 42, Amount = 700, Status = status }; db.Add(row); await db.SaveChangesAsync();
        await Assert.ThrowsAsync<InvalidOperationException>(() => rig.Service.RetryRefundAsync(row.PaymentRefundId, "Immediate", 1, "Admin"));
        Assert.Equal(0, row.RetryCount);
    }

    [Fact]
    public async Task RetryCannotConsumeMoneyAlreadyRefundedByAnotherRequest()
    {
        var rig = Create(); using var db = rig.Db;
        var failed = new PaymentRefund { OrderId = 42, Amount = 700, Status = "Failed" };
        db.AddRange(failed, new PaymentRefund { OrderId = 42, Amount = 700, Status = "Refunded" }); await db.SaveChangesAsync();
        await Assert.ThrowsAsync<InvalidOperationException>(() => rig.Service.RetryRefundAsync(failed.PaymentRefundId, "Immediate", 1, "Admin"));
        Assert.Equal("Failed", failed.Status);
    }

    [Fact]
    public async Task ManualConfirmationCannotOverwriteAnUncertainGatewayAttempt()
    {
        var rig = Create(); using var db = rig.Db;
        db.Add(new PaymentRefund { ReturnRequestId = 1, OrderId = 42, Amount = 700, Status = "Uncertain" }); await db.SaveChangesAsync();
        await Assert.ThrowsAsync<InvalidOperationException>(() => rig.Service.RecordManualRefundAsync(new()
        {
            ReturnRequestId = 1,
            OrderId = 42,
            Amount = 700,
            Reference = "FT-ONE"
        }));
        Assert.Equal("Uncertain", Assert.Single(await db.PaymentRefunds.ToListAsync()).Status);
    }

    [Fact]
    public async Task ManualConfirmationChecksTheCapForAnExistingFailedRecord()
    {
        var rig = Create(); using var db = rig.Db;
        db.AddRange(new PaymentRefund { ReturnRequestId = 1, OrderId = 42, Amount = 700, Status = "Failed" },
            new PaymentRefund { OrderId = 42, Amount = 700, Status = "Refunded" }); await db.SaveChangesAsync();
        await Assert.ThrowsAsync<InvalidOperationException>(() => rig.Service.RecordManualRefundAsync(new()
        {
            ReturnRequestId = 1,
            OrderId = 42,
            Amount = 700,
            Reference = "FT-ONE"
        }));
    }

    [Fact]
    public async Task ScheduledRetryIsRejectedInsteadOfExecutingImmediately()
    {
        var rig = Create(); using var db = rig.Db;
        var failed = new PaymentRefund { OrderId = 42, Amount = 700, Status = "Failed" }; db.Add(failed); await db.SaveChangesAsync();
        await Assert.ThrowsAsync<ArgumentException>(() => rig.Service.RetryRefundAsync(failed.PaymentRefundId, "Scheduled", 1, "Admin"));
        Assert.Equal(0, failed.RetryCount);
    }

    [Fact]
    public async Task ReservationDoesNotRequireATransferReferenceBeforeMoneyIsSent()
    {
        var rig = Create(); using var db = rig.Db;
        var result = await rig.Service.ReserveManualRefundAsync(new() { ReturnRequestId = 1, OrderId = 42, Amount = 700, ProcessedByUserId = 1 });
        Assert.Equal("Pending", result.Status);
        Assert.Null(result.Reference);
        Assert.Null(typeof(PaymentAPI.DTOs.ReserveManualRefundDto).GetProperty("Reference"));
        Assert.Equal(0, Assert.Single(await db.PaymentRefunds.ToListAsync()).GatewayAmount);
    }
}
