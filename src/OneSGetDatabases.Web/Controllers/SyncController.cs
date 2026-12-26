using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Authorization;
using OneSGetDatabases.Core.Interfaces;
using OneSGetDatabases.Web.Workers;

namespace OneSGetDatabases.Web.Controllers;

[ApiController]
[Route("api/[controller]")]
public class SyncController : ControllerBase
{
    private readonly DiscoveryRun _discovery;
    private readonly DatabaseEventRefresh _eventRefresh;
    private readonly IConfluencePublisher _confluencePublisher;
    private readonly IDatabaseCacheService _cache;

    private static bool _isSyncingConfluence = false;
    private static readonly object _lock = new();

    public SyncController(
        DiscoveryRun discovery,
        IConfluencePublisher confluencePublisher,
        IDatabaseCacheService cache,
        DatabaseEventRefresh eventRefresh)
    {
        _discovery = discovery;
        _confluencePublisher = confluencePublisher;
        _cache = cache;
        _eventRefresh = eventRefresh;
    }

    [HttpGet("status")]
    public ActionResult<object> GetStatus()
    {
        var scan = _discovery.Status;
        return Ok(new
        {
            scan.IsScanning,
            scan.StartedAt,
            scan.FinishedAt,
            scan.Stage,
            scan.Error,
            EventRefresh = _eventRefresh.Status,
            IsSyncingConfluence = _isSyncingConfluence,
            LastScanTime = _cache.LastScanTime,
            LastConfluenceSyncTime = _cache.LastConfluenceSyncTime,
            TotalDatabases = _cache.GetAll().Count
        });
    }

    [HttpPost("scan")]
    [Authorize(AdminAccessController.Policy)]
    public ActionResult<object> TriggerScan()
    {
        if (!_discovery.TryStart(out _))
            return Conflict(new { Message = "Опрос кластеров уже идёт." });

        return Accepted(new { Message = "Опрос кластеров запущен." });
    }

    [HttpPost("confluence")]
    [Authorize(AdminAccessController.Policy)]
    public async Task<ActionResult<object>> TriggerConfluenceSync(CancellationToken cancellationToken)
    {
        lock (_lock)
        {
            if (_isSyncingConfluence)
            {
                return Conflict(new { Message = "Синхронизация с Confluence уже выполняется" });
            }
            _isSyncingConfluence = true;
        }

        try
        {
            var dev = _cache.GetDev();
            var prod = _cache.GetProd();

            if (dev.Count == 0 && prod.Count == 0)
            {
                _discovery.TryStart(out var completion);
                await completion.WaitAsync(cancellationToken);
                dev = _cache.GetDev();
                prod = _cache.GetProd();
            }

            bool success = await _confluencePublisher.PublishAllAsync(dev, prod, cancellationToken);
            if (success)
            {
                _cache.MarkConfluenceSyncCompleted();
                return Ok(new { Message = "Данные успешно опубликованы в Confluence", Timestamp = DateTime.UtcNow });
            }
            else
            {
                return StatusCode(500, new { Message = "Ошибка при обновлении страниц в Confluence" });
            }
        }
        finally
        {
            lock (_lock) { _isSyncingConfluence = false; }
        }
    }
}
