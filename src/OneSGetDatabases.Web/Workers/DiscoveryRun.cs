using OneSGetDatabases.Core.Interfaces;

namespace OneSGetDatabases.Web.Workers;

public sealed class DiscoveryRun(
    IServiceScopeFactory scopes,
    IDatabaseCacheService cache,
    IHostApplicationLifetime lifetime,
    DatabaseEventRefresh eventRefresh,
    ILogger<DiscoveryRun> logger)
{
    private readonly Lock _gate = new();
    private Task _task = Task.CompletedTask;
    private ScanStatus _status = new(false, null, null, null, null);

    public ScanStatus Status
    {
        get { lock (_gate) return _status; }
    }

    public bool TryStart(out Task completion)
    {
        lock (_gate)
        {
            if (_status.IsScanning)
            {
                completion = _task;
                return false;
            }

            _status = new(true, DateTime.UtcNow, null, "clusters", null);
            completion = _task = Task.Run(ScanAsync);
            return true;
        }
    }

    private void SetStage(string stage)
    {
        lock (_gate) _status = _status with { Stage = stage };
    }

    private async Task ScanAsync()
    {
        string? error = null;
        try
        {
            await using var scope = scopes.CreateAsyncScope();
            var service = scope.ServiceProvider.GetRequiredService<IInfobaseDiscoveryService>();
            var bases = await service.DiscoverAllAsync(lifetime.ApplicationStopping, SetStage);
            SetStage("saving");
            var previousBases = cache.GetAll();
            if (bases.Count == 0)
            {
                error = previousBases.Count == 0
                    ? "Опрос не нашёл баз 1С. Проверьте поиск кластеров и доступ к RAS в разделе «Кластеры»."
                    : "Опрос не вернул базы. Показаны ранее собранные данные.";
                logger.LogWarning("Discovery returned no databases; keeping the previous cache");
            }
            else
            {
                var previousById = previousBases
                    .Where(item => Guid.TryParse(item.ClusterUUID, out _) && Guid.TryParse(item.UUID, out _))
                    .ToLookup(item => (item.ClusterUUID.ToUpperInvariant(), item.UUID.ToUpperInvariant()));
                foreach (var item in bases.Where(item => !string.IsNullOrEmpty(item.DbmsMetadataStatus)))
                {
                    var previousMatches = previousById[(item.ClusterUUID.ToUpperInvariant(), item.UUID.ToUpperInvariant())];
                    var previous = previousMatches.FirstOrDefault();
                    if (previous == null || previousMatches.Skip(1).Any())
                        continue;

                    bool nameMissing = string.IsNullOrWhiteSpace(item.SQLDbName) || item.SQLDbName == "Неизвестно";
                    bool serverMissing = string.IsNullOrWhiteSpace(item.SQL) || item.SQL == "Неизвестно";
                    if ((!nameMissing && !string.Equals(item.SQLDbName, previous.SQLDbName, StringComparison.OrdinalIgnoreCase)) ||
                        (!serverMissing && !string.Equals(item.SQL, previous.SQL, StringComparison.OrdinalIgnoreCase)))
                        continue;

                    bool reused = false;
                    if (nameMissing && !string.IsNullOrWhiteSpace(previous.SQLDbName) && previous.SQLDbName != "Неизвестно")
                    {
                        item.SQLDbName = previous.SQLDbName;
                        reused = true;
                    }
                    if (serverMissing && !string.IsNullOrWhiteSpace(previous.SQL) && previous.SQL != "Неизвестно")
                    {
                        item.SQL = previous.SQL;
                        item.SQLHost = previous.SQLHost;
                        reused = true;
                    }
                    if (string.IsNullOrWhiteSpace(item.DbmsType) && !string.IsNullOrWhiteSpace(previous.DbmsType))
                    {
                        item.DbmsType = previous.DbmsType;
                        reused = true;
                    }
                    if (reused)
                        item.DbmsMetadataStatus += "\nЧасть параметров взята из предыдущего опроса";
                }

                cache.Update(bases);
            }

            if (!lifetime.ApplicationStopping.IsCancellationRequested)
                eventRefresh.QueueRefresh(cache.GetAll());
        }
        catch (OperationCanceledException) when (lifetime.ApplicationStopping.IsCancellationRequested)
        {
            error = "Опрос остановлен при завершении службы.";
        }
        catch (Exception ex)
        {
            error = "Не удалось завершить опрос кластеров. Подробности записаны в журнал службы.";
            logger.LogError(ex, "Database discovery failed");
        }
        finally
        {
            lock (_gate) _status = _status with
            {
                IsScanning = false,
                FinishedAt = DateTime.UtcNow,
                Stage = null,
                Error = error
            };
        }
    }

    public sealed record ScanStatus(bool IsScanning, DateTime? StartedAt, DateTime? FinishedAt, string? Stage, string? Error);
}
