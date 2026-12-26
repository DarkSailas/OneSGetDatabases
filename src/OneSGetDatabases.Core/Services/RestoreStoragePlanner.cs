namespace OneSGetDatabases.Core.Services;

internal sealed record SqlStorageFile(string Path, long SizeBytes, string Volume, long AvailableBytes);
internal sealed record RestoreStoragePlan(
    IReadOnlyList<(string LogicalName, string TargetPath)> Moves,
    IReadOnlyList<string> VolumeReport);

internal sealed class RestoreSpaceException(string message, IReadOnlyList<string> volumes, IReadOnlyList<string> shortages) : IOException(message)
{
    public IReadOnlyList<string> Volumes { get; } = volumes;
    public IReadOnlyList<string> Shortages { get; } = shortages;
}

/// <summary>
/// Проверяет, что файлам базы хватит места в их текущих каталогах.
/// Перенос файлов на другие диски не выполняется: восстановление идёт только по текущему расположению базы.
/// </summary>
internal static class RestoreStoragePlanner
{
    internal static RestoreStoragePlan Plan(
        IReadOnlyList<(string LogicalName, string TargetPath)> moves,
        IReadOnlyDictionary<string, BackupFileEntry> backupFiles,
        IReadOnlyList<SqlStorageFile> storage,
        IReadOnlySet<string> existingPaths,
        IReadOnlyDictionary<string, long> fixedDrives)
    {
        var paths = storage.GroupBy(f => f.Path, StringComparer.OrdinalIgnoreCase)
            .ToDictionary(g => g.Key, g => g.First(), StringComparer.OrdinalIgnoreCase);
        var directories = storage
            .GroupBy(f => Path.GetDirectoryName(f.Path)!, StringComparer.OrdinalIgnoreCase)
            .Where(g => g.Select(f => f.Volume).Distinct(StringComparer.OrdinalIgnoreCase).Count() == 1)
            .ToDictionary(g => g.Key, g => g.First().Volume, StringComparer.OrdinalIgnoreCase);
        var free = storage.GroupBy(f => f.Volume, StringComparer.OrdinalIgnoreCase)
            .ToDictionary(g => g.Key, g => g.Min(f => f.AvailableBytes), StringComparer.OrdinalIgnoreCase);
        foreach (var (root, available) in fixedDrives)
        {
            directories.TryAdd(root, root);
            free.TryAdd(root, available);
        }

        var needed = new Dictionary<string, long>(StringComparer.OrdinalIgnoreCase);
        var files = new List<(string Logical, string Path, string Volume, long Size, long Growth)>();

        foreach (var (logical, path) in moves)
        {
            string directory = Path.GetDirectoryName(path)!;
            if (!directories.TryGetValue(directory, out string? volume))
            {
                string root = Path.GetPathRoot(path) ?? "";
                if (!fixedDrives.ContainsKey(root))
                    throw new InvalidOperationException($"SQL Server не сообщил объём свободного места для каталога файла «{path}».");
                volume = root;
            }

            var entry = backupFiles[logical];
            long current = existingPaths.Contains(path) && paths.TryGetValue(path, out var old) ? old.SizeBytes : 0;
            long growth = Math.Max(0, entry.SizeBytes - current);
            files.Add((logical, path, volume, entry.SizeBytes, growth));
            needed[volume] = needed.GetValueOrDefault(volume) + growth;
        }

        var report = needed.Where(p => p.Value > 0)
            .OrderByDescending(p => p.Value - free[p.Key])
            .Select(p => $"{p.Key} — свободно {FormatSize(free[p.Key])}, по плану требуется {FormatSize(p.Value)} дополнительного места.")
            .ToList();

        if (needed.Any(p => p.Value > free[p.Key]))
        {
            var shortages = needed.Where(p => p.Value > free[p.Key])
                .OrderByDescending(p => p.Value - free[p.Key])
                .Select(p => $"{p.Key} — освободите или добавьте не менее {FormatSize(p.Value - free[p.Key])}. " +
                    $"Свободно {FormatSize(free[p.Key])}, требуется {FormatSize(p.Value)} дополнительного места.")
                .ToArray();
            var details = new List<string> { "В текущих каталогах базы не хватает места для восстановления. Перенос файлов на другие диски отключён." };
            details.AddRange(files.Where(f => needed[f.Volume] > free[f.Volume] && f.Growth > 0)
                .OrderByDescending(f => f.Size)
                .Select(f => $"{f.Path} — полный размер файла: {FormatSize(f.Size)}."));
            throw new RestoreSpaceException("Недостаточно места для восстановления DEV-базы. База не отключалась.",
                [..shortages, ..details], shortages);
        }

        return new(moves, report);
    }

    private static string FormatSize(long bytes) => bytes switch
    {
        >= 1_000_000_000 => $"{bytes / 1_000_000_000m:N2} ГБ",
        >= 1_000_000 => $"{bytes / 1_000_000m:N2} МБ",
        _ => $"{bytes:N0} байт"
    };
}