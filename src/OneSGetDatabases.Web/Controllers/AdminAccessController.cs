using System.DirectoryServices;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Security.Claims;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.Cookies;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.Extensions.Options;
using OneSGetDatabases.Core.Models;
using OneSGetDatabases.Core.Interfaces;

namespace OneSGetDatabases.Web.Controllers;

[ApiController]
[Route("api/admin/session")]
[ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
public sealed class AdminAccessController(
    IOptionsMonitor<ActiveDirectoryConfig> options,
    ILogger<AdminAccessController> logger,
    IAuditLogService audit) : ControllerBase
{
    public const string Policy = "AdminAccess";
    public const string GroupClaim = "admin-ad-group";

    internal static bool HasAccess(HttpContext http, ClaimsPrincipal user)
    {
        var config = http.RequestServices.GetRequiredService<IOptionsMonitor<ActiveDirectoryConfig>>().CurrentValue;
        return (http.Request.IsHttps || config.AllowInsecureAdminLogin) &&
            !string.IsNullOrWhiteSpace(config.AdminAccessGroup) &&
            user.Claims.Any(claim => claim.Type == GroupClaim &&
                string.Equals(claim.Value, config.AdminAccessGroup.Trim(), StringComparison.OrdinalIgnoreCase));
    }

    [HttpGet("availability")]
    public IActionResult GetAvailability() =>
        Ok(new { loginAllowed = Request.IsHttps || options.CurrentValue.AllowInsecureAdminLogin });

    [HttpGet]
    [Authorize(Policy)]
    public IActionResult Get() => Ok(new { username = User.Identity?.Name });

    [HttpDelete]
    public async Task<IActionResult> Logout()
    {
        await HttpContext.SignOutAsync();
        return NoContent();
    }

    [HttpPost]
    [EnableRateLimiting("admin-login")]
    public async Task<IActionResult> Login([FromBody] AdminLogin request)
    {
        var timer = Stopwatch.StartNew();
        var (account, group, status, error) = VerifyCredentials(HttpContext, request, logger);
        if (account is null)
        {
            await ConsoleAudit.RecordAuthenticationAsync(HttpContext, audit,
                "AD_LOGIN", "Active Directory", null, error, timer.ElapsedMilliseconds);
            return StatusCode(status, new { error });
        }

        var identity = new ClaimsIdentity(
            [new Claim(ClaimTypes.Name, account), new Claim(GroupClaim, group!)],
            CookieAuthenticationDefaults.AuthenticationScheme);
        await HttpContext.SignInAsync(new ClaimsPrincipal(identity), new AuthenticationProperties
        {
            IsPersistent = true,
            ExpiresUtc = DateTimeOffset.MaxValue
        });
        await ConsoleAudit.RecordAuthenticationAsync(HttpContext, audit,
            "AD_LOGIN", "Active Directory", account, null, timer.ElapsedMilliseconds);
        return Ok(new { username = account });
    }

    internal static (string? Account, string? Group, int Status, string? Error) VerifyCredentials(
        HttpContext http, AdminLogin request, ILogger logger)
    {
        var config = http.RequestServices.GetRequiredService<IOptionsMonitor<ActiveDirectoryConfig>>().CurrentValue;
        if (!http.Request.IsHttps && !config.AllowInsecureAdminLogin)
            return (null, null, 400, "Для входа через Active Directory откройте приложение по HTTPS.");

        var group = config.AdminAccessGroup?.Trim();
        var username = NormalizeLogin(request.Username, config.Domain);
        if (string.IsNullOrWhiteSpace(group) || string.IsNullOrWhiteSpace(config.Domain))
            return (null, null, 503, "Домен или группа доступа Active Directory не настроены.");

        if (string.IsNullOrEmpty(username) || username.Length > 256 ||
            username.Any(c => c is '\\' or '/' or '@' || char.IsControl(c)) ||
            string.IsNullOrWhiteSpace(request.Password) || request.Password.Length > 1024)
            return (null, null, 400, "Введите логин своего домена и пароль.");

        var stage = "LDAP";
        var account = $"{username}@{config.Domain.Trim()}";
        try
        {
            if (!IsGroupMember(config, group, username, account, request.Password, out stage))
                return (null, null, 403, $"Нет доступа. Ваша учётная запись должна входить в группу {group}.");
        }
        catch (COMException ex) when ((uint)ex.ErrorCode == 0x8007052E)
        {
            var diagnostic = (ex as DirectoryServicesCOMException)?.ExtendedErrorMessage;
            logger.LogWarning("AD login rejected for {Account}. HRESULT {ErrorCode:X8}. Diagnostic: {Diagnostic}",
                account, ex.HResult, diagnostic);
            return (null, null, 401, AuthenticationError(diagnostic));
        }
        catch (Exception ex) when (ex is COMException or PlatformNotSupportedException)
        {
            logger.LogWarning("Проверка AD, этап {Stage}, ошибка 0x{ErrorCode:X8}", stage, ex.HResult);
            return (null, null, 503, DirectoryError((uint)ex.HResult));
        }

        return (account, group, 200, null);
    }

    internal static string DirectoryError(uint code)
    {
        var reason = code switch
        {
            0x8007203A or 0x8007054B => "Сервер приложения не смог связаться с контроллером домена. Проверьте DNS и доступность LDAP.",
            0x80072022 or 0x800705B4 => "Истекло время ожидания ответа Active Directory. Повторите вход позже.",
            0x80070005 or 0x80072098 => "Active Directory отклонила чтение данных о членстве в группе. Обратитесь к администратору.",
            _ => "Не удалось проверить членство в группе Active Directory. Администратор может уточнить этап сбоя в журнале приложения."
        };
        return $"{reason} Код 0x{code:X8}.";
    }

    private static bool IsGroupMember(ActiveDirectoryConfig config, string group, string username,
        string account, string password, out string stage)
    {
        stage = "RootDSE";
        var server = string.IsNullOrWhiteSpace(config.LdapServer) ? config.Domain : config.LdapServer;
        DirectoryEntry Bind(string path) => new($"LDAP://{server.Trim()}/{path}", account, password,
            AuthenticationTypes.Secure | AuthenticationTypes.Signing | AuthenticationTypes.Sealing);
        using var directory = Bind("RootDSE");
        if (directory.Properties["defaultNamingContext"].Value is not string domain || string.IsNullOrWhiteSpace(domain))
            throw new COMException("Missing defaultNamingContext", unchecked((int)0x80072030));
        stage = "group";
        using var root = Bind(domain);
        using var search = new DirectorySearcher(root)
        {
            ReferralChasing = ReferralChasingOption.None,
            ClientTimeout = TimeSpan.FromSeconds(8),
            ServerTimeLimit = TimeSpan.FromSeconds(5),
            Filter = $"(&(objectCategory=group)(sAMAccountName={EscapeFilter(group)}))"
        };
        search.PropertiesToLoad.Add("objectSid");
        var groupResult = search.FindOne();
        if (groupResult?.Properties["objectSid"] is not { Count: > 0 } groupSids ||
            groupSids[0] is not byte[] groupSid)
            return false;

        stage = "user";
        search.PropertiesToLoad.Add("distinguishedName");
        search.Filter = $"(&(objectCategory=person)(objectClass=user)(sAMAccountName={EscapeFilter(username)}))";
        var userResult = search.FindOne();
        if (userResult?.Properties["distinguishedName"] is not { Count: > 0 } names || names[0] is not string dn)
            return false;

        stage = "tokenGroups";
        using var user = Bind(dn.Replace("/", "\\/"));
        user.RefreshCache(["tokenGroups"]);
        return user.Properties["tokenGroups"].OfType<byte[]>().Any(sid => sid.AsSpan().SequenceEqual(groupSid));
    }

    internal static string? NormalizeLogin(string? input, string domain)
    {
        string? login = input?.Trim();
        if (string.IsNullOrEmpty(login)) return null;
        int separator = login.IndexOf((char)92);
        if (separator >= 0)
        {
            string prefix = login[..separator];
            if (!prefix.Equals(domain, StringComparison.OrdinalIgnoreCase)
                && !prefix.Equals(domain.Split('.')[0], StringComparison.OrdinalIgnoreCase))
                return null;
            login = login[(separator + 1)..];
        }

        int at = login.IndexOf('@');
        if (at >= 0)
        {
            if (!login[(at + 1)..].Equals(domain, StringComparison.OrdinalIgnoreCase))
                return null;
            login = login[..at];
        }

        return login.ToLowerInvariant();
    }

    internal static string AuthenticationError(string? diagnostic)
    {
        var match = System.Text.RegularExpressions.Regex.Match(diagnostic ?? "",
            @"\bdata\s+([0-9a-f]+)\b", System.Text.RegularExpressions.RegexOptions.IgnoreCase);
        return match.Groups[1].Value.ToLowerInvariant() switch
        {
            "775" => "Учётная запись AD заблокирована. Обратитесь к администратору.",
            "533" => "Учётная запись AD отключена.",
            "532" or "773" => "Необходимо сменить пароль AD перед входом.",
            "701" => "Срок действия учётной записи AD истёк.",
            "530" or "531" => "Политика AD запрещает вход с этого сервера или в это время.",
            _ => "Active Directory отклонила вход. Проверьте логин и пароль."
        };
    }

    private static string EscapeFilter(string value) => value.Replace("\\", "\\5c")
        .Replace("*", "\\2a").Replace("(", "\\28").Replace(")", "\\29").Replace("\0", "\\00");

    public sealed record AdminLogin(string? Username, string? Password);
}
