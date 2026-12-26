using System.Management;
using System.Security.AccessControl;
using System.Security.Principal;
using Microsoft.Data.SqlClient;
using Microsoft.Extensions.Logging;

namespace OneSGetDatabases.Core.Services;

internal sealed record FileAccessCheckResult(string? ServiceAccount, List<string> Actions, List<string> Errors);

/// <summary>
/// Проверяет и при необходимости восстанавливает права учётной записи службы SQL Server на файлы базы.
/// Без них RESTORE и перевод базы в ONLINE падают с ошибкой доступа (OS error 5), а база остаётся в RECOVERY_PENDING.
/// Доступ к файлам — через административные шары (\\host\G$); если DACL не даёт изменить права,
/// владелец сбрасывается на Administrators через takeown/icacls, запущенные на SQL-сервере по CIM.
/// </summary>
internal static class RestoreFileAccess
{
    internal static string AdminSharePath(string machine, string path)
    {
        if (machine.Length == 0 || machine.Any(c => !char.IsAsciiLetterOrDigit(c) && c != '-')
            || path.Length < 4 || !char.IsAsciiLetter(path[0]) || path[1] != ':' || path[2] != '\\'
            || !string.Equals(path, Path.GetFullPath(path), StringComparison.OrdinalIgnoreCase)
            || path.AsSpan(2).Contains(':')
            || Path.GetExtension(path).ToLowerInvariant() is not (".mdf" or ".ndf" or ".ldf"))
            throw new IOException($"Unsupported SQL file path: {path}");

        return $@"\\{machine}\{path[0]}" + "$" + path[2..];
    }

    /// <param name="aggressive">
    /// false — предварительная проверка перед восстановлением: только чтение и правка DACL, без удалённых процессов;
    /// true — аварийное восстановление базы: при отказе в доступе запускает takeown/icacls на SQL-сервере.
    /// </param>
    internal static async Task<FileAccessCheckResult> EnsureServiceAccountAccessAsync(
        SqlConnection conn, string db, bool aggressive, ILogger logger)
    {
        var result = new FileAccessCheckResult(null, [], []);

        string? account;
        try
        {
            account = (await ExecuteScalarAsync(conn,
                "SELECT TOP 1 service_account FROM sys.dm_server_services WHERE filename LIKE N'%sqlservr.exe%';", 15)
                .ConfigureAwait(false))?.ToString();
        }
        catch (Exception ex)
        {
            result.Errors.Add($"Не удалось определить учётную запись службы SQL Server: {ex.Message}");
            return result;
        }

        if (string.IsNullOrWhiteSpace(account))
        {
            result.Errors.Add("SQL Server не сообщил учётную запись своей службы (sys.dm_server_services).");
            return result;
        }

        if (account.IndexOfAny(['"', '&', '|', '<', '>', '\r', '\n']) >= 0)
        {
            result.Errors.Add($"Недопустимое имя учётной записи службы SQL Server: {account}");
            return result;
        }

        result = result with { ServiceAccount = account };

        string machine;
        List<string> files;
        try
        {
            machine = (await ExecuteScalarAsync(conn,
                "SELECT CONVERT(nvarchar(128), SERVERPROPERTY('ComputerNamePhysicalNetBIOS'));", 10)
                .ConfigureAwait(false))?.ToString() ?? "";
            files = await ReadDatabaseFilesAsync(conn, db).ConfigureAwait(false);
        }
        catch (Exception ex)
        {
            result.Errors.Add($"Не удалось получить список файлов базы {db}: {ex.Message}");
            return result;
        }

        foreach (string file in files)
        {
            string unc;
            try
            {
                unc = AdminSharePath(machine, file);
            }
            catch (IOException ex)
            {
                result.Errors.Add(ex.Message);
                continue;
            }

            try
            {
                if (HasServiceAccountAccess(unc, account))
                    continue;
                GrantFullControl(unc, account);
                result.Actions.Add($"Восстановлены права на «{file}» для учётной записи {account}.");
            }
            catch (Exception ex) when (ex is UnauthorizedAccessException or IOException or InvalidOperationException or IdentityNotMappedException)
            {
                if (!aggressive)
                {
                    result.Errors.Add($"До отключения базы не удалось проверить или изменить права на «{file}»: {ex.Message}");
                    logger.LogDebug(ex, "Предварительная проверка прав на {Path} пропущена: {Message}", file, ex.Message);
                    continue;
                }

                try
                {
                    await RepairViaRemoteIcaclsAsync(machine, file, account).ConfigureAwait(false);
                    result.Actions.Add($"Восстановлены права на «{file}» для учётной записи {account} (takeown/icacls).");
                }
                catch (Exception repairEx)
                {
                    result.Errors.Add($"Учётная запись {account} не имеет доступа к «{file}»: {ex.Message} " +
                        $"Автоматически исправить права не удалось: {repairEx.Message}");
                }
            }
        }

        return result;
    }

    internal static bool HasServiceAccountAccess(string path, string account)
    {
        var security = new FileInfo(path).GetAccessControl(AccessControlSections.Access);
        var sid = (SecurityIdentifier)new NTAccount(account).Translate(typeof(SecurityIdentifier));
        return HasAccountRule(security, sid);
    }

    internal static bool HasAccountRule(FileSecurity security, SecurityIdentifier sid)
    {
        foreach (FileSystemAccessRule rule in security.GetAccessRules(true, true, typeof(SecurityIdentifier)))
        {
            if (rule.AccessControlType != AccessControlType.Allow)
                continue;
            if (!string.Equals(rule.IdentityReference.Value, sid.Value, StringComparison.OrdinalIgnoreCase))
                continue;
            if ((rule.FileSystemRights & FileSystemRights.Modify) == FileSystemRights.Modify
                || (rule.FileSystemRights & FileSystemRights.FullControl) == FileSystemRights.FullControl)
                return true;
        }
        return false;
    }

    private static void GrantFullControl(string path, string account)
    {
        var info = new FileInfo(path);
        var security = info.GetAccessControl(AccessControlSections.Access);
        security.AddAccessRule(new FileSystemAccessRule(account, FileSystemRights.FullControl, AccessControlType.Allow));
        info.SetAccessControl(security);
    }

    private static async Task<List<string>> ReadDatabaseFilesAsync(SqlConnection conn, string db)
    {
        const string sql = "SELECT physical_name FROM sys.master_files WHERE database_id = DB_ID(@db) AND type IN (0, 1) ORDER BY file_id;";
        await using var cmd = new SqlCommand(sql, conn) { CommandTimeout = 15 };
        cmd.Parameters.Add("@db", System.Data.SqlDbType.NVarChar, 128).Value = db;
        await using var reader = await cmd.ExecuteReaderAsync().ConfigureAwait(false);
        var files = new List<string>();
        while (await reader.ReadAsync().ConfigureAwait(false))
            files.Add(reader.GetString(0));
        return files;
    }

    /// <summary>
    /// Запускает takeown (владелец — Administrators) и icacls (FullControl для службы SQL) на самом SQL-сервере
    /// через Win32_Process.Create и подтверждает результат чтением DACL, а не текстом вывода.
    /// </summary>
    private static async Task RepairViaRemoteIcaclsAsync(string machine, string file, string account)
    {
        if (file.Contains('"'))
            throw new IOException($"Недопустимый путь файла: {file}");

        string logName = $"OneSGetDatabases_acl_{Guid.NewGuid():N}.log";
        string remoteLog = $@"C:\Windows\Temp\{logName}";
        string uncLog = $@"\\{machine}\C$\Windows\Temp\{logName}";
        string command = $"cmd.exe /c (takeown /F \"{file}\" /A & icacls \"{file}\" /grant \"{account}:(F)\") > \"{remoteLog}\" 2>&1";

        await Task.Run(() =>
        {
            var options = new ConnectionOptions
            {
                EnablePrivileges = true,
                Impersonation = ImpersonationLevel.Impersonate,
                Authentication = AuthenticationLevel.PacketPrivacy,
                Timeout = TimeSpan.FromSeconds(10)
            };
            var scope = new ManagementScope($@"\\{machine}\root\cimv2", options);
            scope.Connect();
            using var cls = new ManagementClass(scope, new ManagementPath("Win32_Process"), null);
            using var inParams = cls.GetMethodParameters("Create");
            inParams["CommandLine"] = command;
            using var outParams = cls.InvokeMethod("Create", inParams, null);
            int rc = Convert.ToInt32(outParams["ReturnValue"]);
            if (rc != 0)
                throw new IOException($"Запуск icacls на {machine} не удался (Win32_Process.Create, код {rc}).");
        }).ConfigureAwait(false);

        string output = "";
        var deadline = DateTime.UtcNow.AddSeconds(30);
        while (DateTime.UtcNow < deadline)
        {
            await Task.Delay(500).ConfigureAwait(false);
            try
            {
                if (File.Exists(uncLog))
                {
                    output = File.ReadAllText(uncLog);
                    if (output.Length > 0)
                        break;
                }
            }
            catch (IOException)
            {
                // лог ещё занят процессом icacls
            }
        }

        try { File.Delete(uncLog); } catch (IOException) { }

        string unc = AdminSharePath(machine, file);
        for (int attempt = 0; attempt < 5; attempt++)
        {
            try
            {
                if (HasServiceAccountAccess(unc, account))
                    return;
                break;
            }
            catch (Exception ex) when (ex is UnauthorizedAccessException or IOException)
            {
                if (attempt == 4)
                    throw new IOException($"Права на «{file}» не подтверждены после icacls: {ex.Message}");
                await Task.Delay(1000).ConfigureAwait(false);
            }
        }

        throw new IOException($"icacls не выдал права на «{file}» для {account}. Вывод: {(string.IsNullOrWhiteSpace(output) ? "пусто" : output.Trim())}");
    }

    private static async Task<object?> ExecuteScalarAsync(SqlConnection conn, string sql, int timeoutSeconds)
    {
        await using var cmd = new SqlCommand(sql, conn) { CommandTimeout = timeoutSeconds };
        return await cmd.ExecuteScalarAsync().ConfigureAwait(false);
    }
}