using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using OneSGetDatabases.Core.Interfaces;
using OneSGetDatabases.Core.Models;

namespace OneSGetDatabases.Web.Controllers;

[ApiController]
[Authorize(AdminAccessController.Policy)]
[ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
[Route("api/databases/events")]
public sealed class DatabaseEventsController(
    IDatabaseCacheService cache, InfobaseEventLog eventLog, DatabaseEventExports exports,
    ConnectionPathIndex? connectionPaths = null) : ControllerBase
{
    [HttpGet]
    public async Task<IActionResult> Get([FromQuery] string key, CancellationToken cancellationToken)
    {
        var database = cache.GetAll().FirstOrDefault(item => item.UniqueKey == key);
        if (database is null)
            return NotFound();

        return Ok(await eventLog.ReadAsync(database, cancellationToken));
    }

    [HttpPost("excel")]
    public async Task<IActionResult> Export([FromBody] DatabaseEventExport request, CancellationToken cancellationToken)
    {
        if (!request.All && request.Keys is not { Length: > 0 })
            return BadRequest();

        var databases = SelectDatabases(request);
        if (databases.Length == 0)
            return NotFound();

        return File(await exports.BuildAsync(databases, cancellationToken), DatabaseEventExports.ContentType,
            DatabaseEventExports.FileName);
    }

    [HttpPost("excel/jobs")]
    public IActionResult StartExport([FromBody] DatabaseEventExport request)
    {
        if (User.Identity?.Name is not { Length: > 0 } owner)
            return Forbid();
        if (!request.All && request.Keys is not { Length: > 0 })
            return BadRequest();

        var databases = SelectDatabases(request);
        if (databases.Length == 0)
            return NotFound();

        return exports.Enqueue(owner, databases) is { } id
            ? Accepted(new { id })
            : StatusCode(StatusCodes.Status429TooManyRequests);
    }

    [HttpGet("excel/jobs/{id:guid}")]
    public IActionResult ExportStatus(Guid id) =>
        User.Identity?.Name is { Length: > 0 } owner && exports.GetStatus(id, owner) is { } status
            ? Ok(status)
            : NotFound();

    [HttpGet("excel/jobs/{id:guid}/file")]
    public IActionResult DownloadExport(Guid id) =>
        User.Identity?.Name is { Length: > 0 } owner && exports.GetFile(id, owner) is { } file
            ? File(file, DatabaseEventExports.ContentType, DatabaseEventExports.FileName)
            : NotFound();

    private InfoBaseItem[] SelectDatabases(DatabaseEventExport request)
    {
        if (request.View is { } view)
            return view.Select(cache.GetAll(), connectionPaths?.Read(), request.All ? null : request.Keys).ToArray();

        var keys = (request.Keys ?? []).ToHashSet(StringComparer.Ordinal);
        return cache.GetAll().Where(item => request.All || keys.Contains(item.UniqueKey))
            .OrderBy(item => item.Environment).ThenBy(item => item.Cluster).ThenBy(item => item.Name).ToArray();
    }
}

public sealed record DatabaseEventExport(bool All, string[]? Keys, DatabaseExportView? View = null);
