using OneSGetDatabases.Core.Interfaces;
using OneSGetDatabases.Core.Models;

namespace OneSGetDatabases.Web.Workers;

internal sealed class ServiceScheduleWorker(
    ServiceScheduleStore store, IOneSServiceManager services, TimeProvider time,
    ILogger<ServiceScheduleWorker> logger) : BackgroundService
{
    private static readonly TimeSpan CheckInterval = TimeSpan.FromSeconds(3);

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        while (!stoppingToken.IsCancellationRequested)
        {
            try
            {
                using var lease = store.TryAcquireWorkerLease();
                if (lease is not null)
                {
                    await store.MarkInterruptedAsync(stoppingToken);
                    await ProcessQueueAsync(stoppingToken);
                }
            }
            catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested)
            {
                return;
            }
            catch (Exception error)
            {
                logger.LogError(error, "Could not read or claim a scheduled 1C service action");
            }
            await Task.Delay(CheckInterval, time, stoppingToken);
        }
    }

    private async Task ProcessQueueAsync(CancellationToken token)
    {
        while (!token.IsCancellationRequested)
        {
            var job = await store.ClaimAsync(time.GetUtcNow(), token);
            if (job is null)
            {
                await Task.Delay(CheckInterval, time, token);
                continue;
            }

            ServiceActionResult result;
            try
            {
                result = await services.ExecuteServiceActionAsync(new ServiceActionRequest
                {
                    Host = job.Host,
                    ServiceName = job.ServiceName,
                    Action = job.Action
                }, job.ClientIp, CancellationToken.None, job.CreatedBy);
            }
            catch (Exception error)
            {
                logger.LogError(error, "Scheduled 1C service action {JobId} failed", job.Id);
                result = new ServiceActionResult { Message = "Не удалось выполнить задание. Проверьте состояние службы и журнал." };
            }

            while (true)
            {
                try
                {
                    await store.FinishAsync(job.Id, result.Success ? "completed" : "failed", result.Message,
                        CancellationToken.None);
                    break;
                }
                catch (Exception error)
                {
                    logger.LogError(error, "Could not save the result of scheduled 1C service action {JobId}", job.Id);
                    await Task.Delay(CheckInterval, time, token);
                }
            }
        }
    }
}
