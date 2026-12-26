using System.Text.Json;
using Microsoft.AspNetCore.Mvc;
using OneSGetDatabases.Web.Controllers;
using Microsoft.Extensions.Logging.Abstractions;
using Moq;
using OneSGetDatabases.Core.Interfaces;
using OneSGetDatabases.Core.Models;
using OneSGetDatabases.Web.Workers;
using Xunit;

namespace OneSGetDatabases.Tests;

public sealed class ServiceScheduleTests : IDisposable
{
    private readonly string _directory = Path.Combine(Path.GetTempPath(), "ones-schedule-test-" + Guid.NewGuid());
    private static readonly DateTimeOffset Due = new(2026, 11, 30, 20, 30, 0, TimeSpan.Zero);

    [Fact]
    public async Task CancellationPersistsAndPreventsExecution()
    {
        using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(10));
        var token = timeout.Token;
        var store = new ServiceScheduleStore(_directory);
        var job = await store.AddAsync(NewJob(), token);
        var reopened = new ServiceScheduleStore(_directory);

        Assert.Equal(job, Assert.Single(await reopened.ListAsync(token)));
        Assert.Null(await reopened.ClaimAsync(Due.AddMinutes(-1), token));
        Assert.True((await reopened.CancelAsync(job.Id, token)).Changed);
        Assert.False((await store.CancelAsync(job.Id, token)).Changed);
        Assert.Equal("cancelled", Assert.Single(await store.ListAsync(token)).Status);
        Assert.Null(await store.ClaimAsync(Due, token));
    }

    [Fact]
    public async Task AClaimIsExclusiveAndAnInterruptedJobIsNeverReplayed()
    {
        using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(10));
        var token = timeout.Token;
        var first = new ServiceScheduleStore(_directory);
        var second = new ServiceScheduleStore(_directory);
        var job = await first.AddAsync(NewJob(), token);

        var claims = await Task.WhenAll(first.ClaimAsync(Due, token), second.ClaimAsync(Due, token));
        Assert.Equal(job.Id, Assert.Single(claims.OfType<ScheduledServiceAction>()).Id);
        var cancellation = await second.CancelAsync(job.Id, token);
        Assert.False(cancellation.Changed);
        Assert.Equal("running", cancellation.Job?.Status);

        await second.MarkInterruptedAsync(token);
        Assert.Equal("interrupted", Assert.Single(await first.ListAsync(token)).Status);
        Assert.Null(await first.ClaimAsync(Due.AddDays(1), token));
    }

    [Fact]
    public async Task SchedulerListsOnlyWaitingAndRunningJobs()
    {
        using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(10));
        var token = timeout.Token;
        var store = new ServiceScheduleStore(_directory);
        var completed = await store.AddAsync(NewJob(), token);
        await store.ClaimAsync(Due, token);
        await store.FinishAsync(completed.Id, "completed", null, token);
        var failed = await store.AddAsync(NewJob(), token);
        await store.ClaimAsync(Due, token);
        await store.FinishAsync(failed.Id, "failed", "Ошибка", token);
        var cancelled = await store.AddAsync(NewJob(), token);
        await store.CancelAsync(cancelled.Id, token);
        var running = await store.AddAsync(NewJob(), token);
        await store.ClaimAsync(Due, token);
        var waiting = await store.AddAsync(NewJob() with { ScheduledAt = Due.AddMinutes(1) }, token);
        var controller = new ServiceScheduleController(store, Mock.Of<IOneSServiceManager>(),
            Mock.Of<IAuditLogService>(), new FixedTime(Due));

        var response = Assert.IsType<OkObjectResult>(await controller.List(token));
        var json = JsonSerializer.SerializeToElement(response.Value);
        Assert.Equal(new[] { running.Id, waiting.Id }, json.EnumerateArray().Select(row => row.GetProperty("Id").GetGuid()));
    }

    [Theory]
    [InlineData(true, "completed")]
    [InlineData(false, "failed")]
    public async Task WorkerExecutesTheConfiguredActionOnceAndPersistsItsResult(bool success, string status)
    {
        using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(10));
        var token = timeout.Token;
        var store = new ServiceScheduleStore(_directory);
        var job = await store.AddAsync(NewJob(), token);
        var calls = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        var response = new TaskCompletionSource<ServiceActionResult>(TaskCreationOptions.RunContinuationsAsynchronously);
        var services = new Mock<IOneSServiceManager>(MockBehavior.Strict);
        services.Setup(s => s.ExecuteServiceActionAsync(
                It.Is<ServiceActionRequest>(r => r.Host == job.Host && r.ServiceName == job.ServiceName && r.Action == job.Action),
                job.ClientIp, CancellationToken.None, job.CreatedBy))
            .Callback(() => calls.TrySetResult())
            .Returns(response.Task);

        using var worker = new ServiceScheduleWorker(store, services.Object, new FixedTime(Due),
            NullLogger<ServiceScheduleWorker>.Instance);
        await worker.StartAsync(token);
        try
        {
            await calls.Task.WaitAsync(token);
            Assert.Equal("running", Assert.Single(await store.ListAsync(token)).Status);
        }
        finally
        {
            response.TrySetResult(new ServiceActionResult { Success = success, Message = "Результат выполнения" });
        }

        ScheduledServiceAction saved;
        do
        {
            await Task.Delay(25, token);
            saved = Assert.Single(await store.ListAsync(token));
        } while (saved.Status == "running");

        await worker.StopAsync(token);
        Assert.Equal(status, saved.Status);
        Assert.Equal("Результат выполнения", saved.Message);
        Assert.Null(await store.ClaimAsync(Due.AddDays(1), token));
        services.Verify(s => s.ExecuteServiceActionAsync(
            It.IsAny<ServiceActionRequest>(), job.ClientIp, CancellationToken.None, job.CreatedBy), Times.Once);
    }

    private static ScheduledServiceAction NewJob() =>
        new(Guid.NewGuid(), "fixture-host", "fixture-agent", "Агент 1С", 1540, "DEV",
            "restart-clean-cache", Due, "fixture", "127.0.0.1");

    private sealed class FixedTime(DateTimeOffset now) : TimeProvider
    {
        public override DateTimeOffset GetUtcNow() => now;
    }

    public void Dispose()
    {
        if (Directory.Exists(_directory)) Directory.Delete(_directory, recursive: true);
    }
}
