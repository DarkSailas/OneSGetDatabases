using FluentAssertions;
using OneSGetDatabases.Core.Services;
using Xunit;

namespace OneSGetDatabases.Tests;

public class RestoreStoragePlannerTests
{
    private const string DataPath = @"J:\SQL\dev.mdf";
    private const string LogPath = @"G:\SQL\dev.ldf";

    [Fact]
    public void Plan_KeepsCurrentPathsWhenSpaceIsEnough()
    {
        var plan = RestoreStoragePlanner.Plan(
            [("data", DataPath), ("log", LogPath)], BackupFiles(),
            [new(DataPath, 100, @"J:\", 50), new(LogPath, 10, @"G:\", 20)],
            new HashSet<string> { DataPath, LogPath }, new Dictionary<string, long>());

        plan.Moves.Should().Equal(("data", DataPath), ("log", LogPath));
    }

    [Fact]
    public void Plan_DoesNotRelocateToAnotherDrive_EvenWithFreeSpaceThere()
    {
        var act = () => RestoreStoragePlanner.Plan(
            [("data", DataPath), ("log", LogPath)], BackupFiles(),
            [new(DataPath, 100, @"J:\", 20), new(LogPath, 10, @"G:\", 20), new(@"E:\SQL\other.mdf", 1, @"E:\", 200)],
            new HashSet<string> { DataPath, LogPath }, new Dictionary<string, long> { [@"E:\"] = 200 });

        var error = act.Should().Throw<RestoreSpaceException>().Which;
        error.Volumes.Should().ContainSingle(line => line.StartsWith(@"J:\ — "));
        error.Volumes.Should().NotContain(line => line.StartsWith(@"G:\"));
        error.Shortages.Should().ContainSingle().Which.Should().Contain("освободите или добавьте не менее 20 байт");
        SqlRestoreService.IsDiskSpaceError(error).Should().BeTrue();
    }

    [Fact]
    public void Plan_RequiresFullFileSizeForNewFile()
    {
        var files = BackupFiles();
        files["extra"] = new("extra", "D", "", SizeBytes: 140);
        var act = () => RestoreStoragePlanner.Plan(
            [("data", DataPath), ("extra", @"J:\SQL\dev.ndf"), ("log", LogPath)], files,
            [new(DataPath, 100, @"J:\", 20), new(LogPath, 10, @"G:\", 20)],
            new HashSet<string> { DataPath, LogPath }, new Dictionary<string, long>());

        act.Should().Throw<RestoreSpaceException>();
    }

    [Fact]
    public void Plan_UsesFixedDriveFreeSpaceForDirectoryWithoutSqlFiles()
    {
        var files = BackupFiles();
        files["extra"] = new("extra", "D", "", SizeBytes: 100);
        var plan = RestoreStoragePlanner.Plan(
            [("data", DataPath), ("extra", @"K:\New\dev.ndf"), ("log", LogPath)], files,
            [new(DataPath, 100, @"J:\", 50), new(LogPath, 10, @"G:\", 20)],
            new HashSet<string> { DataPath, LogPath }, new Dictionary<string, long> { [@"K:\"] = 180 });

        plan.Moves.Should().Equal(("data", DataPath), ("extra", @"K:\New\dev.ndf"), ("log", LogPath));
        plan.VolumeReport.Should().Contain(line => line.StartsWith(@"K:\"));
    }

    [Fact]
    public void Plan_ThrowsWhenVolumeFreeSpaceIsUnknown()
    {
        var act = () => RestoreStoragePlanner.Plan(
            [("data", DataPath), ("log", LogPath)], BackupFiles(),
            [new(LogPath, 10, @"G:\", 20)],
            new HashSet<string> { DataPath, LogPath }, new Dictionary<string, long>());

        act.Should().Throw<InvalidOperationException>().WithMessage("*свободного места*");
    }

    private static Dictionary<string, BackupFileEntry> BackupFiles() => new()
    {
        ["data"] = new("data", "D", "", SizeBytes: 140),
        ["log"] = new("log", "L", "", SizeBytes: 10)
    };
}