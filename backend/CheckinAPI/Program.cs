using System.Text;
using CheckinAPI.API;
using CheckinAPI.Data;
using CheckinAPI.Hubs;
using CheckinAPI.Repositories;
using CheckinAPI.Services;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.EntityFrameworkCore;
using Microsoft.IdentityModel.Tokens;

var builder = WebApplication.CreateBuilder(args);

// Add services to the container
builder.Services.AddControllers(options =>
{
    options.SuppressImplicitRequiredAttributeForNonNullableReferenceTypes = true;
});
builder.Services.AddSignalR();
builder.Services.AddEndpointsApiExplorer();
builder.Services.AddSwaggerGen();

// Configure EF Core DbContext
builder.Services.AddDbContext<CheckinDbContext>(options =>
    options.UseNpgsql(builder.Configuration.GetConnectionString("DefaultConnection")
        ?? "Host=localhost;Port=5432;Database=ticket_db;Username=postgres;Password=123456"));

// Register EventApiClient
builder.Services.AddHttpClient<IEventApiClient, EventApiClient>(client =>
{
    var eventApiUrl = builder.Configuration["ApiSettings:EventApiUrl"] ?? "https://localhost:7289/";
    client.BaseAddress = new Uri(eventApiUrl);
    var key = builder.Configuration["InternalApiKey"] ?? "dev_internal_shared_secret_key_2026";
    client.DefaultRequestHeaders.Add("X-Internal-Api-Key", key);
});

// Register Repositories and Services
builder.Services.AddScoped<ICheckinRepository, CheckinRepository>();
builder.Services.AddScoped<ITicketAdmissionRepository, TicketAdmissionRepository>();
builder.Services.AddScoped<ICheckinMonitorService, CheckinMonitorService>();
builder.Services.AddScoped<IOfflineCheckinService, OfflineCheckinService>();

// CORS Configuration
builder.Services.AddCors(options =>
{
    options.AddPolicy("AllowFrontend", policy =>
    {
        policy.WithOrigins(
                "http://localhost:5173",
                "https://localhost:5173",
                "http://localhost:3000",
                "https://localhost:3000",
                "https://localhost:7164",
                "http://localhost:5134"
              )
              .AllowAnyHeader()
              .AllowAnyMethod()
              .AllowCredentials();
    });
});

// JWT Authentication Configuration
var jwtSecret = builder.Configuration["Jwt:SecretKey"] ?? "SuperSecretKey_MustBe32CharsOrMore!@#";
var jwtIssuer = builder.Configuration["Jwt:Issuer"] ?? "AuthenticationAPI";
var jwtAudience = builder.Configuration["Jwt:Audience"] ?? "AuthenticationAPIUsers";

builder.Services.AddAuthentication(options =>
{
    options.DefaultAuthenticateScheme = JwtBearerDefaults.AuthenticationScheme;
    options.DefaultChallengeScheme = JwtBearerDefaults.AuthenticationScheme;
})
.AddJwtBearer(options =>
{
    options.RequireHttpsMetadata = false;
    options.SaveToken = true;
    options.TokenValidationParameters = new TokenValidationParameters
    {
        ValidateIssuerSigningKey = true,
        IssuerSigningKey = new SymmetricSecurityKey(Encoding.UTF8.GetBytes(jwtSecret)),
        ValidateIssuer = false,
        ValidIssuer = jwtIssuer,
        ValidateAudience = false,
        ValidAudience = jwtAudience,
        ClockSkew = TimeSpan.FromMinutes(5)
    };

    // SignalR (CheckinHub) cannot send an Authorization header from the browser,
    // so accept the token from the query string on hub connections only.
    options.Events = new JwtBearerEvents
    {
        OnMessageReceived = context =>
        {
            var accessToken = context.Request.Query["access_token"];
            var path = context.HttpContext.Request.Path;
            if (!string.IsNullOrEmpty(accessToken) && path.StartsWithSegments("/hubs"))
            {
                context.Token = accessToken;
            }
            return Task.CompletedTask;
        }
    };
});

builder.Services.AddHttpClient<IAuditLogClient, AuditLogClient>(client =>
{
    client.BaseAddress = new Uri(builder.Configuration["AdminApi:BaseUrl"] ?? "https://localhost:7076");
    client.DefaultRequestHeaders.Add("X-Internal-Api-Key", builder.Configuration["InternalApi:Key"]);
});

var app = builder.Build();

// Configure HTTP pipeline
if (app.Environment.IsDevelopment())
{
    app.UseSwagger();
    app.UseSwaggerUI(c =>
    {
        c.SwaggerEndpoint("/swagger/v1/swagger.json", "CheckinAPI v1");
    });
}

// In development allow HTTP directly without forced redirect to prevent cert issues
if (!app.Environment.IsDevelopment())
{
    app.UseHttpsRedirection();
}

app.UseCors("AllowFrontend");
app.UseAuthentication();
app.UseAuthorization();

// Auto-create / migrate tables needed for Checkin Logs and Offline Sync Conflicts
using (var scope = app.Services.CreateScope())
{
    try
    {
        var db = scope.ServiceProvider.GetRequiredService<CheckinDbContext>();
        db.Database.ExecuteSqlRaw(@"
            CREATE TABLE IF NOT EXISTS public.checkin_logs (
                log_id SERIAL PRIMARY KEY,
                ticket_code VARCHAR(100),
                customer_name VARCHAR(100),
                zone_name VARCHAR(100),
                gate_id VARCHAR(50),
                gate_name VARCHAR(100),
                scan_method VARCHAR(50),
                status VARCHAR(50),
                staff_user_id INTEGER,
                event_id INTEGER NOT NULL DEFAULT 1,
                scanned_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                scan_time TIMESTAMPTZ NOT NULL DEFAULT NOW()
            );
            CREATE INDEX IF NOT EXISTS ix_checkin_logs_event_id ON public.checkin_logs(event_id);
            CREATE INDEX IF NOT EXISTS ix_checkin_logs_scanned_at ON public.checkin_logs(scanned_at);

            CREATE TABLE IF NOT EXISTS public.offline_sync_conflicts (
                conflict_id VARCHAR(100) PRIMARY KEY,
                event_id INTEGER NOT NULL DEFAULT 1,
                ticket_code VARCHAR(100),
                attendee_name VARCHAR(100),
                zone_name VARCHAR(100),
                seat_number VARCHAR(100),
                earlier_scanned_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                earlier_gate_id VARCHAR(50),
                earlier_gate_name VARCHAR(100),
                earlier_staff_name VARCHAR(100),
                earlier_method VARCHAR(50),
                duplicate_scanned_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                duplicate_gate_id VARCHAR(50),
                duplicate_gate_name VARCHAR(100),
                duplicate_staff_name VARCHAR(100),
                duplicate_method VARCHAR(50),
                status VARCHAR(50) NOT NULL DEFAULT 'PENDING_REVIEW',
                resolution_action VARCHAR(50),
                resolution_notes TEXT,
                resolved_by_user_id INTEGER,
                resolved_by_name VARCHAR(100),
                resolved_at TIMESTAMPTZ
            );
            ALTER TABLE public.offline_sync_conflicts ADD COLUMN IF NOT EXISTS ticket_code VARCHAR(100);
            ALTER TABLE public.offline_sync_conflicts ADD COLUMN IF NOT EXISTS attendee_name VARCHAR(100);
            ALTER TABLE public.offline_sync_conflicts ADD COLUMN IF NOT EXISTS zone_name VARCHAR(100);
            ALTER TABLE public.offline_sync_conflicts ADD COLUMN IF NOT EXISTS seat_number VARCHAR(100);
            ALTER TABLE public.offline_sync_conflicts ADD COLUMN IF NOT EXISTS earlier_scanned_at TIMESTAMPTZ DEFAULT NOW();
            ALTER TABLE public.offline_sync_conflicts ADD COLUMN IF NOT EXISTS earlier_gate_id VARCHAR(50);
            ALTER TABLE public.offline_sync_conflicts ADD COLUMN IF NOT EXISTS earlier_gate_name VARCHAR(100);
            ALTER TABLE public.offline_sync_conflicts ADD COLUMN IF NOT EXISTS earlier_staff_name VARCHAR(100);
            ALTER TABLE public.offline_sync_conflicts ADD COLUMN IF NOT EXISTS earlier_method VARCHAR(50);
            ALTER TABLE public.offline_sync_conflicts ADD COLUMN IF NOT EXISTS duplicate_scanned_at TIMESTAMPTZ DEFAULT NOW();
            ALTER TABLE public.offline_sync_conflicts ADD COLUMN IF NOT EXISTS duplicate_gate_id VARCHAR(50);
            ALTER TABLE public.offline_sync_conflicts ADD COLUMN IF NOT EXISTS duplicate_gate_name VARCHAR(100);
            ALTER TABLE public.offline_sync_conflicts ADD COLUMN IF NOT EXISTS duplicate_staff_name VARCHAR(100);
            ALTER TABLE public.offline_sync_conflicts ADD COLUMN IF NOT EXISTS duplicate_method VARCHAR(50);
            ALTER TABLE public.offline_sync_conflicts ADD COLUMN IF NOT EXISTS resolution_action VARCHAR(50);
            ALTER TABLE public.offline_sync_conflicts ADD COLUMN IF NOT EXISTS resolution_notes TEXT;
            ALTER TABLE public.offline_sync_conflicts ADD COLUMN IF NOT EXISTS resolved_by_user_id INTEGER;
            ALTER TABLE public.offline_sync_conflicts ADD COLUMN IF NOT EXISTS resolved_by_name VARCHAR(100);
            ALTER TABLE public.offline_sync_conflicts ADD COLUMN IF NOT EXISTS resolved_at TIMESTAMPTZ;
            CREATE INDEX IF NOT EXISTS ix_offline_sync_conflicts_event_status ON public.offline_sync_conflicts(event_id, status);
        ");
    }
    catch
    {
        // Ignore DB connection issues during offline builds or test runs
    }
}

app.MapControllers();
app.MapHub<CheckinHub>("/hubs/checkin-monitor");

app.Run();
