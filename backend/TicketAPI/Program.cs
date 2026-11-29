using TicketAPI.Database;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.EntityFrameworkCore;
using Microsoft.IdentityModel.Tokens;
using StackExchange.Redis;
using System.Text;
using TicketAPI.API;
using TicketAPI.Models;
using TicketAPI.Repositories;
using TicketAPI.Services;
using TicketAPI.Services.TicketAPI.Services;
using TicketAPI.Risk;

var builder = WebApplication.CreateBuilder(args);
var connectionString =
    builder.Configuration.GetConnectionString("MyConnection");

builder.Services.AddDbContext<TicketDbContext>(options =>
    options.UseNpgsql(connectionString));

builder.Services.AddControllers();
builder.Services.AddHttpContextAccessor();

builder.Services.AddSingleton<IConnectionMultiplexer>(sp =>
{
    var configuration = builder.Configuration.GetConnectionString("RedisConnection");

    if (string.IsNullOrEmpty(configuration))
    {
        throw new InvalidOperationException("Missing RedisConnection configuration in appsettings.json.");
    }

    return ConnectionMultiplexer.Connect(configuration);
});

builder.Services.AddHttpClient<IEventApiClient, EventApiClient>(client =>
{
    var baseUrl = builder.Configuration["ApiSettings:EventApiUrl"] ?? "https://localhost:7289/"
        ?? throw new InvalidOperationException("EventApiUrl is missing.");

    var apiKey = builder.Configuration["InternalApiKey"]
        ?? throw new InvalidOperationException("EventAPI internal API key is missing.");

    client.BaseAddress = new Uri(baseUrl);
    client.DefaultRequestHeaders.Add("X-Internal-Api-Key", apiKey);
});

builder.Services.AddHttpClient<IPaymentAPIClient, PaymentAPIClient>(client =>

{
    var eventApiUrl = builder.Configuration["ApiSettings:PaymentApiUrl"] ?? "https://localhost:7084/";
    client.BaseAddress = new Uri(eventApiUrl);
    var paymentKey = builder.Configuration["InternalApiKey"];
    if (!string.IsNullOrEmpty(paymentKey)) client.DefaultRequestHeaders.Add("X-Internal-Api-Key", paymentKey);
});

builder.Services.AddScoped<IEventChangeRepository, EventChangeRepository>();
builder.Services.AddScoped<EventChangeService>(sp => new EventChangeService(sp.GetRequiredService<IEventChangeRepository>()));
builder.Services.AddScoped<TicketReturnNotifier>();
builder.Services.AddHttpClient<EventEligibilityClient>(client =>
{
    client.BaseAddress = new Uri(builder.Configuration["ApiSettings:EventApiUrl"] ?? "https://localhost:7289/");
    client.Timeout = TimeSpan.FromSeconds(15);
    var key = builder.Configuration["Governance:InternalApiKey"];
    if (!string.IsNullOrEmpty(key)) client.DefaultRequestHeaders.Add("X-Internal-Api-Key", key);
});
builder.Services.AddHttpClient<QueueAdmissionClient>(client =>
{
    client.BaseAddress = new Uri(builder.Configuration["ApiSettings:QueueApiUrl"] ?? "https://localhost:7310/");
    client.Timeout = TimeSpan.FromSeconds(10);
});
builder.Services.AddHostedService<TicketChangeNotificationWorker>();
builder.Services.AddHttpClient("ChangeNotification", client =>
{
    client.BaseAddress = new Uri(builder.Configuration["Governance:NotificationApi"] ?? "https://localhost:7197/");
    client.Timeout = TimeSpan.FromSeconds(15);
    var key = builder.Configuration["Governance:InternalApiKey"];
    if (!string.IsNullOrEmpty(key)) client.DefaultRequestHeaders.Add("X-Internal-Api-Key", key);
});
builder.Services.AddScoped<IHoldService, HoldService>();
builder.Services.AddScoped<IOrderService, OrderService>();
builder.Services.AddScoped<IOrderRepository, OrderRepository>();
builder.Services.AddScoped<IEmailService, EmailService>();
builder.Services.AddScoped<ITicketRepository, TicketRepository>();
builder.Services.AddScoped<ITicketReturnRepository, TicketReturnRepository>();
builder.Services.AddScoped<InventoryReleaseRepository>();
builder.Services.AddHostedService<InventoryReleaseWorker>();
builder.Services.AddScoped<ICancellationRefundRepository, CancellationRefundRepository>();
builder.Services.AddScoped<CancellationRefundService>();
builder.Services.AddScoped<ICheckinRepository, CheckinRepository>();
builder.Services.AddScoped<IReportRepository, ReportRepository>();
builder.Services.AddScoped<ITicketService, TicketService>();
// Explicit factories: these services keep DbContext overloads for the existing tests,
// which makes plain AddScoped registration ambiguous for the DI container.
builder.Services.AddScoped<ITicketReturnService>(sp => new TicketReturnService(
    sp.GetRequiredService<ITicketReturnRepository>(),
    sp.GetRequiredService<ILogger<TicketReturnService>>(),
    sp.GetRequiredService<IEventApiClient>(),
    sp.GetRequiredService<IConfiguration>(),
    sp.GetRequiredService<IPaymentAPIClient>(),
    sp.GetRequiredService<TicketReturnNotifier>()));
builder.Services.AddScoped<IRiskTicketRepository, RiskTicketRepository>();
builder.Services.AddScoped<IRiskTicketAdminService>(sp => new RiskTicketAdminService(
    sp.GetRequiredService<IRiskTicketRepository>(),
    sp.GetRequiredService<IEventApiClient>(),
    sp.GetRequiredService<IPaymentAPIClient>(),
    sp.GetRequiredService<IStatusHistoryService>(),
    sp.GetRequiredService<TicketReturnNotifier>(),
    sp.GetRequiredService<ILogger<RiskTicketAdminService>>()));
builder.Services.AddScoped<IReportService>(sp => new ReportService(
    sp.GetRequiredService<IReportRepository>(),
    sp.GetRequiredService<IEventApiClient>()));
builder.Services.AddScoped<ICheckinService>(sp => new CheckinService(
    sp.GetRequiredService<ICheckinRepository>(),
    sp.GetRequiredService<IEventApiClient>(),
    sp.GetRequiredService<ILogger<CheckinService>>()));
builder.Services.AddScoped<IStatusHistoryRepository, StatusHistoryRepository>();
builder.Services.AddScoped<IStatusHistoryService, StatusHistoryService>();
builder.Services.AddScoped<ITicketGovernanceRepository, TicketGovernanceRepository>();
builder.Services.AddScoped<ITicketGovernanceService, TicketGovernanceService>();
builder.Services.AddHostedService<ExpiredOrderWorker>();

// Risk Engine: gui tin hieu gian lan/bot sang AdminAPI
builder.Services.AddRiskClient(builder.Configuration);
builder.Services.AddScoped<ITicketRiskService, TicketRiskService>();

var jwtSettings = builder.Configuration.GetSection("JwtSettings");
var secretKey = jwtSettings["SecretKey"]!;

builder.Services.AddAuthentication(options =>
{
    options.DefaultAuthenticateScheme = JwtBearerDefaults.AuthenticationScheme;
    options.DefaultChallengeScheme = JwtBearerDefaults.AuthenticationScheme;
})
.AddJwtBearer(options =>
{
    options.TokenValidationParameters = new TokenValidationParameters
    {
        ValidateIssuer = true,
        ValidateAudience = true,
        ValidateLifetime = true,
        ValidateIssuerSigningKey = true,
        ValidIssuer = jwtSettings["Issuer"],
        ValidAudience = jwtSettings["Audience"],
        IssuerSigningKey = new SymmetricSecurityKey(Encoding.UTF8.GetBytes(secretKey)),
        ClockSkew = TimeSpan.Zero
    };

    options.Events = new JwtBearerEvents
    {
        OnAuthenticationFailed = ctx =>
        {
            Console.WriteLine("Jwt OnAuthenticationFailed: " + ctx.Exception?.Message);
            return Task.CompletedTask;
        },
        OnTokenValidated = ctx =>
        {
            Console.WriteLine("Jwt OnTokenValidated: " + ctx.Principal?.Identity?.Name);
            return Task.CompletedTask;
        }
    };
});

builder.Services.AddAuthorization(options =>
{
    options.AddPolicy("RequireStaff", policy => policy.RequireRole("Staff", "Organizer", "Admin"));
});

builder.Services.AddSwaggerGen(c =>
{
    c.AddSecurityDefinition("Bearer", new Microsoft.OpenApi.Models.OpenApiSecurityScheme
    {
        Name = "Authorization",
        Type = Microsoft.OpenApi.Models.SecuritySchemeType.Http,
        Scheme = "bearer",
        BearerFormat = "JWT",
        In = Microsoft.OpenApi.Models.ParameterLocation.Header,
        Description = "Enter the JWT token without the Bearer prefix."
    });
    c.AddSecurityRequirement(new Microsoft.OpenApi.Models.OpenApiSecurityRequirement
    {
        {
            new Microsoft.OpenApi.Models.OpenApiSecurityScheme
            {
                Reference = new Microsoft.OpenApi.Models.OpenApiReference
                {
                    Type = Microsoft.OpenApi.Models.ReferenceType.SecurityScheme,
                    Id = "Bearer"
                }
            },
            Array.Empty<string>()
        }
    });
});

// Learn more about configuring Swagger/OpenAPI at https://aka.ms/aspnetcore/swashbuckle
builder.Services.AddEndpointsApiExplorer();
builder.Services.AddSwaggerGen();

builder.Services.AddHttpClient<IAuditLogClient, AuditLogClient>(client =>
{
    client.BaseAddress = new Uri(builder.Configuration["AdminApi:BaseUrl"] ?? "https://localhost:7076");
    client.DefaultRequestHeaders.Add("X-Internal-Api-Key", builder.Configuration["InternalApi:Key"]);
});

builder.Services.AddApiRateLimiting();

var app = builder.Build();
await app.EnsureWeekTaskSchemaAsync();

// Configure the HTTP request pipeline.
if (app.Environment.IsDevelopment())
{
    app.UseSwagger();
    app.UseSwaggerUI();
}

app.UseHttpsRedirection();

app.UseAuthentication();   // Authentication must run before authorization.
app.UseAuthorization();
app.UseRateLimiter();

app.MapControllers();

app.Run();
