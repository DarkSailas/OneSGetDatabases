using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;
using Microsoft.Extensions.DependencyInjection;
using OneSGetDatabases.Core.Interfaces;
using OneSGetDatabases.Core.Models;

namespace OneSGetDatabases.Web.Workers;

public class DiscoveryBackgroundWorker : BackgroundService
{
    private readonly IServiceProvider _serviceProvider;
    private readonly IDatabaseCacheService _cache;
    private readonly DiscoveryRun _discovery;
    private readonly ILogger<DiscoveryBackgroundWorker> _logger;
    private readonly SchedulerConfig _config;

    private static readonly TimeZoneInfo MoscowTime = TimeZoneInfo.FindSystemTimeZoneById("Russian Standard Time");

    public DiscoveryBackgroundWorker(
        IServiceProvider serviceProvider,
        IDatabaseCacheService cache,
        DiscoveryRun discovery,
        IOptions<SchedulerConfig> config,
        ILogger<DiscoveryBackgroundWorker> logger)
    {
        _serviceProvider = serviceProvider;
        _cache = cache;
        _discovery = discovery;
        _logger = logger;
        _config = config.Value;
    }

    internal static DateTimeOffset NextDiscoveryAt(DateTimeOffset now)
    {
        var midnight = TimeZoneInfo.ConvertTime(now, MoscowTime).Date.AddDays(1);
        return new DateTimeOffset(midnight, MoscowTime.GetUtcOffset(midnight));
    }

    protected override Task ExecuteAsync(CancellationToken stoppingToken) =>
        Task.WhenAll(RunDiscoveryScheduleAsync(stoppingToken), RunConfluenceScheduleAsync(stoppingToken));

    private async Task RunDiscoveryScheduleAsync(CancellationToken stoppingToken)
    {
        // A fresh install has no inventory to show until the first successful scan.
        if (_cache.LastScanTime == DateTime.MinValue && !stoppingToken.IsCancellationRequested)
            _discovery.TryStart(out _);

        while (!stoppingToken.IsCancellationRequested)
        {
            var now = DateTimeOffset.UtcNow;
            var next = NextDiscoveryAt(now);
            _logger.LogInformation("Next scheduled 1C database discovery: {NextRun}", next);
            await Task.Delay(next - now, stoppingToken);

            try
            {
                _discovery.TryStart(out var completion);
                await completion.WaitAsync(stoppingToken);

                using var scope = _serviceProvider.CreateScope();
                var serviceManager = scope.ServiceProvider.GetService<IOneSServiceManager>();
                if (serviceManager != null)
                    await serviceManager.GetAllServicesStatusAsync(forceRefresh: true, cancellationToken: stoppingToken);
            }
            catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested)
            {
                break;
            }
            catch (Exception ex)
            {
                _logger.LogError(ex, "Scheduled discovery or refresh of 1C services status failed.");
            }
        }
    }

    private async Task RunConfluenceScheduleAsync(CancellationToken stoppingToken)
    {
        if (!_config.EnableAutoSyncConfluence)
            return;

        while (!stoppingToken.IsCancellationRequested)
        {
            var now = DateTimeOffset.Now;
            var next = NextConfluenceAt(now);
            await Task.Delay(next - now, stoppingToken);

            // Only publish when discovery has produced data.
            if (_cache.GetAll().Count > 0)
            {
                using var scope = _serviceProvider.CreateScope();
                await RunConfluenceSyncAsync(scope.ServiceProvider, stoppingToken);
            }
        }
    }

    private DateTimeOffset NextConfluenceAt(DateTimeOffset now)
    {
        if (TimeSpan.TryParse(_config.ConfluenceSyncTime, out var time) && time >= TimeSpan.Zero && time < TimeSpan.FromDays(1))
        {
            var next = now.Date.Add(time);
            if (next <= now.DateTime)
                next = next.AddDays(1);
            return new DateTimeOffset(next, TimeZoneInfo.Local.GetUtcOffset(next));
        }

        var hours = _config.ConfluenceSyncIntervalHours > 0 ? _config.ConfluenceSyncIntervalHours : 24;
        return now.AddHours(hours);
    }

    private async Task RunConfluenceSyncAsync(IServiceProvider sp, CancellationToken cancellationToken)
    {
        _logger.LogInformation("Starting scheduled Confluence synchronization cycle...");

        try
        {
            var publisher = sp.GetRequiredService<IConfluencePublisher>();

            var devBases = _cache.GetDev();
            var prodBases = _cache.GetProd();

            bool success = await publisher.PublishAllAsync(devBases, prodBases, cancellationToken);
            if (success)
            {
                _cache.MarkConfluenceSyncCompleted();
                _logger.LogInformation("Scheduled Confluence sync successfully published for DEV, PROD and SA_INFO.");
            }
            else
            {
                _logger.LogWarning("Scheduled Confluence publishing encountered errors.");
            }
        }
        catch (OperationCanceledException) when (cancellationToken.IsCancellationRequested)
        {
            throw;
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Failed to complete scheduled Confluence sync cycle: {Message}", ex.Message);
        }
    }
}
