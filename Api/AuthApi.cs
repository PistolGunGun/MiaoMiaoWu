using System.Collections.Concurrent;
using QuoteSystem.Data;
using QuoteSystem.Services;

namespace QuoteSystem.Api;

public record LoginReq(string? Username, string? Password);
public record PasswordReq(string? OldPassword, string? NewPassword);

public static class AuthApi
{
    // ── 登录失败限流：内存计数，防止公网隧道下被暴力破解 ──
    private record struct LoginFail(int Fails, DateTime FirstFailAt, DateTime LockUntil);
    private static readonly ConcurrentDictionary<string, LoginFail> _loginFails = new(StringComparer.Ordinal);
    private const int MaxLoginFails = 5;
    private static readonly TimeSpan LoginFailWindow = TimeSpan.FromMinutes(5);
    private static readonly TimeSpan LoginLock = TimeSpan.FromMinutes(5);

    private static string ClientIp(HttpContext ctx)
    {
        // 走 cloudflared 时 RemoteIpAddress 恒为 127.0.0.1，此时才信任代理头取真实来源 IP。
        // 公网直连可以伪造 CF-Connecting-IP / X-Forwarded-For，若无条件信任，
        // 攻击者每次换一个假 IP 就永远触发不了登录锁定。
        var remote = ctx.Connection.RemoteIpAddress;
        if (remote != null && System.Net.IPAddress.IsLoopback(remote))
        {
            var cf = ctx.Request.Headers["CF-Connecting-IP"].ToString();
            if (!string.IsNullOrWhiteSpace(cf)) return cf.Trim();
            var xff = ctx.Request.Headers["X-Forwarded-For"].ToString();
            if (!string.IsNullOrWhiteSpace(xff)) return xff.Split(',')[0].Trim();
        }
        return remote?.ToString() ?? "unknown";
    }

    private static bool LoginLocked(string ip, out int retryMinutes)
    {
        retryMinutes = 0;
        if (!_loginFails.TryGetValue(ip, out var st)) return false;
        if (st.LockUntil <= DateTime.Now) return false;
        retryMinutes = Math.Max(1, (int)Math.Ceiling((st.LockUntil - DateTime.Now).TotalMinutes));
        return true;
    }

    private static void RecordLoginFail(string ip)
    {
        var now = DateTime.Now;
        // 顺带清理过期条目，避免字典无限增长
        if (_loginFails.Count > 1000)
            foreach (var kv in _loginFails)
                if (kv.Value.LockUntil < now && now - kv.Value.FirstFailAt > LoginFailWindow)
                    _loginFails.TryRemove(kv.Key, out _);

        _loginFails.AddOrUpdate(ip,
            _ => new LoginFail(1, now, DateTime.MinValue),
            (_, old) =>
            {
                var expired = now - old.FirstFailAt > LoginFailWindow;
                var fails = expired ? 1 : old.Fails + 1;
                var start = expired ? now : old.FirstFailAt;
                if (fails >= MaxLoginFails)
                    return new LoginFail(0, now, now.Add(LoginLock)); // 达到上限：锁定并重置计数
                return new LoginFail(fails, start, DateTime.MinValue);
            });
    }

    private static void ClearLoginFail(string ip) => _loginFails.TryRemove(ip, out _);

    public static void MapAuth(this WebApplication app)
    {
        app.MapPost("/api/login", (LoginReq req, HttpContext ctx, AuthService auth, Db db) =>
        {
            var ip = ClientIp(ctx);
            if (LoginLocked(ip, out var retryMinutes))
                return H.Fail($"登录失败次数过多，请约 {retryMinutes} 分钟后再试", 429);

            if (string.IsNullOrWhiteSpace(req.Username) || string.IsNullOrWhiteSpace(req.Password))
                return H.Fail("请输入账号和密码");

            var (user, error) = auth.Login(req.Username!, req.Password!);
            if (user == null)
            {
                RecordLoginFail(ip);
                Audit.LogAs(db, ctx, req.Username!.Trim(), "登录失败", "", error ?? "登录失败");
                return H.Fail(error ?? "登录失败", 401);
            }

            ClearLoginFail(ip);
            AuthService.SetCookie(ctx, auth.CreateSession(user.Id));
            Audit.Log(db, ctx, "登录", user.DisplayName, "登录成功", user);
            return H.Ok(new { user, permissions = Perm.All.Where(p => Perm.Can(user, p)) });
        });

        app.MapPost("/api/logout", (HttpContext ctx, AuthService auth) =>
        {
            auth.Destroy(ctx);
            return H.Ok();
        });

        app.MapGet("/api/me", (HttpContext ctx, SettingsService settings) =>
        {
            var user = ctx.Cur();
            if (user == null) return H.Fail("未登录", 401);
            return H.Ok(new
            {
                user = new { user.Id, user.Username, user.DisplayName, user.Role, roleLabel = Roles.Label(user.Role) },
                permissions = Perm.All.Where(p => Perm.Can(user, p)),
                settings = PublicSettings(settings),
            });
        });

        app.MapPost("/api/me/password", (PasswordReq req, HttpContext ctx, Db db) =>
        {
            var user = ctx.Cur()!;
            if (string.IsNullOrWhiteSpace(req.NewPassword) || req.NewPassword!.Length < 4)
                return H.Fail("新密码至少 4 位");
            var row = db.First("SELECT password_hash FROM users WHERE id = ?", user.Id);
            if (row == null || !Password.Verify(req.OldPassword ?? "", row.Str("password_hash")))
                return H.Fail("原密码不正确");
            db.Execute("UPDATE users SET password_hash = ? WHERE id = ?", Password.Hash(req.NewPassword!), user.Id);
            // 改密后让其它设备上的会话立即失效，只保留当前设备的登录态
            var current = ctx.Request.Cookies[AuthService.CookieName] ?? "";
            db.Execute("DELETE FROM sessions WHERE user_id = ? AND token <> ?", user.Id, current);
            Audit.Log(db, ctx, "修改密码", user.DisplayName, "自行修改登录密码，其它设备已退出");
            return H.Ok();
        });
    }

    internal static object PublicSettings(SettingsService s) => new
    {
        companyName = s.Get("company_name"),
        currency = s.Get("currency"),
        allowSalesDiscount = s.Flag("allow_sales_discount"),
        salesViewStock = s.Flag("sales_view_stock"),
        quoteValidDays = s.Int("quote_valid_days"),
        quoteFooter = s.Get("quote_footer"),
        quotePrefix = s.Get("quote_prefix"),
        giftName = s.Get("gift_name"),
        lowStockThreshold = s.Int("low_stock_threshold"),
        // 账号删除总开关：默认 false 禁用，需管理员手动在 settings 里改成 true 才开放
        allowUserDelete = s.Flag("allow_user_delete"),
    };
}
