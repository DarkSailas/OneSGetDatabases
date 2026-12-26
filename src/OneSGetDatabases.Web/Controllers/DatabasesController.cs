using System.Reflection;
using System.Collections.Concurrent;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.Options;
using OneSGetDatabases.Core.Helpers;
using OneSGetDatabases.Core.Interfaces;
using OneSGetDatabases.Core.Models;

namespace OneSGetDatabases.Web.Controllers;

[ApiController]
[Route("api/[controller]")]
public class DatabasesController : ControllerBase
{
    private readonly IDatabaseCacheService _cache;
    private readonly IDbmsInspectorService _dbmsInspector;
    private readonly IInfobaseDiscoveryService _discoveryService;
    private readonly IOptions<UiConfig> _uiConfig;
    private readonly ILogger<DatabasesController> _logger;
    private readonly ConnectionPathIndex? _connectionPaths;

    public DatabasesController(
        IDatabaseCacheService cache,
        IDbmsInspectorService dbmsInspector,
        IInfobaseDiscoveryService discoveryService,
        IOptions<UiConfig> uiConfig,
        ILogger<DatabasesController> logger,
        ConnectionPathIndex? connectionPaths = null)
    {
        _cache = cache;
        _dbmsInspector = dbmsInspector;
        _discoveryService = discoveryService;
        _uiConfig = uiConfig;
        _logger = logger;
        _connectionPaths = connectionPaths;
    }

    [HttpGet("config")]
    public ActionResult<object> GetConfig()
    {
        var assembly = typeof(DatabasesController).Assembly;
        var buildDate = assembly.GetCustomAttributes<AssemblyMetadataAttribute>()
            .FirstOrDefault(attribute => attribute.Key == "BuildDate")?.Value;

        return Ok(new
        {
            ShowMetrics = _uiConfig.Value.ShowMetrics,
            Version = assembly.GetName().Version?.ToString(3),
            BuildDate = buildDate
        });
    }

    [HttpGet]
    public ActionResult<object> GetDatabases(
        [FromQuery] string? environment = null,
        [FromQuery] string? search = null,
        [FromQuery] string? sqlServer = null,
        [FromQuery] string? platform = null,
        [FromQuery] string? cluster = null,
        [FromQuery] string? sortBy = "cluster",
        [FromQuery] string? sortDir = "asc",
        [FromQuery] int page = 1,
        [FromQuery] int pageSize = 500)
    {
        var items = QueryCatalog(_cache.GetAll(), _connectionPaths?.Read(),
            environment, search, sqlServer, platform, cluster, sortBy, sortDir);

        var total = items.Count();
        page = Math.Max(1, page);
        if (pageSize <= 0 || pageSize >= 100000)
        {
            pageSize = Math.Max(1, total);
        }
        else
        {
            pageSize = Math.Clamp(pageSize, 5, 100000);
        }

        var pagedItems = items
            .Skip((page - 1) * pageSize)
            .Take(pageSize)
            .ToList();

        return Ok(new
        {
            Total = total,
            Page = page,
            PageSize = pageSize,
            TotalPages = (int)Math.Ceiling(total / (double)pageSize),
            SortBy = sortBy,
            SortDir = sortDir,
            Items = pagedItems
        });
    }

    internal static IEnumerable<InfoBaseItem> QueryCatalog(
        IEnumerable<InfoBaseItem> catalog,
        ConnectionPathIndex.Snapshot? paths,
        string? environment,
        string? search,
        string? sqlServer,
        string? platform,
        string? cluster,
        string? sortBy,
        string? sortDir)
    {
        var items = catalog.AsEnumerable();

        if (!string.IsNullOrWhiteSpace(environment) && !environment.Equals("ALL", StringComparison.OrdinalIgnoreCase))
        {
            var envParts = environment.Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);
            if (envParts.Length > 0 && !envParts.Contains("ALL", StringComparer.OrdinalIgnoreCase))
            {
                items = items.Where(b => envParts.Any(e => e.Equals(b.Environment, StringComparison.OrdinalIgnoreCase)));
            }
        }

        if (!string.IsNullOrWhiteSpace(cluster) && !cluster.Equals("ALL", StringComparison.OrdinalIgnoreCase))
        {
            var clusterParts = cluster.Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);
            if (clusterParts.Length > 0)
            {
                items = items.Where(b => clusterParts.Any(c => c.Equals(b.Cluster, StringComparison.OrdinalIgnoreCase)));
            }
        }

        if (!string.IsNullOrWhiteSpace(sqlServer) && !sqlServer.Equals("ALL", StringComparison.OrdinalIgnoreCase))
        {
            var sqlParts = sqlServer.Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);
            if (sqlParts.Length > 0)
            {
                items = items.Where(b => sqlParts.Any(s => ServerNameHelper.IsSameServer(b.SqlDisplay, s) || ServerNameHelper.IsSameServer(b.SQL, s)));
            }
        }

        if (!string.IsNullOrWhiteSpace(platform) && !platform.Equals("ALL", StringComparison.OrdinalIgnoreCase))
        {
            var platParts = platform.Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);
            if (platParts.Length > 0)
            {
                items = items.Where(b => platParts.Any(p => b.Platform.Contains(p, StringComparison.OrdinalIgnoreCase)));
            }
        }

        if (paths is not null)
        {
            var catalogNames = catalog
                .SelectMany(item => new[] { item.Name, item.SQLDbName }
                    .Where(name => !string.IsNullOrWhiteSpace(name))
                    .Select(name => name.Trim())
                    .Distinct(StringComparer.OrdinalIgnoreCase)
                    .Select(name => (Name: name, Item: item)))
                .ToLookup(pair => pair.Name, pair => pair.Item, StringComparer.OrdinalIgnoreCase);
            items = items.Select(item => paths.Enrich(item, catalogNames));
        }

        if (!string.IsNullOrWhiteSpace(search))
        {
            string term = search.Trim();
            items = items.Where(b =>
                b.Name.Contains(term, StringComparison.OrdinalIgnoreCase) ||
                b.Description.Contains(term, StringComparison.OrdinalIgnoreCase) ||
                b.AccessGroup.Contains(term, StringComparison.OrdinalIgnoreCase) ||
                b.SQLDbName.Contains(term, StringComparison.OrdinalIgnoreCase) ||
                b.ConnectionPath.Contains(term, StringComparison.OrdinalIgnoreCase) ||
                b.Cluster.Contains(term, StringComparison.OrdinalIgnoreCase) ||
                b.SQL.Contains(term, StringComparison.OrdinalIgnoreCase) ||
                b.SQLHost.Contains(term, StringComparison.OrdinalIgnoreCase) ||
                b.Consul.Contains(term, StringComparison.OrdinalIgnoreCase) ||
                b.ServiceUser.Contains(term, StringComparison.OrdinalIgnoreCase));
        }

        bool desc = string.Equals(sortDir, "desc", StringComparison.OrdinalIgnoreCase);

        return sortBy?.ToLowerInvariant() switch
        {
            "env" or "environment" => desc ? items.OrderByDescending(b => ServerNameHelper.GetEnvironmentPriority(b.Environment)).ThenBy(b => ServerNameHelper.GetClusterSortKey(b.Cluster)).ThenBy(b => b.Name)
                                           : items.OrderBy(b => ServerNameHelper.GetEnvironmentPriority(b.Environment)).ThenBy(b => ServerNameHelper.GetClusterSortKey(b.Cluster)).ThenBy(b => b.Name),
            "name" => desc ? items.OrderByDescending(b => b.Name)
                           : items.OrderBy(b => b.Name),
            "description" or "desc" => desc ? items.OrderByDescending(b => b.Description).ThenBy(b => b.Name)
                                            : items.OrderBy(b => b.Description).ThenBy(b => b.Name),
            "cluster" or "default" => desc ? items.OrderByDescending(b => ServerNameHelper.GetEnvironmentPriority(b.Environment)).ThenByDescending(b => ServerNameHelper.GetClusterSortKey(b.Cluster)).ThenByDescending(b => b.Name)
                                           : items.OrderBy(b => ServerNameHelper.GetEnvironmentPriority(b.Environment)).ThenBy(b => ServerNameHelper.GetClusterSortKey(b.Cluster)).ThenBy(b => b.Name),
            "platform" => desc ? items.OrderByDescending(b => b.Platform).ThenBy(b => b.Name)
                               : items.OrderBy(b => b.Platform).ThenBy(b => b.Name),
            "serviceuser" => desc ? items.OrderByDescending(b => b.ServiceUser).ThenBy(b => b.Name)
                                  : items.OrderBy(b => b.ServiceUser).ThenBy(b => b.Name),
            "sql" => desc ? items.OrderByDescending(b => b.SqlDisplay).ThenBy(b => b.Name)
                          : items.OrderBy(b => b.SqlDisplay).ThenBy(b => b.Name),
            "sqldbname" => desc ? items.OrderByDescending(b => b.SQLDbName).ThenBy(b => b.Name)
                                : items.OrderBy(b => b.SQLDbName).ThenBy(b => b.Name),
            "accessgroup" => desc ? items.OrderByDescending(b => b.AccessGroup).ThenBy(b => b.Name)
                                  : items.OrderBy(b => b.AccessGroup).ThenBy(b => b.Name),
            _ => desc ? items.OrderByDescending(b => ServerNameHelper.GetEnvironmentPriority(b.Environment)).ThenByDescending(b => ServerNameHelper.GetClusterSortKey(b.Cluster)).ThenByDescending(b => b.Name)
                      : items.OrderBy(b => ServerNameHelper.GetEnvironmentPriority(b.Environment)).ThenBy(b => ServerNameHelper.GetClusterSortKey(b.Cluster)).ThenBy(b => b.Name)
        };
    }

    private const string SummaryRowsCacheFileName = "dbms_summary_rows.json";
    private static readonly Lock SummaryLock = new();
    private static Dictionary<string, DatabaseDbmsSummaryRow> _summaryRows = LoadSummaryRows();
    private static Task _summaryRefresh = Task.CompletedTask;
    private static DateTime _summaryInventoryVersion;
    private static DateTime _summaryNextRefresh;

    private static Dictionary<string, DatabaseDbmsSummaryRow> LoadSummaryRows() =>
        (PersistentCacheHelper.LoadFromDisk<Dictionary<string, List<DatabaseDbmsSummaryRow>>>(SummaryRowsCacheFileName)
            ?.Values.SelectMany(rows => rows) ?? [])
        .GroupBy(SummaryKey, StringComparer.OrdinalIgnoreCase)
        .ToDictionary(group => group.Key, group => group.OrderByDescending(row => row.TotalSizeBytes > 0).First(),
            StringComparer.OrdinalIgnoreCase);

    private static string SummaryKey(DatabaseDbmsSummaryRow row) =>
        $"{row.Environment}|{row.Cluster}|{row.Name}|{row.SqlServer}|{row.SqlDbName}";

    [HttpGet("files")]
    [Microsoft.AspNetCore.Authorization.Authorize(AdminAccessController.Policy)]
    public ActionResult<object> GetDatabaseFiles(
        [FromQuery] string? environment = null,
        [FromQuery] string? status = null,
        [FromQuery] string? search = null,
        [FromQuery] string? sqlServer = null,
        [FromQuery] string? cluster = null,
        [FromQuery] string? sortBy = "size",
        [FromQuery] string? sortDir = "desc",
        [FromQuery] int page = 1,
        [FromQuery] int pageSize = 500)
    {
        var (allRows, sizesRefreshing) = GetSummaryRows();
        var items = allRows.AsEnumerable();

        if (string.Equals(status, "EXISTS", StringComparison.OrdinalIgnoreCase))
        {
            items = items.Where(b => b.TotalSizeBytes > 0);
        }
        else if (string.Equals(status, "MISSING", StringComparison.OrdinalIgnoreCase))
        {
            items = items.Where(b => b.TotalSizeBytes == 0);
        }

        if (!string.IsNullOrWhiteSpace(environment) && !environment.Equals("ALL", StringComparison.OrdinalIgnoreCase))
        {
            var envParts = environment.Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);
            if (envParts.Length > 0 && !envParts.Contains("ALL", StringComparer.OrdinalIgnoreCase))
            {
                items = items.Where(b => envParts.Any(e => e.Equals(b.Environment, StringComparison.OrdinalIgnoreCase)));
            }
        }

        if (!string.IsNullOrWhiteSpace(cluster) && !cluster.Equals("ALL", StringComparison.OrdinalIgnoreCase))
        {
            var clusterParts = cluster.Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);
            if (clusterParts.Length > 0)
            {
                items = items.Where(b => clusterParts.Any(c => c.Equals(b.Cluster, StringComparison.OrdinalIgnoreCase)));
            }
        }

        if (!string.IsNullOrWhiteSpace(sqlServer) && !sqlServer.Equals("ALL", StringComparison.OrdinalIgnoreCase))
        {
            var sqlParts = sqlServer.Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);
            if (sqlParts.Length > 0)
            {
                items = items.Where(b => sqlParts.Any(s => ServerNameHelper.IsSameServer(b.SqlServer, s)));
            }
        }

        if (!string.IsNullOrWhiteSpace(search))
        {
            string term = search.Trim();
            items = items.Where(b =>
                b.Name.Contains(term, StringComparison.OrdinalIgnoreCase) ||
                b.SqlDbName.Contains(term, StringComparison.OrdinalIgnoreCase) ||
                b.DataFilesPath.Contains(term, StringComparison.OrdinalIgnoreCase) ||
                b.LogFilesPath.Contains(term, StringComparison.OrdinalIgnoreCase) ||
                b.Cluster.Contains(term, StringComparison.OrdinalIgnoreCase) ||
                b.SqlServer.Contains(term, StringComparison.OrdinalIgnoreCase));
        }

        bool desc = string.Equals(sortDir, "desc", StringComparison.OrdinalIgnoreCase);

        items = (sortBy?.ToLowerInvariant()) switch
        {
            "env" or "environment" => desc ? items.OrderByDescending(b => ServerNameHelper.GetEnvironmentPriority(b.Environment)).ThenByDescending(b => b.TotalSizeBytes)
                                           : items.OrderBy(b => ServerNameHelper.GetEnvironmentPriority(b.Environment)).ThenBy(b => b.TotalSizeBytes),
            "name" => desc ? items.OrderByDescending(b => b.Name).ThenByDescending(b => b.TotalSizeBytes)
                           : items.OrderBy(b => b.Name).ThenBy(b => b.TotalSizeBytes),
            "cluster" => desc ? items.OrderByDescending(b => ServerNameHelper.GetClusterSortKey(b.Cluster)).ThenByDescending(b => b.TotalSizeBytes)
                              : items.OrderBy(b => ServerNameHelper.GetClusterSortKey(b.Cluster)).ThenBy(b => b.TotalSizeBytes),
            "sql" or "sqlserver" => desc ? items.OrderByDescending(b => b.SqlServer).ThenByDescending(b => b.TotalSizeBytes)
                                         : items.OrderBy(b => b.SqlServer).ThenBy(b => b.TotalSizeBytes),
            "sqldbname" => desc ? items.OrderByDescending(b => b.SqlDbName).ThenByDescending(b => b.TotalSizeBytes)
                                : items.OrderBy(b => b.SqlDbName).ThenBy(b => b.TotalSizeBytes),
            "data" or "datafiles" => desc ? items.OrderByDescending(b => b.DataFilesPath)
                                          : items.OrderBy(b => b.DataFilesPath),
            "log" or "logfiles" => desc ? items.OrderByDescending(b => b.LogFilesPath)
                                        : items.OrderBy(b => b.LogFilesPath),
            _ => desc ? items.OrderByDescending(b => b.TotalSizeBytes).ThenBy(b => b.Name)
                      : items.OrderBy(b => b.TotalSizeBytes).ThenBy(b => b.Name)
        };

        var total = items.Count();
        page = Math.Max(1, page);
        if (pageSize <= 0 || pageSize >= 100000)
        {
            pageSize = Math.Max(1, total);
        }
        else
        {
            pageSize = Math.Clamp(pageSize, 5, 100000);
        }

        var pagedItems = items
            .Skip((page - 1) * pageSize)
            .Take(pageSize)
            .ToList();

        return Ok(new
        {
            Total = total,
            Page = page,
            PageSize = pageSize,
            TotalPages = (int)Math.Ceiling(total / (double)pageSize),
            SortBy = sortBy,
            SortDir = sortDir,
            SizesRefreshing = sizesRefreshing,
            Items = pagedItems
        });
    }

    private (List<DatabaseDbmsSummaryRow> Rows, bool Refreshing) GetSummaryRows()
    {
        var inventoryVersion = _cache.LastScanTime;
        var bases = _cache.GetAll();
        Dictionary<string, DatabaseDbmsSummaryRow> previous;
        bool refreshing;
        lock (SummaryLock)
        {
            previous = _summaryRows;
            if (bases.Count > 0 && _summaryRefresh.IsCompleted &&
                (_summaryInventoryVersion != inventoryVersion || DateTime.UtcNow >= _summaryNextRefresh))
            {
                _summaryInventoryVersion = inventoryVersion;
                _summaryNextRefresh = DateTime.UtcNow.AddMinutes(15);
                _summaryRefresh = Task.Run(() => RefreshSummaryAsync(bases, previous));
            }
            refreshing = !_summaryRefresh.IsCompleted;
        }

        return (bases.Select(item => GetPreviousRow(item, previous)).ToList(), refreshing);
    }

    private static DatabaseDbmsSummaryRow GetPreviousRow(InfoBaseItem item,
        Dictionary<string, DatabaseDbmsSummaryRow> previous)
    {
        var identity = new DatabaseDbmsSummaryRow
        {
            Environment = item.Environment,
            Name = item.Name,
            Cluster = item.Cluster,
            SqlServer = item.SqlDisplay,
            SqlDbName = item.SQLDbName,
            MetadataStatus = item.DbmsMetadataStatus,
            DataFilesPath = "—",
            LogFilesPath = "—"
        };
        return previous.GetValueOrDefault(SummaryKey(identity)) is { } cached
            ? cached with { MetadataStatus = string.IsNullOrWhiteSpace(item.DbmsMetadataStatus) ? cached.MetadataStatus : item.DbmsMetadataStatus }
            : identity;
    }

    private async Task RefreshSummaryAsync(IReadOnlyList<InfoBaseItem> bases,
        Dictionary<string, DatabaseDbmsSummaryRow> previous)
    {
        using var deadline = new CancellationTokenSource(TimeSpan.FromSeconds(90));
        var filesByServer = new ConcurrentDictionary<string, Dictionary<string, List<DbmsFileItem>>>(StringComparer.OrdinalIgnoreCase);
        var servers = bases
            .Where(item => !string.IsNullOrWhiteSpace(item.SQL) && !item.SQL.Equals("Неизвестно", StringComparison.OrdinalIgnoreCase))
            .GroupBy(item => item.SQL, StringComparer.OrdinalIgnoreCase);

        try
        {
            await Parallel.ForEachAsync(servers, new ParallelOptions
            {
                CancellationToken = deadline.Token,
                MaxDegreeOfParallelism = 8
            }, async (group, token) =>
            {
                string server = group.Key;
                string? engine = group.Select(item => item.DbmsType).FirstOrDefault(type => !string.IsNullOrWhiteSpace(type));
                try
                {
                    var query = engine is null
                        ? _dbmsInspector.GetServerAllDatabaseFilesAsync(server, token)
                        : _dbmsInspector.GetServerAllDatabaseFilesAsync(server, engine, token);
                    filesByServer[server] = await query.WaitAsync(token);
                }
                catch (Exception ex) when (ex is not OperationCanceledException)
                {
                    _logger.LogWarning(ex, "Unable to refresh file sizes on {Server}", server);
                }
            });
        }
        catch (OperationCanceledException) when (deadline.IsCancellationRequested)
        {
            _logger.LogWarning("Refreshing database file sizes exceeded the time limit");
        }

        var latest = new Dictionary<string, DatabaseDbmsSummaryRow>(StringComparer.OrdinalIgnoreCase);
        foreach (var item in bases)
        {
            var row = GetPreviousRow(item, previous);
            if (filesByServer.TryGetValue(item.SQL, out var databaseFiles) &&
                databaseFiles.TryGetValue(item.SQLDbName, out var files) && files.Count > 0)
            {
                row = row with
                {
                    TotalSizeBytes = files.Sum(file => file.SizeBytes),
                    DataFilesPath = JoinFilePaths(files, isLog: false),
                    LogFilesPath = JoinFilePaths(files, isLog: true),
                    MetadataStatus = ""
                };
            }
            else if (row.TotalSizeBytes == 0 && item.DbmsDetails?.Files is { Count: > 0 } details)
            {
                row = row with
                {
                    TotalSizeBytes = details.Sum(file => file.SizeBytes),
                    DataFilesPath = JoinFilePaths(details, isLog: false),
                    LogFilesPath = JoinFilePaths(details, isLog: true),
                    MetadataStatus = ""
                };
            }

            if (row.TotalSizeBytes == 0 && string.IsNullOrWhiteSpace(row.MetadataStatus))
                row = row with { MetadataStatus = "СУБД не вернула сведения о файлах" };

            latest[SummaryKey(row)] = row;
        }

        lock (SummaryLock) _summaryRows = latest;
        PersistentCacheHelper.SaveToDisk(SummaryRowsCacheFileName,
            new Dictionary<string, List<DatabaseDbmsSummaryRow>> { ["ALL"] = [.. latest.Values] });
    }

    private static string JoinFilePaths(IEnumerable<DbmsFileItem> files, bool isLog)
    {
        string paths = string.Join("; ", files
            .Where(file => file.FileType.Equals("LOG", StringComparison.OrdinalIgnoreCase) == isLog)
            .Select(file => file.PhysicalPath)
            .Where(path => !string.IsNullOrEmpty(path)));
        return paths.Length > 0 ? paths : "—";
    }

    [HttpGet("details")]
    public async Task<ActionResult<DbmsDetails>> GetDatabaseDetailsQuery(
        [FromQuery] string environment,
        [FromQuery] string? cluster,
        [FromQuery] string name,
        CancellationToken cancellationToken)
    {
        var item = _cache.Find(environment, cluster ?? "", name);
        if (item == null)
        {
            item = _cache.GetAll().FirstOrDefault(b => 
                b.Environment.Equals(environment, StringComparison.OrdinalIgnoreCase) && 
                b.Name.Equals(name, StringComparison.OrdinalIgnoreCase) &&
                (string.IsNullOrEmpty(cluster) || b.Cluster.Contains(cluster, StringComparison.OrdinalIgnoreCase) || cluster.Contains(b.Cluster, StringComparison.OrdinalIgnoreCase)));
        }

        if (item == null)
        {
            return NotFound(new { Message = $"База данных '{name}' ({environment}) не найдена в кэше" });
        }

        var details = await _dbmsInspector.InspectDatabaseAsync(item.SQL, item.SQLDbName, item.DbmsType, cancellationToken);
        item.DbmsDetails = details;

        return Ok(details);
    }

    [HttpGet("{environment}/{cluster}/{name}/details")]
    public async Task<ActionResult<DbmsDetails>> GetDatabaseDetails(
        string environment,
        string cluster,
        string name,
        CancellationToken cancellationToken)
    {
        var item = _cache.Find(environment, cluster, name);
        if (item == null)
        {
            item = _cache.GetAll().FirstOrDefault(b => 
                b.Environment.Equals(environment, StringComparison.OrdinalIgnoreCase) && 
                b.Name.Equals(name, StringComparison.OrdinalIgnoreCase));
        }

        if (item == null)
        {
            return NotFound(new { Message = $"База данных '{name}' в кластере '{cluster}' ({environment}) не найдена в кэше" });
        }

        var details = await _dbmsInspector.InspectDatabaseAsync(item.SQL, item.SQLDbName, item.DbmsType, cancellationToken);
        item.DbmsDetails = details;

        return Ok(details);
    }

    [HttpGet("stats")]
    public ActionResult<object> GetStats()
    {
        var all = _cache.GetAll();
        var dev = _cache.GetDev();
        var prod = _cache.GetProd();

        var clusters = all.Select(b => b.Cluster).Distinct(StringComparer.OrdinalIgnoreCase).Count();
        var sqlServers = all
            .Select(b => ServerNameHelper.NormalizeServerName(b.SqlDisplay))
            .Where(s => !string.IsNullOrEmpty(s) && !s.Equals("неизвестно", StringComparison.OrdinalIgnoreCase))
            .Distinct(StringComparer.OrdinalIgnoreCase)
            .Count();
        var withAccessGroup = all.Count(b => b.AccessGroup != "Отсутствует");

        bool hasPostgres = all.Any(b => 
            (b.DbmsDetails != null && b.DbmsDetails.DbmsType != null && b.DbmsDetails.DbmsType.Contains("PostgreSQL", StringComparison.OrdinalIgnoreCase)) ||
            (b.SQL != null && (b.SQL.Contains(":5432") || b.SQL.Contains("pg", StringComparison.OrdinalIgnoreCase))));
        bool hasMsSql = all.Any(b => 
            !string.IsNullOrWhiteSpace(b.SQL) && 
            !b.SQL.Equals("неизвестно", StringComparison.OrdinalIgnoreCase) &&
            !(b.SQL.Contains(":5432") || b.SQL.Contains("pg", StringComparison.OrdinalIgnoreCase)));

        string dbmsSubtitle;
        if (hasMsSql && hasPostgres)
        {
            dbmsSubtitle = "MS SQL & PostgreSQL";
        }
        else if (hasPostgres)
        {
            dbmsSubtitle = "PostgreSQL";
        }
        else if (hasMsSql)
        {
            dbmsSubtitle = "MS SQL Server";
        }
        else
        {
            dbmsSubtitle = "СУБД";
        }

        var healthList = _discoveryService.GetClusterHealthStatuses();
        int totalClusters = healthList.Count > 0 ? healthList.Count : clusters;

        return Ok(new
        {
            TotalDatabases = all.Count,
            ProdDatabases = prod.Count,
            DevDatabases = dev.Count,
            UniqueClusters = clusters,
            TotalClusters = totalClusters,
            UniqueSqlServers = sqlServers,
            SqlServersSubtitle = dbmsSubtitle,
            WithAccessGroupCount = withAccessGroup,
            AccessGroupCoveragePercent = all.Count > 0 ? Math.Round((withAccessGroup / (double)all.Count) * 100, 1) : 0,
            LastScanTime = _cache.LastScanTime,
            LastConfluenceSyncTime = _cache.LastConfluenceSyncTime
        });
    }

        [HttpGet("clusters/health")]
    public ActionResult<object> GetClustersHealth()
    {
        var healthList = _discoveryService.GetClusterHealthStatuses();
        int total = healthList.Count;
        int online = healthList.Count(h => h.Status == ClusterStatus.Online);
        int empty = healthList.Count(h => h.Status == ClusterStatus.Empty);
        int offline = healthList.Count(h => h.Status == ClusterStatus.Offline);
        int errors = healthList.Count(h => h.Status == ClusterStatus.Error || h.Status == ClusterStatus.AuthError);

        var sorted = healthList
            .OrderBy(h => ServerNameHelper.GetEnvironmentPriority(h.Environment))
            .ThenBy(h => ServerNameHelper.GetClusterSortKey(h.Server))
            .Select(h => new
            {
                Server = h.Server,
                Host = h.Host,
                ServerPort = h.ServerPort,
                RasPort = h.RasPort,
                RasAddress = h.RasPort > 0 ? (string.IsNullOrEmpty(h.RasAddress) ? $"{h.Host}:{h.RasPort}" : h.RasAddress) : "—",
                Environment = h.Environment,
                Status = h.Status.ToString(),
                IsRasPortOpen = h.IsRasPortOpen,
                PlatformVersion = h.PlatformVersion ?? "—",
                DatabasesCount = h.DatabasesCount,
                CimStatus = h.CimStatus ?? "—",
                ErrorMessage = h.ErrorMessage,
                LastCheckedAt = h.LastCheckedAt.ToLocalTime().ToString("dd.MM.yyyy HH:mm:ss")
            });

        var logs = _discoveryService.GetDiscoveryLogs()
            .Select(l => new
            {
                Timestamp = l.Timestamp.ToLocalTime().ToString("dd.MM.yyyy HH:mm:ss"),
                Server = l.Server,
                Host = l.Host,
                Port = l.Port,
                Environment = l.Environment,
                Stage = l.Stage,
                Level = l.Level,
                Message = l.Message,
                Details = l.Details
            });

        return Ok(new
        {
            Total = total,
            Online = online,
            Empty = empty,
            Offline = offline,
            Errors = errors,
            Clusters = sorted,
            Logs = logs
        });
    }

    [HttpGet("clusters/logs")]
    public ActionResult<object> GetClusterLogs()
    {
        var logs = _discoveryService.GetDiscoveryLogs()
            .Select(l => new
            {
                Timestamp = l.Timestamp.ToLocalTime().ToString("dd.MM.yyyy HH:mm:ss"),
                Server = l.Server,
                Host = l.Host,
                Port = l.Port,
                Environment = l.Environment,
                Stage = l.Stage,
                Level = l.Level,
                Message = l.Message,
                Details = l.Details
            });

        return Ok(logs);
    }

    [HttpGet("filters")]
    public ActionResult<object> GetFilterOptions()
    {
        var all = _cache.GetAll();
        return Ok(new
        {
            Environments = new[] { "ALL", "PROD", "DEV" },
            SqlServers = all
                .Select(b => ServerNameHelper.NormalizeServerName(b.SqlDisplay))
                .Where(s => !string.IsNullOrEmpty(s) && !s.Equals("неизвестно", StringComparison.OrdinalIgnoreCase))
                .Distinct(StringComparer.OrdinalIgnoreCase)
                .OrderBy(s => s, StringComparer.OrdinalIgnoreCase)
                .ToList(),
            Clusters = all
                .Select(b => b.Cluster?.Trim())
                .Where(c => !string.IsNullOrEmpty(c))
                .Distinct(StringComparer.OrdinalIgnoreCase)
                .OrderBy(c => c, StringComparer.OrdinalIgnoreCase)
                .ToList(),
            Platforms = all
                .Select(b => b.Platform?.Trim())
                .Where(p => !string.IsNullOrEmpty(p) && !p.Equals("Unknown", StringComparison.OrdinalIgnoreCase))
                .Distinct(StringComparer.OrdinalIgnoreCase)
                .OrderBy(p => p, StringComparer.OrdinalIgnoreCase)
                .ToList()
        });
    }
}
