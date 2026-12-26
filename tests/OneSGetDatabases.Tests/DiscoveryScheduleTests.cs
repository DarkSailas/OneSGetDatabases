using System.Globalization;
using OneSGetDatabases.Web.Workers;
using Xunit;

namespace OneSGetDatabases.Tests;

public class DiscoveryScheduleTests
{
    [Theory]
    [InlineData("2026-11-28T20:59:59Z", "2026-11-29T00:00:00+03:00")]
    [InlineData("2026-11-28T21:00:00Z", "2026-11-30T00:00:00+03:00")]
    [InlineData("2026-12-31T15:00:00-05:00", "2027-01-01T00:00:00+03:00")]
    public void NextDiscoveryAt_ReturnsNextMoscowMidnight(string now, string expected)
    {
        var actual = DiscoveryBackgroundWorker.NextDiscoveryAt(DateTimeOffset.Parse(now, CultureInfo.InvariantCulture));

        Assert.True(actual.EqualsExact(DateTimeOffset.Parse(expected, CultureInfo.InvariantCulture)));
    }
}
