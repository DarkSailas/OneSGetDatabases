using OneSGetDatabases.Core.Interfaces;
using OneSGetDatabases.Core.Models;

namespace OneSGetDatabases.Web.Controllers;

internal static class ConsoleAudit
{
    public static string? Username(HttpContext context) =>
        AdminAccessController.HasAccess(context, context.User) ? context.User.Identity?.Name : null;

    public static Task RecordAuthenticationAsync(HttpContext context, IAuditLogService audit,
        string action, string displayName, string? username, string? error, long durationMs) =>
        audit.LogActionAsync(new AuditLogEntry
        {
            Action = action,
            DisplayName = displayName,
            ClientIp = ClientAddress.Get(context),
            Username = username,
            Status = error is null ? "SUCCESS" : "FAILED",
            ErrorMessage = error ?? "",
            DurationMs = durationMs
        });
}
