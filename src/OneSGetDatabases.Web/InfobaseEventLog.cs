using System.Collections.Concurrent;
using System.ComponentModel;
using System.Diagnostics;
using System.Globalization;
using System.Text;
using System.Text.Json;
using System.Text.Unicode;
using Microsoft.Extensions.Options;
using OneSGetDatabases.Core.Interfaces;
using OneSGetDatabases.Core.Models;
using OneSGetDatabases.Core.Services;

namespace OneSGetDatabases.Web;

public sealed class EventLogOptions
{
    public string IbcmdPath { get; set; } = "";
    public string TimeZoneId { get; set; } = "";
    public int LookbackHours { get; set; } = 24;
    public int TimeoutSeconds { get; set; } = 20;
    public int CopyTimeoutSeconds { get; set; } = 180;
    public int ExportTimeoutSeconds { get; set; } = 120;
    public string[] ExchangeUserPrefixes { get; set; } = ["Обмен_"];
    public EventLogSource[] Sources { get; set; } = [];
}

public sealed class EventLogSource
{
    public string Cluster { get; set; } = "";
    public string RegistryDirectory { get; set; } = "";
}

public sealed record InfobaseEvent(DateTime Date, string Kind, string Event, string User, string Application, string Computer);
public sealed record InfobaseEvents(int LookbackHours, string Status, IReadOnlyList<InfobaseEvent> Events,
    string? Diagnostic = null)
{
    public DateTimeOffset CollectedAt { get; init; }
}

public sealed class InfobaseEventLog(
    IOptions<EventLogOptions> settings,
    IRacService rac,
    TimeProvider clock,
    ILogger<InfobaseEventLog> logger) : IDisposable
{
    internal const int MaxConcurrentReads = 4;
    private const int RecentWindowHours = 2;
    private const int EventLimit = 5;
    private static readonly Encoding Dos866 = CodePagesEncodingProvider.Instance.GetEncoding(866)!;
    private static readonly Encoding Windows1251 = CodePagesEncodingProvider.Instance.GetEncoding(1251)!;
    // ibcmd uses a shared native data directory even when journal paths differ.
    private static readonly SemaphoreSlim NativeExportSlot = new(1);
    private readonly EventLogOptions _options = settings.Value;
    private readonly SemaphoreSlim _processSlots = new(MaxConcurrentReads);

    private readonly ConcurrentDictionary<JournalKey, InfobaseEvents> _snapshots = new();

    // A fixed set of locks bounds memory while coalescing reads of the same journal.
    private readonly SemaphoreSlim[] _journalSlots =
        Enumerable.Range(0, 64).Select(_ => new SemaphoreSlim(1)).ToArray();

    public Task<InfobaseEvents> ReadAsync(InfoBaseItem database, CancellationToken cancellationToken) =>
        ReadSnapshotAsync(database, cancellationToken);

    internal Task<InfobaseEvents> ReadForExportAsync(InfoBaseItem database, CancellationToken cancellationToken) =>
        ReadSnapshotAsync(database, cancellationToken, reuseFailures: true);

    internal Task<InfobaseEvents> RefreshSnapshotAsync(InfoBaseItem database, DateTimeOffset refreshStartedAt,
        CancellationToken cancellationToken) =>
        ReadSnapshotAsync(database, cancellationToken, refreshStartedAt: refreshStartedAt);

    private async Task<InfobaseEvents> ReadSnapshotAsync(InfoBaseItem database, CancellationToken cancellationToken,
        bool reuseFailures = false, DateTimeOffset? refreshStartedAt = null)
    {
        cancellationToken.ThrowIfCancellationRequested();
        var key = JournalKey.From(database);
        if (_snapshots.TryGetValue(key, out var saved) && IsReusable(saved, reuseFailures, refreshStartedAt))
            return saved;

        var slot = _journalSlots[(uint)key.GetHashCode() % (uint)_journalSlots.Length];
        await slot.WaitAsync(cancellationToken);
        try
        {
            if (_snapshots.TryGetValue(key, out var latest) &&
                (!ReferenceEquals(saved, latest) || IsReusable(latest, reuseFailures, refreshStartedAt)))
                return latest;

            var result = await ReadCurrentAsync(database, cancellationToken);
            _snapshots[key] = result;
            return result;
        }
        finally
        {
            slot.Release();
        }
    }

    private bool IsReusable(InfobaseEvents saved, bool reuseFailures, DateTimeOffset? refreshStartedAt)
    {
        if (refreshStartedAt is { } start)
            return saved.CollectedAt >= start;

        var maxAge = reuseFailures || saved.Status is "ok" or "empty" or "partial"
            ? TimeSpan.FromHours(26) : TimeSpan.FromMinutes(5);
        return clock.GetUtcNow() - saved.CollectedAt < maxAge;
    }

    internal void PruneSnapshots(IReadOnlyList<InfoBaseItem> databases)
    {
        var activeKeys = databases.Select(JournalKey.From).ToHashSet();
        foreach (var key in _snapshots.Keys)
        {
            if (!activeKeys.Contains(key))
                _snapshots.TryRemove(key, out _);
        }
    }

    private readonly record struct JournalKey(string UniqueKey, string DatabaseId, string ClusterId,
        string ClusterPath, int? ClusterManagerPort)
    {
        public static JournalKey From(InfoBaseItem database) =>
            new(database.UniqueKey, database.UUID, database.ClusterUUID, database.ClusterPath, database.ClusterManagerPort);
    }

    private async Task<InfobaseEvents> ReadCurrentAsync(InfoBaseItem database, CancellationToken cancellationToken)
    {
        var collectedAt = clock.GetUtcNow();
        var result = await ReadJournalAsync(database, collectedAt, cancellationToken);
        return result with { CollectedAt = collectedAt };
    }

    private async Task<InfobaseEvents> ReadJournalAsync(
        InfoBaseItem database, DateTimeOffset collectedAt, CancellationToken cancellationToken)
    {
        int hours = Math.Clamp(_options.LookbackHours, 1, 168);
        if (!Guid.TryParse(database.UUID, out var databaseId))
            return new(hours, "unavailable", []);

        await _processSlots.WaitAsync(cancellationToken);
        string phase = "Поиск каталога журнала";
        IReadOnlyList<InfobaseEvent> recentEvents = [];
        try
        {
            string? executable = FindIbcmd();
            if (executable is null)
                return new(hours, "toolUnavailable", []);

            string? path;
            using (var lookupTimeout = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken))
            {
                lookupTimeout.CancelAfter(TimeSpan.FromSeconds(Math.Clamp(_options.TimeoutSeconds, 5, 120)));
                path = await Task.Run(() => FindJournalDirectory(database, databaseId, lookupTimeout.Token),
                    lookupTimeout.Token);
                lookupTimeout.Token.ThrowIfCancellationRequested();
            }
            if (path is null)
                return new(hours, "sourceNotConfigured", [],
                    "В каталоге отсутствует путь к рабочему каталогу службы 1С. Проверьте доступ к службе или укажите сетевую папку журнала.");

            var zone = string.IsNullOrWhiteSpace(_options.TimeZoneId)
                ? TimeZoneInfo.Local
                : TimeZoneInfo.FindSystemTimeZoneById(_options.TimeZoneId);
            var from = TimeZoneInfo.ConvertTime(collectedAt, zone).DateTime.AddHours(-hours);
            DateTime? recentFrom = hours > RecentWindowHours ? from.AddHours(hours - RecentWindowHours) : null;
            bool retried = false;
            while (true)
            {
                phase = "Копирование файлов журнала";
                try
                {
                    var (events, invalidRows, failure, exportedFrom) = await ExportJournalAsync(executable, path,
                        from, recentFrom, cancellationToken, () => phase = "Выполнение ibcmd");
                    if (failure is not null)
                        logger.LogWarning(failure, "ibcmd partially exported the journal for {Cluster}/{Database}",
                            database.Cluster, database.Name);
                    if (invalidRows > 0)
                        logger.LogWarning("Skipped {InvalidRows} invalid ibcmd JSON lines for {Cluster}/{Database}",
                            invalidRows, database.Cluster, database.Name);
                    if (exportedFrom > from && (events.Count < EventLimit || failure is not null || invalidRows > 0))
                    {
                        recentEvents = events;
                        recentFrom = null;
                        continue;
                    }
                    if (failure is not null || invalidRows > 0)
                        return new(hours, "partial", events.Count >= recentEvents.Count ? events : recentEvents,
                            failure?.Diagnostic ?? $"Пропущено строк с некорректным JSON: {invalidRows}");
                    return new(hours, events.Count == 0 ? "empty" : "ok", events);
                }
                catch (JournalExportException ex) when (!retried && ex.RetryWithFreshCopy)
                {
                    retried = true;
                    recentFrom = null;
                    logger.LogWarning(ex, "Retrying the journal export with a fresh copy for {Cluster}/{Database}",
                        database.Cluster, database.Name);
                }
            }
        }
        catch (OperationCanceledException) when (!cancellationToken.IsCancellationRequested)
        {
            logger.LogWarning("Event log export timed out for {Cluster}/{Database}: {Phase}",
                database.Cluster, database.Name, phase);
            return new(hours, recentEvents.Count == 0 ? "timeout" : "partial", recentEvents,
                $"{phase}: превышено время ожидания");
        }
        catch (Exception ex) when (ex is IOException or Win32Exception or InvalidOperationException
            or JsonException or TimeZoneNotFoundException or InvalidTimeZoneException or UnauthorizedAccessException or ArgumentException)
        {
            logger.LogWarning(ex, "Event log export failed for {Cluster}/{Database}", database.Cluster, database.Name);
            string status = ex switch
            {
                UnauthorizedAccessException => "accessDenied",
                JournalNotFoundException => "journalNotFound",
                JournalExportException or Win32Exception => "exportFailed",
                _ => "unavailable"
            };
            string? detail = ex switch
            {
                JournalExportException failure => failure.Diagnostic,
                Win32Exception failure => $"Код Windows при запуске ibcmd: {failure.NativeErrorCode}",
                JournalNotFoundException => "Проверьте наличие файлов журнала в рабочем каталоге кластера 1С.",
                UnauthorizedAccessException => $"{phase}: отказано в доступе",
                IOException failure => $"{phase}: код Windows {failure.HResult & 0xFFFF}",
                _ => null
            };
            return new(hours, recentEvents.Count == 0 ? status : "partial", recentEvents, detail);
        }
        finally
        {
            _processSlots.Release();
        }
    }

    private string? FindIbcmd()
    {
        if (!string.IsNullOrWhiteSpace(_options.IbcmdPath))
        {
            return Path.IsPathFullyQualified(_options.IbcmdPath) && File.Exists(_options.IbcmdPath)
                ? _options.IbcmdPath
                : null;
        }

        string? racDirectory = Path.GetDirectoryName(rac.RacPath);
        if (racDirectory is not null && Path.IsPathFullyQualified(racDirectory))
        {
            string sibling = Path.Combine(racDirectory, "ibcmd.exe");
            if (File.Exists(sibling))
                return sibling;
        }

        foreach (var folder in new[] { Environment.SpecialFolder.ProgramFiles, Environment.SpecialFolder.ProgramFilesX86 })
        {
            string programFiles = Environment.GetFolderPath(folder);
            if (programFiles.Length == 0)
                continue;

            string platformRoot = Path.Combine(programFiles, "1cv8");
            if (!Directory.Exists(platformRoot))
                continue;

            var installed = Directory.EnumerateDirectories(platformRoot, "*", new EnumerationOptions
                {
                    IgnoreInaccessible = true,
                    AttributesToSkip = FileAttributes.ReparsePoint
                })
                .Select(directory => (Directory: directory, Version: Version.TryParse(Path.GetFileName(directory), out var version) ? version : null))
                .Where(platform => platform.Version is not null)
                .OrderByDescending(platform => platform.Version)
                .Select(platform => Path.Combine(platform.Directory, "bin", "ibcmd.exe"))
                .FirstOrDefault(File.Exists);
            if (installed is not null)
                return installed;
        }

        return null;
    }

    internal string? FindJournalDirectory(InfoBaseItem database, Guid databaseId, CancellationToken cancellationToken)
    {
        var source = Array.Find(_options.Sources, source =>
            string.Equals(source.Cluster, database.Cluster, StringComparison.OrdinalIgnoreCase));
        if (source is not null)
        {
            if (!Path.IsPathFullyQualified(source.RegistryDirectory))
                throw new IOException("The configured registry directory must be an absolute path.");

            string journal = Path.Combine(source.RegistryDirectory, databaseId.ToString("D"), "1Cv8Log");
            if (IsJournalDirectory(journal))
                return journal;

            throw new JournalNotFoundException($"Registration journal was not found in '{journal}'.");
        }

        string agentDirectory = database.ClusterPath.Trim(' ', '"');
        if (!Path.IsPathFullyQualified(agentDirectory))
        {
            logger.LogWarning("The 1C agent data directory is missing from the catalog for {Cluster}", database.Cluster);
            return null;
        }

        if (!Uri.TryCreate("tcp://" + database.Cluster, UriKind.Absolute, out var address) || address.Port <= 0)
            throw new IOException("The catalog has an invalid 1C agent address.");

        string host = address.IdnHost;
        bool isLocal = address.IsLoopback ||
            host.Split('.', 2)[0].Equals(Environment.MachineName, StringComparison.OrdinalIgnoreCase);
        string root = Path.TrimEndingDirectorySeparator(isLocal
            ? agentDirectory
            : OneSServiceManager.ToUncPath(host, agentDirectory));
        string journalSuffix = Path.Combine(databaseId.ToString("D"), "1Cv8Log");
        if (Path.GetFileName(root).StartsWith("reg_", StringComparison.OrdinalIgnoreCase))
        {
            string journal = Path.Combine(root, journalSuffix);
            if (IsJournalDirectory(journal))
                return journal;
        }
        else
        {
            if (database.ClusterManagerPort is > 0 and <= 65535)
            {
                string primary = "reg_" + database.ClusterManagerPort.Value.ToString(CultureInfo.InvariantCulture);
                string journal = Path.Combine(root, primary, journalSuffix);
                if (IsJournalDirectory(journal))
                    return journal;
            }

            string? found = null;
            foreach (string registry in Directory.EnumerateDirectories(root, "reg_*"))
            {
                cancellationToken.ThrowIfCancellationRequested();
                string journal = Path.Combine(registry, journalSuffix);
                if (!IsJournalDirectory(journal))
                    continue;

                if (found is not null)
                    throw new IOException($"Multiple registration journals for {databaseId:D} were found in '{root}'.");

                found = journal;
            }

            if (found is not null)
                return found;
        }

        throw new JournalNotFoundException($"Registration journal for {databaseId:D} was not found in '{root}'.");
    }

    private static bool IsJournalDirectory(string directory)
    {
        try
        {
            return (File.GetAttributes(directory) & FileAttributes.Directory) != 0;
        }
        catch (Exception ex) when (ex is DirectoryNotFoundException or FileNotFoundException)
        {
            return false;
        }
    }

    private async Task<(IReadOnlyList<InfobaseEvent> Events, int InvalidRows, JournalExportException? Failure, DateTime From)> ExportJournalAsync(
        string executable, string source, DateTime from, DateTime? recentFrom, CancellationToken cancellationToken,
        Action onExportStart)
    {
        var workspace = Directory.CreateTempSubdirectory("ones-eventlog-");
        try
        {
            string snapshot = Path.Combine(workspace.FullName, "1Cv8Log");
            string journal;
            using (var copyTimeout = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken))
            {
                copyTimeout.CancelAfter(TimeSpan.FromSeconds(Math.Clamp(_options.CopyTimeoutSeconds, 5, 900)));
                (journal, from) = await PrepareJournalAsync(source, snapshot, from, recentFrom, copyTimeout.Token);
                copyTimeout.Token.ThrowIfCancellationRequested();
            }

            await NativeExportSlot.WaitAsync(cancellationToken);
            try
            {
                onExportStart();
                using var timeout = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken);
                timeout.CancelAfter(TimeSpan.FromSeconds(Math.Clamp(_options.ExportTimeoutSeconds, 5, 600)));
                var result = await RunExportAsync(executable, journal, source, workspace.FullName, from, timeout.Token);
                return (result.Events, result.InvalidRows, result.Failure, from);
            }
            finally
            {
                NativeExportSlot.Release();
            }
        }
        finally
        {
            for (int attempt = 0; ; attempt++)
            {
                try
                {
                    workspace.Delete(recursive: true);
                    break;
                }
                catch (DirectoryNotFoundException)
                {
                    break;
                }
                catch (IOException ex) when (attempt < 3 && (ex.HResult & 0xFFFF) is 32 or 33 or 145)
                {
                    await Task.Delay(TimeSpan.FromMilliseconds(100 * (attempt + 1)));
                }
                catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
                {
                    logger.LogWarning(ex, "Could not remove temporary journal directory {Directory}", workspace.FullName);
                    break;
                }
            }
        }
    }

    internal static async Task<string> PrepareJournalAsync(
        string source, string snapshot, DateTime from, CancellationToken cancellationToken) =>
        (await PrepareJournalAsync(source, snapshot, from, null, cancellationToken)).Path;

    internal static async Task<(string Path, DateTime From)> PrepareJournalAsync(
        string source, string snapshot, DateTime from, DateTime? recentFrom, CancellationToken cancellationToken)
    {
        cancellationToken.ThrowIfCancellationRequested();
        string dictionary = Path.Combine(source, "1Cv8.lgf");
        try
        {
            File.GetAttributes(dictionary);
        }
        catch (FileNotFoundException)
        {
            string legacy = Path.Combine(source, "1Cv8.lgd");
            try
            {
                File.GetAttributes(legacy);
            }
            catch (FileNotFoundException)
            {
                throw new JournalNotFoundException($"Registration journal files were not found in '{source}'.");
            }

            Directory.CreateDirectory(snapshot);
            await CopyLegacyJournalAsync(legacy, snapshot, cancellationToken);
            return (snapshot, from);
        }

        Directory.CreateDirectory(snapshot);
        string[] paths = Directory.GetFiles(source, "*.lgp");
        var segments = SelectJournalSegments(paths, from);
        if (recentFrom is { } recent && segments.Count >= 4)
        {
            var recentSegments = SelectJournalSegments(paths, recent);
            // Avoid two exports when the shorter window saves little copying.
            if (segments.Count - recentSegments.Count >= 3)
            {
                from = recent;
                segments = recentSegments;
            }
        }
        foreach (string segment in segments)
            await CopyJournalFileAsync(segment, snapshot, cancellationToken);
        // A live segment can introduce new dictionary entries while it is being copied.
        await CopyJournalFileAsync(dictionary, snapshot, cancellationToken);
        return (snapshot, from);
    }

    private static async Task CopyLegacyJournalAsync(
        string source, string snapshot, CancellationToken cancellationToken)
    {
        string copy = Path.Combine(snapshot, Path.GetFileName(source));
        for (int attempt = 0; attempt < 3; attempt++)
        {
            cancellationToken.ThrowIfCancellationRequested();
            var before = new FileInfo(source);
            long length = before.Length;
            DateTime lastWrite = before.LastWriteTimeUtc;
            byte[] header = await ReadLegacyJournalHeaderAsync(source, cancellationToken);
            if (!HasLegacyTransactionFiles(source))
            {
                await CopyJournalFileAsync(source, snapshot, cancellationToken);
                var after = new FileInfo(source);
                if (after.Length == length && after.LastWriteTimeUtc == lastWrite && !HasLegacyTransactionFiles(source))
                {
                    byte[] copiedHeader = await ReadLegacyJournalHeaderAsync(copy, cancellationToken);
                    byte[] currentHeader = await ReadLegacyJournalHeaderAsync(source, cancellationToken);
                    if (header.AsSpan().SequenceEqual(copiedHeader) && header.AsSpan().SequenceEqual(currentHeader))
                        return;
                }

                File.Delete(copy);
            }

            if (attempt < 2)
                await Task.Delay(TimeSpan.FromMilliseconds(250 * (attempt + 1)), cancellationToken);
        }

        throw new JournalExportException($"Legacy registration journal changed during copying or has an active transaction: '{source}'.",
            "Журнал LGD меняется или содержит файлы транзакций. Не удалось получить стабильную копию.");
    }

    private static bool HasLegacyTransactionFiles(string source)
    {
        foreach (string suffix in new[] { "-wal", "-journal" })
        {
            try
            {
                File.GetAttributes(source + suffix);
                return true;
            }
            catch (FileNotFoundException)
            {
            }
        }

        return false;
    }

    private static async Task<byte[]> ReadLegacyJournalHeaderAsync(string source, CancellationToken cancellationToken)
    {
        await using var stream = new FileStream(source, FileMode.Open, FileAccess.Read,
            FileShare.ReadWrite | FileShare.Delete, 4096, FileOptions.Asynchronous);
        byte[] header = new byte[100];
        int count = await stream.ReadAtLeastAsync(header, header.Length, false, cancellationToken);
        if (count < header.Length || !header.AsSpan().StartsWith("SQLite format 3\0"u8))
            throw new JournalExportException($"Invalid SQLite journal header: '{source}'.",
                "Файл LGD пуст или его заголовок не соответствует формату журнала.");

        return header;
    }

    internal static IReadOnlyList<string> SelectJournalSegments(IEnumerable<string> paths, DateTime from)
    {
        var dates = paths.Select(path => (Path: path, Date: DateTime.TryParseExact(
            Path.GetFileNameWithoutExtension(path), "yyyyMMddHHmmss", CultureInfo.InvariantCulture,
            DateTimeStyles.None, out var date) ? (DateTime?)date : null)).ToArray();
        // One segment may start before the requested period and continue within it.
        DateTime? preceding = dates.Where(segment => segment.Date <= from).Max(segment => segment.Date);
        return dates.Where(segment => segment.Date is null || segment.Date >= from || segment.Date == preceding)
            .OrderBy(segment => segment.Date)
            .Select(segment => segment.Path)
            .ToArray();
    }

    private static async Task CopyJournalFileAsync(string source, string snapshot, CancellationToken cancellationToken)
    {
        cancellationToken.ThrowIfCancellationRequested();
        const int bufferSize = 128 * 1024;
        await using var input = new FileStream(source, FileMode.Open, FileAccess.Read,
            FileShare.ReadWrite | FileShare.Delete, bufferSize, FileOptions.Asynchronous | FileOptions.SequentialScan);
        long remaining = input.Length;
        await using var output = new FileStream(Path.Combine(snapshot, Path.GetFileName(source)),
            FileMode.CreateNew, FileAccess.Write, FileShare.None, bufferSize, FileOptions.Asynchronous);
        byte[] buffer = System.Buffers.ArrayPool<byte>.Shared.Rent(bufferSize);
        try
        {
            while (remaining > 0)
            {
                int count = await input.ReadAsync(buffer.AsMemory(0, (int)Math.Min(remaining, bufferSize)), cancellationToken);
                if (count == 0)
                    throw new IOException($"Registration journal file was truncated during export: '{source}'.");
                await output.WriteAsync(buffer.AsMemory(0, count), cancellationToken);
                remaining -= count;
            }
        }
        finally
        {
            System.Buffers.ArrayPool<byte>.Shared.Return(buffer);
        }
    }

    private async Task<(IReadOnlyList<InfobaseEvent> Events, int InvalidRows, JournalExportException? Failure)> RunExportAsync(
        string executable, string directory, string source, string workingDirectory, DateTime from,
        CancellationToken cancellationToken)
    {
        var startInfo = new ProcessStartInfo(executable)
        {
            UseShellExecute = false,
            WorkingDirectory = workingDirectory,
            RedirectStandardOutput = true,
            RedirectStandardError = true,
            // Latin-1 preserves individual bytes when the utility does not emit a BOM.
            StandardOutputEncoding = Encoding.Latin1,
            StandardErrorEncoding = Encoding.Latin1,
            CreateNoWindow = true
        };
        foreach (var argument in new[]
        {
            "eventlog", "export", "--format=json", "--skip-root",
            "--from=" + from.ToString("yyyy-MM-dd'T'HH:mm:ss", CultureInfo.InvariantCulture), directory
        })
            startInfo.ArgumentList.Add(argument);

        using var process = Process.Start(startInfo) ?? throw new InvalidOperationException("ibcmd did not start.");
        Task<string> standardError = ReadStandardErrorAsync(process.StandardError, cancellationToken);
        try
        {
            var latest = new PriorityQueue<InfobaseEvent, (DateTime, long)>();
            long sequence = 0;
            int invalidRows = 0;
            JsonException? invalidOutput = null;
            string? outputMessage = null;
            StreamReader output = process.StandardOutput;
            while (await output.ReadLineAsync(cancellationToken) is { } line)
            {
                if (string.IsNullOrWhiteSpace(line))
                    continue;

                InfobaseEvent? entry;
                try
                {
                    line = DecodeOutput(line, output.CurrentEncoding);
                    entry = ParseEvent(line, _options.ExchangeUserPrefixes);
                }
                catch (JsonException ex)
                {
                    invalidOutput ??= ex;
                    invalidRows++;
                    string message = line.TrimStart();
                    if (outputMessage is null && message.Length > 0 && message[0] is not ('{' or '['))
                        outputMessage = message[..Math.Min(message.Length, 1024)];
                    continue;
                }
                if (entry is null || entry.Date < from)
                    continue;

                latest.Enqueue(entry, (entry.Date, sequence++));
                if (latest.Count > EventLimit)
                    latest.Dequeue();
            }

            await process.WaitForExitAsync(cancellationToken);
            string diagnostic = await standardError;
            if (diagnostic.Length == 0)
                diagnostic = outputMessage ?? "";
            JournalExportException? failure = null;
            if (process.ExitCode != 0)
            {
                bool badFormat = diagnostic.Contains("Ошибка формата файла журнала регистрации", StringComparison.OrdinalIgnoreCase);
                bool writeFailure = diagnostic.Contains("FileObject::write", StringComparison.OrdinalIgnoreCase);
                string detail = badFormat ? "ibcmd не распознал формат файла журнала."
                    : writeFailure ? "ibcmd не смог записать временную копию журнала."
                    : $"Код завершения ibcmd: {process.ExitCode}";
                failure = new JournalExportException(
                    $"ibcmd exited with code {process.ExitCode} for '{source}' using '{executable}'. {diagnostic}".TrimEnd(),
                    detail) { RetryWithFreshCopy = badFormat || writeFailure };
                if (latest.Count == 0)
                    throw failure;
            }
            if (invalidOutput is not null && latest.Count == 0)
                throw new JournalExportException($"ibcmd returned invalid journal JSON for '{source}' using '{executable}'. {diagnostic}".TrimEnd(),
                    $"Некорректный JSON от ibcmd, строк: {invalidRows}", invalidOutput);

            return (latest.UnorderedItems.OrderByDescending(item => item.Priority).Select(item => item.Element).ToArray(),
                invalidRows, failure);
        }
        finally
        {
            try
            {
                if (!process.HasExited)
                    process.Kill(entireProcessTree: true);
                await process.WaitForExitAsync();
            }
            catch (InvalidOperationException) when (process.HasExited) { }

            try { await standardError; }
            catch (OperationCanceledException) when (cancellationToken.IsCancellationRequested) { }
        }
    }

    private static async Task<string> ReadStandardErrorAsync(StreamReader reader, CancellationToken cancellationToken)
    {
        char[] buffer = new char[4096];
        int count = await reader.ReadBlockAsync(buffer.AsMemory(), cancellationToken);
        await reader.BaseStream.CopyToAsync(Stream.Null, cancellationToken);
        return DecodeOutput(new string(buffer, 0, count), reader.CurrentEncoding).Trim();
    }

    internal static string DecodeOutput(string value, Encoding detectedEncoding)
    {
        if (detectedEncoding.CodePage != Encoding.Latin1.CodePage)
            return value;

        byte[] bytes = Encoding.Latin1.GetBytes(value);
        if (Utf8.IsValid(bytes))
            return Encoding.UTF8.GetString(bytes);

        // Windows ibcmd can emit OEM CP866. Older installations also use Windows-1251.
        string oem = Dos866.GetString(bytes);
        string ansi = Windows1251.GetString(bytes);
        return RussianTextScore(oem) > RussianTextScore(ansi) ? oem : ansi;
    }

    private static int RussianTextScore(string value)
    {
        int score = 0;
        foreach (char character in value)
        {
            if (character is >= 'А' and <= 'я' or 'Ё' or 'ё')
                score++;
            else if (character is >= '\u2500' and <= '\u259f' or >= '\u0400' and <= '\u04ff' or '\ufffd')
                score -= 2;
        }
        return score;
    }

    internal static InfobaseEvent? ParseEvent(string line, string[] exchangeUserPrefixes)
    {
        using var document = JsonDocument.Parse(line);
        var data = document.RootElement;
        if (data.ValueKind != JsonValueKind.Object)
            throw new JsonException("Expected a journal entry object.");

        string user = ReadString(data, "UserName");
        string application = ReadString(data, "ApplicationName");
        if (user.Equals("demo_admin", StringComparison.OrdinalIgnoreCase) ||
            application.Equals("BackgroundJob", StringComparison.OrdinalIgnoreCase))
            return null;

        string code = ReadString(data, "Event");
        bool authenticated = code == "_$Session$_.Authentication" && user.Length > 0;
        bool exchangeAccount = exchangeUserPrefixes.Any(prefix =>
            !string.IsNullOrWhiteSpace(prefix) && user.StartsWith(prefix, StringComparison.OrdinalIgnoreCase));
        bool exchange = exchangeAccount &&
            ((code is "_$Session$_.Start" or "_$Session$_.Finish") ||
            (code is "_$Data$_.New" or "_$Data$_.Update" or "_$Data$_.Delete" &&
                ReadString(data, "TransactionStatus") != "RolledBack"));
        if ((!authenticated && !exchange) ||
            !DateTime.TryParse(ReadString(data, "Date"), CultureInfo.InvariantCulture, DateTimeStyles.None, out var date))
            return null;

        string description = ReadString(data, "EventPresentation");
        string client = ReadString(data, "ApplicationPresentation");
        return new(date, authenticated ? "login" : "exchange",
            description.Length == 0 ? code : description,
            user, client.Length == 0 ? application : client, ReadString(data, "Computer"));
    }

    private static string ReadString(JsonElement data, string key) =>
        data.TryGetProperty(key, out var value) && value.ValueKind == JsonValueKind.String
            ? value.GetString()?.Trim() ?? ""
            : "";

    public void Dispose()
    {
        foreach (var slot in _journalSlots)
            slot.Dispose();
        _processSlots.Dispose();
    }

    private sealed class JournalNotFoundException(string message) : IOException(message);
    private sealed class JournalExportException(string message, string diagnostic, Exception? inner = null)
        : IOException(message, inner)
    {
        public string Diagnostic { get; } = diagnostic;
        public bool RetryWithFreshCopy { get; init; }
    }
}
