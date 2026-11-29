using System;
using System.Collections.Generic;
using Microsoft.EntityFrameworkCore;

namespace TicketAPI.Models;

public partial class TicketDbContext : DbContext
{
    public TicketDbContext()
    {
    }

    public TicketDbContext(DbContextOptions<TicketDbContext> options)
        : base(options)
    {
    }

    public virtual DbSet<Order> Orders { get; set; }

    public virtual DbSet<OrderAttendee> OrderAttendees { get; set; }

    public virtual DbSet<OrderDetail> OrderDetails { get; set; }

    public virtual DbSet<Ticket> Tickets { get; set; }

    public virtual DbSet<TicketQrToken> TicketQrTokens { get; set; }

    public virtual DbSet<TicketReturnRequest> TicketReturnRequests { get; set; }

    public virtual DbSet<StatusHistory> StatusHistories { get; set; }

    public virtual DbSet<TicketReconciliation> TicketReconciliations { get; set; }

    public virtual DbSet<TicketRevocation> TicketRevocations { get; set; }

    public virtual DbSet<TicketReissue> TicketReissues { get; set; }

    protected override void OnConfiguring(DbContextOptionsBuilder optionsBuilder)
    {
        // Khi chay qua DI, Program.cs la nguon connection string duy nhat.
        // Khong hardcode password hoac connection string trong C#.
        if (!optionsBuilder.IsConfigured)
        {
            var fallback = Environment.GetEnvironmentVariable("CONCERTSHIELD_TEST_POSTGRES")
                ?? Environment.GetEnvironmentVariable("ConnectionStrings__DefaultConnection");
            if (!string.IsNullOrEmpty(fallback))
            {
                optionsBuilder.UseNpgsql(fallback);
            }
        }
    }

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<Ticket>().Property(t => t.Status).IsConcurrencyToken();

        modelBuilder.Entity<AppliedEventChange>(b =>
        {
            b.ToTable("applied_event_changes"); b.HasKey(x => x.ChangeId);
            b.HasIndex(x => new { x.EventId, x.ScheduleVersion }).IsUnique();
            foreach (var p in typeof(AppliedEventChange).GetProperties()) b.Property(p.Name).HasColumnName(System.Text.RegularExpressions.Regex.Replace(p.Name, "([a-z0-9])([A-Z])", "$1_$2").ToLowerInvariant());
            b.Property(x => x.ChangeId).ValueGeneratedNever();
        });
        modelBuilder.Entity<AffectedTicket>(b =>
        {
            b.ToTable("affected_tickets"); b.HasKey(x => x.Id);
            foreach (var p in typeof(AffectedTicket).GetProperties()) b.Property(p.Name).HasColumnName(System.Text.RegularExpressions.Regex.Replace(p.Name, "([a-z0-9])([A-Z])", "$1_$2").ToLowerInvariant());
            b.Property(x => x.Id).UseIdentityAlwaysColumn();
            b.HasIndex(x => new { x.ChangeId, x.TicketId }).IsUnique();
            b.HasOne<AppliedEventChange>().WithMany().HasForeignKey(x => x.ChangeId);
            b.HasOne<Ticket>().WithMany().HasForeignKey(x => x.TicketId);
        });

        modelBuilder.Entity<Order>(entity =>
        {
            entity.HasKey(e => e.OrderId).HasName("orders_pkey");

            entity.ToTable("orders");
            entity.Property(e => e.RefundPolicyJson).HasColumnName("refund_policy_json").HasColumnType("jsonb");
            entity.Property(e => e.RefundState).HasColumnName("refund_state").HasMaxLength(30).HasDefaultValue("None");

            entity.HasIndex(e => e.CustomerId, "ix_orders_customer_id");

            entity.HasIndex(e => e.EventId, "ix_orders_event_id");

            entity.HasIndex(e => e.Status, "ix_orders_status");

            entity.Property(e => e.OrderId)
                .UseIdentityAlwaysColumn()
                .HasColumnName("order_id");
            entity.Property(e => e.CustomerId).HasColumnName("customer_id");
            entity.Property(e => e.DeletedAt).HasColumnName("deleted_at");
            entity.Property(e => e.DeletedBy).HasColumnName("deleted_by");
            entity.Property(e => e.DiscountAmount)
                .HasDefaultValue(0L)
                .HasColumnName("discount_amount");
            entity.Property(e => e.Email)
                .HasMaxLength(255)
                .HasColumnName("email");
            entity.Property(e => e.EndsAt).HasColumnName("ends_at");
            entity.Property(e => e.EventId).HasColumnName("event_id");
            entity.Property(e => e.EventName).HasColumnName("event_name");
            entity.Property(e => e.ExpiresAt).HasColumnName("expires_at");
            entity.Property(e => e.FinalAmount).HasColumnName("final_amount");
            entity.Property(e => e.FullName)
                .HasMaxLength(255)
                .HasColumnName("full_name");
            entity.Property(e => e.HoldToken)
                .HasMaxLength(255)
                .HasColumnName("hold_token");
            entity.Property(e => e.IsDeleted)
                .HasDefaultValue(false)
                .HasColumnName("is_deleted");
            entity.Property(e => e.OrderDate)
                .HasDefaultValueSql("now()")
                .HasColumnName("order_date");
            entity.Property(e => e.PaymentGatewayRef)
                .HasMaxLength(255)
                .HasColumnName("payment_gateway_ref");
            entity.Property(e => e.PaymentMethod)
                .HasMaxLength(50)
                .HasColumnName("payment_method");
            entity.Property(e => e.Phone)
                .HasMaxLength(50)
                .HasColumnName("phone");
            entity.Property(e => e.PosterUrl).HasColumnName("poster_url");
            entity.Property(e => e.QueueSessionId).HasColumnName("queue_session_id");
            entity.Property(e => e.StartsAt).HasColumnName("starts_at");
            entity.Property(e => e.Status)
                .HasMaxLength(20)
                .HasDefaultValueSql("'Pending'::character varying")
                .HasColumnName("status");
            entity.Property(e => e.TotalAmount).HasColumnName("total_amount");
            entity.Property(e => e.VoucherId).HasColumnName("voucher_id");
        });

        modelBuilder.Entity<OrderAttendee>(entity =>
        {
            entity.HasKey(e => e.AttendeeId).HasName("order_attendees_pkey");

            entity.ToTable("order_attendees");

            entity.HasIndex(e => e.OrderId, "ix_order_attendees_order_id");

            entity.Property(e => e.AttendeeId)
                .UseIdentityAlwaysColumn()
                .HasColumnName("attendee_id");
            entity.Property(e => e.CitizenId)
                .HasMaxLength(50)
                .HasColumnName("citizen_id");
            entity.Property(e => e.FullName)
                .HasMaxLength(255)
                .HasColumnName("full_name");
            entity.Property(e => e.IsPrimaryBuyer)
                .HasDefaultValue(false)
                .HasColumnName("is_primary_buyer");
            entity.Property(e => e.OrderId).HasColumnName("order_id");
            entity.Property(e => e.Phone)
                .HasMaxLength(50)
                .HasColumnName("phone");
            entity.Property(e => e.SeatId).HasColumnName("seat_id");
            entity.Property(e => e.TicketTypeId).HasColumnName("ticket_type_id");

            entity.HasOne(d => d.Order).WithMany(p => p.OrderAttendees)
                .HasForeignKey(d => d.OrderId)
                .HasConstraintName("fk_order_attendees_order");
        });

        modelBuilder.Entity<OrderDetail>(entity =>
        {
            entity.HasKey(e => e.OrderDetailId).HasName("order_details_pkey");

            entity.ToTable("order_details");

            entity.HasIndex(e => e.OrderId, "ix_order_details_order_id");

            entity.Property(e => e.OrderDetailId)
                .UseIdentityAlwaysColumn()
                .HasColumnName("order_detail_id");
            entity.Property(e => e.OrderId).HasColumnName("order_id");
            entity.Property(e => e.Quantity).HasColumnName("quantity");
            entity.Property(e => e.SeatIds)
                .HasColumnType("jsonb")
                .HasColumnName("seat_ids");
            entity.Property(e => e.TicketTypeId).HasColumnName("ticket_type_id");
            entity.Property(e => e.TicketTypeName)
                .HasMaxLength(100)
                .HasColumnName("ticket_type_name");
            entity.Property(e => e.UnitPrice).HasColumnName("unit_price");

            entity.HasOne(d => d.Order).WithMany(p => p.OrderDetails)
                .HasForeignKey(d => d.OrderId)
                .HasConstraintName("fk_order_details_order");
        });

        modelBuilder.Entity<Ticket>(entity =>
        {
            entity.HasKey(e => e.TicketId).HasName("tickets_pkey");

            entity.ToTable("tickets");

            entity.HasIndex(e => e.EventId, "ix_tickets_event_id");

            entity.HasIndex(e => e.OrderId, "ix_tickets_order_id");

            entity.HasIndex(e => e.OwnerUserId, "ix_tickets_owner_user_id");

            entity.HasIndex(e => e.TicketTypeId, "ix_tickets_ticket_type_id");

            entity.HasIndex(e => e.TicketCode, "tickets_ticket_code_key").IsUnique();

            entity.HasIndex(e => e.SeatId, "uq_tickets_seat_active")
                .IsUnique()
                .HasFilter("((seat_id IS NOT NULL) AND ((status)::text = 'Active'::text) AND (is_deleted = false))");

            entity.Property(e => e.TicketId)
                .UseIdentityAlwaysColumn()
                .HasColumnName("ticket_id");
            entity.Property(e => e.CheckedInAt).HasColumnName("checked_in_at");
            entity.Property(e => e.CheckedInBy).HasColumnName("checked_in_by");
            entity.Property(e => e.CheckedInGate).HasColumnName("checked_in_gate").HasMaxLength(100);
            entity.Property(e => e.GateId).HasColumnName("gate_id").HasMaxLength(50);
            entity.Property(e => e.LastExitAt).HasColumnName("last_exit_at");
            entity.Property(e => e.IsInside).HasColumnName("is_inside").HasDefaultValue(false);
            entity.Property(e => e.ReEntryCount).HasColumnName("re_entry_count").HasDefaultValue(0);
            entity.Property(e => e.DeletedAt).HasColumnName("deleted_at");
            entity.Property(e => e.DeletedBy).HasColumnName("deleted_by");
            entity.Property(e => e.EventId).HasColumnName("event_id");
            entity.Property(e => e.IsDeleted)
                .HasDefaultValue(false)
                .HasColumnName("is_deleted");
            entity.Property(e => e.OrderId).HasColumnName("order_id");
            entity.Property(e => e.OwnerName)
                .HasMaxLength(100)
                .HasColumnName("owner_name");
            entity.Property(e => e.OwnerUserId).HasColumnName("owner_user_id");
            entity.Property(e => e.SeatId).HasColumnName("seat_id");
            entity.Property(e => e.Status)
                .HasMaxLength(20)
                .HasDefaultValueSql("'Active'::character varying")
                .HasColumnName("status");
            entity.Property(e => e.TicketCode)
                .HasDefaultValueSql("gen_random_uuid()")
                .HasColumnName("ticket_code");
            entity.Property(e => e.TicketTypeId).HasColumnName("ticket_type_id");
            entity.Property(e => e.TicketTypeName)
                .HasMaxLength(100)
                .HasColumnName("ticket_type_name");

            entity.HasOne(d => d.Order).WithMany(p => p.Tickets)
                .HasForeignKey(d => d.OrderId)
                .HasConstraintName("fk_tickets_order");

            entity.Property(e => e.OrderAttendeeId)
                .HasColumnName("order_attendee_id");

            entity.HasIndex(e => e.OrderAttendeeId, "uq_tickets_order_attendee")
                .IsUnique()
                .HasFilter("(order_attendee_id IS NOT NULL)");

            entity.HasOne(e => e.OrderAttendee)
                .WithMany(e => e.Tickets)
                .HasForeignKey(e => e.OrderAttendeeId)
                .OnDelete(DeleteBehavior.Restrict)
                .HasConstraintName("fk_tickets_order_attendee");
        });

        modelBuilder.Entity<TicketQrToken>(entity =>
        {
            entity.HasKey(e => e.TicketQrTokenId).HasName("ticket_qr_tokens_pkey");

            entity.ToTable("ticket_qr_tokens");

            entity.HasIndex(e => e.QrToken, "ix_ticket_qr_tokens_qr");

            entity.HasIndex(e => e.TicketId, "ix_ticket_qr_tokens_ticket_active").HasFilter("(is_revoked = false)");

            entity.HasIndex(e => e.QrToken, "ticket_qr_tokens_qr_token_key").IsUnique();

            entity.Property(e => e.TicketQrTokenId)
                .UseIdentityAlwaysColumn()
                .HasColumnName("ticket_qr_token_id");
            entity.Property(e => e.ExpiresAt).HasColumnName("expires_at");
            entity.Property(e => e.IsRevoked)
                .HasDefaultValue(false)
                .HasColumnName("is_revoked");
            entity.Property(e => e.IsUsed)
                .HasDefaultValue(false)
                .HasColumnName("is_used");
            entity.Property(e => e.IssuedAt)
                .HasDefaultValueSql("now()")
                .HasColumnName("issued_at");
            entity.Property(e => e.QrToken)
                .HasMaxLength(200)
                .HasColumnName("qr_token");
            entity.Property(e => e.RevokedAt).HasColumnName("revoked_at");
            entity.Property(e => e.TicketId).HasColumnName("ticket_id");
            entity.Property(e => e.UsedAt).HasColumnName("used_at");

            entity.HasOne(d => d.Ticket).WithMany(p => p.TicketQrTokens)
                .HasForeignKey(d => d.TicketId)
                .HasConstraintName("fk_ticket_qr_tokens_ticket");
        });

        modelBuilder.Entity<TicketReturnRequest>(entity =>
        {
            entity.HasKey(e => e.TicketReturnRequestId).HasName("ticket_return_requests_pkey");

            entity.ToTable("ticket_return_requests");

            entity.HasIndex(e => new { e.RequesterUserId, e.CreatedAt }, "ix_ticket_return_requests_requester");

            entity.HasIndex(e => e.TicketId, "uq_ticket_return_requests_open")
                .IsUnique()
                .HasFilter("((status)::text = 'Pending'::text)");

            entity.Property(e => e.TicketReturnRequestId)
                .UseIdentityAlwaysColumn()
                .HasColumnName("ticket_return_request_id");
            entity.Property(e => e.TicketId).HasColumnName("ticket_id");
            entity.Property(e => e.OrderId).HasColumnName("order_id");
            entity.Property(e => e.EventId).HasColumnName("event_id");
            entity.Property(e => e.RequesterUserId).HasColumnName("requester_user_id");
            entity.Property(e => e.Reason).HasMaxLength(500).HasColumnName("reason");
            entity.Property(e => e.Status)
                .HasMaxLength(40)
                .HasDefaultValueSql("'Pending'::character varying")
                .HasColumnName("status");
            entity.Property(e => e.RefundAmount).HasColumnName("refund_amount");
            entity.Property(e => e.CreatedAt).HasColumnName("created_at");
            entity.Property(e => e.UpdatedAt).HasColumnName("updated_at");
            entity.Property(e => e.CancelledAt).HasColumnName("cancelled_at");
            entity.Property(e => e.ReviewedBy).HasColumnName("reviewed_by");
            entity.Property(e => e.ReviewedAt).HasColumnName("reviewed_at");
            entity.Property(e => e.ReviewNote).HasMaxLength(500).HasColumnName("review_note");
            entity.Property(e => e.RefundedAt).HasColumnName("refunded_at");
            entity.Property(e => e.RefundReference).HasMaxLength(100).HasColumnName("refund_reference");
            entity.Property(e => e.RefundError).HasMaxLength(500).HasColumnName("refund_error");
            // These lengths match the live columns. They used to be 200/50 here while the
            // live table held 100/30, so a long account name passed EF validation and then
            // failed at the database with a 22001 truncation error.
            entity.Property(e => e.BankAccountName).HasMaxLength(100).HasColumnName("bank_account_name");
            entity.Property(e => e.BankAccountNumber).HasMaxLength(30).HasColumnName("bank_account_number");
            entity.Property(e => e.BankName).HasMaxLength(100).HasColumnName("bank_name");
            entity.Property(e => e.ManualRefundReference).HasMaxLength(100).HasColumnName("manual_refund_reference");
            entity.Property(e => e.ManualRefundProcessedBy).HasColumnName("manual_refund_processed_by");
            entity.Property(e => e.ManualRefundProcessedAt).HasColumnName("manual_refund_processed_at");
            entity.Property(e => e.ProofUrl).HasColumnName("proof_url");
            entity.Property(e => e.BankVerificationJson).HasColumnName("bank_verification_json").HasColumnType("jsonb");
            entity.Property(e => e.ExecutionMode).HasMaxLength(30).HasColumnName("execution_mode").HasDefaultValue("Manual");
            entity.Property(e => e.PayoutClaimedBy).HasColumnName("payout_claimed_by");
            entity.Property(e => e.PayoutClaimedAt).HasColumnName("payout_claimed_at");

            entity.HasOne(d => d.Ticket).WithMany()
                .HasForeignKey(d => d.TicketId)
                .HasConstraintName("fk_ticket_return_requests_ticket");
        });

        OnModelCreatingPartial(modelBuilder);

        modelBuilder.Entity<StatusHistory>(entity =>
        {
            entity.HasKey(e => e.StatusHistoryId)
                .HasName("status_histories_pkey");

            entity.ToTable("status_histories");

            entity.Property(e => e.StatusHistoryId)
                .HasColumnName("status_history_id");

            entity.Property(e => e.TargetType)
                .HasMaxLength(30)
                .HasColumnName("target_type");

            entity.Property(e => e.TargetId)
                .HasColumnName("target_id");

            entity.Property(e => e.EventId)
                .HasColumnName("event_id");

            entity.Property(e => e.OrderId)
                .HasColumnName("order_id");

            entity.Property(e => e.TicketId)
                .HasColumnName("ticket_id");

            entity.Property(e => e.TicketTypeId)
                .HasColumnName("ticket_type_id");

            entity.Property(e => e.SeatId)
                .HasColumnName("seat_id");

            entity.Property(e => e.HoldId)
                .HasMaxLength(255)
                .HasColumnName("hold_id");

            entity.Property(e => e.CustomerId)
                .HasColumnName("customer_id");

            entity.Property(e => e.Action)
                .HasMaxLength(50)
                .HasColumnName("action");

            entity.Property(e => e.OldStatus)
                .HasMaxLength(30)
                .HasColumnName("old_status");

            entity.Property(e => e.NewStatus)
                .HasMaxLength(30)
                .HasColumnName("new_status");

            entity.Property(e => e.Quantity)
                .HasColumnName("quantity");

            entity.Property(e => e.ActorUserId)
                .HasColumnName("actor_user_id");

            entity.Property(e => e.ActorRole)
                .HasMaxLength(30)
                .HasColumnName("actor_role");

            entity.Property(e => e.Reason)
                .HasColumnName("reason");

            entity.Property(e => e.CreatedAt)
                .HasColumnName("created_at")
                .HasDefaultValueSql("now()");

            entity.Property(e => e.Metadata)
                .HasColumnType("jsonb")
                .HasColumnName("metadata")
                .HasDefaultValueSql("'{}'::jsonb");

            entity.HasIndex(e => new { e.CustomerId, e.CreatedAt })
                .HasDatabaseName("ix_status_histories_customer_created");

            entity.HasIndex(e => new { e.EventId, e.CreatedAt })
                .HasDatabaseName("ix_status_histories_event_created");

            entity.HasIndex(e => new { e.TargetType, e.TargetId, e.CreatedAt })
                .HasDatabaseName("ix_status_histories_target_created");

            entity.HasIndex(e => new { e.OrderId, e.CreatedAt })
                .HasDatabaseName("ix_status_histories_order_created");

            entity.HasIndex(e => new { e.TicketId, e.CreatedAt })
                .HasDatabaseName("ix_status_histories_ticket_created");

            entity.HasOne<Order>()
                .WithMany()
                .HasForeignKey(e => e.OrderId)
                .OnDelete(DeleteBehavior.Restrict);

            entity.HasOne<Ticket>()
                .WithMany()
                .HasForeignKey(e => e.TicketId)
                .OnDelete(DeleteBehavior.Restrict);
        });

        modelBuilder.Entity<TicketReconciliation>(entity =>
        {
            entity.HasKey(e => e.ReconciliationId);
            entity.ToTable("ticket_reconciliations");
            entity.Property(e => e.ReconciliationId).HasColumnName("reconciliation_id").ValueGeneratedOnAdd();
            entity.Property(e => e.EventId).HasColumnName("event_id");
            entity.Property(e => e.EventTitle).HasMaxLength(255).HasColumnName("event_title");
            entity.Property(e => e.AdminId).HasColumnName("admin_id");
            entity.Property(e => e.AdminName).HasMaxLength(100).HasColumnName("admin_name");
            entity.Property(e => e.TotalTicketsRevoked).HasColumnName("total_tickets_revoked");
            entity.Property(e => e.ReasonType).HasMaxLength(50).HasColumnName("reason_type");
            entity.Property(e => e.Notes).HasColumnName("notes");
            entity.Property(e => e.CreatedAt).HasColumnName("created_at");
            entity.Property(e => e.RefundStatus).HasMaxLength(50).HasDefaultValue("QUEUED").HasColumnName("refund_status");
        });

        modelBuilder.Entity<TicketRevocation>(entity =>
        {
            entity.HasKey(e => e.RevocationId);
            entity.ToTable("ticket_revocations");
            entity.Property(e => e.RevocationId).HasColumnName("revocation_id").ValueGeneratedOnAdd();
            entity.Property(e => e.TicketCode).HasMaxLength(100).HasColumnName("ticket_code");
            entity.Property(e => e.EventId).HasColumnName("event_id");
            entity.Property(e => e.EventTitle).HasMaxLength(255).HasColumnName("event_title");
            entity.Property(e => e.RevokedByAdminId).HasColumnName("revoked_by_admin_id");
            entity.Property(e => e.RevokedByName).HasMaxLength(100).HasColumnName("revoked_by_name");
            entity.Property(e => e.RevokedAt).HasColumnName("revoked_at");
            entity.Property(e => e.ReasonType).HasMaxLength(50).HasColumnName("reason_type");
            entity.Property(e => e.ReasonNote).HasColumnName("reason_note");
            entity.Property(e => e.ReconciliationId).HasColumnName("reconciliation_id");
            entity.Property(e => e.IsBulk).HasDefaultValue(false).HasColumnName("is_bulk");
            entity.Property(e => e.RefundQueued).HasDefaultValue(true).HasColumnName("refund_queued");
            entity.Property(e => e.NotificationSent).HasDefaultValue(true).HasColumnName("notification_sent");
            entity.Property(e => e.SeatOrZone).HasMaxLength(100).HasColumnName("seat_or_zone");
            entity.Property(e => e.CustomerName).HasMaxLength(100).HasColumnName("customer_name");

            entity.HasOne(e => e.Reconciliation)
                .WithMany(r => r.Revocations)
                .HasForeignKey(e => e.ReconciliationId)
                .OnDelete(DeleteBehavior.SetNull);
        });

        modelBuilder.Entity<TicketReissue>(entity =>
        {
            entity.HasKey(e => e.ReissueId);
            entity.ToTable("ticket_reissues");
            entity.Property(e => e.ReissueId).HasColumnName("reissue_id").ValueGeneratedOnAdd();
            entity.Property(e => e.OldTicketCode).HasMaxLength(100).HasColumnName("old_ticket_code");
            entity.Property(e => e.NewTicketCode).HasMaxLength(100).HasColumnName("new_ticket_code");
            entity.Property(e => e.EventId).HasColumnName("event_id");
            entity.Property(e => e.EventTitle).HasMaxLength(255).HasColumnName("event_title");
            entity.Property(e => e.ReissuedByAdminId).HasColumnName("reissued_by_admin_id");
            entity.Property(e => e.ReissuedByName).HasMaxLength(100).HasColumnName("reissued_by_name");
            entity.Property(e => e.ReissuedAt).HasColumnName("reissued_at");
            entity.Property(e => e.Reason).HasMaxLength(255).HasColumnName("reason");
            entity.Property(e => e.CustomerName).HasMaxLength(100).HasColumnName("customer_name");
            entity.Property(e => e.CustomerEmail).HasMaxLength(100).HasColumnName("customer_email");
            entity.Property(e => e.SeatOrZone).HasMaxLength(100).HasColumnName("seat_or_zone");
            entity.Property(e => e.DynamicQrStatus).HasMaxLength(50).HasDefaultValue("ACTIVE").HasColumnName("dynamic_qr_status");
        });
    }

    partial void OnModelCreatingPartial(ModelBuilder modelBuilder);
}
