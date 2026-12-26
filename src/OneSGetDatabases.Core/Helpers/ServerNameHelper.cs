using System.Text.RegularExpressions;

namespace OneSGetDatabases.Core.Helpers;

public static class ServerNameHelper
{
    /// <summary>
    /// Normalizes server names by removing domain suffixes (.example.int, .domain.local, etc.)
    /// and standardizing casing, while preserving explicit port numbers if specified.
    /// E.g. "test-s-sql.example.int" -> "test-s-sql"
    /// E.g. "lab-s-pg01.example.int:5432" -> "lab-s-pg01:5432"
    /// </summary>
    public static string NormalizeServerName(string? serverName)
    {
        if (string.IsNullOrWhiteSpace(serverName)) return "";
        string host = serverName.Trim();

        // If port is present (e.g., host:5432), split host and port
        string port = "";
        int colonIdx = host.IndexOf(':');
        if (colonIdx > 0)
        {
            port = host[colonIdx..];
            host = host[..colonIdx];
        }

        // If domain suffix is present, strip it
        const string domainSuffix = ".example.int";
        if (host.EndsWith(domainSuffix, StringComparison.OrdinalIgnoreCase))
        {
            host = host[..^domainSuffix.Length];
        }
        else if (host.Contains('.'))
        {
            // Take hostname before the first dot
            host = host.Split('.')[0];
        }

        return (host + port).ToLowerInvariant();
    }

    /// <summary>
    /// Checks whether two server name representations point to the same physical host.
    /// E.g. "test-s-sql" and "test-s-sql.example.int" -> TRUE
    /// E.g. "test-s-sql" and "test-s-sql01" -> FALSE
    /// </summary>
    public static bool IsSameServer(string? serverA, string? serverB)
    {
        if (string.IsNullOrWhiteSpace(serverA) || string.IsNullOrWhiteSpace(serverB)) return false;
        return string.Equals(NormalizeServerName(serverA), NormalizeServerName(serverB), StringComparison.OrdinalIgnoreCase);
    }

    /// <summary>
    /// Returns priority index for environments: PROD (0), DEV (1), others (2).
    /// </summary>
    public static int GetEnvironmentPriority(string? env)
    {
        if (string.Equals(env, "PROD", StringComparison.OrdinalIgnoreCase)) return 0;
        if (string.Equals(env, "DEV", StringComparison.OrdinalIgnoreCase)) return 1;
        return 2;
    }

    /// <summary>
    /// Produces a deterministic natural sort key for 1C clusters:
    /// 1. lab-s-sql... clusters (core SQL/cluster nodes)
    /// 2. lab-s-app01, app02, app03... with numeric padding
    /// 3. lab-s-app-dev:1540, dev:6040, dev:7040...
    /// 4. regional clusters (eu-s-app1, etc.)
    /// 5. other clusters
    /// </summary>
    public static string GetClusterSortKey(string? cluster)
    {
        if (string.IsNullOrWhiteSpace(cluster)) return "99_zzzz";
        string c = cluster.Trim().ToLowerInvariant();

        // Zero-pad any sequence of digits (e.g. app1 -> app000001, port 1540 -> 001540) for natural alphanumeric sorting
        string padded = Regex.Replace(c, @"\d+", m => m.Value.PadLeft(6, '0'));

        if (c.StartsWith("lab-s-sql")) return "00_" + padded;
        if (c.StartsWith("lab-s-app-dev")) return "20_" + padded;
        if (c.StartsWith("lab-s-app")) return "10_" + padded;
        if (c.StartsWith("spb-")) return "30_" + padded;
        if (c.StartsWith("kz-")) return "40_" + padded;

        return "80_" + padded;
    }
}
