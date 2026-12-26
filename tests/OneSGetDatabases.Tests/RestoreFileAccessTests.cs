using System.Security.AccessControl;
using System.Security.Principal;
using FluentAssertions;
using OneSGetDatabases.Core.Services;
using Xunit;

namespace OneSGetDatabases.Tests;

public class RestoreFileAccessTests
{
    [Fact]
    public void AccessDenied_IdentifiesServiceAndFileWithoutAssumingRecovery()
    {
        const string file = @"D:\Data\Example.mdf";
        const string account = @"EXAMPLE\svc$";
        SqlRestoreService.FormatAccessDenied(account, file).Should()
            .Contain(file).And.Contain(account).And.Contain("ошибка 5").And.NotContain("ONLINE");
        SqlRestoreService.FormatAccessDenied(null, null).Should().Contain("к файлу или папке");
    }

    [Theory]
    [InlineData("TEST-S-SQL", @"G:\BASE\hrm.mdf", @"\\TEST-S-SQL\G$\BASE\hrm.mdf")]
    [InlineData("test-s-sql01", @"J:\SQL Data\base.ldf", @"\\test-s-sql01\J$\SQL Data\base.ldf")]
    public void AdminSharePath_BuildsUncPath(string machine, string path, string expected)
    {
        RestoreFileAccess.AdminSharePath(machine, path).Should().Be(expected);
    }

    [Theory]
    [InlineData("", @"G:\base.mdf")]
    [InlineData("TEST-S-SQL", @"G:\base.txt")]
    [InlineData("TEST-S-SQL", @"G:\base.mdf:stream")]
    [InlineData("TEST-S-SQL", @"\\other\share\base.mdf")]
    [InlineData("TEST-S-SQL", @"G:\..\base.mdf")]
    public void AdminSharePath_RejectsUnsafePaths(string machine, string path)
    {
        var act = () => RestoreFileAccess.AdminSharePath(machine, path);
        act.Should().Throw<IOException>();
    }

    [Fact]
    public void HasAccountRule_DetectsModifyOrFullControlAllowAce()
    {
        var sid = WindowsIdentity.GetCurrent().User!;
        var security = new FileSecurity();
        RestoreFileAccess.HasAccountRule(security, sid).Should().BeFalse();

        security.AddAccessRule(new FileSystemAccessRule(sid, FileSystemRights.Read, AccessControlType.Allow));
        RestoreFileAccess.HasAccountRule(security, sid).Should().BeFalse();

        security.AddAccessRule(new FileSystemAccessRule(sid, FileSystemRights.Modify, AccessControlType.Allow));
        RestoreFileAccess.HasAccountRule(security, sid).Should().BeTrue();
    }

    [Fact]
    public void HasAccountRule_IgnoresDenyAndOtherAccounts()
    {
        var sid = WindowsIdentity.GetCurrent().User!;
        var other = new SecurityIdentifier(WellKnownSidType.LocalSystemSid, null);
        var security = new FileSecurity();
        security.AddAccessRule(new FileSystemAccessRule(other, FileSystemRights.FullControl, AccessControlType.Allow));
        security.AddAccessRule(new FileSystemAccessRule(sid, FileSystemRights.FullControl, AccessControlType.Deny));

        RestoreFileAccess.HasAccountRule(security, sid).Should().BeFalse();
        RestoreFileAccess.HasAccountRule(security, other).Should().BeTrue();
    }
}