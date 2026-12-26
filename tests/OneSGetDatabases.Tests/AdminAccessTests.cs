using OneSGetDatabases.Web.Controllers;
using Xunit;

namespace OneSGetDatabases.Tests;

public class AdminAccessTests
{
    [Theory]
    [InlineData(0x8007203Au, "контроллером")]
    [InlineData(0x800705B4u, "время")]
    [InlineData(0x80070005u, "чтение")]
    [InlineData(0x80004005u, "журнале")]
    public void DirectoryError_ReportsCauseAndCode(uint code, string expected)
    {
        var message = AdminAccessController.DirectoryError(code);
        Assert.Contains(expected, message);
        Assert.Contains($"0x{code:X8}", message);
    }

    [Theory]
    [InlineData("user", "user")]
    [InlineData("AdMiN.operator", "admin.operator")]
    [InlineData("ADMIN.OPERATOR@example.InT", "admin.operator")]
    [InlineData(" user ", "user")]
    [InlineData(@"EXAMPLE\user", "user")]
    [InlineData(@"example.int\user", "user")]
    [InlineData("user@example.int", "user")]
    [InlineData("user@other.int", null)]
    [InlineData(@"other\user", null)]
    public void NormalizeLogin_RestrictsExplicitDomain(string input, string? expected)
    {
        Assert.Equal(expected, AdminAccessController.NormalizeLogin(input, "example.int"));
    }

    [Theory]
    [InlineData("80090308: data 775, v4563", "заблокирована")]
    [InlineData("80090308: data 533, v4563", "отключена")]
    [InlineData("80090308: data 773, v4563", "сменить")]
    [InlineData("80090308: data 52e, v4563", "логин и пароль")]
    public void AuthenticationError_ExplainsAccountState(string diagnostic, string expected)
    {
        Assert.Contains(expected, AdminAccessController.AuthenticationError(diagnostic));
    }
}
