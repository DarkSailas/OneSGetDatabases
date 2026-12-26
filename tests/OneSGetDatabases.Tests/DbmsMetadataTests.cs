using OneSGetDatabases.Core.Interfaces;
using OneSGetDatabases.Core.Services;
using OneSGetDatabases.Web;
using Xunit;

namespace OneSGetDatabases.Tests;

public class DbmsMetadataTests
{
    [Fact]
    public void CommonBases_ReadsOnlyRootV8iFiles()
    {
        var root = Directory.CreateTempSubdirectory();
        try
        {
            var nested = root.CreateSubdirectory("DfsrPrivate");
            File.WriteAllText(Path.Combine(root.FullName, "Root.v8i"), "[Root]\nConnect=Srvr=\"app:1540\";Ref=\"Root\";");
            File.WriteAllText(Path.Combine(nested.FullName, "Nested.v8i"), "[Nested]\nConnect=Srvr=\"app:1540\";Ref=\"Nested\";");

            var connection = Assert.Single(ConnectionPathIndex.ReadDirectory(root.FullName));
            Assert.Equal("Root", connection.Reference);
        }
        finally
        {
            root.Delete(recursive: true);
        }
    }

    [Theory]
    [InlineData(255, "Access denied", "RAS отклонил доступ к параметрам базы", "Код RAC: 255 · Access denied")]
    [InlineData(-2, "RAC timeout exceeded (30s) for args: private", "Истекло время ожидания RAC", "Код RAC: -2 · RAC timeout exceeded (30s)")]
    [InlineData(1, "Connection refused", "RAS не вернул параметры СУБД", "Код RAC: 1 · Connection refused")]
    public void DescribeDbmsMetadata_PreservesRacFailureDetails(int code, string error, string reason, string detail)
    {
        Assert.Equal($"{reason}\n{detail}",
            InfobaseDiscoveryService.DescribeDbmsMetadata(new RacResult("", error, code), "", "", ""));
    }

    [Fact]
    public void DescribeDbmsMetadata_NamesOnlyMissingFields()
    {
        var result = new RacResult("", "", 0);
        Assert.Equal("RAS не передал: имя базы в СУБД, тип СУБД",
            InfobaseDiscoveryService.DescribeDbmsMetadata(result, "sql", "", " "));
        Assert.Empty(InfobaseDiscoveryService.DescribeDbmsMetadata(result, "sql", "database", "MSSQLServer"));
    }
}
