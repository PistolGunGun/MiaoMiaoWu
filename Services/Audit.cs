using System.Text.Json;
using QuoteSystem.Data;

namespace QuoteSystem.Services;

/// <summary>操作留痕：记录谁在什么时间、从哪里做了什么改动。</summary>
public static class Audit
{
    /// <summary>
    /// 通用留痕入口。detail 可以是：
    ///   普通字符串 → 直接存
    ///   diff 数组  → 自动序列化成 {"snapshot":"diff","changes":[{field,label,old,new}]}
    /// </summary>
    public static void Log(Db db, HttpContext ctx, string action, string target = "", object? detail = null, UserInfo? actor = null)
    {
        var user = actor ?? ctx.Items["user"] as UserInfo;
        var detailStr = SerializeDetail(detail);
        Write(db, user?.Id ?? 0, user?.Username ?? "", user?.DisplayName ?? "", user?.Role ?? "", IpOf(ctx), action, target, detailStr);
    }

    /// <summary>从 before/after 字典自动生成字段级 diff。</summary>
    public static void LogDiff(Db db, HttpContext ctx, string action, string target,
        Dictionary<string, object?> before, Dictionary<string, object?> after,
        IEnumerable<string>? labels = null, UserInfo? actor = null)
    {
        var changes = Diff(before, after, labels);
        Log(db, ctx, action, target, new { snapshot = "diff", changes }, actor);
    }

    /// <summary>登录失败等场景：此时还没有登录用户，用提交的账号名记录。</summary>
    public static void LogAs(Db db, HttpContext ctx, string username, string action, string target = "", object? detail = null)
    {
        var detailStr = SerializeDetail(detail);
        Write(db, 0, username, username, "", IpOf(ctx), action, target, detailStr);
    }

    /// <summary>手动构造 diff 数组时用。</summary>
    public static object DiffItem(string field, string label, object? oldVal, object? newVal)
        => new { field, label, old = Normalize(oldVal), @new = Normalize(newVal) };

    // ── 内部 ────────────────────────────────────────────────────────

    private static void Write(Db db, long userId, string username, string displayName, string role, string ip,
        string action, string target, string detail)
    {
        try
        {
            db.Insert("""
                INSERT INTO audit_logs(user_id,username,display_name,role,action,target,detail,ip,created_at)
                VALUES(?,?,?,?,?,?,?,?,?)
                """, userId, Trim(username, 60), Trim(displayName, 60), role, Trim(action, 40), Trim(target, 200), Trim(detail, 2000), ip, Database.Now);
        }
        catch
        {
            // 留痕失败不能影响正常业务
        }
    }

    private static string SerializeDetail(object? detail)
    {
        if (detail == null) return "";
        if (detail is string s) return s;
        try
        {
            return JsonSerializer.Serialize(detail, new JsonSerializerOptions { WriteIndented = false });
        }
        catch
        {
            return detail.ToString() ?? "";
        }
    }

    private static List<object> Diff(Dictionary<string, object?> before, Dictionary<string, object?> after, IEnumerable<string>? labels)
    {
        var labelMap = labels?.ToArray() ?? Array.Empty<string>();
        var changes = new List<object>();
        foreach (var key in after.Keys.Union(before.Keys))
        {
            var oldVal = before.TryGetValue(key, out var o) ? o : null;
            var newVal = after.TryGetValue(key, out var n) ? n : null;
            if (EqualsValue(oldVal, newVal)) continue;
            var label = FindLabel(labelMap, key) ?? Humanize(key);
            changes.Add(new { field = key, label, old = Normalize(oldVal), @new = Normalize(newVal) });
        }
        return changes;
    }

    private static string? FindLabel(string[] labels, string key)
    {
        // 约定：labels 是 "key=显示名" 或直接 "显示名（按顺序匹配 after 的 keys）"
        foreach (var l in labels)
        {
            var eq = l.IndexOf('=');
            if (eq > 0 && l[..eq].Trim() == key) return l[(eq + 1)..].Trim();
        }
        return null;
    }

    private static string Humanize(string field) => field switch
    {
        "name" => "名称", "spec" => "规格", "code" => "编码", "cost" => "成本",
        "stock" => "库存", "active" => "启用", "note" => "备注", "category_id" => "分类",
        "username" => "账号", "role" => "角色", "display_name" => "显示名",
        "qty" => "数量", "price" => "单价", "total" => "小计",
        _ => field.Replace("_", " ")
    };

    private static bool EqualsValue(object? a, object? b)
    {
        if (ReferenceEquals(a, b)) return true;
        if (a == null || b == null) return false;
        if (a is double da && b is double db) return Math.Abs(da - db) < 0.0001;
        if (a is float fa && b is float fb) return Math.Abs(fa - fb) < 0.0001;
        return Equals(a, b);
    }

    private static object? Normalize(object? v)
    {
        if (v == null) return null;
        if (v is double d) return Math.Round(d, 4);
        if (v is float f) return Math.Round(f, 4);
        if (v is bool b) return b;
        return v.ToString();
    }

    private static string IpOf(HttpContext ctx)
    {
        // 与登录限流的取法保持一致：只有本机（cloudflared 隧道）转发时才信任代理头，
        // 否则审计日志里的 IP 会被伪造，或者恒为 127.0.0.1 而失去追溯意义。
        var remote = ctx.Connection.RemoteIpAddress;
        if (remote != null && System.Net.IPAddress.IsLoopback(remote))
        {
            var cf = ctx.Request.Headers["CF-Connecting-IP"].ToString();
            if (!string.IsNullOrWhiteSpace(cf)) return cf.Trim();
            var xff = ctx.Request.Headers["X-Forwarded-For"].ToString();
            if (!string.IsNullOrWhiteSpace(xff)) return xff.Split(',')[0].Trim();
        }
        var ip = remote?.ToString() ?? "";
        return ip.StartsWith("::ffff:", StringComparison.Ordinal) ? ip[7..] : ip;
    }

    private static string Trim(string value, int max)
    {
        value = (value ?? "").Trim().Replace("\r", " ").Replace("\n", " ");
        return value.Length <= max ? value : value[..max] + "…";
    }
}
