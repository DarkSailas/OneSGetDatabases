using System.Threading.Channels;
using OneSGetDatabases.Core.Models;

namespace OneSGetDatabases.Web.Workers;

public sealed class DatabaseEventRefresh(
    InfobaseEventLog eventLog, TimeProvider time, ILogger<DatabaseEventRefresh> logger) : BackgroundService
{
    private readonly Channel<InfoBaseItem[]> _queue = Channel.CreateBounded<InfoBaseItem[]>(
        new BoundedChannelOptions(1) { SingleReader = true, FullMode = BoundedChannelFullMode.DropOldest });

    private readonly object _statusGate = new();
    private RefreshStatus? _status;

    public RefreshStatus? Status
    {
        get { lock (_statusGate) return _status; }
    }

    public sealed record RefreshStatus(Guid Id, bool IsRunning, int Total, int Processed, int Complete, int Partial,
        DateTimeOffset StartedAt, DateTimeOffset UpdatedAt, DateTimeOffset? FinishedAt = null);

    public void QueueRefresh(IReadOnlyList<InfoBaseItem> databases)
    {
        if (databases.Count > 0)
            _queue.Writer.TryWrite(databases.ToArray());
    }

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        await foreach (var databases in _queue.Reader.ReadAllAsync(stoppingToken))
        {
            logger.LogInformation("Refreshing recent events for {Count} 1C databases", databases.Length);
            var refreshStartedAt = time.GetUtcNow();
            var status = new RefreshStatus(Guid.NewGuid(), true, databases.Length, 0, 0, 0, refreshStartedAt, refreshStartedAt);
            lock (_statusGate)
                _status = status;
            await Parallel.ForEachAsync(databases, new ParallelOptions
            {
                MaxDegreeOfParallelism = InfobaseEventLog.MaxConcurrentReads,
                CancellationToken = stoppingToken
            }, async (database, cancellationToken) =>
            {
                string? outcome = null;
                try
                {
                    var result = await eventLog.RefreshSnapshotAsync(database, refreshStartedAt, cancellationToken);
                    outcome = result.Status;
                }
                catch (Exception ex) when (ex is not OperationCanceledException || !cancellationToken.IsCancellationRequested)
                {
                    logger.LogError(ex, "Event refresh failed for {Cluster}/{Database}", database.Cluster, database.Name);
                }

                lock (_statusGate)
                {
                    status = status with
                    {
                        Processed = status.Processed + 1,
                        Complete = status.Complete + (outcome is "ok" or "empty" ? 1 : 0),
                        Partial = status.Partial + (outcome == "partial" ? 1 : 0),
                        UpdatedAt = time.GetUtcNow()
                    };
                    _status = status;
                }
            });
            eventLog.PruneSnapshots(databases);
            lock (_statusGate)
                _status = status with { IsRunning = false, FinishedAt = time.GetUtcNow() };
            logger.LogInformation("Recent events refresh finished: {Complete} complete, {Partial} partial, {Unavailable} unavailable",
                status.Complete, status.Partial, status.Total - status.Complete - status.Partial);
        }
    }
}
