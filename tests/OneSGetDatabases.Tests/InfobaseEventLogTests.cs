using System.Text;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;
using Moq;
using OneSGetDatabases.Core.Interfaces;
using OneSGetDatabases.Core.Models;
using OneSGetDatabases.Web;
using OneSGetDatabases.Web.Controllers;
using Xunit;

namespace OneSGetDatabases.Tests;

public class InfobaseEventLogTests
{
    [Fact]
    public async Task ExcelExport_AppliesTableFiltersAndKeepsTableOrderForCheckedRows()
    {
        var rac = new Mock<IRacService>();
        rac.SetupGet(service => service.RacPath).Returns("");
        var clock = new JournalTestClock(new DateTimeOffset(2026, 12, 4, 12, 0, 0, TimeSpan.Zero));
        using var log = new InfobaseEventLog(Options.Create(new EventLogOptions()),
            rac.Object, clock, NullLogger<InfobaseEventLog>.Instance);
        using var export = new DatabaseEventExports(log, clock, NullLogger<DatabaseEventExports>.Instance);

        static InfoBaseItem Database(string name, string environment) =>
            new() { Name = name, Environment = environment, Cluster = "localhost:1540", UUID = Guid.NewGuid().ToString() };

        var alpha = Database("Sample Alpha", "DEV");
        var beta = Database("Sample Beta", "DEV");
        var zeta = Database("Sample Zeta", "DEV");
        var production = Database("Sample Prod", "PROD");
        var unrelated = Database("Unrelated", "DEV");
        InfoBaseItem[] catalog = [alpha, production, beta, unrelated, zeta];
        string[] checkedKeys = [alpha.UniqueKey, production.UniqueKey, zeta.UniqueKey, unrelated.UniqueKey];
        var view = new DatabaseExportView(Environment: "DEV", Search: "sample", SortBy: "name", SortDir: "desc");

        Assert.Equal(new[] { "Sample Zeta", "Sample Beta", "Sample Alpha" },
            view.Select(catalog, null, null).Select(database => database.Name));

        var bytes = await export.BuildAsync(view.Select(catalog, null, checkedKeys).ToArray(), CancellationToken.None);
        using var workbook = new ClosedXML.Excel.XLWorkbook(new MemoryStream(bytes));
        var sheet = workbook.Worksheet(1);
        Assert.Equal(3, sheet.LastRowUsed()!.RowNumber());
        Assert.Equal("Sample Zeta", sheet.Cell(2, 1).GetString());
        Assert.Equal("Sample Alpha", sheet.Cell(3, 1).GetString());
    }

    [Fact]
    public async Task ExcelExport_ReusesCompletedJournalPollsForAllDatabases()
    {
        int probes = 0;
        var rac = new Mock<IRacService>();
        rac.SetupGet(service => service.RacPath).Returns(() =>
        {
            Interlocked.Increment(ref probes);
            Thread.Sleep(30);
            return "";
        });
        var clock = new JournalTestClock(new DateTimeOffset(2026, 12, 4, 12, 0, 0, TimeSpan.Zero));
        using var log = new InfobaseEventLog(Options.Create(new EventLogOptions()),
            rac.Object, clock, NullLogger<InfobaseEventLog>.Instance);
        using var export = new DatabaseEventExports(log, clock, NullLogger<DatabaseEventExports>.Instance);
        var databases = Enumerable.Range(1, 195).Select(index => new InfoBaseItem
        {
            Name = $"base-{index}", Cluster = "localhost:1540", UUID = Guid.NewGuid().ToString()
        }).ToArray();

        var timer = System.Diagnostics.Stopwatch.StartNew();
        await export.BuildAsync(databases, CancellationToken.None);
        long coldMilliseconds = timer.ElapsedMilliseconds;
        Assert.Equal(databases.Length, probes);

        clock.Now = clock.Now.AddMinutes(6);
        timer.Restart();
        var bytes = await export.BuildAsync(databases, CancellationToken.None);
        Console.WriteLine($"195 databases: first export {coldMilliseconds} ms, repeat {timer.ElapsedMilliseconds} ms, repeat probes {probes - databases.Length}");

        Assert.Equal(databases.Length, probes);
        using var workbook = new ClosedXML.Excel.XLWorkbook(new MemoryStream(bytes));
        var sheet = workbook.Worksheet(1);
        Assert.Equal(196, sheet.LastRowUsed()!.RowNumber());
        Assert.Equal("base-195", sheet.Cell(196, 1).GetString());
        Assert.Equal(new DateTime(2026, 12, 4, 15, 0, 0), sheet.Cell(196, 13).GetDateTime());
    }

    [Fact]
    public async Task ExcelRead_SharesAnInFlightBackgroundPoll_AndManualRefreshReplacesIt()
    {
        int probes = 0;
        var entered = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        using var release = new ManualResetEventSlim();
        var rac = new Mock<IRacService>();
        rac.SetupGet(service => service.RacPath).Returns(() =>
        {
            if (Interlocked.Increment(ref probes) == 1)
            {
                entered.SetResult();
                if (!release.Wait(TimeSpan.FromSeconds(10)))
                    throw new TimeoutException("Test did not release the journal poll");
            }
            return "";
        });
        var clock = new JournalTestClock(new DateTimeOffset(2026, 12, 4, 12, 0, 0, TimeSpan.Zero));
        using var log = new InfobaseEventLog(Options.Create(new EventLogOptions()),
            rac.Object, clock, NullLogger<InfobaseEventLog>.Instance);
        var database = new InfoBaseItem { Name = "test", Cluster = "localhost:1540", UUID = Guid.NewGuid().ToString() };

        var refresh = Task.Run(() => log.RefreshSnapshotAsync(database, clock.Now, CancellationToken.None));
        Task<InfobaseEvents> export;
        try
        {
            await entered.Task.WaitAsync(TimeSpan.FromSeconds(10));
            export = log.ReadForExportAsync(database, CancellationToken.None);
            Assert.False(export.IsCompleted);
        }
        finally
        {
            release.Set();
        }

        Assert.Same(await refresh, await export);
        Assert.Equal(1, probes);

        clock.Now = clock.Now.AddMinutes(6);
        Assert.Same(await refresh, await log.ReadForExportAsync(database, CancellationToken.None));
        var manual = await log.RefreshSnapshotAsync(database, clock.Now, CancellationToken.None);
        Assert.Equal(2, probes);
        Assert.Equal(clock.Now, manual.CollectedAt);
        Assert.Same(manual, await log.ReadForExportAsync(database, CancellationToken.None));
    }

    private sealed class JournalTestClock(DateTimeOffset now) : TimeProvider
    {
        public DateTimeOffset Now { get; set; } = now;

        public override DateTimeOffset GetUtcNow() => Now;
    }

    [Fact]
    public void FindJournalDirectory_ChecksOtherRegistriesForExactDatabaseId()
    {
        var workspace = Directory.CreateTempSubdirectory("ones-journal-test-");
        try
        {
            Guid id = Guid.NewGuid();
            var database = new InfoBaseItem
            {
                Name = "test", Cluster = "localhost:1540",
                ClusterPath = workspace.FullName, ClusterManagerPort = 1541
            };
            using var log = new InfobaseEventLog(Options.Create(new EventLogOptions()),
                Mock.Of<IRacService>(), TimeProvider.System, NullLogger<InfobaseEventLog>.Instance);
            var expected = workspace.CreateSubdirectory(Path.Combine("reg_1641", id.ToString("D"), "1Cv8Log"));
            workspace.CreateSubdirectory(Path.Combine("reg_1741", Guid.NewGuid().ToString("D"), "1Cv8Log"));

            Assert.Equal(expected.FullName, log.FindJournalDirectory(database, id, CancellationToken.None));

            workspace.CreateSubdirectory(Path.Combine("reg_1841", id.ToString("D"), "1Cv8Log"));
            Assert.Throws<IOException>(() => log.FindJournalDirectory(database, id, CancellationToken.None));

            var primary = workspace.CreateSubdirectory(Path.Combine("reg_1541", id.ToString("D"), "1Cv8Log"));
            Assert.Equal(primary.FullName, log.FindJournalDirectory(database, id, CancellationToken.None));
        }
        finally
        {
            workspace.Delete(recursive: true);
        }
    }

    [Theory]
    [InlineData(null)]
    [InlineData("-wal")]
    [InlineData("-journal")]
    public async Task PrepareJournalAsync_StagesLegacyJournalOnlyWithoutTransactionFiles(string? sidecar)
    {
        var workspace = Directory.CreateTempSubdirectory("ones-journal-test-");
        try
        {
            string source = workspace.CreateSubdirectory("source").FullName;
            string snapshot = Path.Combine(workspace.FullName, "snapshot");
            string original = Path.Combine(source, "1Cv8.lgd");
            string copied = Path.Combine(snapshot, "1Cv8.lgd");
            var bytes = new byte[128];
            "SQLite format 3\0"u8.CopyTo(bytes);
            await File.WriteAllBytesAsync(original, bytes);

            if (sidecar is not null)
            {
                await File.WriteAllBytesAsync(original + sidecar, [1]);
                await Assert.ThrowsAnyAsync<IOException>(() =>
                    InfobaseEventLog.PrepareJournalAsync(source, snapshot, DateTime.MinValue, CancellationToken.None));
                Assert.False(File.Exists(copied));
            }
            else
            {
                string path = await InfobaseEventLog.PrepareJournalAsync(
                    source, snapshot, DateTime.MinValue, CancellationToken.None);
                Assert.Equal(snapshot, path);
                Assert.Equal(bytes, await File.ReadAllBytesAsync(copied));
                await File.WriteAllBytesAsync(copied, [1]);
            }

            Assert.Equal(bytes, await File.ReadAllBytesAsync(original));
        }
        finally
        {
            workspace.Delete(recursive: true);
        }
    }

    [Theory]
    [InlineData(24, true, 3)]
    [InlineData(4, false, 4)]
    public async Task PrepareJournalAsync_UsesRecentWindowWhenItAvoidsCopyingSegments(
        int segmentCount, bool useRecentWindow, int expectedCopies)
    {
        var workspace = Directory.CreateTempSubdirectory("ones-journal-segments-");
        try
        {
            string source = workspace.CreateSubdirectory("source").FullName;
            string snapshot = Path.Combine(workspace.FullName, "snapshot");
            var now = new DateTime(2026, 12, 4, 12, 0, 0);
            DateTime fullFrom = now.AddHours(-24);
            DateTime recentFrom = now.AddHours(-2);
            await File.WriteAllBytesAsync(Path.Combine(source, "1Cv8.lgf"), [1]);
            for (int hour = 1; hour <= segmentCount; hour++)
            {
                string name = now.AddHours(-hour).AddMinutes(30)
                    .ToString("yyyyMMddHHmmss", System.Globalization.CultureInfo.InvariantCulture);
                await File.WriteAllBytesAsync(Path.Combine(source, name + ".lgp"), [1]);
            }

            var result = await InfobaseEventLog.PrepareJournalAsync(
                source, snapshot, fullFrom, recentFrom, CancellationToken.None);

            Assert.Equal(useRecentWindow ? recentFrom : fullFrom, result.From);
            Assert.Equal(expectedCopies, Directory.GetFiles(snapshot, "*.lgp").Length);
            Assert.True(File.Exists(Path.Combine(snapshot, "20261204093000.lgp")));
            Assert.True(File.Exists(Path.Combine(snapshot, "1Cv8.lgf")));
        }
        finally
        {
            workspace.Delete(recursive: true);
        }
    }

    [Theory]
    [InlineData(866)]
    [InlineData(1251)]
    [InlineData(65001)]
    public void DecodeOutput_PreservesRussianJournalFields(int codePage)
    {
        const string expected = "{\"EventPresentation\":\"Сеанс. Аутентификация\",\"UserName\":\"Обмен_ЗУП\",\"ApplicationPresentation\":\"Тонкий клиент\"}";
        var sourceEncoding = codePage == 65001 ? Encoding.UTF8 : CodePagesEncodingProvider.Instance.GetEncoding(codePage)!;
        var rawOutput = Encoding.Latin1.GetString(sourceEncoding.GetBytes(expected));

        Assert.Equal(expected, InfobaseEventLog.DecodeOutput(rawOutput, Encoding.Latin1));
    }

    [Theory]
    [InlineData(1, "20261202000000.lgp")]
    [InlineData(3, "20261202000000.lgp")]
    [InlineData(4, "20261204000000.lgp")]
    public void SelectJournalSegments_IncludesSegmentThatCoversStartOfPeriod(int startDay, string firstSegment)
    {
        string[] paths = ["20261204000000.lgp", "other.lgp", "20261202000000.lgp"];
        var from = new DateTime(2026, 12, startDay);

        var segments = InfobaseEventLog.SelectJournalSegments(paths, from);

        Assert.Contains("other.lgp", segments);
        Assert.Equal(firstSegment, segments[1]);
        Assert.Contains("20261204000000.lgp", segments);
        Assert.Equal(startDay == 4 ? 2 : 3, segments.Count);
    }
}
