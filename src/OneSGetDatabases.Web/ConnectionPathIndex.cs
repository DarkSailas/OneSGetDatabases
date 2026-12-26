using System.Data.Common;
using System.Text;
using OneSGetDatabases.Core.Models;

namespace OneSGetDatabases.Web;

public sealed class ConnectionPathIndex(IConfiguration configuration, ILogger<ConnectionPathIndex> logger) : BackgroundService
{
    private static readonly UTF8Encoding StrictUtf8 = new(false, true);
    private static readonly Encoding Windows1251 = CodePagesEncodingProvider.Instance.GetEncoding(1251)!;
    private static readonly StringComparer IgnoreCase = StringComparer.OrdinalIgnoreCase;
    private readonly string[] _directories = new[]
    {
        configuration["ConnectionPaths:Directory"] ?? @"\\example.int\CommonBases",
        configuration["ActiveDirectory:V8iBasePath"]
    }.OfType<string>().Where(path => !string.IsNullOrWhiteSpace(path)).Distinct(IgnoreCase).ToArray();

    private Snapshot _snapshot = new(null);

    public Snapshot Read() => Volatile.Read(ref _snapshot);

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        using var interval = new PeriodicTimer(TimeSpan.FromMinutes(5));
        do
        {
            var entries = new List<Connection>();
            var available = false;
            foreach (var directory in _directories)
            {
                try
                {
                    entries.AddRange(ReadDirectory(directory, stoppingToken, (path, error) =>
                        logger.LogWarning(error, "Не удалось прочитать файл .v8i {Path}", path)));
                    available = true;
                }
                catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
                {
                    logger.LogWarning(ex, "Не удалось прочитать каталог CommonBases {Directory}", directory);
                }
            }

            if (available)
                Volatile.Write(ref _snapshot, new(entries));
        }
        while (await interval.WaitForNextTickAsync(stoppingToken));
    }

    internal static Connection[] ReadDirectory(
        string directory, CancellationToken cancellationToken = default, Action<string, Exception>? onError = null)
    {
        var connections = new List<Connection>();
        foreach (var path in Directory.EnumerateFiles(directory, "*.v8i", SearchOption.TopDirectoryOnly))
        {
            cancellationToken.ThrowIfCancellationRequested();
            byte[] bytes;
            try
            {
                bytes = File.ReadAllBytes(path);
            }
            catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
            {
                onError?.Invoke(path, ex);
                continue;
            }

            var entries = ParseContents(bytes);
            if (entries.Count == 1)
                entries[0] = entries[0] with { FileName = Path.GetFileNameWithoutExtension(path) };
            connections.AddRange(entries);
        }

        return [.. connections];
    }

    private static List<Connection> ParseContents(byte[] bytes)
    {
        string contents;
        try
        {
            using var reader = new StreamReader(new MemoryStream(bytes), StrictUtf8, detectEncodingFromByteOrderMarks: true);
            contents = reader.ReadToEnd();
        }
        catch (DecoderFallbackException)
        {
            contents = Windows1251.GetString(bytes);
        }

        var connections = new List<Connection>();
        foreach (var line in contents.AsSpan().EnumerateLines())
        {
            var entry = line.Trim();
            var separator = entry.IndexOf('=');
            if (separator < 0 || !entry[..separator].Trim().Equals("Connect", StringComparison.OrdinalIgnoreCase))
                continue;

            var connection = new DbConnectionStringBuilder();
            try
            {
                connection.ConnectionString = entry[(separator + 1)..].Trim().ToString();
            }
            catch (ArgumentException)
            {
                continue;
            }

            if (connection.TryGetValue("Srvr", out var server) && server is string serverName &&
                connection.TryGetValue("Ref", out var reference) && reference is string referenceName &&
                Valid(serverName) && Valid(referenceName))
                connections.Add(new(referenceName.Trim(), serverName.Trim()));
        }

        return connections;
    }

    private static bool Valid(string value) =>
        !string.IsNullOrWhiteSpace(value) && !value.Any(char.IsControl);

    public sealed record Connection(string Reference, string Server, string? FileName = null);

    public sealed class Snapshot(IEnumerable<Connection>? connections)
    {
        private readonly ILookup<string, Connection>? _byReference = connections?.ToLookup(entry => entry.Reference, IgnoreCase);
        private readonly ILookup<string, Connection>? _byFileName = connections?.Where(entry => entry.FileName is not null)
            .ToLookup(entry => entry.FileName!, IgnoreCase);

        public InfoBaseItem Enrich(InfoBaseItem item, ILookup<string, InfoBaseItem> catalogNames)
        {
            if (_byReference is null)
                return item with { ConnectionPathStatus = "Каталог CommonBases недоступен" };

            var name = item.Name.Trim();
            var matches = _byReference[name].Concat(_byFileName![name]).ToArray();
            var matchingName = name;
            if (matches.Length == 0 && Valid(item.SQLDbName) && !IgnoreCase.Equals(item.SQLDbName, "Неизвестно"))
            {
                matchingName = item.SQLDbName.Trim();
                matches = _byReference[matchingName].Concat(_byFileName[matchingName]).ToArray();
            }
            if (matches.Length == 0)
                return item with { ConnectionPathStatus = "Файл .v8i для этой базы не найден в CommonBases" };

            var sameName = catalogNames[matchingName].Where(other => !IgnoreCase.Equals(other.UniqueKey, item.UniqueKey)).ToArray();
            var ranked = matches
                .GroupBy(entry => (entry.Server.ToUpperInvariant(), entry.Reference.ToUpperInvariant()))
                .Select(group => (Entry: group.First(), Score: EndpointScore(group.First().Server, item),
                    ReferenceMatch: IgnoreCase.Equals(group.First().Reference, matchingName)))
                .Where(match => match.Score >= 0 && sameName.All(other => match.Score > EndpointScore(match.Entry.Server, other)))
                .OrderByDescending(match => match.Score)
                .ThenByDescending(match => match.ReferenceMatch)
                .ToArray();

            if (ranked.Length == 0 || (ranked.Length > 1 &&
                ranked[0].Score == ranked[1].Score && ranked[0].ReferenceMatch == ranked[1].ReferenceMatch))
                return item with { ConnectionPathStatus = "Нельзя однозначно сопоставить путь по имени и серверу" };

            var connection = ranked[0].Entry;
            return item with
            {
                ConnectionPath = $"Srvr=\"{Escape(connection.Server)}\";Ref=\"{Escape(connection.Reference)}\";",
                ConnectionPathStatus = "",
            };
        }

        private static int EndpointScore(string server, InfoBaseItem item)
        {
            var (host, port) = ReadEndpoint(server);
            var (cluster, clusterPort) = ReadEndpoint(item.Cluster);
            if (!IgnoreCase.Equals(host, cluster) && !IgnoreCase.Equals(host, item.ServerIP))
                return 0;

            if (port is null || clusterPort is null)
                return port is null && clusterPort is null ? 2 : 1;

            // The cluster list uses the agent port, while a .v8i can use the adjacent cluster manager port.
            return port == clusterPort ? 3 : port == clusterPort + 1 ? 2 : -1;
        }

        private static (string Host, int? Port) ReadEndpoint(string endpoint)
        {
            if (!Uri.TryCreate("tcp://" + endpoint, UriKind.Absolute, out var uri) || uri.Host.Length == 0)
                return (endpoint, null);

            const string domain = ".example.int";
            var host = uri.Host.TrimEnd('.');
            if (host.EndsWith(domain, StringComparison.OrdinalIgnoreCase))
                host = host[..^domain.Length];
            return (host, uri.Port < 0 ? null : uri.Port);
        }

        private static string Escape(string value) => value.Replace("\"", "\"\"");
    }
}
