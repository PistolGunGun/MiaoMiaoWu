using System.Text.Json.Nodes;
using QuoteSystem.Data;
using QuoteSystem.Services;

namespace QuoteSystem.Api;

public static class AuditApi
{
    public static void MapAudit(this WebApplication app)
    {
        app.MapGet("/api/audit", (HttpContext ctx, Db db, string? q, string? action, string? username, string? date_from, string? date_to, int? limit) =>
        {
            // 操作记录对所有登录账号可见；没有成本权限的角色（如游客）下面会把成本字段打码
            var deny = ctx.GuardLogin();
            if (deny != null) return deny;

            // 操作详情里含成本/库存等字段级 diff：没有成本权限的角色（如游客）需要脱敏，
            // 否则可以绕过 /api/parts 的裁剪，从历史记录里读到成本价。
            var canCost = Perm.Can(ctx.Cur(), "cost.read");

            var sql = "SELECT * FROM audit_logs WHERE 1 = 1";
            var totalSql = "SELECT COUNT(*) AS c FROM audit_logs WHERE 1 = 1";
            var args = new List<object?>();
            var totalArgs = new List<object?>();

            // 关键词搜索
            if (!string.IsNullOrWhiteSpace(q))
            {
                sql += " AND (action LIKE ? OR target LIKE ? OR detail LIKE ? OR display_name LIKE ? OR username LIKE ?)";
                totalSql += " AND (action LIKE ? OR target LIKE ? OR detail LIKE ? OR display_name LIKE ? OR username LIKE ?)";
                var like = $"%{q.Trim()}%";
                for (var i = 0; i < 5; i++) { args.Add(like); totalArgs.Add(like); }
            }

            // 精确筛选：操作类型
            if (!string.IsNullOrWhiteSpace(action))
            {
                sql += " AND action = ?";
                totalSql += " AND action = ?";
                args.Add(action.Trim()); totalArgs.Add(action.Trim());
            }

            // 精确筛选：操作人（username 精确匹配）
            if (!string.IsNullOrWhiteSpace(username))
            {
                sql += " AND username = ?";
                totalSql += " AND username = ?";
                args.Add(username.Trim()); totalArgs.Add(username.Trim());
            }

            // 时间范围
            if (!string.IsNullOrWhiteSpace(date_from))
            {
                sql += " AND created_at >= ?";
                totalSql += " AND created_at >= ?";
                args.Add(date_from.Trim()); totalArgs.Add(date_from.Trim());
            }
            if (!string.IsNullOrWhiteSpace(date_to))
            {
                sql += " AND created_at <= ?";
                totalSql += " AND created_at <= ?";
                args.Add(date_to.Trim()); totalArgs.Add(date_to.Trim());
            }

            sql += " ORDER BY id DESC LIMIT ?";
            args.Add(Math.Clamp(limit ?? 300, 1, 2000));

            var rows = db.Query(sql, args.ToArray());
            var total = db.First(totalSql, totalArgs.ToArray())?.Long("c") ?? 0;

            // 收集所有 action 类型（用于前端下拉）
            var actions = db.Query("SELECT DISTINCT action FROM audit_logs ORDER BY action").Select(r => r.Str("action")).Where(a => !string.IsNullOrEmpty(a)).ToArray();
            // 收集所有操作人（用于前端下拉）
            var users = db.Query("SELECT DISTINCT username, display_name FROM audit_logs WHERE username <> '' ORDER BY username")
                .Select(r => new { username = r.Str("username"), displayName = r.Str("display_name") })
                .GroupBy(u => u.username)
                .Select(g => g.First())
                .ToArray();

            return H.Ok(new
            {
                total,
                items = rows.Select(r => new
                {
                    id = r.Long("id"),
                    userId = r.Long("user_id"),
                    username = r.Str("username"),
                    displayName = r.Str("display_name"),
                    role = r.Str("role"),
                    roleLabel = Roles.Label(r.Str("role")),
                    action = r.Str("action"),
                    target = r.Str("target"),
                    detail = MaskDetail(r.Str("detail"), !canCost),
                    ip = r.Str("ip"),
                    createdAt = r.Str("created_at"),
                }),
                filters = new { actions, users },
            });
        });
    }

    /// <summary>敏感字段名（设置项 key / 字段 key），命中后替换成 ***</summary>
    private static readonly HashSet<string> SensitiveKeys = new(StringComparer.OrdinalIgnoreCase)
    {
        "cost", "sell_price", "gift_cost", "dropship_fee", "stock", "gift_price", "shipping_fee",
        "acquisition_cost", "acquisition_rate", "labor_cost", "platform_rate",
        "tax_rate", "return_rate", "return_fixed_loss", "profit", "net_profit", "gross_margin", "net_margin",
    };

    /// <summary>对操作详情做脱敏：diff 里字段名命中敏感集合时，把 old/new 值换成 ***。</summary>
    private static string MaskDetail(string detail, bool mask)
    {
        if (!mask || string.IsNullOrWhiteSpace(detail)) return detail;
        var t = detail.TrimStart();
        if (t.Length == 0 || (t[0] != '{' && t[0] != '[')) return detail; // 非 JSON（如纯文本说明）原样返回
        try
        {
            var node = JsonNode.Parse(detail);
            MaskNode(node);
            return node?.ToJsonString() ?? detail;
        }
        catch
        {
            return detail; // 解析失败不影响记录展示
        }
    }

    private static void MaskNode(JsonNode? node)
    {
        if (node is JsonObject obj)
        {
            // diff 结构：{ field:"cost", label:"成本", old:10, new:20 } → 按 field 判断
            var field = obj["field"]?.ToString() ?? "";
            var sensitiveField = IsSensitive(field);
            foreach (var key in obj.Select(kv => kv.Key).ToList())
            {
                var sensitiveValue = sensitiveField && key is "old" or "new" or "oldVal" or "newVal";
                if (sensitiveValue || IsSensitive(key))
                    obj[key] = "***";
                else
                    MaskNode(obj[key]);
            }
        }
        else if (node is JsonArray arr)
        {
            foreach (var item in arr) MaskNode(item);
        }
    }

    /// <summary>字段是否敏感：精确命中集合，或包含 cost/price/stock 等关键词（part_12 这类不命中）。</summary>
    private static bool IsSensitive(string key)
    {
        if (string.IsNullOrWhiteSpace(key)) return false;
        if (SensitiveKeys.Contains(key)) return true;
        var k = key.ToLowerInvariant();
        return k.Contains("cost") || k.Contains("price") || k.Contains("profit") || k.Contains("margin")
            || k.EndsWith("_rate") || k.EndsWith("_fee") || k == "stock";
    }
}
