using Microsoft.Extensions.Caching.Memory;
using QuoteSystem.Data;
using QuoteSystem.Services;

namespace QuoteSystem.Api;

public record PartReq(long CategoryId, string? Code, string? Name, string? Spec, double Cost, int Stock, string? Note);
public record StockReq(int? Delta, int? Stock, string? Reason);
public record CategoryReq(string? Name, string? Code, int? Sort, int? Threshold, bool? SetThreshold);
public record ImportReq(string? Csv);

public static class PartsApi
{
    public static void MapParts(this WebApplication app)
    {
        // ── 分类 ──────────────────────────────────────────────
        app.MapGet("/api/categories", (HttpContext ctx, Db db, SettingsService settings) =>
        {
            // 分类含库存预警阈值口径，与其他配件接口保持一致的权限要求
            var deny = ctx.Guard("parts.read");
            if (deny != null) return deny;
            var rows = db.Query("""
                SELECT c.id, c.name, c.code, c.sort, c.low_stock_threshold,
                       (SELECT COUNT(*) FROM parts p WHERE p.category_id = c.id AND p.active = 1) AS part_count
                FROM categories c ORDER BY c.sort, c.id
                """);
            var globalThreshold = settings.Int("low_stock_threshold");
            return H.Ok(rows.Select(r =>
            {
                var raw = r["low_stock_threshold"];
                var threshold = raw == null ? (int?)null : Convert.ToInt32(raw);
                return new
                {
                    id = Convert.ToInt64(r["id"]),
                    name = (string)r["name"]!,
                    code = (string)r["code"]!,
                    sort = Convert.ToInt32(r["sort"]),
                    partCount = Convert.ToInt64(r["part_count"]),
                    threshold,
                    effectiveThreshold = threshold ?? globalThreshold,
                };
            }));
        });

        app.MapPost("/api/categories", (CategoryReq req, HttpContext ctx, Db db) =>
        {
            var deny = ctx.Guard("parts.write");
            if (deny != null) return deny;
            if (string.IsNullOrWhiteSpace(req.Name)) return H.Fail("分类名称不能为空");
            var maxSort = db.First("SELECT COALESCE(MAX(sort),0) AS s FROM categories")!.Int("sort");
            var id = db.Insert("INSERT INTO categories(name,code,sort,low_stock_threshold) VALUES(?,?,?,?)",
                req.Name!.Trim(), (req.Code ?? "").Trim(), req.Sort ?? maxSort + 1,
                req.Threshold.HasValue ? req.Threshold.Value : (object?)null);
            return H.Ok(new { id });
        });

        app.MapPut("/api/categories/{id:long}", (long id, CategoryReq req, HttpContext ctx, Db db) =>
        {
            var deny = ctx.Guard("parts.write");
            if (deny != null) return deny;
            // 只有显式 setThreshold=true 时才改阈值（null=清除，回落到全局默认）。
            // 仅改名/排序的请求不带这个标记，避免把已设置好的分类阈值悄悄清空。
            db.Execute(
                "UPDATE categories SET name = COALESCE(?,name), code = COALESCE(?,code), sort = COALESCE(?,sort), " +
                "low_stock_threshold = CASE WHEN ? = 1 THEN ? ELSE low_stock_threshold END WHERE id = ?",
                req.Name?.Trim(), req.Code?.Trim(), req.Sort,
                req.SetThreshold == true ? 1 : 0,
                req.SetThreshold == true ? (object?)req.Threshold : null,
                id);
            return H.Ok();
        });

        app.MapDelete("/api/categories/{id:long}", (long id, HttpContext ctx, Db db) =>
        {
            var deny = ctx.Guard("parts.write");
            if (deny != null) return deny;
            // 停用配件不影响分类归属（它们只是 active=0，仍归属于原分类）
            var used = db.First("SELECT COUNT(*) AS c FROM parts WHERE category_id = ?", id)!.Long("c");
            if (used > 0) return H.Fail("该分类下还有配件（含停用），无法删除");
            db.Execute("DELETE FROM categories WHERE id = ?", id);
            return H.Ok();
        });

        // ── 配件 ──────────────────────────────────────────────
        app.MapGet("/api/parts", (HttpContext ctx, Db db, SettingsService settings, long? categoryId, string? q, int? all) =>
        {
            var deny = ctx.Guard("parts.read");
            if (deny != null) return deny;
            var user = ctx.Cur()!;
            var canCost = Perm.Can(user, "cost.read");
            var canStock = Perm.CanStock(user, settings);
            var threshold = settings.Int("low_stock_threshold");

            var sql = """
                SELECT p.id, p.category_id, c.name AS category, c.low_stock_threshold AS cat_th,
                       p.code, p.name, p.spec, p.cost, p.stock, p.active, p.note, p.updated_at
                FROM parts p JOIN categories c ON c.id = p.category_id
                WHERE 1 = 1
                """;
            var args = new List<object?>();
            if (all != 1) sql += " AND p.active = 1";
            if (categoryId is > 0) { sql += " AND p.category_id = ?"; args.Add(categoryId); }
            if (!string.IsNullOrWhiteSpace(q))
            {
                sql += " AND (p.name LIKE ? OR p.code LIKE ? OR p.spec LIKE ?)";
                var like = $"%{q.Trim()}%";
                args.Add(like); args.Add(like); args.Add(like);
            }
            sql += " ORDER BY c.sort, p.stock DESC, p.id";

            var rows = db.Query(sql, args.ToArray());
            return H.Ok(rows.Select(r =>
            {
                var stock = Convert.ToInt64(r["stock"]);
                var cost = Convert.ToDouble(r["cost"]);
                var catTh = r["cat_th"];
                var effectiveTh = catTh == null ? threshold : Convert.ToInt32(catTh);
                return new
                {
                    id = Convert.ToInt64(r["id"]),
                    categoryId = Convert.ToInt64(r["category_id"]),
                    category = (string)r["category"]!,
                    code = (string)r["code"]!,
                    name = (string)r["name"]!,
                    spec = (string)r["spec"]!,
                    cost = canCost ? cost : (double?)null,
                    stock = canStock ? stock : (long?)null,
                    lowStock = canStock && stock < effectiveTh,
                    active = Convert.ToInt64(r["active"]) == 1,
                    note = (string)r["note"]!,
                    updatedAt = (string)r["updated_at"]!,
                };
            }));
        });

        app.MapPost("/api/parts", (PartReq req, HttpContext ctx, Db db) =>
        {
            var deny = ctx.Guard("parts.write");
            if (deny != null) return deny;
            if (req.CategoryId <= 0) return H.Fail("请选择配件分类");
            if (string.IsNullOrWhiteSpace(req.Name)) return H.Fail("配件名称不能为空");
            // 分类必须真实存在：否则配件会因为 INNER JOIN 从列表里「消失」
            if (db.First("SELECT id FROM categories WHERE id = ?", req.CategoryId) == null)
                return H.Fail("选择的分类不存在，请刷新后重试");

            var id = db.Tx(() =>
            {
                var newId = db.Insert("""
                    INSERT INTO parts(category_id,code,name,spec,cost,stock,active,note,updated_at)
                    VALUES(?,?,?,?,?,?,1,?,?)
                    """, req.CategoryId, (req.Code ?? "").Trim(), req.Name!.Trim(), (req.Spec ?? "").Trim(),
                    req.Cost, req.Stock, (req.Note ?? "").Trim(), Database.Now);
                db.Insert("INSERT INTO stock_logs(part_id,part_name,delta,before_qty,after_qty,reason,user_name,created_at) VALUES(?,?,?,?,?,?,?,?)",
                    newId, req.Name!.Trim(), req.Stock, 0, req.Stock, "新增配件", ctx.Cur()!.DisplayName, Database.Now);
                return newId;
            });
            Audit.LogDiff(db, ctx, "新增配件", req.Name!.Trim(),
                before: new Dictionary<string, object?>(),
                after: new Dictionary<string, object?>
                {
                    ["category_id"] = req.CategoryId, ["code"] = (req.Code ?? "").Trim(), ["name"] = req.Name!.Trim(),
                    ["spec"] = (req.Spec ?? "").Trim(), ["cost"] = req.Cost, ["stock"] = req.Stock,
                    ["note"] = (req.Note ?? "").Trim()
                },
                labels: new[] { "category_id=分类ID", "code=编码", "name=名称", "spec=规格", "cost=成本", "stock=库存", "note=备注" });
            return H.Ok(new { id });
        });

        app.MapPut("/api/parts/{id:long}", (long id, PartReq req, HttpContext ctx, Db db) =>
        {
            var deny = ctx.Guard("parts.write");
            if (deny != null) return deny;
            var old = db.First("SELECT * FROM parts WHERE id = ?", id);
            if (old == null) return H.Fail("配件不存在", 404);
            if (req.CategoryId <= 0 || db.First("SELECT id FROM categories WHERE id = ?", req.CategoryId) == null)
                return H.Fail("选择的分类不存在，请刷新后重试");

            var beforeDict = new Dictionary<string, object?>
            {
                ["category_id"] = old.Long("category_id"), ["code"] = old.Str("code"), ["name"] = old.Str("name"),
                ["spec"] = old.Str("spec"), ["cost"] = old.Num("cost"), ["stock"] = old.Int("stock"), ["note"] = old.Str("note")
            };

            var stockDelta = req.Stock - old.Int("stock");
            db.Tx(() =>
            {
                db.Execute("""
                    UPDATE parts SET category_id=?, code=?, name=?, spec=?, cost=?, stock=?, note=?, updated_at=?
                    WHERE id=?
                    """, req.CategoryId, (req.Code ?? "").Trim(), (req.Name ?? old.Str("name")).Trim(), (req.Spec ?? "").Trim(),
                    req.Cost, req.Stock, (req.Note ?? "").Trim(), Database.Now, id);
                if (stockDelta != 0)
                    db.Insert("INSERT INTO stock_logs(part_id,part_name,delta,before_qty,after_qty,reason,user_name,created_at) VALUES(?,?,?,?,?,?,?,?)",
                        id, old.Str("name"), stockDelta, old.Int("stock"), req.Stock, "编辑配件", ctx.Cur()!.DisplayName, Database.Now);
            });

            var afterDict = new Dictionary<string, object?>
            {
                ["category_id"] = req.CategoryId, ["code"] = (req.Code ?? "").Trim(), ["name"] = (req.Name ?? old.Str("name")).Trim(),
                ["spec"] = (req.Spec ?? "").Trim(), ["cost"] = req.Cost, ["stock"] = req.Stock, ["note"] = (req.Note ?? "").Trim()
            };
            Audit.LogDiff(db, ctx, "编辑配件", old.Str("name"), beforeDict, afterDict,
                labels: new[] { "category_id=分类ID", "code=编码", "name=名称", "spec=规格", "cost=成本", "stock=库存", "note=备注" });
            return H.Ok();
        });

        app.MapPost("/api/parts/{id:long}/stock", (long id, StockReq req, HttpContext ctx, Db db) =>
        {
            var deny = ctx.Guard("parts.stock");
            if (deny != null) return deny;
            var part = db.First("SELECT * FROM parts WHERE id = ?", id);
            if (part == null) return H.Fail("配件不存在", 404);

            var before = part.Int("stock");
            var delta = req.Stock is not null ? req.Stock.Value - before : req.Delta ?? 0;
            if (delta == 0) return H.Ok(new { stock = before });
            var after = before + delta;

            var reason = string.IsNullOrWhiteSpace(req.Reason) ? (req.Stock is not null ? "库存盘点" : "库存调整") : req.Reason!;
            db.Tx(() =>
            {
                db.Execute("UPDATE parts SET stock = ?, updated_at = ? WHERE id = ?", after, Database.Now, id);
                db.Insert("INSERT INTO stock_logs(part_id,part_name,delta,before_qty,after_qty,reason,user_name,created_at) VALUES(?,?,?,?,?,?,?,?)",
                    id, part.Str("name"), delta, before, after, reason, ctx.Cur()!.DisplayName, Database.Now);
            });
            Audit.LogDiff(db, ctx, "库存调整", part.Str("name"),
                before: new Dictionary<string, object?> { ["stock"] = before, ["reason"] = reason },
                after: new Dictionary<string, object?> { ["stock"] = after, ["reason"] = reason },
                labels: new[] { "stock=库存", "reason=原因" });
            return H.Ok(new { stock = after });
        });

        app.MapGet("/api/parts/{id:long}/logs", (long id, HttpContext ctx, Db db) =>
        {
            // 库存流水含每次 before/after 数量，属于库存敏感信息，需 stock.read 而非 parts.read
            var deny = ctx.Guard("stock.read");
            if (deny != null) return deny;
            var rows = db.Query("SELECT * FROM stock_logs WHERE part_id = ? ORDER BY id DESC LIMIT 100", id);
            return H.Ok(rows.Select(r => new
            {
                id = r.Long("id"),
                delta = r.Int("delta"),
                before = r.Int("before_qty"),
                after = r.Int("after_qty"),
                reason = r.Str("reason"),
                userName = r.Str("user_name"),
                createdAt = r.Str("created_at"),
            }));
        });

        app.MapGet("/api/stock/logs", (HttpContext ctx, Db db, int? limit) =>
        {
            var deny = ctx.Guard("stock.read");
            if (deny != null) return deny;
            var rows = db.Query("SELECT * FROM stock_logs ORDER BY id DESC LIMIT ?", Math.Clamp(limit ?? 200, 1, 1000));
            return H.Ok(rows.Select(r => new
            {
                id = r.Long("id"),
                partId = r.Long("part_id"),
                partName = r.Str("part_name"),
                delta = r.Int("delta"),
                before = r.Int("before_qty"),
                after = r.Int("after_qty"),
                reason = r.Str("reason"),
                userName = r.Str("user_name"),
                createdAt = r.Str("created_at"),
            }));
        });

        // ── CSV 导入（分类,名称,规格,成本,库存）────────────────
        app.MapPost("/api/parts/import", (ImportReq req, HttpContext ctx, Db db) =>
        {
            var deny = ctx.Guard("parts.write");
            if (deny != null) return deny;
            if (string.IsNullOrWhiteSpace(req.Csv)) return H.Fail("导入内容为空");

            var lines = req.Csv!.Replace("\r\n", "\n").Replace('\r', '\n')
                .Split('\n', StringSplitOptions.RemoveEmptyEntries).ToList();
            if (lines.Count == 0) return H.Fail("导入内容为空");
            // 只有明显的表头（含「名称」且含分类/库存/成本之一）才跳过，避免把恰好含「名称」的数据行误删
            if (lines[0].Contains("名称")
                && (lines[0].Contains("分类") || lines[0].Contains("库存") || lines[0].Contains("成本")))
                lines.RemoveAt(0);

            var created = 0;
            var updated = 0;
            var skipped = 0;

            db.Tx(() =>
            {
                foreach (var line in lines)
                {
                    var cells = SplitLine(line);
                    if (cells.Count < 5) { skipped++; continue; }

                    var catName = cells[0].Trim();
                    var name = cells[1].Trim();
                    var spec = cells[2].Trim();
                    if (string.IsNullOrEmpty(name)) { skipped++; continue; }

                    var cat = db.First("SELECT id FROM categories WHERE name = ?", catName)
                              ?? db.First("SELECT id FROM categories WHERE name = ?", "其他");
                    long categoryId;
                    if (cat == null)
                    {
                        var maxSort = db.First("SELECT COALESCE(MAX(sort),0) AS s FROM categories")!.Int("sort");
                        categoryId = db.Insert("INSERT INTO categories(name,code,sort) VALUES(?,?,?)", catName, "", maxSort + 1);
                    }
                    else categoryId = cat.Long("id");

                    // 非空但解析失败时跳过该行，而不是静默写 0（否则会把成本/库存清空，污染后续报价）
                    var costText = cells[3].Trim();
                    var stockText = cells[4].Trim();
                    if (costText.Length > 0 && !double.TryParse(costText, out _)) { skipped++; continue; }
                    if (stockText.Length > 0 && !int.TryParse(stockText, out _)) { skipped++; continue; }
                    double.TryParse(costText, out var cost);
                    int.TryParse(stockText, out var stock);

                    var exist = db.First("SELECT id, stock FROM parts WHERE name = ? AND spec = ? AND category_id = ?", name, spec, categoryId);
                    if (exist != null)
                    {
                        // 不覆盖 active 状态（停用的被导入不应被偷偷恢复启用）
                        var oldStock = exist.Int("stock");
                        db.Execute("UPDATE parts SET cost = ?, stock = ?, updated_at = ? WHERE id = ?",
                            cost, stock, Database.Now, exist.Long("id"));
                        if (stock != oldStock)
                            db.Insert("INSERT INTO stock_logs(part_id,part_name,delta,before_qty,after_qty,reason,user_name,created_at) VALUES(?,?,?,?,?,?,?,?)",
                                exist.Long("id"), name, stock - oldStock, oldStock, stock, "CSV 导入", ctx.Cur()?.DisplayName ?? "system", Database.Now);
                        updated++;
                    }
                    else
                    {
                        db.Insert("""
                            INSERT INTO parts(category_id,code,name,spec,cost,stock,active,note,updated_at)
                            VALUES(?,?,?,?,?,?,1,'',?)
                            """, categoryId, "", name, spec, cost, stock, Database.Now);
                        created++;
                    }
                }
            });

            Audit.Log(db, ctx, "导入库存", "CSV 批量导入", new
            {
                snapshot = "batch",
                summary = $"新增 {created} 个 · 更新 {updated} 个 · 跳过 {skipped} 行",
                created, updated, skipped
            });
            return H.Ok(new { created, updated, skipped });
        });

        app.MapDelete("/api/parts/{id:long}", (long id, HttpContext ctx, Db db) =>
        {
            var deny = ctx.Guard("parts.write");
            if (deny != null) return deny;
            var part = db.First("SELECT * FROM parts WHERE id = ?", id);
            if (part == null) return H.Fail("配件不存在", 404);

            // 软删除（停用）已通过 toggle 接口实现；DELETE 语义是「从库里彻底移除」
            // 为避免误删启用中配件，只允许对已停用（active=0）的配件执行硬删
            if (part.Bool("active")) return H.Fail("启用中的配件请先停用再删除");

            // 配置表引用：停用配件在配置表里本来就不可见（配置表只列 active=1 的配件），
            // 所以 config_items 里的残留属于「隐藏引用」——不该拦住删除，
            // 这里只统计受影响配置数量用于提示，删除时一并清理
            var cfgRefs = db.First("""
                SELECT COUNT(DISTINCT ci.config_id) AS c
                FROM config_items ci JOIN configs c ON c.id = ci.config_id
                WHERE ci.part_id = ? AND c.active = 1
                """, id)!.Long("c");
            // 自配表（custom_slots.cells_json）以 JSON 存储 partId，SQL 层无外键，
            // 跳过数据库级检查——硬删后自配表渲染会自然跳过已失效的 partId

            var partName = part.Str("name");

            db.Tx(() =>
            {
                // 1. 解除聚水潭 SKU 绑定（不阻止删除，但把绑定断掉）
                db.Execute("UPDATE sync_bindings SET part_id = NULL WHERE part_id = ?", id);
                // 2. 清理库存流水历史（否则会留下 orphan 记录）
                db.Execute("DELETE FROM stock_logs WHERE part_id = ?", id);
                // 3. 清理配置表残留引用
                db.Execute("DELETE FROM config_items WHERE part_id = ?", id);
                // 4. 真正删除配件
                db.Execute("DELETE FROM parts WHERE id = ?", id);
            });

            Audit.LogDiff(db, ctx, "彻底删除配件", partName,
                before: new Dictionary<string, object?>
                {
                    ["id"] = id, ["name"] = part.Str("name"), ["code"] = part.Str("code"),
                    ["spec"] = part.Str("spec"), ["cost"] = part.Num("cost"), ["stock"] = part.Int("stock"),
                    ["active"] = false, ["category_id"] = part.Long("category_id")
                },
                after: new Dictionary<string, object?> { ["已彻底移除"] = true },
                labels: new[] { "name=名称", "code=编码", "spec=规格", "cost=成本", "stock=库存", "category_id=分类ID" });

            return H.Ok(new { removed = id, configRefs = cfgRefs });
        });

        // 库存变动曲线：按天取每个配件的「当日收盘库存」，支持两种口径
        //   parts=1,2  → 每个配件一条曲线
        //   cats=3,5   → 每个分类一条曲线（该分类下所有配件的库存合计）
        // 都没有时默认按全部分类
        app.MapGet("/api/stock/trend", (HttpContext ctx, Db db, SettingsService settings, int? days, string? parts, string? cats) =>
        {
            // 库存曲线页对所有登录账号可见。
            // 数据策略：游客保留真实数据（页面整块高斯模糊，看不清数值）；「销售可见库存」
            // 关闭时的销售属于真实脱敏——接口层直接不返回序列，避免抓包读到。
            var deny = ctx.GuardLogin();
            if (deny != null) return deny;

            var span = Math.Clamp(days ?? 30, 7, 180);
            var startDay = DateTime.Today.AddDays(-(span - 1));
            var startStr = startDay.ToString("yyyy-MM-dd");
            var dates = Enumerable.Range(0, span).Select(i => startDay.AddDays(i)).ToList();
            var dateKeys = dates.Select(d => d.ToString("yyyy-MM-dd")).ToList();

            var trendUser = ctx.Cur()!;
            if (trendUser.Role != Roles.Guest && !Perm.CanStock(trendUser, settings))
            {
                return H.Ok(new
                {
                    dates = dateKeys,
                    mode = "cat",
                    masked = true,
                    unmanagedCount = 0,
                    excludedCats = Array.Empty<long>(),
                    series = Array.Empty<object>(),
                    parts = Array.Empty<object>(),
                    categories = Array.Empty<object>(),
                });
            }

            static List<long> ParseIds(string? csv)
            {
                var list = new List<long>();
                if (string.IsNullOrWhiteSpace(csv)) return list;
                foreach (var s in csv.Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries))
                    if (long.TryParse(s, out var v) && v > 0 && !list.Contains(v)) list.Add(v);
                return list;
            }

            var partRows = db.Query("SELECT id, name, active, stock, category_id FROM parts ORDER BY name");
            var catRows = db.Query("SELECT id, name, sort FROM categories ORDER BY sort, id");

            var partCat = new Dictionary<long, long>();
            var partName = new Dictionary<long, string>();
            foreach (var r in partRows)
            {
                var pid = r.Long("id");
                partCat[pid] = r.Long("category_id");
                partName[pid] = r.Str("name");
            }

            var selParts = ParseIds(parts);
            var selCats = ParseIds(cats);
            var mode = selParts.Count > 0 ? "part" : "cat";

            // 「不参与统计」的分类：只影响按分类的默认视图，手动指定 cats 时仍然照常显示
            var excluded = new HashSet<long>(ParseIds(
                db.First("SELECT value FROM settings WHERE key = 'trend_excluded_cats'")?.Str("value")));

            // 聚水潭对「不管理库存」的货品会返回 999999xx 这类哨兵值，不是真实数量。
            // 按分类汇总时必须排除，否则单条曲线会把整张图拉到上亿量级。
            const int UnmanagedFrom = 1_000_000;
            var unmanaged = new HashSet<long>();
            foreach (var r in partRows) if (r.Int("stock") >= UnmanagedFrom) unmanaged.Add(r.Long("id"));

            var targets = mode == "part"
                ? selParts.Where(partCat.ContainsKey).ToList()
                : partRows.Where(r => selCats.Count == 0
                        ? !excluded.Contains(r.Long("category_id"))
                        : selCats.Contains(r.Long("category_id")))
                          .Select(r => r.Long("id"))
                          .Where(pid => !unmanaged.Contains(pid)).ToList();

            var series = new List<object>();

            if (targets.Count > 0)
            {
                var idList = string.Join(",", targets);
                // 区间内每笔流水（按 id 递增，同一天后来的覆盖前面的）
                var logs = db.Query($"""
                    SELECT part_id, substr(created_at,1,10) AS d, after_qty
                    FROM stock_logs
                    WHERE part_id IN ({idList}) AND created_at >= ?
                    ORDER BY id
                    """, startStr);
                // 区间开始前的最后一条记录，作为「期初库存」
                var baseRows = db.Query($"""
                    SELECT part_id, after_qty FROM stock_logs
                    WHERE id IN (
                        SELECT MAX(id) FROM stock_logs
                        WHERE part_id IN ({idList}) AND created_at < ?
                        GROUP BY part_id
                    )
                    """, startStr);

                var lastOfDay = new Dictionary<(long, string), int>();
                foreach (var r in logs) lastOfDay[(r.Long("part_id"), r.Str("d"))] = r.Int("after_qty");
                var baseline = new Dictionary<long, int>();
                foreach (var r in baseRows) baseline[r.Long("part_id")] = r.Int("after_qty");

                // 每个配件的逐日收盘库存（无流水则沿用前一日；期初未知则留空）
                var perPart = new Dictionary<long, List<int?>>();
                foreach (var pid in targets)
                {
                    int? cur = baseline.TryGetValue(pid, out var b) ? b : null;
                    var pts = new List<int?>(span);
                    foreach (var key in dateKeys)
                    {
                        if (lastOfDay.TryGetValue((pid, key), out var v)) cur = v;
                        pts.Add(cur);
                    }
                    perPart[pid] = pts;
                }

                if (mode == "part")
                {
                    foreach (var pid in targets)
                        series.Add(new
                        {
                            key = "p" + pid,
                            name = partName.TryGetValue(pid, out var n) ? n : ("配件 #" + pid),
                            kind = "part",
                            points = perPart[pid],
                        });
                }
                else
                {
                    foreach (var c in catRows)
                    {
                        var cid = c.Long("id");
                        if (selCats.Count > 0)
                        {
                            if (!selCats.Contains(cid)) continue;
                        }
                        else if (excluded.Contains(cid)) continue;
                        var members = targets.Where(pid => partCat[pid] == cid).ToList();
                        if (members.Count == 0) continue;
                        var sum = new List<int?>(span);
                        for (var i = 0; i < span; i++)
                        {
                            var has = false;
                            var total = 0;
                            foreach (var pid in members)
                            {
                                var v = perPart[pid][i];
                                if (v.HasValue) { total += v.Value; has = true; }
                            }
                            sum.Add(has ? total : null);
                        }
                        series.Add(new
                        {
                            key = "c" + cid,
                            name = c.Str("name"),
                            kind = "cat",
                            points = sum,
                        });
                    }
                }
            }

            return H.Ok(new
            {
                dates = dateKeys,
                mode,
                unmanagedCount = unmanaged.Count,
                excludedCats = excluded.OrderBy(x => x).ToArray(),
                series,
                parts = partRows.Select(r => new
                {
                    id = r.Long("id"),
                    name = r.Str("name"),
                    active = r.Bool("active"),
                    stock = r.Int("stock"),
                    categoryId = r.Long("category_id"),
                    unmanaged = unmanaged.Contains(r.Long("id")),
                }),
                categories = catRows.Select(r => new { id = r.Long("id"), name = r.Str("name") }),
            });
        });

        // 保存「不参与统计」的分类：只影响库存曲线的按分类默认视图与汇总口径
        app.MapPost("/api/stock/trend/excluded", (Dictionary<string, string> body, HttpContext ctx, Db db) =>
        {
            var deny = ctx.Guard("settings.write");
            if (deny != null) return deny;

            var raw = body.TryGetValue("cats", out var v) ? (v ?? "") : "";
            var valid = db.Query("SELECT id FROM categories").Select(r => r.Long("id")).ToHashSet();
            var ids = raw.Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries)
                .Select(s => long.TryParse(s, out var x) ? x : 0)
                .Where(x => x > 0 && valid.Contains(x))
                .Distinct().OrderBy(x => x).ToList();
            var value = string.Join(",", ids);

            var before = db.First("SELECT value FROM settings WHERE key = 'trend_excluded_cats'")?.Str("value") ?? "";
            db.Execute("INSERT INTO settings(key,value) VALUES('trend_excluded_cats',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", value);
            if (before != value)
                Audit.Log(db, ctx, "设置库存曲线统计口径", "不参与统计的分类", new { before, after = value });

            return H.Ok(new { excludedCats = ids });
        });

        app.MapPut("/api/parts/{id:long}/toggle", (long id, HttpContext ctx, Db db) =>
        {
            var deny = ctx.Guard("parts.write");
            if (deny != null) return deny;
            var part = db.First("SELECT * FROM parts WHERE id = ?", id);
            if (part == null) return H.Fail("配件不存在", 404);
            var before = part.Bool("active");
            var after = !before;
            db.Execute("UPDATE parts SET active = ?, updated_at = ? WHERE id = ?", after ? 1 : 0, Database.Now, id);
            Audit.LogDiff(db, ctx, after ? "启用配件" : "停用配件", part.Str("name"),
                before: new Dictionary<string, object?> { ["active"] = before, ["name"] = part.Str("name"), ["code"] = part.Str("code") },
                after: new Dictionary<string, object?> { ["active"] = after, ["name"] = part.Str("name"), ["code"] = part.Str("code") },
                labels: new[] { "active=启用状态", "name=名称", "code=编码" });
            return H.Ok(new { active = after });
        });

        // ── 联网查找规格候选（用户手动触发） ────────────────────
        app.MapPost("/api/parts/{id:long}/lookup-spec", (long id, string? name, string? code, HttpContext ctx, Db db,
            Microsoft.Extensions.Caching.Memory.IMemoryCache cache) =>
        {
            var deny = ctx.Guard("parts.read");
            if (deny != null) return deny;

            // 优先用 URL query 的 name/code（新建配件时 id=0，数据库里还没记录）
            var partName = (name ?? "").Trim();
            var partCode = (code ?? "").Trim();
            if (partName.Length == 0 && id > 0)
            {
                var part = db.First("SELECT name, code FROM parts WHERE id = ?", id);
                if (part == null) return H.Fail("配件不存在", 404);
                partName = part.Str("name").Trim();
                partCode = part.Str("code").Trim();
            }
            if (partName.Length == 0) return H.Fail("配件名称为空，无法查找");

            // 同名配件 24 小时内走缓存：既省抓取时间，也避免频繁访问搜索引擎被封 IP
            var cacheKey = "spec:" + partName.ToLowerInvariant() + "\u0001" + partCode.ToLowerInvariant();
            if (cache.TryGetValue(cacheKey, out List<SpecLookup.Candidate>? cached) && cached != null)
                return H.Ok(new { count = cached.Count, candidates = cached, cached = true });

            try
            {
                var candidates = SpecLookup.Lookup(partName, partCode);
                cache.Set(cacheKey, candidates, TimeSpan.FromHours(24));
                return H.Ok(new { count = candidates.Count, candidates, cached = false });
            }
            catch (Exception ex)
            {
                return H.Fail("联网查找失败：" + ex.Message, 502);
            }
        });
    }

    private static List<string> SplitLine(string line)
    {
        // 兼容逗号 / 制表符 / 中文逗号；支持双引号包裹、引号内可含分隔符（"名称,含逗号"）
        var sep = line.Contains('\t') ? '\t' : (line.Contains('，') ? '，' : ',');
        var result = new List<string>();
        var buf = new System.Text.StringBuilder();
        var inQuotes = false;
        for (var i = 0; i < line.Length; i++)
        {
            var ch = line[i];
            if (inQuotes)
            {
                if (ch == '"')
                {
                    if (i + 1 < line.Length && line[i + 1] == '"') { buf.Append('"'); i++; }
                    else inQuotes = false;
                }
                else buf.Append(ch);
            }
            else if (ch == '"') inQuotes = true;
            else if (ch == sep) { result.Add(buf.ToString().Trim()); buf.Clear(); }
            else buf.Append(ch);
        }
        result.Add(buf.ToString().Trim());
        return result;
    }
}
