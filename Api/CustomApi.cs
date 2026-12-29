using System.Text.Json;
using QuoteSystem.Data;
using QuoteSystem.Services;

namespace QuoteSystem.Api;

public record CustomCell(long PartId, int Qty);
public record CustomSlotReq(string? Name, double? SellPrice, double? GiftCost, double? DropshipFee, List<CustomCell>? Cells);

/// <summary>
/// 自配试算的 5 份表：存服务器 SQLite，局域网共用，刷新页面不丢。
/// 每列单独保存，配合占用锁避免互相覆盖。
/// </summary>
public static class CustomApi
{
    private const int SlotCount = 5;

    public static void MapCustom(this WebApplication app)
    {
        app.MapGet("/api/custom", (HttpContext ctx, Db db) =>
        {
            var deny = ctx.Guard("configs.read");
            if (deny != null) return deny;
            return H.Ok(new { slots = Load(db) });
        });

        app.MapPut("/api/custom/{slot:int}", (int slot, CustomSlotReq req, HttpContext ctx, Db db) =>
        {
            // 自配试算保存 = 修改服务器上的试算数据。用 custom.write：
            // 销售/仓管/管理员可保存，游客（只读）被拒。
            var deny = ctx.Guard("custom.write");
            if (deny != null) return deny;
            if (slot < 0 || slot >= SlotCount) return H.Fail("配置列不存在");

            var user = ctx.Cur()!;
            // 别人正在编辑这一列时不允许写入
            if (!CustomLockApi.CanWrite(user.Id, CustomLockApi.ClientIdOf(ctx), slot)) return H.Fail("这份表正被他人使用", 409);

            var cells = (req.Cells ?? new List<CustomCell>())
                .Take(80)
                .Select(c => new { partId = c.PartId, qty = Math.Clamp(c.Qty, 0, 999) })
                .ToList();
            var json = JsonSerializer.Serialize(cells);

            var name = (req.Name ?? "").Trim();
            if (name.Length > 60) name = name[..60];

            db.Tx(() =>
            {
                var exists = db.First("SELECT COUNT(*) AS c FROM custom_slots WHERE slot = ?", slot)!.Long("c") > 0;
                if (exists)
                {
                    db.Execute("""
                        UPDATE custom_slots
                        SET name = ?, sell_price = ?, gift_cost = ?, dropship_fee = ?, cells_json = ?, updated_by = ?, updated_at = ?
                        WHERE slot = ?
                        """, name, req.SellPrice ?? 0, req.GiftCost, req.DropshipFee, json, user.DisplayName, Database.Now, slot);
                }
                else
                {
                    db.Insert("""
                        INSERT INTO custom_slots(slot,name,sell_price,gift_cost,dropship_fee,cells_json,updated_by,updated_at)
                        VALUES(?,?,?,?,?,?,?,?)
                        """, slot, name, req.SellPrice ?? 0, req.GiftCost, req.DropshipFee, json, user.DisplayName, Database.Now);
                }
            });

            return H.Ok(new { slot });
        });
    }

    private static object[] Load(Db db)
    {
        var rows = db.Query("SELECT * FROM custom_slots");
        var list = new object[SlotCount];
        for (var i = 0; i < SlotCount; i++)
        {
            var r = rows.FirstOrDefault(x => x.Int("slot") == i);
            List<CustomCell> cells = new();
            if (r != null)
            {
                try
                {
                    cells = JsonSerializer.Deserialize<List<CustomCell>>(r.Str("cells_json"),
                        new JsonSerializerOptions { PropertyNameCaseInsensitive = true }) ?? new();
                }
                catch { cells = new(); }
            }

            list[i] = new
            {
                slot = i,
                name = r?.Str("name") ?? "",
                sellPrice = r?.Num("sell_price") ?? 0,
                giftCost = r != null && r.TryGetValue("gift_cost", out var g) && g != null ? Convert.ToDouble(g) : (double?)null,
                dropshipFee = r != null && r.TryGetValue("dropship_fee", out var d) && d != null ? Convert.ToDouble(d) : (double?)null,
                updatedBy = r?.Str("updated_by") ?? "",
                updatedAt = r?.Str("updated_at") ?? "",
                cells = cells.Select(c => new { partId = c.PartId, qty = c.Qty }).ToArray(),
            };
        }
        return list;
    }
}
