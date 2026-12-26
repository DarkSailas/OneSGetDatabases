using Microsoft.AspNetCore.Diagnostics.HealthChecks;
using Microsoft.Extensions.Diagnostics.HealthChecks;
using Serilog;
using Serilog.Events;
using OneSGetDatabases.Web.Workers;
using OneSGetDatabases.Core.Extensions;
using Microsoft.AspNetCore.Authentication.Cookies;
using Microsoft.AspNetCore.RateLimiting;
using System.Threading.RateLimiting;
using OneSGetDatabases.Web.Controllers;

try
{
    Console.Title = "1С: Get Databases";
}
catch
{
    // Ignore when running non-interactively as a service
}

var webAppOptions = new WebApplicationOptions
{
    Args = args,
    ContentRootPath = AppContext.BaseDirectory,
    WebRootPath = Path.Combine(AppContext.BaseDirectory, "wwwroot")
};

var builder = WebApplication.CreateBuilder(webAppOptions);

// Enable Windows Service hosting
builder.Host.UseWindowsService(options =>
{
    options.ServiceName = "OneSGetDatabasesWeb";
});

// Serilog Structured Logging
Log.Logger = new LoggerConfiguration()
    .MinimumLevel.Information()
    .MinimumLevel.Override("Microsoft.AspNetCore", LogEventLevel.Warning)
    .MinimumLevel.Override("System.Net.Http.HttpClient", LogEventLevel.Warning)
    .Enrich.FromLogContext()
    .WriteTo.Console(outputTemplate: "[{Timestamp:HH:mm:ss} {Level:u3}] {Message:lj}{NewLine}{Exception}")
    .WriteTo.File(
        path: Path.Combine(AppContext.BaseDirectory, "logs", "service-.log"),
        rollingInterval: RollingInterval.Day,
        retainedFileCountLimit: 30,
        outputTemplate: "{Timestamp:yyyy-MM-dd HH:mm:ss.fff zzz} [{Level:u3}] {Message:lj}{NewLine}{Exception}")
    .CreateLogger();

builder.Host.UseSerilog();

// Core Services (RAC, Consul, AD, DBMS, Confluence, Mail)
builder.Services.AddOneSGetDatabasesCore(builder.Configuration);
builder.Services.AddAuthentication(CookieAuthenticationDefaults.AuthenticationScheme)
    .AddCookie(options =>
    {
        options.Cookie.Name = "OneSGetDatabases.Admin";
        options.Cookie.HttpOnly = true;
        options.Cookie.SecurePolicy = CookieSecurePolicy.SameAsRequest;
        options.Cookie.SameSite = SameSiteMode.Strict;

        options.SlidingExpiration = false;
        options.Events.OnRedirectToLogin = context =>
        {
            context.Response.StatusCode = StatusCodes.Status401Unauthorized;
            return Task.CompletedTask;
        };
        options.Events.OnRedirectToAccessDenied = context =>
        {
            context.Response.StatusCode = StatusCodes.Status403Forbidden;
            return Task.CompletedTask;
        };
    });
builder.Services.AddAuthorizationBuilder().AddPolicy(AdminAccessController.Policy, policy =>
    policy.RequireAuthenticatedUser().RequireAssertion(context =>
        context.Resource is HttpContext http &&
        AdminAccessController.HasAccess(http, context.User)));
builder.Services.AddRateLimiter(options =>
{
    options.RejectionStatusCode = StatusCodes.Status429TooManyRequests;
    options.AddPolicy("admin-login", context => RateLimitPartition.GetFixedWindowLimiter(
        context.Connection.RemoteIpAddress?.ToString() ?? "unknown",
        _ => new FixedWindowRateLimiterOptions
        {
            PermitLimit = 5,
            Window = TimeSpan.FromMinutes(1)
        }));
});

// Background Worker (Periodic Discovery, Local Cache Pre-warming & Confluence Auto-sync)
builder.Services.AddHostedService<DiscoveryBackgroundWorker>();
builder.Services.AddSingleton<DiscoveryRun>();

builder.Services.AddSingleton(TimeProvider.System);
builder.Services.Configure<OneSGetDatabases.Web.EventLogOptions>(builder.Configuration.GetSection("EventLog"));
builder.Services.AddSingleton<OneSGetDatabases.Web.InfobaseEventLog>();
builder.Services.AddSingleton<DatabaseEventRefresh>();
builder.Services.AddHostedService(sp => sp.GetRequiredService<DatabaseEventRefresh>());
builder.Services.AddSingleton<OneSGetDatabases.Web.DatabaseEventExports>();
builder.Services.AddHostedService(sp => sp.GetRequiredService<OneSGetDatabases.Web.DatabaseEventExports>());
builder.Services.AddSingleton(_ => new ServiceScheduleStore(Path.Combine(AppContext.BaseDirectory, "data")));
builder.Services.AddHostedService<ServiceScheduleWorker>();
builder.Services.AddSingleton<OneSGetDatabases.Web.ConnectionPathIndex>();
builder.Services.AddHostedService(sp => sp.GetRequiredService<OneSGetDatabases.Web.ConnectionPathIndex>());

// Controllers & JSON options
builder.Services.AddControllers()
    .AddJsonOptions(options =>
    {
        options.JsonSerializerOptions.PropertyNamingPolicy = System.Text.Json.JsonNamingPolicy.CamelCase;
    });

// OpenAPI / Swagger
builder.Services.AddEndpointsApiExplorer();
builder.Services.AddSwaggerGen(c =>
{
    c.SwaggerDoc("v1", new Microsoft.OpenApi.Models.OpenApiInfo
    {
        Title = "1С: Get Databases Web API",
        Version = "v1",
        Description = "API панели управления, инспекции СУБД и выгрузки в Confluence баз 1С:Предприятие"
    });
});

// Health Checks
builder.Services.AddHealthChecks()
    .AddCheck("self", () => HealthCheckResult.Healthy("1С: Get Databases Service is running"));

builder.Services.AddResponseCompression(options => options.EnableForHttps = true);

var app = builder.Build();

app.UseWhen(context => HttpMethods.IsGet(context.Request.Method) &&
    (context.Request.Path == "/api/databases" ||
     context.Request.Path == "/api/databases/files" ||
     context.Request.Path == "/css/styles.css" ||
     context.Request.Path == "/js/app.js"),
    branch => branch.UseResponseCompression());

if (app.Environment.IsDevelopment())
{
    app.UseDeveloperExceptionPage();
}

app.UseSwagger();
app.UseSwaggerUI(c =>
{
    c.SwaggerEndpoint("/swagger/v1/swagger.json", "1С: Get Databases Web API v1");
    c.RoutePrefix = "swagger";
});

app.UseDefaultFiles();
app.UseStaticFiles(new StaticFileOptions
{
    OnPrepareResponse = ctx =>
    {
        ctx.Context.Response.Headers["Cache-Control"] = "no-cache, no-store, must-revalidate";
        ctx.Context.Response.Headers["Pragma"] = "no-cache";
        ctx.Context.Response.Headers["Expires"] = "0";
    }
});

app.UseRouting();
app.UseRateLimiter();
app.UseAuthentication();
app.UseAuthorization();

app.MapHealthChecks("/health");
app.MapControllers();

// Fallback to index.html for SPA routing
app.MapFallbackToFile("index.html");

try
{
    string url = builder.Configuration["Kestrel:Endpoints:Http:Url"] ?? "http://*:5070";
    Log.Information("Starting OneSGetDatabases on {Url}", url);
    app.Run();
}
catch (Exception ex)
{
    Log.Fatal(ex, "1С: Get Databases Service terminated unexpectedly");
}
finally
{
    Log.CloseAndFlush();
}
