namespace OneSGetDatabases.Core.Models;

public record ConfluenceConfig
{
    public string BaseUrl { get; init; } = "https://space.example.org";
    public string BearerToken { get; init; } = "";
    public string PageIdDev { get; init; } = "";
    public string PageIdProd { get; init; } = "";
    public string PageIdSaInfo { get; init; } = "";
    public string SpaceKey { get; init; } = "";
    public string SpaceKeySaInfo { get; init; } = "";
    public string AncestorIdDevProd { get; init; } = "";
    public string AncestorIdSaInfo { get; init; } = "";
}

public record SchedulerConfig
{
    public int ConfluenceSyncIntervalHours { get; init; } = 24;
    public string? ConfluenceSyncTime { get; init; } = "04:00"; // Daily at 04:00 AM
    public bool EnableAutoSyncConfluence { get; init; } = true;
    public bool EnableDeepDbmsScanOnDiscovery { get; init; } = false; // Deep scan on-demand or background
}

public record ActiveDirectoryConfig
{
    public string AdminAccessGroup { get; init; } = "onesgetdatabases";
    public bool AllowInsecureAdminLogin { get; init; }
    public string Domain { get; init; } = "example.int";
    public string? LdapServer { get; init; }
    public string? Username { get; init; }
    public string? Password { get; init; }
    public List<string> GroupFilters { get; init; } = ["rdp_1c_*", "1cbases_*"];
    /// <summary>Маски групп, состав которых разрешено менять из консоли (добавление/удаление участников).</summary>
    public List<string> ManageableGroupPatterns { get; init; } = ["rdp_1c_*", "1cbases*"];
    public string V8iBasePath { get; init; } = @"\\lab-s-fs02\techfiles\CommonBases";
}

public record ServerCredential
{
    public string Username { get; init; } = "";
    public string Password { get; init; } = "";
}

public record DbmsConnectionConfig
{
    public Dictionary<string, ServerCredential> ServerCredentials { get; init; } = new(StringComparer.OrdinalIgnoreCase);
    public Dictionary<string, string> ServerAliases { get; init; } = new(StringComparer.OrdinalIgnoreCase);
    public string DefaultSqlUsername { get; init; } = "";
    public string DefaultSqlPassword { get; init; } = "";
    public string DefaultPgUsername { get; init; } = "";
    public string DefaultPgPassword { get; init; } = "";
    public int ConnectionTimeoutSeconds { get; init; } = 8;
    public bool TrustServerCertificate { get; init; } = true;
}

public record RacConfig
{
    public string RacPath { get; init; } = @"C:\Program Files\1cv8\8.3.25.1445\bin\rac.exe";
    public int TimeoutSeconds { get; init; } = 30;
    public int MaxConcurrency { get; init; } = 16;
}

public record ConsulConfig
{
    public string Url { get; init; } = "http://main-s-consul01:8500";
    public int TimeoutSeconds { get; init; } = 5;
}

public record UiConfig
{
    public bool ShowMetrics { get; init; } = true;
}

public record ServerNodeConfig
{
    public required string Host { get; init; }
    public string Environment { get; init; } = "PROD"; // "PROD" or "DEV"
    public string? ClusterUser { get; init; }
    public string? ClusterPassword { get; init; }
}

public record ClusterDiscoveryConfig
{
    public bool Enabled { get; init; } = true;
    public string DefaultClusterUser { get; init; } = "";
    public string DefaultClusterPassword { get; init; } = "";
    public List<ServerNodeConfig> Servers { get; init; } = [];

    /// <summary>
    /// Таймаут WMI-запроса к хосту (перечисление служб ragent/ras). По истечении хост опрашивается через TCP-порты,
    /// чтобы один медленный сервер не задерживал весь опрос кластеров.
    /// </summary>
    public int WmiQueryTimeoutSeconds { get; init; } = 30;

    public TimeSpan WmiQueryTimeout => TimeSpan.FromSeconds(Math.Clamp(WmiQueryTimeoutSeconds, 5, 600));
}

public record AuditLogConfig
{
    public int RetentionDays { get; init; } = 30; // 1 месяц
    public long MaxLogSizeBytes { get; init; } = 524288000; // 500 MB (500 * 1024 * 1024)
    public string LogFilePath { get; init; } = "logs/audit.jsonl";
}

