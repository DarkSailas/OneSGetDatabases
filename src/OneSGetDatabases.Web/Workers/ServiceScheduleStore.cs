using System.Text.Json;

namespace OneSGetDatabases.Web.Workers;

public record ScheduledServiceAction(
    Guid Id, string Host, string ServiceName, string DisplayName, int ClusterPort, string Environment,
    string Action, DateTimeOffset ScheduledAt, string? CreatedBy, string ClientIp,
    string Status = "pending", string? Message = null);

public sealed class ServiceScheduleStore(string directory)
{
    private string QueuePath => Path.Combine(directory, "service-schedule.json");

    public Task<List<ScheduledServiceAction>> ListAsync(CancellationToken token) =>
        WithQueueAsync(queue => (queue, false), token);

    public Task<ScheduledServiceAction> AddAsync(ScheduledServiceAction job, CancellationToken token) =>
        WithQueueAsync(queue =>
        {
            queue.Add(job);
            return (job, true);
        }, token);

    public Task<(ScheduledServiceAction? Job, bool Changed)> CancelAsync(Guid id, CancellationToken token) =>
        WithQueueAsync<(ScheduledServiceAction?, bool)>(queue =>
        {
            var index = queue.FindIndex(job => job.Id == id);
            if (index < 0) return ((null, false), false);
            var job = queue[index];
            if (job.Status != "pending") return ((job, false), false);
            queue[index] = job with { Status = "cancelled" };
            return ((queue[index], true), true);
        }, token);

    internal Task<ScheduledServiceAction?> ClaimAsync(DateTimeOffset now, CancellationToken token) =>
        WithQueueAsync<ScheduledServiceAction?>(queue =>
        {
            var due = queue.Where(job => job.Status == "pending" && job.ScheduledAt <= now)
                .MinBy(job => job.ScheduledAt);
            if (due is null) return (null, false);
            var running = due with { Status = "running" };
            queue[queue.IndexOf(due)] = running;
            return (running, true);
        }, token);

    internal Task FinishAsync(Guid id, string status, string? message, CancellationToken token) =>
        WithQueueAsync(queue =>
        {
            var index = queue.FindIndex(job => job.Id == id && job.Status == "running");
            if (index < 0) return (false, false);
            queue[index] = queue[index] with { Status = status, Message = message };
            return (true, true);
        }, token);

    internal Task MarkInterruptedAsync(CancellationToken token) =>
        WithQueueAsync(queue =>
        {
            var changed = false;
            for (var index = 0; index < queue.Count; index++)
            {
                if (queue[index].Status != "running") continue;
                queue[index] = queue[index] with
                {
                    Status = "interrupted",
                    Message = "Веб-служба остановилась во время выполнения. Проверьте состояние службы 1С."
                };
                changed = true;
            }
            return (changed, changed);
        }, token);

    internal FileStream? TryAcquireWorkerLease() => TryAcquireLease("service-schedule.worker.lock");

    private async Task<T> WithQueueAsync<T>(
        Func<List<ScheduledServiceAction>, (T Value, bool Changed)> update, CancellationToken token)
    {
        FileStream? lease;
        do
        {
            token.ThrowIfCancellationRequested();
            lease = TryAcquireLease("service-schedule.store.lock");
            if (lease is null) await Task.Delay(50, token);
        } while (lease is null);

        using (lease)
        {
            List<ScheduledServiceAction> queue;
            try
            {
                using var input = File.OpenRead(QueuePath);
                queue = await JsonSerializer.DeserializeAsync<List<ScheduledServiceAction>>(input, cancellationToken: token)
                    ?? throw new JsonException("Service schedule is empty.");
            }
            catch (FileNotFoundException)
            {
                queue = [];
            }
            var (value, changed) = update(queue);
            if (changed)
            {
                var temporary = QueuePath + ".tmp";
                using (var output = File.Create(temporary))
                {
                    await JsonSerializer.SerializeAsync(output, queue, cancellationToken: token);
                    output.Flush(flushToDisk: true);
                }
                File.Move(temporary, QueuePath, overwrite: true);
            }
            return value;
        }
    }

    private FileStream? TryAcquireLease(string name)
    {
        Directory.CreateDirectory(directory);
        try
        {
            return new FileStream(Path.Combine(directory, name), FileMode.OpenOrCreate, FileAccess.ReadWrite, FileShare.None);
        }
        catch (IOException error) when ((error.HResult & 0xffff) is 11 or 32 or 33)
        {
            return null;
        }
    }
}
