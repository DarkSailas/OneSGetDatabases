using System.Text.Json;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;
using Moq;
using OneSGetDatabases.Core.Interfaces;
using OneSGetDatabases.Core.Models;
using OneSGetDatabases.Web.Controllers;
using Xunit;

namespace OneSGetDatabases.Tests;

public class DatabaseFileSummaryTests
{
    [Fact]
    public async Task SearchReturnsInventoryBeforeSqlRefreshCompletes()
    {
        var pendingSql = new TaskCompletionSource<Dictionary<string, List<DbmsFileItem>>>(
            TaskCreationOptions.RunContinuationsAsynchronously);
        var inspector = new Mock<IDbmsInspectorService>();
        inspector.Setup(service => service.GetServerAllDatabaseFilesAsync("test-sql", It.IsAny<CancellationToken>()))
            .Returns(pendingSql.Task);
        var inventory = new Mock<IDatabaseCacheService>();
        inventory.SetupGet(cache => cache.LastScanTime).Returns(DateTime.UtcNow);
        inventory.Setup(cache => cache.GetAll()).Returns([
            new InfoBaseItem { Name = "Test inventory", Cluster = "test-app12:1540", SQL = "test-sql", SQLDbName = "sample" }
        ]);

        var controller = new DatabasesController(inventory.Object, inspector.Object,
            Mock.Of<IInfobaseDiscoveryService>(), Options.Create(new UiConfig()), NullLogger<DatabasesController>.Instance);

        try
        {
            var result = Assert.IsType<OkObjectResult>(controller.GetDatabaseFiles(search: "test-app12").Result);
            var data = JsonSerializer.SerializeToElement(result.Value);
            Assert.Equal(1, data.GetProperty("Total").GetInt32());
            Assert.True(data.GetProperty("SizesRefreshing").GetBoolean());
            Assert.False(pendingSql.Task.IsCompleted);
            var secondSearch = Assert.IsType<OkObjectResult>(controller.GetDatabaseFiles(search: "missing").Result);
            Assert.Equal(0, JsonSerializer.SerializeToElement(secondSearch.Value).GetProperty("Total").GetInt32());
        }
        finally
        {
            pendingSql.TrySetResult([]);
        }

        for (var attempt = 0; attempt < 50; attempt++)
        {
            var result = Assert.IsType<OkObjectResult>(controller.GetDatabaseFiles().Result);
            if (!JsonSerializer.SerializeToElement(result.Value).GetProperty("SizesRefreshing").GetBoolean())
                return;
            await Task.Delay(20);
        }
        Assert.Fail("Background size refresh did not complete.");
    }
}
