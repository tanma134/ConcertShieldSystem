using System.Net;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;
using Moq;
using Npgsql;
using PaymentAPI.Data;
using PaymentAPI.Models;
using PaymentAPI.Repositories;
using PaymentAPI.Services;
using TicketAPI.Models;
using TicketAPI.Repositories;
using TicketAPI.API;
using TicketAPI.Services;
using Xunit;

namespace TicketAPI.UnitTests;

public sealed class RefundPostgresFactAttribute : FactAttribute
{
    // Integration tests create disposable databases only when an explicit test connection is supplied.
    public RefundPostgresFactAttribute()
    {
        if (string.IsNullOrWhiteSpace(Environment.GetEnvironmentVariable("CONCERTSHIELD_TEST_POSTGRES")))
            Skip = "Set CONCERTSHIELD_TEST_POSTGRES to run isolated PostgreSQL refund tests.";
    }
}

public sealed class RefundPostgresTests
{
    [RefundPostgresFact]
    public async Task TicketBootstrapScriptMatchesTheRefundModel()
    {
        using var database = new Database();
        await ApplyBootstrapAsync(database.ConnectionString, "ticket_db.sql");
        await using var db = database.Tickets();
        await db.Orders.AsNoTracking().Take(1).ToListAsync();
        await db.TicketReturnRequests.AsNoTracking().Take(1).ToListAsync();
    }

    [RefundPostgresFact]
    public async Task PaymentBootstrapScriptMatchesTheRefundModel()
    {
        using var database = new Database();
        await ApplyBootstrapAsync(database.ConnectionString, "payment_db.sql");
        await using var db = database.Payments();
        await db.PaymentRefunds.AsNoTracking().Take(1).ToListAsync();
    }

    [RefundPostgresFact]
    public async Task EventBootstrapScriptMatchesTheEventModel()
    {
        using var database = new Database();
        await ApplyBootstrapAsync(database.ConnectionString, "event_db.sql");
        await using var db = new EventAPI.Data.EventDbContext(new DbContextOptionsBuilder<EventAPI.Data.EventDbContext>()
            .UseNpgsql(database.ConnectionString).Options);
        await db.Events.AsNoTracking().Take(1).ToListAsync();
    }

    private static async Task ApplyBootstrapAsync(string connectionString, string file)
    {
        using var reader = new StreamReader(typeof(RefundPostgresTests).Assembly.GetManifestResourceStream("Bootstrap." + file)!);
        await using var connection = new NpgsqlConnection(connectionString);
        await connection.OpenAsync();
        await using var command = new NpgsqlCommand(await reader.ReadToEndAsync(), connection) { CommandTimeout = 60 };
        await command.ExecuteNonQueryAsync();
    }

    private sealed class Database : IDisposable
    {
        private readonly string admin;
        private readonly string name = "refund_safety_" + Guid.NewGuid().ToString("N");
        public string ConnectionString { get; }

        // Generate an isolated database name; never run schema setup against the application's database.
        public Database()
        {
            admin = Environment.GetEnvironmentVariable("CONCERTSHIELD_TEST_POSTGRES")!;
            using var connection = new NpgsqlConnection(admin); connection.Open();
            using var create = new NpgsqlCommand($"CREATE DATABASE {name}", connection); create.ExecuteNonQuery();
            ConnectionString = new NpgsqlConnectionStringBuilder(admin) { Database = name }.ConnectionString;
        }

        // Each concurrent operation receives a separate context and database connection.
        public TicketDbContext Tickets() => new(new DbContextOptionsBuilder<TicketDbContext>().UseNpgsql(ConnectionString).Options);
        public PaymentDbContext Payments() => new(new DbContextOptionsBuilder<PaymentDbContext>().UseNpgsql(ConnectionString).Options);

        // Drop only the generated disposable test database after all operation scopes have closed.
        public void Dispose()
        {
            if (!System.Text.RegularExpressions.Regex.IsMatch(name, "^refund_safety_[a-f0-9]{32}$"))
                throw new InvalidOperationException("Invalid disposable database name.");
            using var connection = new NpgsqlConnection(admin); connection.Open();
            using var drop = new NpgsqlCommand($"DROP DATABASE {name} WITH (FORCE)", connection); drop.ExecuteNonQuery();
        }
    }

    private sealed class EligibilityHandler : HttpMessageHandler
    {
        // The direct-finance test operates on an already invalidated legacy cancellation.
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct)
            => Task.FromResult(new HttpResponseMessage(HttpStatusCode.OK)
            { Content = new StringContent("{\"eligible\":true}", System.Text.Encoding.UTF8, "application/json") });
    }

    // Use real refund persistence and locks with a deterministic successful original payment.
    private static RefundService Refunds(PaymentDbContext db, long paidAmount)
    {
        var payments = new Mock<IPaymentTransactionRepository>();
        payments.Setup(p => p.GetLatestByOrderIdAsync(It.IsAny<int>(), "VNPay"))
            .ReturnsAsync(new PaymentTransaction { Amount = paidAmount, Status = "Success" });
        var http = new Mock<IHttpClientFactory>();
        http.Setup(h => h.CreateClient("RefundTicket")).Returns(() => new HttpClient(new EligibilityHandler()) { BaseAddress = new Uri("https://localhost/") });
        var config = new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string, string?> { ["Refund:Mode"] = "Ledger" }).Build();
        return new RefundService(db, payments.Object, http.Object, Options.Create(new VnPayConfig()), config, NullLogger<RefundService>.Instance);
    }

    // Apply the exact migration embedded in the deployable API rather than maintaining a test-only schema copy.
    private static async Task ApplyMigrationAsync(DbContext db, Type assemblyMarker, string suffix)
    {
        var assembly = assemblyMarker.Assembly;
        var name = assembly.GetManifestResourceNames().Single(n => n.EndsWith(suffix, StringComparison.Ordinal));
        using var reader = new StreamReader(assembly.GetManifestResourceStream(name)!);
        await db.Database.ExecuteSqlRawAsync(await reader.ReadToEndAsync());
    }

    [RefundPostgresFact]
    public async Task AccountAccessAndCorrectionsAreAuditedAndMigrationsAreRepeatable()
    {
        using var database = new Database(); await using var db = database.Tickets();
        await db.Database.EnsureCreatedAsync();
        await ApplyMigrationAsync(db, typeof(TicketDbContext), "010_refund_safety.sql");
        await ApplyMigrationAsync(db, typeof(TicketDbContext), "010_refund_safety.sql");
        var order = new Order { CustomerId = 7, EventId = 12, Status = "Paid", FinalAmount = 100, TotalAmount = 100 };
        var ticket = new Ticket { Order = order, EventId = 12, TicketTypeId = 9, TicketCode = Guid.NewGuid(), Status = "Returned", OwnerUserId = 7 };
        db.Add(ticket); await db.SaveChangesAsync();
        var request = new TicketReturnRequest
        {
            Ticket = ticket,
            OrderId = order.OrderId,
            EventId = 12,
            RequesterUserId = 7,
            Status = "Approved",
            Reason = "Unable to attend this event",
            BankName = "Demo bank",
            BankAccountName = "Nguyen Van An",
            BankAccountNumber = "123456789",
            RefundAmount = 100
        };
        db.Add(request); await db.SaveChangesAsync(); var service = RefundSafetyTests.Service(db);
        var details = await service.GetRefundBankDetailsAsync(request.TicketReturnRequestId, 1);
        Assert.Equal("123456789", details.BankAccountNumber);
        Assert.Equal("*****6789", (await service.GetMineAsync(7, request.TicketReturnRequestId)).BankAccountNumber);
        await service.RequestRefundInformationAsync(1, request.TicketReturnRequestId, "Please correct the receiving account.");
        await service.UpdateRefundInformationAsync(7, request.TicketReturnRequestId, new()
        {
            BankName = "Corrected bank",
            BankAccountName = "Nguyen Van An",
            BankAccountNumber = "987654321"
        });
        Assert.Null(request.BankVerificationJson); Assert.Equal("Approved", request.Status);
        Assert.Equal(1, await db.StatusHistories.CountAsync(h => h.TargetId == request.TicketReturnRequestId && h.Action == "BANK_ACCESS_READ"));
        Assert.Equal(2, await db.StatusHistories.CountAsync(h => h.TargetId == request.TicketReturnRequestId && h.Action == "BANK_ACCOUNT_ARCHIVED"));
        order.RefundPolicyJson = TicketAPI.Domain.RefundPolicySnapshot.Capture(new[] { new TicketAPI.Domain.RefundTier(72, 80) });
        order.RefundState = "Pending";
        request.PayoutClaimedBy = 1;
        request.PayoutClaimedAt = DateTime.UtcNow;
        await db.SaveChangesAsync();
        db.ChangeTracker.Clear();
        var persisted = await db.TicketReturnRequests.Include(r => r.Ticket).ThenInclude(t => t.Order).SingleAsync();
        Assert.Equal(1, persisted.PayoutClaimedBy);
        Assert.NotNull(persisted.PayoutClaimedAt);
        Assert.Equal("Pending", persisted.Ticket.Order.RefundState);
        Assert.Equal(80, Assert.Single(TicketAPI.Domain.RefundPolicySnapshot.Read(persisted.Ticket.Order.RefundPolicyJson)!).RefundPercent);
    }

    [RefundPostgresFact]
    public async Task ConcurrentManualRefundsCannotExceedThePaidBalance()
    {
        using var database = new Database();
        await using (var schema = database.Payments()) await schema.Database.EnsureCreatedAsync();
        // Catch only a rejected business decision; SQL and infrastructure failures must fail the test.
        async Task<bool> Record(int requestId)
        {
            await using var db = database.Payments();
            try
            {
                await Refunds(db, 1_000).ReserveManualRefundAsync(new()
                {
                    ReturnRequestId = requestId,
                    OrderId = 42,
                    Amount = 700,
                    ProcessedByUserId = 1
                });
                await Refunds(db, 1_000).RecordManualRefundAsync(new()
                {
                    ReturnRequestId = requestId,
                    OrderId = 42,
                    Amount = 700,
                    Reference = $"FT-{requestId}",
                    ProcessedByUserId = 1
                });
                return true;
            }
            catch (InvalidOperationException) { return false; }
        }
        var results = await Task.WhenAll(Record(1), Record(2));
        Assert.Equal(1, results.Count(r => r));
        await using var verify = database.Payments();
        Assert.Equal(700, await verify.PaymentRefunds.SumAsync(r => r.Amount));
    }

    [RefundPostgresFact]
    public async Task ConcurrentProcessReplaysProduceOneSimulationAndZeroRealTotals()
    {
        using var database = new Database();
        await using (var schema = database.Payments()) await schema.Database.EnsureCreatedAsync();
        // Reuse one operation identity across distinct API instances.
        async Task<string?> Process()
        {
            await using var db = database.Payments();
            var result = await Refunds(db, 1_000).ProcessRefundAsync(new()
            {
                OperationKey = "same-request",
                OrderId = 42,
                Amount = 400,
                RefundType = "Partial"
            }, 1, "Admin");
            return result.Reference;
        }
        var references = await Task.WhenAll(Process(), Process());
        Assert.Equal(references[0], references[1]);
        await using var verify = database.Payments();
        var row = Assert.Single(await verify.PaymentRefunds.ToListAsync());
        Assert.Equal(0, row.GatewayAmount); Assert.Equal("Simulated", row.ReconciliationStatus);
        var report = await Refunds(verify, 1_000).GetReconciliationReportAsync(new());
        Assert.Equal(0, report.TotalAmount); Assert.Equal(1, report.SimulatedRefunds);
    }

    [RefundPostgresFact]
    public async Task CancellationAndReviewHaveExactlyOneWinner()
    {
        using var database = new Database(); int requestId;
        await using (var seed = database.Tickets())
        {
            await seed.Database.EnsureCreatedAsync();
            var order = RefundSafetyTests.DiscountedOrder();
            var attendees = order.OrderAttendees.ToArray(); var tickets = order.Tickets.ToArray();
            for (var i = 0; i < attendees.Length; i++)
            {
                attendees[i].AttendeeId = 0; tickets[i].TicketId = 0;
                tickets[i].OrderAttendeeId = null; tickets[i].OrderAttendee = attendees[i];
            }
            seed.Add(order); await seed.SaveChangesAsync();
            var ticket = tickets[0]; ticket.Status = "ReturnPending";
            var request = new TicketReturnRequest
            {
                Ticket = ticket,
                OrderId = order.OrderId,
                EventId = 12,
                RequesterUserId = 7,
                Reason = "Unable to attend the concert",
                Status = "Pending",
                RefundAmount = 99_666
            };
            seed.Add(request); await seed.SaveChangesAsync(); requestId = request.TicketReturnRequestId;
        }
        // The event lock prevents a losing decision from releasing inventory or reviving the ticket.
        async Task<bool> Decide(bool approve)
        {
            await using var db = database.Tickets(); var service = RefundSafetyTests.Service(db);
            try
            {
                if (approve) await service.ReviewAsync(1, requestId, new() { Approve = true });
                else await service.CancelAsync(7, requestId);
                return true;
            }
            catch (InvalidOperationException) { return false; }
        }
        var outcomes = await Task.WhenAll(Decide(true), Decide(false));
        Assert.Equal(1, outcomes.Count(o => o));
        await using var verify = database.Tickets();
        var final = await verify.TicketReturnRequests.Include(r => r.Ticket).SingleAsync();
        Assert.Equal(final.Status == "Approved" ? "Returned" : "Active", final.Ticket.Status);
        Assert.Equal(final.Status == "Approved" ? 1 : 0,
            await verify.StatusHistories.CountAsync(h => h.TicketId == final.TicketId && h.Action == "INVENTORY_RELEASE_PENDING"));
    }

    [RefundPostgresFact]
    public async Task AdmissionUpdateRejectsEveryInactiveStatusAndAllowsOnlyOneActiveScan()
    {
        using var database = new Database(); int ticketId;
        await using (var seed = database.Tickets())
        {
            await seed.Database.EnsureCreatedAsync();
            var order = new Order { CustomerId = 7, EventId = 12, Status = "Paid", FinalAmount = 100, TotalAmount = 100 };
            var ticket = new Ticket { Order = order, EventId = 12, TicketTypeId = 9, TicketCode = Guid.NewGuid(), Status = "Active", OwnerName = "Test" };
            seed.Add(ticket); await seed.SaveChangesAsync(); ticketId = ticket.TicketId;
        }
        await using var connection = new NpgsqlConnection(database.ConnectionString); await connection.OpenAsync();
        var repository = new CheckinAPI.Repositories.TicketAdmissionRepository();
        foreach (var status in new[] { "ReturnPending", "Returned", "Revoked", "Cancelled", "Blocked" })
        {
            using var change = new NpgsqlCommand("UPDATE tickets SET status=@status WHERE ticket_id=@id", connection);
            change.Parameters.AddWithValue("status", status); change.Parameters.AddWithValue("id", ticketId); await change.ExecuteNonQueryAsync();
            Assert.False(await repository.TryAdmitAsync(connection, ticketId, 1, "A"));
        }
        using var active = new NpgsqlCommand("UPDATE tickets SET status='Active' WHERE ticket_id=@id", connection);
        active.Parameters.AddWithValue("id", ticketId); await active.ExecuteNonQueryAsync();
        Assert.True(await repository.TryAdmitAsync(connection, ticketId, 1, "A"));
        Assert.False(await repository.TryAdmitAsync(connection, ticketId, 1, "A"));
    }

    [RefundPostgresFact]
    public async Task RetriedInventoryDeliveryDecrementsCountersExactlyOnce()
    {
        using var database = new Database();
        await using (var connection = new NpgsqlConnection(database.ConnectionString))
        {
            await connection.OpenAsync(); using var schema = new NpgsqlCommand("""
                CREATE TABLE events(event_id integer PRIMARY KEY, sold_tickets integer, is_deleted boolean DEFAULT false, updated_at timestamptz);
                CREATE TABLE ticket_types(ticket_type_id integer PRIMARY KEY, event_id integer, sold_quantity integer, is_deleted boolean DEFAULT false, updated_at timestamptz);
                CREATE TABLE ticket_inventory_releases(release_key varchar(100) PRIMARY KEY, event_id integer, ticket_type_id integer, quantity integer);
                INSERT INTO events(event_id,sold_tickets) VALUES(12,3);
                INSERT INTO ticket_types(ticket_type_id,event_id,sold_quantity) VALUES(9,12,3);
                """, connection); await schema.ExecuteNonQueryAsync();
        }
        // Distinct contexts exercise the unique delivery marker under concurrent retries.
        async Task<bool> Release()
        {
            await using var db = new EventAPI.Data.EventDbContext(new DbContextOptionsBuilder<EventAPI.Data.EventDbContext>().UseNpgsql(database.ConnectionString).Options);
            return await new EventAPI.Repositories.EventRepository(db).ReleaseReturnedTicketOnceAsync(12, 9, 1, "ticket-123");
        }
        Assert.All(await Task.WhenAll(Release(), Release()), Assert.True);
        await using var verify = new NpgsqlConnection(database.ConnectionString); await verify.OpenAsync();
        using var count = new NpgsqlCommand("SELECT sold_quantity FROM ticket_types WHERE ticket_type_id=9", verify);
        Assert.Equal(2, Convert.ToInt32(await count.ExecuteScalarAsync()));
    }


    [RefundPostgresFact]
    public async Task LateCancellationPaymentQueuesARefundWithoutSellingOrEmailingAdmission()
    {
        using var database = new Database(); await using var db = database.Tickets(); await db.Database.EnsureCreatedAsync();
        var order = new Order
        {
            CustomerId = 7,
            EventId = 12,
            Status = "Pending",
            FinalAmount = 1_000,
            TotalAmount = 1_000,
            OrderDate = DateTime.UtcNow.AddHours(-1),
            StartsAt = DateTime.UtcNow.AddDays(10)
        };
        order.OrderDetails.Add(new() { TicketTypeId = 9, TicketTypeName = "Seated", Quantity = 1, UnitPrice = 1_000 });
        order.OrderAttendees.Add(new() { TicketTypeId = 9, FullName = "Test attendee" });
        db.Add(order); await db.SaveChangesAsync();
        await new EventChangeService(db).ApplyAsync(new(0, 12, "Cancel", null, null, 1, "Event cancelled", "Refund test", "refund-test"), default);
        var events = new Mock<IEventApiClient>(); var emails = new Mock<IEmailService>();
        var service = new OrderService(db, events.Object, Mock.Of<IHoldService>(), Mock.Of<IHttpClientFactory>(),
            new OrderRepository(db), NullLogger<HoldService>.Instance, emails.Object, new TicketRepository(db),
            Mock.Of<IPaymentAPIClient>(), Mock.Of<IStatusHistoryService>());
        await service.ConfirmPaymentAsync(order.OrderId, 1_000, "LATE-PAYMENT");
        await service.ConfirmPaymentAsync(order.OrderId, 1_000, "LATE-PAYMENT");
        Assert.Equal("Cancelled", order.Status);
        Assert.Equal("Cancelled", Assert.Single(await db.Tickets.ToListAsync()).Status);
        Assert.True(Assert.Single(await db.TicketQrTokens.ToListAsync()).IsRevoked);
        events.Verify(e => e.GetRefundTiersAsync(It.IsAny<int>()), Times.Never);
        emails.Verify(e => e.SendPaymentSuccessAsync(It.IsAny<Order>(), It.IsAny<List<Ticket>>()), Times.Never);
    }
}
