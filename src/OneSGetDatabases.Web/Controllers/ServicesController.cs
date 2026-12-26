using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using OneSGetDatabases.Core.Helpers;
using OneSGetDatabases.Core.Interfaces;
using OneSGetDatabases.Core.Models;

namespace OneSGetDatabases.Web.Controllers;

[ApiController]
[Route("api/[controller]")]
public class ServicesController : ControllerBase
{
    private readonly IOneSServiceManager _serviceManager;
    private readonly IAuditLogService _auditLog;
    private readonly IInfobaseDiscoveryService _discovery;

    public ServicesController(
        IOneSServiceManager serviceManager,
        IAuditLogService auditLog,
        IInfobaseDiscoveryService discovery)
    {
        _serviceManager = serviceManager;
        _auditLog = auditLog;
        _discovery = discovery;
    }

    [HttpGet]
    [Authorize(AdminAccessController.Policy)]
    public async Task<ActionResult<IReadOnlyList<OneSServiceInfo>>> GetServices(
        [FromQuery] bool force = false,
        CancellationToken cancellationToken = default)
    {
        using var timeout = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken);
        timeout.CancelAfter(TimeSpan.FromSeconds(25));
        IReadOnlyList<OneSServiceInfo> services;
        try
        {
            services = await _serviceManager.GetAllServicesStatusAsync(force)
                .AsTask().WaitAsync(timeout.Token);
        }
        catch (OperationCanceledException) when (!cancellationToken.IsCancellationRequested)
        {
            return StatusCode(503, new { error = "Серверы служб 1С не ответили за 25 секунд. Повторите обновление." });
        }
        var counts = _discovery.GetClusterHealthStatuses()
            .Where(cluster => cluster.Status is ClusterStatus.Online or ClusterStatus.Empty)
            .GroupBy(cluster => ClusterKey(cluster.Host, cluster.ServerPort, cluster.Environment))
            .ToDictionary(group => group.Key, group => group.MaxBy(cluster => cluster.LastCheckedAt)!.DatabasesCount);
        return Ok(services.Select(service => service with
        {
            DatabaseCount = counts.TryGetValue(ClusterKey(service.Host, service.ClusterPort, service.Environment), out var count)
                ? count : null
        }));
    }

    private static (string Host, int Port, string Environment) ClusterKey(string host, int port, string environment) =>
        (ServerNameHelper.NormalizeServerName(host), port, environment.ToUpperInvariant());

    [HttpPost("action")]
    [Authorize(AdminAccessController.Policy)]
    public async Task<ActionResult<ServiceActionResult>> ExecuteAction(
        [FromBody] ServiceActionRequest request,
        CancellationToken cancellationToken)
    {
        if (string.IsNullOrWhiteSpace(request.Host) || string.IsNullOrWhiteSpace(request.ServiceName) || string.IsNullOrWhiteSpace(request.Action))
        {
            return BadRequest(new ServiceActionResult
            {
                Success = false,
                Message = "Не указан сервер, имя службы или действие"
            });
        }

        string clientIp = GetClientIp();
        var result = await _serviceManager.ExecuteServiceActionAsync(request, clientIp, cancellationToken, ConsoleAudit.Username(HttpContext));
        return Ok(result);
    }

    [HttpPost("audit/open")]
    [Authorize(AdminAccessController.Policy)]
    public async Task<IActionResult> OpenAuditLog()
    {
        await _auditLog.LogActionAsync(new AuditLogEntry
        {
            Action = "AUDIT_OPEN",
            DisplayName = "Журнал аудита",
            Username = ConsoleAudit.Username(HttpContext),
            ClientIp = GetClientIp()
        });
        return NoContent();
    }

    [HttpGet("audit")]
    [Authorize(AdminAccessController.Policy)]
    [ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
    public async Task<ActionResult<IReadOnlyList<AuditLogEntry>>> GetAuditLog(
        [FromQuery] int limit = 200,
        [FromQuery] string? search = null,
        CancellationToken cancellationToken = default)
    {

        var entries = await _auditLog.GetEntriesAsync(limit, search, cancellationToken);
        return Ok(entries);
    }

    private string GetClientIp() => ClientAddress.Get(HttpContext);
}
