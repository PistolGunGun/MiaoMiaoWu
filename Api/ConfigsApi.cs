using QuoteSystem.Data;
using QuoteSystem.Services;

namespace QuoteSystem.Api;

public record ConfigItemReq(long PartId, int Qty);
public sealed record ConfigItemRow(long PartId, string Code, string Name, string Category, string Spec, int Qty, double Cost);
public record ConfigReq(string? Code, string? Name, double SellPrice, double? GiftCost, double? DropshipFee, string? Note, List<ConfigItemReq>? Items);

public static class ConfigsApi
{
    public static void MapConfigs(this WebApplication app)
    {
        app.MapGet("/api/configs", (HttpContext ctx, Db db, SettingsService settings, int? all) =>
        {
            var user = ctx.Cur()!;
            var canCost = Perm.Can(user, "cost.read");
            var canStock = Perm.CanStock(user, settings);
            var sql = "SELECT * FROM configs WHERE 1=1";
            if (all != 1) sql += " AND active = 1";
            sql += " ORDER BY sell_price, id";
            var rows = db.Query(sql);

            // 一次查出每个配置模板的缺货统计，避免 N+1
            var shortage = db.Query("""
                SELECT ci.config_id,
                       -- 成本为 0 的占位件（无内存 / 无硬盘 / 无显卡等）不算缺货
                       SUM(CASE WHEN p.cost > 0 AND p.stock = 0 THEN 1 ELSE 0 END) AS zero_items,
                       SUM(CASE WHEN p.cost > 0 AND p.stock < ci.qty THEN 1 ELSE 0 END) AS short_items,
                       SUM(CASE WHEN p.cost > 0 AND p.stock < ci.qty THEN ci.qty - p.stock ELSE 0 END) AS short_total
                FROM config_items ci
                JOIN parts p ON p.id = ci.part_id AND p.active = 1
                GROUP BY ci.config_id
                """)
                .ToDictionary(r => r.Long("config_id"),
                    r => new
                    {
                        zeroItems = r.Int("zero_items"),
                        shortItems = r.Int("short_items"),
                        shortTotalQty = r.Int("short_total"),
                    });

            return H.Ok(rows.Select(r =>
            {
                var items = LoadItems(db, r.Long("id"));
                var sid = r.Long("id");
                shortage.TryGetValue(sid, out var s);
                return (object)new
                {
                    id = sid,
                    code = r.Str("code"),
                    name = r.Str("name"),
                    sellPrice = r.Num("sell_price"),
                    giftCost = canCost ? (r.TryGetValue("gift_cost", out var gv) && gv != null ? r.Num("gift_cost") : (double?)null) : null,
                    dropshipFee = canCost ? (r.TryGetValue("dropship_fee", out var dv) && dv != null ? r.Num("dropship_fee") : (double?)null) : null,
                    note = r.Str("note"),
                    active = r.Bool("active"),
                    itemCount = items.Count,
                    // 缺货统计属于库存信息，无库存权限的角色返回 null
                    zeroItems = canStock ? s?.zeroItems ?? 0 : (int?)null,
                    shortItems = canStock ? s?.shortItems ?? 0 : (int?)null,
                    shortTotalQty = canStock ? s?.shortTotalQty ?? 0 : (int?)null,
                };
            }));
        });

        app.MapGet("/api/configs/{id:long}", (long id, HttpContext ctx, Db db) =>
        {
            var user = ctx.Cur()!;
            var canCost = Perm.Can(user, "cost.read");
            var cfg = db.First("SELECT * FROM configs WHERE id = ?", id);
            if (cfg == null) return H.Fail("配置不存在", 404);
            var items = LoadItems(db, id);

            return H.Ok(new
            {
                id = cfg.Long("id"),
                code = cfg.Str("code"),
                name = cfg.Str("name"),
                sellPrice = cfg.Num("sell_price"),
                giftCost = canCost && cfg.TryGetValue("gift_cost", out var gv) && gv != null ? cfg.Num("gift_cost") : (double?)null,
                dropshipFee = canCost && cfg.TryGetValue("dropship_fee", out var dv) && dv != null ? cfg.Num("dropship_fee") : (double?)null,
                note = cfg.Str("note"),
                active = cfg.Bool("active"),
                items = items.Select(i => new
                {
                    partId = i.PartId,
                    qty = i.Qty,
                    code = i.Code,
                    name = i.Name,
                    spec = i.Spec,
                    category = i.Category,
                    cost = canCost ? i.Cost : (double?)null,
                }),
            });
        });

        app.MapPost("/api/configs", (ConfigReq req, HttpContext ctx, Db db) =>
        {
            var deny = ctx.Guard("configs.write");
            if (deny != null) return deny;
            var invalid = Validate(req);
            if (invalid != null) return invalid;

            var id = db.Tx(() =>
            {
                var newId = db.Insert("""
                    INSERT INTO configs(code,name,sell_price,gift_cost,dropship_fee,note,active,created_at,updated_at)
                    VALUES(?,?,?,?,?,?,1,?,?)
                    """, (req.Code ?? "").Trim(), req.Name!.Trim(), req.SellPrice, req.GiftCost, req.DropshipFee,
                    (req.Note ?? "").Trim(), Database.Now, Database.Now);
                SaveItems(db, newId, req.Items!);
                return newId;
            });
            return H.Ok(new { id });
        });

        app.MapPut("/api/configs/{id:long}", (long id, ConfigReq req, HttpContext ctx, Db db) =>
        {
            var deny = ctx.Guard("configs.write");
            if (deny != null) return deny;
            var invalid = Validate(req);
            if (invalid != null) return invalid;

            db.Tx(() =>
            {
                db.Execute("""
                    UPDATE configs SET code=?, name=?, sell_price=?, gift_cost=?, dropship_fee=?, note=?, updated_at=?
                    WHERE id=?
                    """, (req.Code ?? "").Trim(), req.Name!.Trim(), req.SellPrice, req.GiftCost, req.DropshipFee,
                    (req.Note ?? "").Trim(), Database.Now, id);
                db.Execute("DELETE FROM config_items WHERE config_id = ?", id);
                SaveItems(db, id, req.Items!);
            });
            return H.Ok();
        });

        app.MapDelete("/api/configs/{id:long}", (long id, HttpContext ctx, Db db) =>
        {
            var deny = ctx.Guard("configs.write");
            if (deny != null) return deny;
            db.Execute("UPDATE configs SET active = 0, updated_at = ? WHERE id = ?", Database.Now, id);
            return H.Ok();
        });
    }

    private static IResult? Validate(ConfigReq req)
    {
        if (string.IsNullOrWhiteSpace(req.Name)) return H.Fail("配置名称不能为空");
        if (req.SellPrice < 0) return H.Fail("到手价不能为负数");
        if (req.Items == null || req.Items.Count == 0) return H.Fail("请至少选择一个配件");
        if (req.Items.Any(i => i.PartId <= 0 || i.Qty <= 0)) return H.Fail("配件数量必须大于 0");
        return null;
    }

    private static void SaveItems(Db db, long configId, List<ConfigItemReq> items)
    {
        var sort = 0;
        foreach (var item in items)
            db.Insert("INSERT INTO config_items(config_id,part_id,qty,sort) VALUES(?,?,?,?)",
                configId, item.PartId, item.Qty, sort++);
    }

    internal static List<ConfigItemRow> LoadItems(Db db, long configId)
    {
        var rows = db.Query("""
            SELECT p.id, p.code, p.name, p.spec, p.cost, ci.qty, c.name AS category
            FROM config_items ci
            JOIN parts p ON p.id = ci.part_id AND p.active = 1
            JOIN categories c ON c.id = p.category_id
            WHERE ci.config_id = ?
            ORDER BY ci.sort, ci.id
            """, configId);
        return rows.Select(r => new ConfigItemRow(
            r.Long("id"), r.Str("code"), r.Str("name"), r.Str("category"), r.Str("spec"), r.Int("qty"), r.Num("cost"))).ToList();
    }
}
