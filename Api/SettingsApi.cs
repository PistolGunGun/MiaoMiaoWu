using QuoteSystem.Data;
using QuoteSystem.Services;

namespace QuoteSystem.Api;

public static class SettingsApi
{
    public static void MapSettings(this WebApplication app)
    {
        app.MapGet("/api/settings", (HttpContext ctx, SettingsService settings) =>
        {
            // 参数页对所有登录账号可见（游客只读），保存仍然要求 settings.write
            var deny = ctx.GuardLogin();
            if (deny != null) return deny;

            // 参数属于内部配置：游客拿到的是掩码，抓包也读不到真实值；
            // 销售/仓管虽然无 settings.write，但配置表页要按参数算毛利，接口保留真实值（页面只读）。
            var user = ctx.Cur();
            var values = user != null && user.Role == Roles.Guest
                ? settings.All().ToDictionary(kv => kv.Key, _ => "***")
                : settings.All();
            // 「报价参数」分组不再在界面展示（取值沿用数据库中的现有值）
            var meta = SettingsService.Meta.Where(m => m.Group != "报价参数").ToList();
            return H.Ok(new
            {
                values,
                groups = meta.Select(m => m.Group).Distinct(),
                meta = meta.Select(m => new
                {
                    key = m.Key,
                    label = m.Label,
                    group = m.Group,
                    type = m.Type,
                    help = m.Help,
                    unit = m.Unit,
                    options = m.Options,
                    defaultValue = m.Default,
                }),
            });
        });

        app.MapPut("/api/settings", (Dictionary<string, string> body, HttpContext ctx, SettingsService settings, Db db) =>
        {
            var deny = ctx.Guard("settings.write");
            if (deny != null) return deny;

            foreach (var meta in SettingsService.Meta)
            {
                if (!body.TryGetValue(meta.Key, out var raw) || raw == null) continue;
                var value = raw.Trim();
                switch (meta.Type)
                {
                    case "percent":
                        // 百分比一律按小数存储（7.5% 必须填 0.075）：填成 7.5 会让税费/扣点算成 750%
                        if (!double.TryParse(value, out var pv) || pv < 0 || pv > 1)
                            return H.Fail($"{meta.Label} 必须是 0~1 之间的小数（如 7.5% 请填 0.075）");
                        break;
                    case "money":
                        if (!double.TryParse(value, out var mv) || mv < 0)
                            return H.Fail($"{meta.Label} 必须是不小于 0 的数字");
                        break;
                    case "int":
                        if (!int.TryParse(value, out _)) return H.Fail($"{meta.Label} 必须是整数");
                        break;
                    case "bool":
                        if (value is not ("0" or "1")) return H.Fail($"{meta.Label} 取值必须是 0 或 1");
                        break;
                }
            }

            var before = settings.All();
            settings.Save(body);

            var after = settings.All();
            var changedMeta = SettingsService.Meta
                .Where(m => before.GetValueOrDefault(m.Key) != after.GetValueOrDefault(m.Key))
                .ToList();

            if (changedMeta.Count > 0)
            {
                var beforeDict = new Dictionary<string, object?>();
                var afterDict = new Dictionary<string, object?>();
                var labels = new List<string>();
                foreach (var m in changedMeta)
                {
                    beforeDict[m.Key] = before.GetValueOrDefault(m.Key);
                    afterDict[m.Key] = after.GetValueOrDefault(m.Key);
                    labels.Add($"{m.Key}={m.Label}");
                }
                Audit.LogDiff(db, ctx, "修改参数",
                    string.Join("、", changedMeta.Take(6).Select(m => m.Label)) + (changedMeta.Count > 6 ? $" 等 {changedMeta.Count} 项" : ""),
                    beforeDict, afterDict, labels);
            }

            return H.Ok(new { values = after });
        });

        app.MapGet("/api/health", (Db db) =>
        {
            string? lastSync = null;
            try
            {
                lastSync = db.First("SELECT value FROM settings WHERE key = 'jst_last_sync'")?.Str("value");
                if (string.IsNullOrWhiteSpace(lastSync))
                    lastSync = db.First("SELECT created_at FROM audit_logs WHERE action = '聚水潭同步' ORDER BY id DESC LIMIT 1")?.Str("created_at");
            }
            catch { /* 健康检查不因查询失败而报错 */ }

            return H.Ok(new
            {
                status = "ok",
                time = DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss"),
                sync = new { last = lastSync },
            });
        });
    }
}
