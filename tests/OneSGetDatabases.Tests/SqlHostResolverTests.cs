using OneSGetDatabases.Core.Helpers;
using Xunit;

namespace OneSGetDatabases.Tests;

public class SqlHostResolverTests
{
    private static Task<string?> Consul(string name, CancellationToken _) => Task.FromResult(name.ToLowerInvariant() switch
    {
        "sql-1c-upp" => "lab-s-sql01.example.int",
        "sql-1c-byip" => "10.0.0.5",
        _ => (string?)null
    });

    private static Task<string?> Dns(string host, CancellationToken _) => Task.FromResult(host.ToLowerInvariant() switch
    {
        "sql-1c-demofleet.example.org" => "lab-s-sql02.example.int",
        "lab-s-sql12" => "lab-s-sql12.example.int",
        "10.0.0.5" => "lab-s-sql05.example.int",
        _ => (string?)null
    });

    [Theory]
    [InlineData("sql-1c-UPP.service.consul", "lab-s-sql01")]
    [InlineData("sql-1c-byip.service.consul", "lab-s-sql05")]
    [InlineData("SQL-1C-DemoFleet.example.org", "lab-s-sql02")]
    [InlineData("lab-s-sql12", "lab-s-sql12")]
    [InlineData("SQL-1C-DemoFleet.example.org\\INST1", "lab-s-sql02\\inst1")]
    [InlineData("tcp:lab-s-sql12,1433", "lab-s-sql12,1433")]
    [InlineData("sql-1c-missing.service.consul", "")]
    [InlineData("unknown-host", "")]
    [InlineData("10.0.0.7", "")]
    [InlineData("Неизвестно", "")]
    [InlineData("", "")]
    public async Task ResolveAsync_ReturnsMachineName(string server, string expected)
    {
        Assert.Equal(expected, await SqlHostResolver.ResolveAsync(server, Consul, Dns));
    }

    [Theory]
    [InlineData("host\\INST", "host", "\\INST")]
    [InlineData("host,1433", "host", ",1433")]
    [InlineData("pg01:5432", "pg01", ":5432")]
    [InlineData("tcp:host", "host", "")]
    [InlineData("host", "host", "")]
    public void SplitServer_SeparatesInstanceAndPort(string server, string host, string suffix)
    {
        Assert.Equal((host, suffix), SqlHostResolver.SplitServer(server));
    }
}
