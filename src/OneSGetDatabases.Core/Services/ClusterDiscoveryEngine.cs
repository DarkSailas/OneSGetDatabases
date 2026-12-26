using System.Collections.Concurrent;
using System.Management;
using System.Net;
using System.Net.Sockets;
using System.Text.RegularExpressions;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;
using OneSGetDatabases.Core.Helpers;
using OneSGetDatabases.Core.Interfaces;
using OneSGetDatabases.Core.Models;

namespace OneSGetDatabases.Core.Services;

public record DiscoveredRagentService(string Name, int Port, string Path, string Version, string ClusterDir);
public record DiscoveredRasService(string Name, int RasPort, int TargetPort, string Path,
    string? TargetHost = null, string? State = null);

public partial class ClusterDiscoveryEngine : IClusterDiscoveryEngine
{
    private const string DiscoveredCacheFileName = "discovered_clusters_cache.json";

    private readonly ClusterDiscoveryConfig _config;
    private readonly ILogger<ClusterDiscoveryEngine> _logger;
    private readonly ConcurrentDictionary<string, List<ClusterConfig>> _memoryCache = new(StringComparer.OrdinalIgnoreCase);

    public ClusterDiscoveryEngine(
        IOptions<ClusterDiscoveryConfig> config,
        ILogger<ClusterDiscoveryEngine> logger)
    {
        _config = config.Value ?? new ClusterDiscoveryConfig();
        _logger = logger;

        // Load cached clusters from disk if available
        var diskCache = PersistentCacheHelper.LoadFromDisk<Dictionary<string, List<ClusterConfig>>>(DiscoveredCacheFileName);
        if (diskCache != null)
        {
            foreach (var (host, clusters) in diskCache)
            {
                _memoryCache[host] = clusters;
            }
        }
    }

    [GeneratedRegex(@"(?:^|\s)-port[:=\s]+""?(\d{1,5})\b""?", RegexOptions.IgnoreCase)]
    private static partial Regex AgentPortRegex();

    [GeneratedRegex(@"-d\s+""([^""]+)""", RegexOptions.IgnoreCase)]
    private static partial Regex QuotedClusterDirRegex();

    [GeneratedRegex(@"-d\s+(\S+)", RegexOptions.IgnoreCase)]
    private static partial Regex UnquotedClusterDirRegex();

    [GeneratedRegex(@"\\(\d+\.\d+\.\d+\.\d+)\\", RegexOptions.IgnoreCase)]
    private static partial Regex PlatformVersionRegex();

    [GeneratedRegex(@"(?:^|\s)(?:--port|-port|/port)[:=\s]+""?(\d{1,5})\b""?", RegexOptions.IgnoreCase)]
    private static partial Regex RasPortRegex();

    [GeneratedRegex(@"(?:^|\s)""?(\[[\da-f:]+\]|[\w.-]+):(\d{1,5})""?(?=\s|$)", RegexOptions.IgnoreCase)]
    private static partial Regex RasTargetHostPortRegex();

    [GeneratedRegex(@"(?:^|\s)""?(\d{4,5})""?\s*$", RegexOptions.IgnoreCase)]
    private static partial Regex RasTrailingPortRegex();

    [GeneratedRegex(@"(?:^|\s)""?([a-z\d][\w.-]*)""?\s*$", RegexOptions.IgnoreCase)]
    private static partial Regex RasTrailingHostRegex();

    public static DiscoveredRagentService ParseRagentCommandLine(string serviceName, string commandLine)
    {
        int port = 1540;
        var portMatch = AgentPortRegex().Match(commandLine);
        if (portMatch.Success && int.TryParse(portMatch.Groups[1].Value, out int p))
        {
            port = p;
        }

        string version = "Unknown";
        var verMatch = PlatformVersionRegex().Match(commandLine);
        if (verMatch.Success)
        {
            version = verMatch.Groups[1].Value;
        }

        string clusterDir = "Unknown";
        var qMatch = QuotedClusterDirRegex().Match(commandLine);
        if (qMatch.Success)
        {
            clusterDir = qMatch.Groups[1].Value;
        }
        else
        {
            var uMatch = UnquotedClusterDirRegex().Match(commandLine);
            if (uMatch.Success)
            {
                clusterDir = uMatch.Groups[1].Value;
            }
        }

        return new DiscoveredRagentService(serviceName, port, commandLine, version, clusterDir);
    }

    public static DiscoveredRasService ParseRasCommandLine(string serviceName, string commandLine)
    {
        int rasPort = 1545;
        var rasPortMatch = RasPortRegex().Match(commandLine);
        if (rasPortMatch.Success && int.TryParse(rasPortMatch.Groups[1].Value, out int rp))
        {
            rasPort = rp;
        }

        int targetPort = 1540;
        string? targetHost = null;
        var hostPortMatch = RasTargetHostPortRegex().Match(commandLine);
        if (hostPortMatch.Success && int.TryParse(hostPortMatch.Groups[2].Value, out int hp))
        {
            targetPort = hp;
            targetHost = hostPortMatch.Groups[1].Value.Trim('[', ']');
        }
        else
        {
            // Try matching standalone trailing port number e.g. "ras.exe cluster 2540"
            string cleaned = RasPortRegex().Replace(commandLine, " ");
            cleaned = Regex.Replace(cleaned, @"--(?:service|range\s+\S+)", " ", RegexOptions.IgnoreCase);
            var trailingMatch = RasTrailingPortRegex().Match(cleaned);
            if (trailingMatch.Success && int.TryParse(trailingMatch.Groups[1].Value, out int tp))
            {
                targetPort = tp;
            }
            else
            {
                var hostMatch = RasTrailingHostRegex().Match(cleaned);
                var host = hostMatch.Groups[1].Value;
                if (hostMatch.Success && !host.Equals("cluster", StringComparison.OrdinalIgnoreCase) &&
                    !host.EndsWith(".exe", StringComparison.OrdinalIgnoreCase))
                    targetHost = host;
            }
        }

        return new DiscoveredRasService(serviceName, rasPort, targetPort, commandLine, targetHost);
    }

    internal static DiscoveredRasService? MatchRas(string agentHost, int agentPort, IEnumerable<DiscoveredRasService> ras) =>
        ras.Where(service => service.TargetPort == agentPort && service.RasPort is > 0 and <= 65535 &&
                (string.IsNullOrEmpty(service.TargetHost) ||
                 string.Equals(service.TargetHost, "localhost", StringComparison.OrdinalIgnoreCase) ||
                 (IPAddress.TryParse(service.TargetHost, out var ip) && IPAddress.IsLoopback(ip)) ||
                 IsSameAgentHost(agentHost, service.TargetHost)))
            .OrderByDescending(service => string.Equals(service.State, "Running", StringComparison.OrdinalIgnoreCase))
            .ThenBy(service => service.RasPort)
            .FirstOrDefault();

    internal static bool IsSameAgentHost(string left, string right)
    {
        left = left.TrimEnd('.');
        right = right.TrimEnd('.');
        if (left.Equals(right, StringComparison.OrdinalIgnoreCase)) return true;
        if (IPAddress.TryParse(left, out var leftIp) && IPAddress.TryParse(right, out var rightIp))
            return leftIp.Equals(rightIp);

        return (!left.Contains('.') && right.Equals(left + ".example.int", StringComparison.OrdinalIgnoreCase)) ||
               (!right.Contains('.') && left.Equals(right + ".example.int", StringComparison.OrdinalIgnoreCase));
    }

    public static IReadOnlyList<ClusterConfig> MatchClusters(
        ServerNodeConfig node,
        string defaultClusterUser,
        string defaultClusterPassword,
        IEnumerable<DiscoveredRagentService> agents,
        IEnumerable<DiscoveredRasService> rasServices)
    {
        var clusters = new List<ClusterConfig>();
        var user = !string.IsNullOrWhiteSpace(node.ClusterUser) ? node.ClusterUser : defaultClusterUser;
        var pwd = !string.IsNullOrWhiteSpace(node.ClusterPassword) ? node.ClusterPassword : defaultClusterPassword;
        var rasList = rasServices.ToList();

        foreach (var agent in agents)
        {
            var matchingRas = MatchRas(node.Host, agent.Port, rasList);
            int rasPort = matchingRas != null ? matchingRas.RasPort : 0;

            clusters.Add(new ClusterConfig
            {
                Server = $"{node.Host}:{agent.Port}",
                RasPort = rasPort,
                Environment = node.Environment,
                ClusterUser = user,
                ClusterPassword = pwd,
                Platform = agent.Version
            });
        }

        return clusters;
    }

    private readonly ConcurrentQueue<ClusterDiscoveryLogEntry> _engineLogs = new();

    public IReadOnlyList<ClusterDiscoveryLogEntry> GetLastDiscoveryLogs() => _engineLogs.ToList();

    public async ValueTask<IReadOnlyList<ClusterConfig>> DiscoverHostClustersAsync(
        ServerNodeConfig node, CancellationToken cancellationToken = default)
    {
        if (string.IsNullOrWhiteSpace(node.Host))
            return [];

        // Pre-check connectivity to WinRM (5985) or RPC (135) with 1s timeout
        bool canConnect = await TestPortAsync(node.Host, 5985, 1000) || await TestPortAsync(node.Host, 135, 1000);
        if (!canConnect)
        {
            _logger.LogWarning("Host {Host} is unreachable via WinRM (5985) and RPC (135). Probing 1C ports...", node.Host);
            _engineLogs.Enqueue(new ClusterDiscoveryLogEntry
            {
                Timestamp = DateTime.UtcNow,
                Server = node.Host,
                Host = node.Host,
                Environment = node.Environment,
                Stage = "WinRM/RPC",
                Level = "Warning",
                Message = $"Хост {node.Host} недоступен по WinRM и RPC. Проверяются порты 1С."
            });

            return await ProbeWithKnownClustersAsync(node, cancellationToken);
        }

        try
        {
            var hostClusters = await Task.Run<IReadOnlyList<ClusterConfig>>(() =>
            {
                var options = new ConnectionOptions
                {
                    Timeout = TimeSpan.FromSeconds(5),
                    EnablePrivileges = true,
                    Impersonation = ImpersonationLevel.Impersonate,
                    Authentication = AuthenticationLevel.PacketPrivacy
                };

                ManagementScope scope;
                try
                {
                    scope = new ManagementScope($@"\\{node.Host}\root\cimv2", options);
                    scope.Connect();
                }
                catch (UnauthorizedAccessException) when (!node.Host.Contains('.'))
                {
                    scope = new ManagementScope($@"\\{node.Host}.example.int\root\cimv2", options);
                    scope.Connect();
                }

                var query = new SelectQuery("Win32_Service", "PathName LIKE '%ragent.exe%' OR PathName LIKE '%ras.exe%'");
                // ConnectionOptions.Timeout covers only Connect(); the enumeration needs its own limit
                var enumOptions = new System.Management.EnumerationOptions { Timeout = _config.WmiQueryTimeout, ReturnImmediately = true, Rewindable = false };
                using var searcher = new ManagementObjectSearcher(scope, query, enumOptions);
                using var results = searcher.Get();

                var agents = new List<DiscoveredRagentService>();
                var rasServices = new List<DiscoveredRasService>();

                foreach (ManagementObject svc in results)
                {
                    string pathName = svc["PathName"]?.ToString() ?? "";
                    string serviceName = svc["Name"]?.ToString() ?? "";

                    if (pathName.Contains("ragent.exe", StringComparison.OrdinalIgnoreCase))
                    {
                        agents.Add(ParseRagentCommandLine(serviceName, pathName));
                    }
                    else if (pathName.Contains("ras.exe", StringComparison.OrdinalIgnoreCase))
                    {
                        rasServices.Add(ParseRasCommandLine(serviceName, pathName) with
                        {
                            State = svc["State"]?.ToString()
                        });
                    }
                }

                return MatchClusters(node, _config.DefaultClusterUser, _config.DefaultClusterPassword, agents, rasServices);
            }, cancellationToken).WaitAsync(_config.WmiQueryTimeout * 2, cancellationToken);

            if (hostClusters.Count > 0)
            {
                var known = _memoryCache.TryGetValue(node.Host, out var previous) ? previous : [];
                hostClusters = await Task.WhenAll(hostClusters.Select(async cluster =>
                    cluster.RasPort > 0 ? cluster : cluster with
                    {
                        RasPort = await ProbeRasPortAsync(node.Host, cluster.ServerPort, known, cancellationToken)
                    }));
                _memoryCache[node.Host] = hostClusters.ToList();
                _logger.LogInformation("Host {Host} auto-discovery: found {Count} 1C cluster(s) with matching RAS", 
                    node.Host, hostClusters.Count);
            }
            else
            {
                _logger.LogWarning("Host {Host} auto-discovery: no active 1C Agent services found", node.Host);
                _engineLogs.Enqueue(new ClusterDiscoveryLogEntry
                {
                    Timestamp = DateTime.UtcNow,
                    Server = node.Host,
                    Host = node.Host,
                    Environment = node.Environment,
                    Stage = "Службы 1С",
                    Level = "Warning",
                    Message = $"На сервере {node.Host} не найдено активных служб ragent.exe."
                });
            }

            return hostClusters;
        }
        catch (Exception ex)
        {
            _logger.LogWarning(ex, "WMI query failed for {Host}: {Message}. Attempting TCP port-probing fallback...", node.Host, ex.Message);

            // TCP Port-probing fallback for 1C Agent and RAS (cures WMI Access Denied)
            var probedClusters = await ProbeWithKnownClustersAsync(node, cancellationToken);
            if (probedClusters.Count > 0)
            {
                var primaryCluster = probedClusters[0];
                int agentPort = primaryCluster.ServerPort;
                int rasPort = primaryCluster.RasPort;
                if (rasPort > 0)
                {
                    _logger.LogInformation("Host {Host}: TCP fallback selected an endpoint for RAC verification (Agent {AgentPort}, RAS candidate {RasPort})", node.Host, agentPort, rasPort);

                    _engineLogs.Enqueue(new ClusterDiscoveryLogEntry
                    {
                        Timestamp = DateTime.UtcNow,
                        Server = node.Host,
                        Host = node.Host,
                        Port = agentPort,
                        Environment = node.Environment,
                        Stage = "TCP Фоллбэк",
                        Level = "Warning",
                        Message = $"WMI недоступен ({ex.Message}). TCP-опрос выбрал порт {rasPort} для проверки через RAC (агент {agentPort}).",
                        Details = $"На сервере {node.Host} WMI вернул {ex.GetType().Name} (0x80070005). Порт агента {agentPort} и порт RAS {rasPort} открыты по сети."
                    });
                }
                else
                {
                    _logger.LogWarning("Host {Host}: 1C Agent is active on port {AgentPort}, but RAS service is unreachable", node.Host, agentPort);

                    _engineLogs.Enqueue(new ClusterDiscoveryLogEntry
                    {
                        Timestamp = DateTime.UtcNow,
                        Server = node.Host,
                        Host = node.Host,
                        Port = agentPort,
                        Environment = node.Environment,
                        Stage = "Служба RAS",
                        Level = "Warning",
                        Message = $"WMI недоступен ({ex.Message}). Обнаружен кластер 1С (порт {agentPort}), но служба RAS не найдена.",
                        Details = $"На сервере {node.Host} обнаружен открытый порт ragent {agentPort}, однако служба удаленного администрирования ras.exe не обнаружена по сети. Для сбора информационных баз запустите службу ras.exe на сервере {node.Host}."
                    });
                }

                return probedClusters;
            }

            _engineLogs.Enqueue(new ClusterDiscoveryLogEntry
            {
                Timestamp = DateTime.UtcNow,
                Server = node.Host,
                Host = node.Host,
                Environment = node.Environment,
                Stage = "WMI/CIM",
                Level = "Error",
                Message = $"Ошибка WMI-запроса к {node.Host}: {ex.Message}",
                Details = SanitizeErrorDetails(ex)
            });

            if (_memoryCache.TryGetValue(node.Host, out var cachedClusters))
            {
                return cachedClusters;
            }
            return [];
        }
    }

    public async ValueTask<IReadOnlyList<ClusterConfig>> DiscoverAllClustersAsync(CancellationToken cancellationToken = default)
    {
        _engineLogs.Clear();
        if (!_config.Enabled || _config.Servers.Count == 0)
        {
            _logger.LogDebug("ClusterDiscovery is disabled or has no servers configured.");
            return [];
        }

        _logger.LogInformation("Starting dynamic cluster auto-discovery across {Count} host(s)...", _config.Servers.Count);

        var discovered = new ConcurrentBag<ClusterConfig>();

        await Parallel.ForEachAsync(_config.Servers, new ParallelOptions
        {
            MaxDegreeOfParallelism = 8,
            CancellationToken = cancellationToken
        }, async (node, token) =>
        {
            try
            {
                var clusters = await DiscoverHostClustersAsync(node, token);
                foreach (var c in clusters)
                {
                    discovered.Add(c);
                }
            }
            catch (Exception ex)
            {
                _logger.LogError(ex, "Error discovering clusters on host {Host}: {Msg}", node.Host, ex.Message);
            }
        });

        var resultList = discovered.ToList();

        // Save fresh snapshot to disk cache
        try
        {
            var diskSnapshot = _memoryCache.ToDictionary(k => k.Key, v => v.Value, StringComparer.OrdinalIgnoreCase);
            PersistentCacheHelper.SaveToDisk(DiscoveredCacheFileName, diskSnapshot);
        }
        catch (Exception ex)
        {
            _logger.LogDebug(ex, "Failed to persist discovered clusters cache to disk");
        }

        _logger.LogInformation("Dynamic cluster auto-discovery finished. Total clusters discovered: {Count}", resultList.Count);
        return resultList;
    }

    private static async Task<bool> TestPortAsync(string host, int port, int timeoutMs)
    {
        try
        {
            using var client = new TcpClient();
            var connectTask = client.ConnectAsync(host, port);
            var delayTask = Task.Delay(timeoutMs);

            if (await Task.WhenAny(connectTask, delayTask) == connectTask)
            {
                return client.Connected;
            }
            return false;
        }
        catch
        {
            return false;
        }
    }

    private static readonly int[] CandidateAgentPorts = [1540, 2540, 3040, 4540, 6040];

    internal static IEnumerable<int> GetCandidateRasPortsForAgent(int agentPort, int? knownRasPort = null)
    {
        if (knownRasPort is > 0) yield return knownRasPort.Value;
        int[] candidates = agentPort switch
        {
            1540 => [1545, 9001],
            2540 => [2545],
            3040 => [9004, 3045],
            4540 => [9007, 4545],
            6040 => [9010, 6045],
            _ => [agentPort + 5]
        };
        foreach (int port in candidates)
            if (port != knownRasPort) yield return port;
    }

    private async Task<List<ClusterConfig>> ProbeWithKnownClustersAsync(
        ServerNodeConfig node, CancellationToken cancellationToken)
    {
        var known = _memoryCache.TryGetValue(node.Host, out var cached) ? cached : [];
        var probed = await TryProbeHostClustersViaTcpAsync(node, known, cancellationToken);
        // Keep known custom agent/RAS pairs even when the fallback is inconclusive.
        return probed.Concat(known)
            .GroupBy(cluster => cluster.Server, StringComparer.OrdinalIgnoreCase)
            .Select(group => group.FirstOrDefault(cluster => cluster.RasPort > 0) ?? group.First())
            .ToList();
    }

    private async Task<List<ClusterConfig>> TryProbeHostClustersViaTcpAsync(
        ServerNodeConfig node, IReadOnlyList<ClusterConfig> known, CancellationToken cancellationToken)
    {
        var clusters = new List<ClusterConfig>();
        var user = !string.IsNullOrWhiteSpace(node.ClusterUser) ? node.ClusterUser : _config.DefaultClusterUser;
        var pwd = !string.IsNullOrWhiteSpace(node.ClusterPassword) ? node.ClusterPassword : _config.DefaultClusterPassword;

        // Probe for active 1C Agent ports
        cancellationToken.ThrowIfCancellationRequested();
        var candidateAgentPorts = CandidateAgentPorts.Concat(known.Select(cluster => cluster.ServerPort)).Distinct();
        var tested = await Task.WhenAll(candidateAgentPorts.Select(async port =>
            (Port: port, Open: await TestPortAsync(node.Host, port, 800))));
        cancellationToken.ThrowIfCancellationRequested();
        var openAgentPorts = tested.Where(result => result.Open).Select(result => result.Port).ToList();

        if (openAgentPorts.Count == 0)
        {
            return [];
        }

        foreach (int ap in openAgentPorts)
        {
            int discoveredRasPort = await ProbeRasPortAsync(node.Host, ap, known, cancellationToken);

            clusters.Add(new ClusterConfig
            {
                Server = $"{node.Host}:{ap}",
                RasPort = discoveredRasPort,
                Environment = node.Environment,
                ClusterUser = user,
                ClusterPassword = pwd,
                Platform = "8.3"
            });
        }

        return clusters;
    }

    private static async Task<int> ProbeRasPortAsync(
        string host, int agentPort, IReadOnlyList<ClusterConfig> known, CancellationToken cancellationToken)
    {
        var knownRasPort = known.FirstOrDefault(cluster => cluster.ServerPort == agentPort)?.RasPort;
        foreach (int port in GetCandidateRasPortsForAgent(agentPort, knownRasPort))
        {
            cancellationToken.ThrowIfCancellationRequested();
            if (await TestPortAsync(host, port, 600)) return port;
        }
        return 0;
    }

    private static string SanitizeErrorDetails(Exception ex)
    {
        if (ex is UnauthorizedAccessException || ex.HResult == unchecked((int)0x80070005))
        {
            return "0x80070005 (E_ACCESSDENIED): Отказано в доступе к WMI. Проверьте права учетной записи службы в DCOM/WMI на целевом сервере.";
        }

        var msg = $"{ex.GetType().Name}: {ex.Message}";
        if (ex.InnerException != null)
        {
            msg += $" -> {ex.InnerException.GetType().Name}: {ex.InnerException.Message}";
        }
        return msg;
    }
}
