using System.Text;
using AdminAPI.Data;
using AdminAPI.Repositories;
using AdminAPI.Services;
using AdminAPI.Services.Risks;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.EntityFrameworkCore;
using Microsoft.IdentityModel.Tokens;
using Microsoft.OpenApi.Models;

var builder = WebApplication.CreateBuilder(args);

builder.Services.AddDbContext<AdminDbContext>(options =>
 options.UseNpgsql(builder.Configuration.GetConnectionString("DefaultConnection")));

builder.Services.AddHttpClient();
builder.Services.AddScoped<IAuditLogService, AuditLogService>();
builder.Services.AddScoped<ISupportEmailService, SupportEmailService>();
// Explicit factory: SupportCaseService exposes several convenience constructors for tests.
builder.Services.AddScoped<ISupportCaseService>(sp => new SupportCaseService(
    sp.GetRequiredService<ISupportCaseRepository>(),
    sp.GetRequiredService<ILogger<SupportCaseService>>(),
    sp.GetRequiredService<ISupportEmailService>(),
    sp.GetRequiredService<IHttpClientFactory>(),
    sp.GetRequiredService<IConfiguration>()));
builder.Services.AddScoped<ISupportCaseRepository, SupportCaseRepository>();
builder.Services.AddScoped<ISystemPolicyService, SystemPolicyService>();
builder.Services.AddAdminRepositories();

var jwtSection = builder.Configuration.GetSection("Jwt");
var jwtKey = jwtSection["Key"]
 ?? throw new InvalidOperationException("Missing configuration Jwt:Key");
var jwtIssuer = jwtSection["Issuer"];
var jwtAudience = jwtSection["Audience"];

builder.Services.AddAuthentication(JwtBearerDefaults.AuthenticationScheme)
 .AddJwtBearer(options =>
 {
 options.TokenValidationParameters = new TokenValidationParameters
 {
 ValidateIssuerSigningKey = true,
 IssuerSigningKey = new SymmetricSecurityKey(Encoding.UTF8.GetBytes(jwtKey)),

 ValidateIssuer = true,
 ValidIssuer = jwtIssuer,

 ValidateAudience = true,
 ValidAudience = jwtAudience,

 ValidateLifetime = true,
 ClockSkew = TimeSpan.FromMinutes(1)
 };
 });

builder.Services.AddAuthorization(options =>
{
 options.AddPolicy("CanManageUsers", policy =>
 policy.RequireRole("Admin"));

 options.AddPolicy("CanManageSupportCases", policy =>
 policy.RequireRole("Admin", "Staff", "SupportStaff", "SecurityStaff"));
 options.AddPolicy("CanReviewFraud", policy =>
 {
 policy.RequireRole("Admin");
 if (builder.Configuration.GetValue<bool>("Risk:RequirePermissionClaim"))
 policy.RequireAssertion(ctx => ctx.User.Claims.Any(c =>
 c.Type == "permission" && (c.Value == "fraud.manage" || c.Value == "risk.manage")));
 });

 // Fraud case queue: Admin and Staff can view the queue and the case detail.
 // Staff may only submit a review recommendation for a case assigned to them;
 // assigning and resolving stay Admin-only (enforced in the controller).
 options.AddPolicy("CanReviewFraudCases", policy =>
 policy.RequireRole("Admin", "Staff"));
});

builder.Services.AddControllers();
builder.Services.AddEndpointsApiExplorer();
builder.Services.AddSwaggerGen(options =>
{
 options.SwaggerDoc("v1", new OpenApiInfo { Title = "AdminAPI", Version = "v1" });

 options.AddSecurityDefinition("Bearer", new OpenApiSecurityScheme
 {
 Name = "Authorization",
 Type = SecuritySchemeType.Http,
 Scheme = "bearer",
 BearerFormat = "JWT",
 In = ParameterLocation.Header,
 Description = "Nhập access token (không cần gõ chữ 'Bearer '), ví dụ: eyJhbGciOi..."
 });

 options.AddSecurityRequirement(new OpenApiSecurityRequirement
 {
 {
 new OpenApiSecurityScheme
 {
 Reference = new OpenApiReference { Type = ReferenceType.SecurityScheme, Id = "Bearer" }
 },
 Array.Empty<string>()
 }
 });
});

const string FrontendCors = "FrontendCors";
builder.Services.AddCors(options =>
{
 options.AddPolicy(FrontendCors, policy =>
 policy.WithOrigins("http://localhost:5173", "https://localhost:5173")
 .AllowAnyHeader()
 .AllowAnyMethod());
});
builder.Services.AddRiskEngine(builder.Configuration);
builder.Services.AddAppealEngine();

// Delivers block/restore/appeal notifications and expires temporary blocks.
builder.Services.AddHttpClient("RiskNotificationDelivery", c =>
{
    c.BaseAddress = new Uri(builder.Configuration["NotificationApi:BaseUrl"] ?? "https://localhost:7197/");
    c.Timeout = TimeSpan.FromSeconds(15);
    var key = builder.Configuration["NotificationApi:InternalApiKey"];
    if (!string.IsNullOrWhiteSpace(key))
        c.DefaultRequestHeaders.Add("X-Internal-Api-Key", key);
});
builder.Services.AddHostedService<RiskMaintenanceWorker>();
var app = builder.Build();

using (var scope = app.Services.CreateScope())
{
 var adminDb = scope.ServiceProvider.GetRequiredService<AdminDbContext>();
 await adminDb.Database.ExecuteSqlRawAsync(@"
 CREATE TABLE IF NOT EXISTS support_cases (
 case_id SERIAL PRIMARY KEY,
 case_number VARCHAR(32) NOT NULL UNIQUE,
 customer_id INT NULL,
 customer_name VARCHAR(150) NOT NULL,
 customer_email VARCHAR(150) NOT NULL,
 customer_phone VARCHAR(50) NULL,
 title VARCHAR(255) NOT NULL,
 description TEXT NOT NULL,
 category VARCHAR(50) NOT NULL DEFAULT 'General Inquiry',
 priority VARCHAR(20) NOT NULL DEFAULT 'Medium',
 status VARCHAR(20) NOT NULL DEFAULT 'Open',
 order_id INT NULL,
 ticket_id INT NULL,
 payment_reference VARCHAR(100) NULL,
 assigned_staff_id INT NULL,
 assigned_staff_name VARCHAR(150) NULL,
 assigned_at TIMESTAMPTZ NULL,
 assigned_by INT NULL,
 resolution TEXT NULL,
 resolved_by INT NULL,
 resolved_by_name VARCHAR(150) NULL,
 resolved_at TIMESTAMPTZ NULL,
 created_by INT NOT NULL,
 created_by_name VARCHAR(150) NOT NULL,
 created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
 updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
 );

 CREATE TABLE IF NOT EXISTS support_case_notes (
 note_id SERIAL PRIMARY KEY,
 case_id INT NOT NULL REFERENCES support_cases(case_id) ON DELETE CASCADE,
 author_id INT NOT NULL,
 author_name VARCHAR(150) NOT NULL,
 author_role VARCHAR(50) NOT NULL,
 note_type VARCHAR(50) NOT NULL DEFAULT 'InternalNote',
 content TEXT NOT NULL,
 created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
 );

 CREATE INDEX IF NOT EXISTS ix_support_cases_status ON support_cases(status);
 CREATE INDEX IF NOT EXISTS ix_support_cases_priority ON support_cases(priority);
 CREATE INDEX IF NOT EXISTS ix_support_cases_assigned_staff ON support_cases(assigned_staff_id);
 CREATE INDEX IF NOT EXISTS ix_support_cases_customer_email ON support_cases(customer_email);
 CREATE INDEX IF NOT EXISTS ix_support_case_notes_case_id ON support_case_notes(case_id);
 ");

 // Small, idempotent schema additions for the Staff review + ticket appeal deadline.
 try
 {
     await adminDb.Database.ExecuteSqlRawAsync(@"
 ALTER TABLE fraud_alerts ADD COLUMN IF NOT EXISTS recommendation VARCHAR(1000);
 ALTER TABLE fraud_alerts ADD COLUMN IF NOT EXISTS recommended_outcome VARCHAR(20);
 ALTER TABLE fraud_alerts ADD COLUMN IF NOT EXISTS recommended_by INT;
 ALTER TABLE fraud_alerts ADD COLUMN IF NOT EXISTS recommended_at TIMESTAMPTZ;

 INSERT INTO system_parameters (param_key, param_value, category, description, updated_by, updated_at)
 SELECT 'risk.appeal.ticket_deadline_hours', '24', 'risk_config',
        'Hours a customer has to appeal a ticket-scope block', 0, NOW()
 WHERE NOT EXISTS (SELECT 1 FROM system_parameters WHERE param_key = 'risk.appeal.ticket_deadline_hours');
 ");
 }
 catch (Exception ex)
 {
     app.Logger.LogWarning(ex, "Could not apply risk schema additions; check the admin_db schema.");
 }

 // P0: anti-duplicate guard cho manual block. HasActiveBlockAsync là check-then-insert,
 // hai Admin bấm cùng lúc vẫn lọt 2 block. 5 partial unique index này là chốt chặn cuối;
 // FraudAlertService.BlockAsync bắt unique-violation → 409.
 // Lưu ý: index không lọc theo expires_at (NOW() không dùng được trong predicate),
 // nên block vừa hết hạn nhưng worker chưa kịp đánh Expired (sweep 30s) sẽ 409 một lần — retry sau sweep.
 try
 {
     await adminDb.Database.ExecuteSqlRawAsync(@"
 CREATE UNIQUE INDEX IF NOT EXISTS ux_risk_decision_active_block_account
 ON risk_decision (user_id)
 WHERE action = 'BLOCK' AND status = 'Active' AND is_shadow = false AND scope = 'ACCOUNT';

 CREATE UNIQUE INDEX IF NOT EXISTS ux_risk_decision_active_block_ticket
 ON risk_decision (ticket_id)
 WHERE action = 'BLOCK' AND status = 'Active' AND is_shadow = false AND scope = 'TICKET';

 CREATE UNIQUE INDEX IF NOT EXISTS ux_risk_decision_active_block_session
 ON risk_decision (session_id)
 WHERE action = 'BLOCK' AND status = 'Active' AND is_shadow = false AND scope = 'SESSION';

 CREATE UNIQUE INDEX IF NOT EXISTS ux_risk_decision_active_block_device
 ON risk_decision (device_fp)
 WHERE action = 'BLOCK' AND status = 'Active' AND is_shadow = false AND scope = 'DEVICE';

 CREATE UNIQUE INDEX IF NOT EXISTS ux_risk_decision_active_block_ip
 ON risk_decision (ip_address)
 WHERE action = 'BLOCK' AND status = 'Active' AND is_shadow = false AND scope = 'IP';
 ");
 }
 catch (Exception ex)
 {
     app.Logger.LogWarning(ex, "Could not apply risk active-block unique indexes; check the admin_db schema.");
 }
}

if (app.Environment.IsDevelopment())
{
 app.UseSwagger();
 app.UseSwaggerUI();
}

app.UseHttpsRedirection();

app.UseCors(FrontendCors);

app.UseAuthentication();
app.UseAuthorization();

app.MapControllers();

app.Run();
