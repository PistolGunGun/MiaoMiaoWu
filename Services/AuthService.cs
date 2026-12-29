using QuoteSystem.Data;

namespace QuoteSystem.Services;

public sealed record UserInfo(
    long Id,
    string Username,
    string DisplayName,
    string Role,
    // 账号级权限覆盖（管理员在账号管理里单独配的开关）；null 表示沿用角色默认
    IReadOnlySet<string>? Custom = null);

public static class Roles
{
    public const string Admin = "admin";
    public const string Sales = "sales";
    public const string Warehouse = "warehouse";
    public const string Guest = "guest";

    public static readonly string[] All = { Admin, Sales, Warehouse, Guest };

    public static string Label(string role) => role switch
    {
        Admin => "管理员",
        Sales => "销售客服",
        Warehouse => "仓管",
        Guest => "游客",
        _ => role,
    };

    public static string Normalize(string role)
    {
        role = (role ?? "").Trim().ToLowerInvariant();
        // 脏数据/未知角色一律降级为最小权限的游客，而不是销售（销售有成本/毛利权限）
        return All.Contains(role) ? role : Guest;
    }
}

public static class Perm
{
    public static bool Can(UserInfo? user, string permission)
    {
        if (user == null) return false;
        // 账号有单独配置的权限开关时，以配置为准（可以单独授予或回收）；
        // 管理员强制保留「账号管理」，避免把最后一个管理员锁在门外
        if (user.Custom != null)
            return user.Custom.Contains(permission) || (user.Role == Roles.Admin && permission is "users.write");
        if (user.Role == Roles.Admin) return true;
        return user.Role switch
        {
            // 销售客服：配置表只读（含成本/毛利）+ 操作记录 + 自配试算可保存 + 库存（受参数开关控制）
            // + 闲鱼监控 + 发票管理 + 聚水潭教程
            Roles.Sales => permission is "configs.read" or "audit.read" or "cost.read" or "profit.read" or "custom.write"
                or "stock.read" or "goofish.read" or "invoice.read" or "tutorial.read",
            // 仓管：配件读写 + 库存 + 配置表（成本/毛利）+ 自配试算可保存
            Roles.Warehouse => permission is "parts.read" or "parts.stock" or "configs.read" or "stock.read"
                or "audit.read" or "cost.read" or "profit.read" or "custom.write"
                or "invoice.read" or "tutorial.read",
            // 游客：外部只读账号——配置表只读 + 配件只读（敏感值打码）+ 聚水潭教程
            Roles.Guest => permission is "configs.read" or "parts.read" or "tutorial.read",
            _ => false,
        };
    }

    public static readonly string[] All =
    {
        "cost.read", "profit.read", "parts.read", "parts.write", "parts.stock", "configs.read", "configs.write",
        "settings.write", "users.write", "stock.read",
        "audit.read", "custom.write",
        // 子页面 / 嵌入页访问控制（细粒度）
        "goofish.read", "invoice.read", "tutorial.read", "aibot.read",
    };

    /// <summary>
    /// 库存可见性的唯一判定入口：先看 stock.read 权限，销售角色再叠加「销售可见库存」参数开关。
    /// 各接口统一调用，避免有的接口看权限、有的看参数，导致开关失效。
    /// </summary>
    public static bool CanStock(UserInfo? user, SettingsService settings)
    {
        if (!Can(user, "stock.read")) return false;
        return user!.Role != Roles.Sales || settings.Flag("sales_view_stock");
    }
}

public sealed class AuthService(Db db)
{
    public const string CookieName = "qs_token";
    private const int SessionDays = 7;

    public UserInfo? Resolve(HttpContext ctx)
    {
        if (!ctx.Request.Cookies.TryGetValue(CookieName, out var token) || string.IsNullOrWhiteSpace(token))
            return null;

        var row = db.First("""
            SELECT u.id, u.username, u.display_name, u.role
            FROM sessions s JOIN users u ON u.id = s.user_id
            WHERE s.token = ? AND s.expires_at > ? AND u.active = 1
            """, token, Database.Now);
        if (row == null) return null;
        var id = row.Long("id");
        return new UserInfo(id, row.Str("username"), row.Str("display_name"), row.Str("role"), LoadCustom(id));
    }

    /// <summary>账号级权限覆盖：null 表示该账号没有单独配置，沿用角色默认权限。</summary>
    public IReadOnlySet<string>? LoadCustom(long userId)
    {
        var row = db.First("SELECT perms FROM user_permissions WHERE user_id = ?", userId);
        if (row == null) return null;
        return row.Str("perms")
            .Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries)
            .ToHashSet(StringComparer.Ordinal);
    }

    public (UserInfo? User, string? Error) Login(string username, string password)
    {
        var row = db.First("SELECT * FROM users WHERE username = ? AND active = 1", username.Trim());
        if (row == null) return (null, "账号不存在或已停用");
        if (!Password.Verify(password, row.Str("password_hash"))) return (null, "密码错误");
        var id = row.Long("id");
        return (new UserInfo(id, row.Str("username"), row.Str("display_name"), row.Str("role"), LoadCustom(id)), null);
    }

    public string CreateSession(long userId)
    {
        var token = Convert.ToHexString(System.Security.Cryptography.RandomNumberGenerator.GetBytes(32)).ToLowerInvariant();
        db.Execute("INSERT INTO sessions(token,user_id,created_at,expires_at) VALUES(?,?,?,?)",
            token, userId, Database.Now, DateTime.Now.AddDays(SessionDays).ToString("yyyy-MM-dd HH:mm:ss"));
        db.Execute("DELETE FROM sessions WHERE expires_at < ?", Database.Now);
        return token;
    }

    public void Destroy(HttpContext ctx)
    {
        if (ctx.Request.Cookies.TryGetValue(CookieName, out var token))
            db.Execute("DELETE FROM sessions WHERE token = ?", token);
        // 删除时必须带上与写入时相同的 Domain，否则浏览器只会清掉 host-only cookie，
        // 真正的 domain cookie 会残留（表现为「登出后仍显示已登录」）。
        ctx.Response.Cookies.Delete(CookieName, new CookieOptions
        {
            Path = "/",
            Domain = CookieDomain(ctx),
        });
    }

    /// <summary>
    /// Cookie 的 Domain：用主机名而不是 IP。IP 不能作为 Domain（部分浏览器会拒绝写入），
    /// 此时返回 null 表示使用 host-only cookie。写入与删除必须用同一个值。
    /// </summary>
    private static string? CookieDomain(HttpContext ctx)
    {
        var host = ctx.Request.Host.Host;
        return System.Net.IPAddress.TryParse(host, out _) ? null : host;
    }

    public static void SetCookie(HttpContext ctx, string token)
    {
        ctx.Response.Cookies.Append(CookieName, token, new CookieOptions
        {
            HttpOnly = true,
            SameSite = SameSiteMode.Lax,
            // 走 https 隧道（cloudflared 终止 TLS，本机是 http）时也要加 Secure
            Secure = ctx.Request.IsHttps
                || string.Equals(ctx.Request.Headers["X-Forwarded-Proto"].ToString(), "https",
                    StringComparison.OrdinalIgnoreCase),
            Expires = DateTimeOffset.Now.AddDays(SessionDays),
            Path = "/",
            // 显式设置为 hostname（不含端口），让同主机不同端口（8080 / 8000）都能共享这个 cookie，
            // 这样闲鱼监控（8000）就能直接读到米奇妙妙屋（8080）的登录态。
            Domain = CookieDomain(ctx),
        });
    }
}
