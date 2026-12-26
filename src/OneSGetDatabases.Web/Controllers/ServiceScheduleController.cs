using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using OneSGetDatabases.Core.Interfaces;
using OneSGetDatabases.Core.Models;
using OneSGetDatabases.Web.Workers;

namespace OneSGetDatabases.Web.Controllers;

[ApiController]
[Route("api/service-schedule")]
[Authorize(AdminAccessController.Policy)]
[ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
public sealed class ServiceScheduleController(
    ServiceScheduleStore store, IOneSServiceManager services, IAuditLogService audit, TimeProvider time) : ControllerBase
{
    public record ScheduleRequest(string? Host, string? ServiceName, string? Action, DateTimeOffset? ScheduledAt);

    [HttpGet]
    public async Task<IActionResult> List(CancellationToken token)
    {
        var jobs = await store.ListAsync(token);
        return Ok(jobs.Where(job => job.Status is "pending" or "running")
            .OrderBy(job => job.ScheduledAt)
            .Select(ToResponse));
    }

    [HttpPost]
    public async Task<IActionResult> Create(ScheduleRequest request, CancellationToken token)
    {
        if (request.Action is not ("restart" or "restart-clean-cache"))
            return BadRequest(new { error = "Выберите действие из списка." });
        if (string.IsNullOrWhiteSpace(request.Host) || string.IsNullOrWhiteSpace(request.ServiceName))
            return BadRequest(new { error = "Выберите службу 1С." });
        if (request.ScheduledAt is not { } scheduledAt || scheduledAt <= time.GetUtcNow())
            return BadRequest(new { error = "Укажите дату и время в будущем." });

        using var timeout = CancellationTokenSource.CreateLinkedTokenSource(token);
        timeout.CancelAfter(TimeSpan.FromSeconds(25));
        IReadOnlyList<OneSServiceInfo> available;
        try
        {
            available = await services.GetAllServicesStatusAsync(cancellationToken: timeout.Token).AsTask()
                .WaitAsync(timeout.Token);
        }
        catch (OperationCanceledException) when (!token.IsCancellationRequested)
        {
            return StatusCode(503, new { error = "Список служб временно недоступен. Повторите попытку." });
        }

        var service = available.FirstOrDefault(service =>
            string.Equals(service.Host, request.Host, StringComparison.OrdinalIgnoreCase) &&
            string.Equals(service.ServiceName, request.ServiceName, StringComparison.OrdinalIgnoreCase));
        if (service is null) return NotFound(new { error = "Служба 1С не найдена в списке настроенных служб." });
        if (scheduledAt <= time.GetUtcNow()) return BadRequest(new { error = "Укажите дату и время в будущем." });

        var job = new ScheduledServiceAction(Guid.NewGuid(), service.Host, service.ServiceName, service.DisplayName,
            service.ClusterPort, service.Environment, request.Action, scheduledAt.ToUniversalTime(),
            ConsoleAudit.Username(HttpContext), ClientAddress.Get(HttpContext));
        await store.AddAsync(job, token);
        await AuditAsync(job, "SERVICE_SCHEDULE_CREATE");
        return StatusCode(StatusCodes.Status201Created, ToResponse(job));
    }

    [HttpDelete("{id:guid}")]
    public async Task<IActionResult> Cancel(Guid id, CancellationToken token)
    {
        var (job, changed) = await store.CancelAsync(id, token);
        if (job is null) return NotFound(new { error = "Задание не найдено." });
        if (job.Status != "cancelled")
            return Conflict(new { error = "Задание уже запущено или завершено. Отменить его нельзя." });

        if (changed) await AuditAsync(job, "SERVICE_SCHEDULE_CANCEL");
        return NoContent();
    }

    private Task AuditAsync(ScheduledServiceAction job, string action) =>
        audit.LogActionAsync(new AuditLogEntry
        {
            Action = action,
            Host = job.Host,
            ServiceName = job.ServiceName,
            DisplayName = job.DisplayName,
            ClusterPort = job.ClusterPort,
            Username = ConsoleAudit.Username(HttpContext),
            ClientIp = ClientAddress.Get(HttpContext)
        });

    private static object ToResponse(ScheduledServiceAction job) => new
    {
        job.Id, job.Host, job.ServiceName, job.DisplayName, job.ClusterPort, job.Environment,
        job.Action, job.ScheduledAt, job.CreatedBy, job.Status, job.Message
    };
}
