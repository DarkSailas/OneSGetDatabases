using ClosedXML.Excel;
using System.Threading.Channels;
using OneSGetDatabases.Core.Models;

namespace OneSGetDatabases.Web;

public sealed class DatabaseEventExports(
    InfobaseEventLog eventLog, TimeProvider time, ILogger<DatabaseEventExports> logger) : BackgroundService
{
    public const string ContentType = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
    public const string FileName = "1C_Recent_Events.xlsx";
    private static readonly TimeZoneInfo MoscowTime = TimeZoneInfo.FindSystemTimeZoneById("Russian Standard Time");
    private static readonly TimeSpan Retention = TimeSpan.FromMinutes(30);
    private readonly object gate = new();
    private readonly Dictionary<Guid, ExportJob> jobs = new();
    private readonly Channel<ExportJob> queue = Channel.CreateBounded<ExportJob>(
        new BoundedChannelOptions(4) { SingleReader = true });

    public Guid? Enqueue(string owner, InfoBaseItem[] databases)
    {
        lock (gate)
        {
            RemoveExpiredJobs();
            if (jobs.Count >= 32)
                return null;

            var job = new ExportJob(Guid.NewGuid(), owner, databases);
            if (!queue.Writer.TryWrite(job))
                return null;

            jobs.Add(job.Id, job);
            return job.Id;
        }
    }

    public ExportStatus? GetStatus(Guid id, string owner)
    {
        lock (gate)
        {
            RemoveExpiredJobs();
            return FindJob(id, owner) is { } job
                ? new ExportStatus(job.State, Volatile.Read(ref job.Processed), job.Total, Volatile.Read(ref job.Incomplete),
                    job.StartedAt)
                : null;
        }
    }

    public byte[]? GetFile(Guid id, string owner)
    {
        lock (gate)
        {
            RemoveExpiredJobs();
            return FindJob(id, owner)?.File;
        }
    }

    private ExportJob? FindJob(Guid id, string owner) =>
        jobs.TryGetValue(id, out var job) && job.Owner == owner ? job : null;

    private void RemoveExpiredJobs()
    {
        var cutoff = time.GetUtcNow() - Retention;
        foreach (var id in jobs.Values.Where(job => job.FinishedAt <= cutoff).Select(job => job.Id).ToArray())
            jobs.Remove(id);
    }

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        await foreach (var job in queue.Reader.ReadAllAsync(stoppingToken))
        {
            lock (gate)
            {
                job.StartedAt = time.GetUtcNow();
                job.State = "running";
            }

            logger.LogInformation("Recent events Excel export {ExportId} started for {DatabaseCount} databases",
                job.Id, job.Total);
            byte[]? file = null;
            try
            {
                file = await BuildAsync(job.Databases, stoppingToken, result =>
                {
                    if (result.Status is not ("ok" or "empty"))
                        Interlocked.Increment(ref job.Incomplete);
                    Interlocked.Increment(ref job.Processed);
                });
                logger.LogInformation("Recent events Excel export {ExportId} completed ({FileSize} bytes)",
                    job.Id, file.Length);
            }
            catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested)
            {
                return;
            }
            catch (Exception exception)
            {
                logger.LogError(exception, "Recent events Excel export {ExportId} failed", job.Id);
            }

            lock (gate)
            {
                job.File = file;
                job.State = file is null ? "failed" : "completed";
                job.FinishedAt = time.GetUtcNow();
                job.Databases = [];
            }
        }
    }

    public sealed record ExportStatus(string State, int Processed, int Total, int Incomplete, DateTimeOffset? StartedAt);

    private sealed class ExportJob(Guid id, string owner, InfoBaseItem[] databases)
    {
        public Guid Id { get; } = id;
        public string Owner { get; } = owner;
        public InfoBaseItem[] Databases { get; set; } = databases;
        public int Total { get; } = databases.Length;
        public string State { get; set; } = "queued";
        public int Processed;
        public int Incomplete;
        public DateTimeOffset? StartedAt { get; set; }
        public DateTimeOffset? FinishedAt { get; set; }
        public byte[]? File { get; set; }
    }

    public async Task<byte[]> BuildAsync(InfoBaseItem[] databases, CancellationToken cancellationToken,
        Action<InfobaseEvents>? reportDatabaseRead = null)
    {
        var results = new InfobaseEvents[databases.Length];
        await Parallel.ForEachAsync(Enumerable.Range(0, databases.Length), new ParallelOptions
        {
            MaxDegreeOfParallelism = InfobaseEventLog.MaxConcurrentReads,
            CancellationToken = cancellationToken
        }, async (index, token) =>
        {
            var result = await eventLog.ReadForExportAsync(databases[index], token);
            results[index] = result;
            reportDatabaseRead?.Invoke(result);
        });

        using var workbook = new XLWorkbook();
        var sheet = workbook.AddWorksheet("Последние события");
        string[] headers = ["База", "Среда", "Кластер", "Период (ч)", "Статус журнала",
            "Дата и время (1С)", "Активность", "Событие", "Пользователь", "Приложение", "Компьютер", "Диагностика", "Опрос журнала (МСК)"];
        for (int column = 0; column < headers.Length; column++)
            sheet.Cell(1, column + 1).Value = headers[column];

        int row = 2;
        for (int index = 0; index < databases.Length; index++)
        {
            cancellationToken.ThrowIfCancellationRequested();
            var database = databases[index];
            var result = results[index];
            foreach (var entry in result.Events.DefaultIfEmpty())
            {
                sheet.Cell(row, 1).Value = database.Name;
                sheet.Cell(row, 2).Value = database.Environment;
                sheet.Cell(row, 3).Value = database.Cluster;
                sheet.Cell(row, 4).Value = result.LookbackHours;
                sheet.Cell(row, 5).Value = GetStatusLabel(result.Status);
                sheet.Cell(row, 13).Value = TimeZoneInfo.ConvertTime(result.CollectedAt, MoscowTime).DateTime;
                if (result.Diagnostic is not null)
                    sheet.Cell(row, 12).Value = result.Diagnostic;
                if (entry is not null)
                {
                    sheet.Cell(row, 6).Value = entry.Date;
                    sheet.Cell(row, 7).Value = entry.Kind == "login" ? "Вход" : "Обмен";
                    sheet.Cell(row, 8).Value = entry.Event;
                    sheet.Cell(row, 9).Value = entry.User;
                    sheet.Cell(row, 10).Value = entry.Application;
                    sheet.Cell(row, 11).Value = entry.Computer;
                }
                row++;
            }
        }

        sheet.Column(6).Style.DateFormat.Format = "dd.mm.yyyy hh:mm:ss";
        sheet.Column(13).Style.DateFormat.Format = "dd.mm.yyyy hh:mm:ss";
        sheet.Range(1, 1, row - 1, headers.Length).CreateTable();
        sheet.SheetView.FreezeRows(1);
        sheet.Columns(1, headers.Length).AdjustToContents(1, Math.Min(row - 1, 100), 12, 44);

        using var stream = new MemoryStream();
        workbook.SaveAs(stream);
        return stream.ToArray();
    }

    private static string GetStatusLabel(string status) => status switch
    {
        "ok" => "События найдены",
        "partial" => "Журнал прочитан частично",
        "empty" => "Нет подходящих событий",
        "sourceNotConfigured" => "Источник не настроен",
        "journalNotFound" => "Журнал не найден",
        "accessDenied" => "Нет доступа к журналу",
        "exportFailed" => "Ошибка чтения ibcmd",
        "toolUnavailable" => "ibcmd недоступен",
        "timeout" => "Истекло время чтения",
        _ => "Журнал недоступен"
    };
}
