using QuoteSystem.Data;
using QuoteSystem.Services;

namespace QuoteSystem.Api;

public record SheetItemReq(long PartId, int Qty);
public record SheetConfigReq(long Id, string? Code, string? Name, double SellPrice, double? GiftCost, double? DropshipFee, List<SheetItemReq>? Items, string? UpdatedAt);
public record SheetSaveReq(List<SheetConfigReq>? Configs);

public static class SheetApi
{
    public static void MapSheet(this WebApplication app)
    {
        app.MapGet("/api/sheet", (HttpContext ctx, Db db, SettingsService settings) =>
        {
            var deny = ctx.Guard("configs.read");
            if (deny != null) return deny;

            // 成本/毛利/库存属于内部敏感数据：没有对应权限的角色（如游客）只返回 null，
            // 前端据此把相关格子显示为 ***，避免通过 /api/sheet 绕过 /api/parts 的裁剪。
            var user = ctx.Cur()!;
            var canCost = Perm.Can(user, "cost.read");
            var canStock = Perm.CanStock(user, settings);
            return H.Ok(BuildPayload(db, settings, canCost, canStock));
        });

        // 本机机器人（tools/feishu-invoice-bot）读取配置表：发配置存图、库存不足提醒图、零库存清单。
        // 只允许本机回环且非公网隧道调用（与 /api/sync/jst 同一口径），避免匿名读取内部数据。
        app.MapGet("/api/bot/sheet", (HttpContext ctx, Db db, SettingsService settings) =>
        {
            var isLocal = ctx.Connection.RemoteIpAddress is { } ip && System.Net.IPAddress.IsLoopback(ip)
                && !ctx.Request.Headers.ContainsKey("CF-Connecting-IP");
            if (!isLocal) return H.Fail("仅允许本机调用", 403);
            return H.Ok(BuildPayload(db, settings, canCost: true, canStock: true));
        });

        app.MapPost("/api/sheet/save", (SheetSaveReq req, HttpContext ctx, Db db) =>
        {
            var deny = ctx.Guard("configs.write");
            if (deny != null) return deny;
            if (req.Configs == null || req.Configs.Count == 0) return H.Fail("没有需要保存的配置");

            foreach (var cfg in req.Configs)
            {
                if (string.IsNullOrWhiteSpace(cfg.Name)) return H.Fail("配置名称不能为空");
                if (cfg.SellPrice < 0) return H.Fail("到手价不能为负数");
            }

            var partNames = db.Query("SELECT id, name FROM parts")
                .ToDictionary(r => r.Long("id"), r => r.Str("name"));

            // 保存前逐套做版本校验：别的电脑已经改过这套配置时拒绝覆盖，
            // 避免一台旧页面点保存把另一台刚改好的内容整体盖回去。
            var conflicts = new List<string>();
            var snapshots = new Dictionary<long, (Dictionary<string, object?> Row, List<(long PartId, int Qty)> Items)>();
            foreach (var cfg in req.Configs)
            {
                if (cfg.Id <= 0) continue;
                var row = db.First("SELECT * FROM configs WHERE id = ?", cfg.Id);
                if (row == null) continue;
                var items = db.Query("SELECT part_id, qty FROM config_items WHERE config_id = ? ORDER BY sort, id", cfg.Id)
                    .Select(r => (r.Long("part_id"), r.Int("qty"))).ToList();
                snapshots[cfg.Id] = (row, items);
                if (!string.IsNullOrWhiteSpace(cfg.UpdatedAt)
                    && !string.Equals(row.Str("updated_at"), cfg.UpdatedAt.Trim(), StringComparison.Ordinal))
                    conflicts.Add(cfg.Name!.Trim());
            }
            if (conflicts.Count > 0)
                return H.Fail($"以下配置已被其他电脑修改：{string.Join("、", conflicts)}。请刷新页面查看最新数据后再改。", 409);

            var saved = new List<object>();
            var changes = new List<(string Name, string Summary, List<object> Changes)>();
            db.Tx(() =>
            {
                foreach (var cfg in req.Configs)
                {
                    var name = cfg.Name!.Trim();
                    var items = (cfg.Items ?? new List<SheetItemReq>())
                        .Where(i => i.PartId > 0 && i.Qty > 0).ToList();
                    var now = Database.Now;
                    long id = cfg.Id;
                    string summary;
                    List<object> diffs;
                    if (id > 0 && snapshots.TryGetValue(id, out var old))
                    {
                        summary = Diff(old.Row, old.Items, cfg, items, partNames);
                        diffs = BuildFieldDiffs(old.Row, old.Items, cfg, items, partNames);
                        db.Execute("""
                            UPDATE configs SET code=?, name=?, sell_price=?, gift_cost=?, dropship_fee=?, updated_at=?
                            WHERE id=?
                            """, (cfg.Code ?? "").Trim(), name, cfg.SellPrice, cfg.GiftCost, cfg.DropshipFee, now, id);
                    }
                    else
                    {
                        id = db.Insert("""
                            INSERT INTO configs(code,name,sell_price,gift_cost,dropship_fee,note,active,created_at,updated_at)
                            VALUES(?,?,?,?,?,'',1,?,?)
                            """, (cfg.Code ?? "").Trim(), name, cfg.SellPrice, cfg.GiftCost, cfg.DropshipFee, now, now);
                        summary = "新增配置";
                        diffs = BuildNewDiffs(cfg, items, partNames);
                    }

                    db.Execute("DELETE FROM config_items WHERE config_id = ?", id);
                    var sort = 0;
                    foreach (var item in items)
                    {
                        db.Insert("INSERT INTO config_items(config_id,part_id,qty,sort) VALUES(?,?,?,?)",
                            id, item.PartId, item.Qty, sort++);
                    }
                    saved.Add(new { id, name });
                    if (diffs.Count > 0 || summary != "新增配置") changes.Add((name, summary, diffs));
                }
            });

            // 字段级留痕：记录具体哪一套、哪个字段从多少改成多少
            foreach (var item in changes)
                Audit.Log(db, ctx, "保存配置表", item.Name, new { snapshot = "diff", summary = item.Summary, changes = item.Changes });
            return H.Ok(new { saved });
        });
    }

    /// <summary>配置表读取的统一数据装配：/api/sheet 与本机机器人接口共用，避免两套口径。</summary>
    private static object BuildPayload(Db db, SettingsService settings, bool canCost, bool canStock)
    {
        var globalThreshold = settings.Int("low_stock_threshold");

        var categories = db.Query("SELECT id,name,code,sort FROM categories ORDER BY sort, id").Select(r => new
        {
            id = r.Long("id"),
            name = r.Str("name"),
            code = r.Str("code"),
            sort = r.Long("sort"),
        });

        var parts = db.Query("""
            SELECT p.id, p.category_id, c.name AS category, c.low_stock_threshold AS cat_th,
                   p.code, p.name, p.spec, p.cost, p.stock, p.active
            FROM parts p JOIN categories c ON c.id = p.category_id
            WHERE p.active = 1
            ORDER BY c.sort, p.stock DESC, p.id
            """).Select(r => new
            {
                id = r.Long("id"),
                categoryId = r.Long("category_id"),
                category = r.Str("category"),
                code = r.Str("code"),
                name = r.Str("name"),
                spec = r.Str("spec"),
                cost = canCost ? r.Num("cost") : (double?)null,
                stock = canStock ? r.Int("stock") : (int?)null,
                // 配置表低库存提醒与配件库共用同一口径：分类阈值优先，空值回落到全局默认
                lowStockThreshold = r["cat_th"] == null ? globalThreshold : r.Int("cat_th"),
            });

        // 一次性取出全部配置项再按 config_id 分组，避免每套配置单独查询（N+1）
        var itemsByConfig = db.Query("SELECT config_id, part_id, qty FROM config_items ORDER BY sort, id")
            .GroupBy(i => i.Long("config_id"))
            .ToDictionary(g => g.Key,
                g => g.Select(i => (partId: i.Long("part_id"), qty: i.Int("qty"))).ToList());

        var configs = db.Query("SELECT * FROM configs WHERE active = 1 ORDER BY id").Select(r =>
        {
            var cfgId = r.Long("id");
            var items = (itemsByConfig.TryGetValue(cfgId, out var lst)
                    ? lst
                    : new List<(long partId, int qty)>())
                .Select(i => new { partId = i.partId, qty = i.qty });
            return new
            {
                id = cfgId,
                code = r.Str("code"),
                name = r.Str("name"),
                sellPrice = r.Num("sell_price"),
                giftCost = canCost && r.TryGetValue("gift_cost", out var g) && g != null ? r.Num("gift_cost") : (double?)null,
                dropshipFee = canCost && r.TryGetValue("dropship_fee", out var d) && d != null ? r.Num("dropship_fee") : (double?)null,
                updatedAt = r.Str("updated_at"),
                items,
            };
        });

        return new
        {
            companyName = settings.Get("company_name"),
            stockSyncedAt = settings.Get("jst_last_sync"),
            @params = new
            {
                // 这些是成本/计价口径，无成本权限的角色一律拿 null，前端不展示对应明细
                taxRate = canCost ? settings.Num("tax_rate") : (double?)null,
                returnRate = canCost ? settings.Num("return_rate") : (double?)null,
                returnFixedLoss = canCost ? settings.Num("return_fixed_loss") : (double?)null,
                acquisitionMode = canCost ? settings.Get("acquisition_mode") : "",
                acquisitionRate = canCost ? settings.Num("acquisition_rate") : (double?)null,
                acquisitionCost = canCost ? settings.Num("acquisition_cost") : (double?)null,
                laborCost = canCost ? settings.Num("labor_cost") : (double?)null,
                platformRate = canCost ? settings.Num("platform_rate") : (double?)null,
                giftPrice = canCost ? settings.Num("gift_price") : (double?)null,
                monitorEstimate = canCost ? settings.Num("monitor_estimate") : (double?)null,
                giftName = settings.Get("gift_name"),
                dropshipFee = canCost ? settings.Num("dropship_fee") : (double?)null,
                shippingFee = canCost ? settings.Num("shipping_fee") : (double?)null,
            },
            categories,
            parts,
            configs,
        };
    }

    /// <summary>对比保存前后的字段与配件构成，生成可读的修改摘要。</summary>
    private static string Diff(Dictionary<string, object?> old, List<(long PartId, int Qty)> oldItems,
        SheetConfigReq cfg, List<SheetItemReq> items, Dictionary<long, string> partNames)
    {
        var parts = new List<string>();
        var oldCode = old.Str("code");
        var newCode = (cfg.Code ?? "").Trim();
        if (oldCode != newCode) parts.Add($"编码 {Text(oldCode)}→{Text(newCode)}");

        var oldName = old.Str("name");
        var newName = cfg.Name!.Trim();
        if (oldName != newName) parts.Add($"名称 {Text(oldName)}→{Text(newName)}");

        var oldPrice = old.Num("sell_price");
        if (Math.Abs(oldPrice - cfg.SellPrice) >= 0.005) parts.Add($"到手价 {Num(oldPrice)}→{Num(cfg.SellPrice)}");

        var oldGift = OptNum(old, "gift_cost");
        if (!SameOpt(oldGift, cfg.GiftCost)) parts.Add($"赠品 {Opt(oldGift)}→{Opt(cfg.GiftCost)}");

        var oldDrop = OptNum(old, "dropship_fee");
        if (!SameOpt(oldDrop, cfg.DropshipFee)) parts.Add($"代发费 {Opt(oldDrop)}→{Opt(cfg.DropshipFee)}");

        var before = ItemDesc(oldItems, partNames);
        var after = ItemDesc(items.Select(i => (i.PartId, i.Qty)).ToList(), partNames);
        if (before != after) parts.Add($"配件 {before}→{after}");

        return string.Join("；", parts);
    }

    /// <summary>生成字段级 diff 数组（更新场景）。</summary>
    private static List<object> BuildFieldDiffs(Dictionary<string, object?> old, List<(long PartId, int Qty)> oldItems,
        SheetConfigReq cfg, List<SheetItemReq> items, Dictionary<long, string> partNames)
    {
        var diffs = new List<object>();
        var oldCode = old.Str("code");
        var newCode = (cfg.Code ?? "").Trim();
        if (oldCode != newCode) diffs.Add(new { field = "code", label = "编码", oldVal = oldCode, newVal = newCode });

        var oldName = old.Str("name");
        var newName = cfg.Name!.Trim();
        if (oldName != newName) diffs.Add(new { field = "name", label = "名称", oldVal = oldName, newVal = newName });

        var oldPrice = old.Num("sell_price");
        if (Math.Abs(oldPrice - cfg.SellPrice) >= 0.005) diffs.Add(new { field = "sell_price", label = "到手价", oldVal = oldPrice, newVal = cfg.SellPrice });

        var oldGift = OptNum(old, "gift_cost");
        if (!SameOpt(oldGift, cfg.GiftCost)) diffs.Add(new { field = "gift_cost", label = "赠品", oldVal = (object?)oldGift, newVal = (object?)cfg.GiftCost });

        var oldDrop = OptNum(old, "dropship_fee");
        if (!SameOpt(oldDrop, cfg.DropshipFee)) diffs.Add(new { field = "dropship_fee", label = "代发费", oldVal = (object?)oldDrop, newVal = (object?)cfg.DropshipFee });

        var oldItemMap = oldItems.ToDictionary(i => i.PartId, i => i.Qty);
        var newItemMap = items.Where(i => i.PartId > 0 && i.Qty > 0).ToDictionary(i => i.PartId, i => i.Qty);
        foreach (var pid in oldItemMap.Keys.Union(newItemMap.Keys))
        {
            oldItemMap.TryGetValue(pid, out var oq);
            newItemMap.TryGetValue(pid, out var nq);
            if (oq == nq) continue;
            var pname = partNames.TryGetValue(pid, out var n) ? n : "#" + pid;
            diffs.Add(new { field = "part_" + pid, label = $"配件[{pname}]", oldVal = oq, newVal = (object?)nq });
        }

        return diffs;
    }

    /// <summary>新增配置时的 diff 数组（全字段）。</summary>
    private static List<object> BuildNewDiffs(SheetConfigReq cfg, List<SheetItemReq> items, Dictionary<long, string> partNames)
    {
        var diffs = new List<object>();
        diffs.Add(new { field = "code", label = "编码", oldVal = (object?)null, newVal = (cfg.Code ?? "").Trim() });
        diffs.Add(new { field = "name", label = "名称", oldVal = (object?)null, newVal = cfg.Name!.Trim() });
        diffs.Add(new { field = "sell_price", label = "到手价", oldVal = (object?)null, newVal = cfg.SellPrice });
        diffs.Add(new { field = "gift_cost", label = "赠品", oldVal = (object?)null, newVal = (object?)cfg.GiftCost });
        diffs.Add(new { field = "dropship_fee", label = "代发费", oldVal = (object?)null, newVal = (object?)cfg.DropshipFee });
        foreach (var it in items.Where(i => i.PartId > 0 && i.Qty > 0))
        {
            var pname = partNames.TryGetValue(it.PartId, out var n) ? n : "#" + it.PartId;
            diffs.Add(new { field = "part_" + it.PartId, label = $"配件[{pname}]", oldVal = (object?)null, newVal = it.Qty });
        }
        return diffs;
    }

    private static string ItemDesc(List<(long PartId, int Qty)> items, Dictionary<long, string> names)
    {
        var list = items
            .Where(i => i.PartId > 0 && i.Qty > 0)
            .Select(i => (
                Name: names.TryGetValue(i.PartId, out var n) ? n : "#" + i.PartId,
                i.Qty))
            .OrderBy(i => i.Name, StringComparer.Ordinal)
            .Select(i => i.Name + (i.Qty > 1 ? "×" + i.Qty : ""))
            .ToList();
        return list.Count == 0 ? "无" : string.Join("、", list);
    }

    private static double? OptNum(Dictionary<string, object?> row, string key)
        => row.TryGetValue(key, out var v) && v != null ? Convert.ToDouble(v) : null;

    private static bool SameOpt(double? a, double? b)
        => a.HasValue == b.HasValue && (!a.HasValue || Math.Abs(a.Value - b!.Value) < 0.005);

    private static string Num(double value) => value.ToString("0.##");

    private static string Opt(double? value) => value.HasValue ? Num(value.Value) : "默认";

    private static string Text(string value) => string.IsNullOrWhiteSpace(value) ? "空" : value.Trim();
}
