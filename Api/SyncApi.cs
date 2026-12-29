using System.Net;
using System.Text.Json;
using QuoteSystem.Data;
using QuoteSystem.Services;

namespace QuoteSystem.Api;

public record JstItem(string? SkuId, string? Name, string? Spec, string? Category, double? PurchasePrice, double? Qty, string? ProductCode);
public record JstSyncReq(bool? DryRun, List<JstItem>? Items);
public record PendingBindReq(long PartId, string? Sku);
public record PendingCreateReq(long CategoryId, string? Name, string? Spec, double Cost, string? Sku);

/// <summary>
/// 聚水潭网页数据同步：由本机脚本（sync/jst-sync.js）抓取商品列表后调用。
/// 只同步单件商品的「采购价」与库存数量，不处理组合装、不使用成本价。
/// </summary>
public static class SyncApi
{
    public static void MapSync(this WebApplication app)
    {
        // 前端手动触发同步：写入一个 trigger 时间戳，Edge 扩展后台轮询到后立刻执行
        app.MapPost("/api/sync/trigger", (HttpContext ctx, Db db) =>
        {
            var deny = ctx.Guard("parts.write");
            if (deny != null) return deny;
            db.Execute("""
                INSERT INTO settings(key,value) VALUES('sync_trigger_at',?)
                ON CONFLICT(key) DO UPDATE SET value=excluded.value
                """, Database.Now);
            return H.Ok(new { triggeredAt = Database.Now });
        });

        // Edge 扩展后台轮询：返回最近一次手动触发时间
        app.MapGet("/api/sync/trigger", (HttpContext ctx, Db db) =>
        {
            var row = db.First("SELECT value FROM settings WHERE key = 'sync_trigger_at'");
            // 兼容早版本没有 trigger 的情况：返回 jst_last_sync 兜底
            var fallback = db.First("SELECT value FROM settings WHERE key = 'jst_last_sync'");
            return H.Ok(new
            {
                triggerAt = row?.Str("value") ?? "",
                lastSyncAt = fallback?.Str("value") ?? "",
            });
        });

        app.MapPost("/api/sync/jst", (JstSyncReq req, HttpContext ctx, Db db) =>
        {
            if (!IsLocal(ctx)) return H.Fail("仅允许本机调用同步接口", 403);

            var items = req.Items ?? new List<JstItem>();
            if (items.Count == 0) return H.Fail("没有可同步的商品");
            if (items.Count > 10000) return H.Fail("单次同步商品过多");

            return H.Ok(Run(db, ctx, items, req.DryRun ?? true));
        });

        // ── 待匹配工作台 ──────────────────────────────────────
        app.MapGet("/api/sync/pending", (HttpContext ctx, Db db) =>
        {
            var deny = ctx.Guard("parts.read");
            if (deny != null) return deny;

            var rows = db.Query("""
                SELECT id, kind, sku, bind_sku, name, category, candidates, run_at
                FROM sync_pending
                ORDER BY CASE kind WHEN 'ambiguous' THEN 0 ELSE 1 END, id
                """);
            return H.Ok(new
            {
                updatedAt = rows.Count > 0 ? rows[0].Str("run_at") : "",
                items = rows.Select(r => new
                {
                    id = r.Long("id"),
                    kind = r.Str("kind"),
                    sku = r.Str("sku"),
                    bindSku = r.Str("bind_sku"),
                    name = r.Str("name"),
                    category = r.Str("category"),
                    candidates = r.Str("candidates"),
                }),
            });
        });

        // 绑定到已有配件：把配件编码改成聚水潭编码
        app.MapPost("/api/sync/pending/{id:long}/bind", (long id, PendingBindReq req, HttpContext ctx, Db db) =>
        {
            var deny = ctx.Guard("parts.write");
            if (deny != null) return deny;

            var item = FindPending(db, id, req.Sku);
            if (item == null) return H.Fail("待匹配项不存在", 404);

            var part = db.First("SELECT id, code, name FROM parts WHERE id = ? AND active = 1", req.PartId);
            if (part == null) return H.Fail("配件不存在或已停用");

            var code = item.Str("sku").Trim();
            var sku = item.Str("bind_sku").Trim();
            if (sku.Length == 0) sku = code;
            if (sku.Length == 0) return H.Fail("聚水潭编码为空，无法绑定");

            var dup = db.First("SELECT name FROM parts WHERE active = 1 AND code = ? AND id <> ?", sku, req.PartId);
            if (dup != null) return H.Fail($"编码 {sku} 已被「{dup.Str("name")}」占用");

            // 一个配件只对应一个聚水潭商品：换绑时解除该配件上的旧绑定，避免两个 SKU 互相覆盖
            var oldBinds = db.Query("SELECT sku FROM sync_bindings WHERE part_id = ? AND sku <> ?", req.PartId, sku)
                .Select(r => r.Str("sku")).ToList();

            db.Tx(() =>
            {
                db.Execute("UPDATE parts SET code = ?, updated_at = ? WHERE id = ?", sku, Database.Now, req.PartId);
                db.Execute("DELETE FROM sync_bindings WHERE part_id = ? AND sku <> ?", req.PartId, sku);
                db.Execute("""
                    INSERT INTO sync_bindings(sku, part_id, created_at) VALUES(?,?,?)
                    ON CONFLICT(sku) DO UPDATE SET part_id = excluded.part_id, created_at = excluded.created_at
                    """, sku, req.PartId, Database.Now);
                // 绑定成功即表示该编码需要同步，清掉历史忽略记录，避免以后一直被跳过
                db.Execute("DELETE FROM sync_ignores WHERE sku = ?", sku);
                db.Execute("DELETE FROM sync_pending WHERE id = ?", item.Long("id"));
            });
            var bindChanges = new List<object>
            {
                Audit.DiffItem("code", "编码", part.Str("code"), sku),
                Audit.DiffItem("商品编码", "商品编码", null, code)
            };
            if (oldBinds.Count > 0)
                bindChanges.Add(Audit.DiffItem("unbind", "解除旧绑定", string.Join("、", oldBinds), sku));
            Audit.Log(db, ctx, "绑定聚水潭编码", part.Str("name"), new
            {
                snapshot = "diff",
                changes = bindChanges
            });
            return H.Ok(new { ok = true });
        });

        // 按聚水潭商品新建配件
        app.MapPost("/api/sync/pending/{id:long}/create", (long id, PendingCreateReq req, HttpContext ctx, Db db) =>
        {
            var deny = ctx.Guard("parts.write");
            if (deny != null) return deny;
            if (req.CategoryId <= 0) return H.Fail("请选择配件分类");

            var item = FindPending(db, id, req.Sku);
            if (item == null) return H.Fail("待匹配项不存在", 404);

            var displaySku = item.Str("sku").Trim();
            var sku = item.Str("bind_sku").Trim();
            if (sku.Length == 0) sku = displaySku;
            var name = (req.Name ?? "").Trim();
            if (name.Length == 0) name = item.Str("name").Trim();
            if (name.Length == 0) return H.Fail("配件名称不能为空");

            var dup = db.First("SELECT name FROM parts WHERE active = 1 AND code = ?", sku);
            if (sku.Length > 0 && dup != null) return H.Fail($"编码 {sku} 已被「{dup.Str("name")}」占用");

            var newId = db.Tx(() =>
            {
                var pid = db.Insert("""
                    INSERT INTO parts(category_id,code,name,spec,cost,stock,active,note,updated_at)
                    VALUES(?,?,?,?,?,0,1,'',?)
                    """, req.CategoryId, sku, name, (req.Spec ?? "").Trim(), req.Cost, Database.Now);
                if (sku.Length > 0)
                    db.Execute("""
                        INSERT INTO sync_bindings(sku, part_id, created_at) VALUES(?,?,?)
                        ON CONFLICT(sku) DO UPDATE SET part_id = excluded.part_id, created_at = excluded.created_at
                        """, sku, pid, Database.Now);
                // 由待匹配新建的配件同样要同步，清掉历史忽略记录
                db.Execute("DELETE FROM sync_ignores WHERE sku = ?", sku);
                db.Execute("DELETE FROM sync_pending WHERE id = ?", item.Long("id"));
                return pid;
            });
            Audit.Log(db, ctx, "同步新建配件", name, new
            {
                snapshot = "diff",
                changes = new[]
                {
                    Audit.DiffItem("聚水潭编码", "聚水潭编码", null, sku),
                    Audit.DiffItem("商品编码", "商品编码", null, displaySku),
                    Audit.DiffItem("分类ID", "分类ID", null, req.CategoryId),
                    Audit.DiffItem("采购价", "采购价", null, req.Cost)
                }
            });
            return H.Ok(new { id = newId });
        });

        // 忽略该条（下次同步仍会重新出现，直到聚水潭侧修正或建立对应关系）
        app.MapDelete("/api/sync/pending/{id:long}", (long id, string? sku, HttpContext ctx, Db db) =>
        {
            var deny = ctx.Guard("parts.write");
            if (deny != null) return deny;
            var item = FindPending(db, id, sku);
            if (item != null)
            {
                var ignoreKey = item.Str("bind_sku").Trim();
                if (ignoreKey.Length == 0) ignoreKey = item.Str("sku").Trim();
                db.Tx(() =>
                {
                    if (ignoreKey.Length > 0)
                        db.Execute("INSERT OR IGNORE INTO sync_ignores(sku, created_at) VALUES(?, ?)", ignoreKey, Database.Now);
                    db.Execute("DELETE FROM sync_pending WHERE id = ?", item.Long("id"));
                });
                Audit.Log(db, ctx, "忽略待匹配", item.Str("name"), new
                {
                    snapshot = "info",
                    sku = ignoreKey,
                    bind_sku = item.Str("sku"),
                    bind_code = item.Str("bind_sku"),
                    note = "已加入忽略列表，以后同步不会再出现"
                });
            }
            return H.Ok();
        });
    }

    private static bool IsLocal(HttpContext ctx)
        => ctx.Connection.RemoteIpAddress is { } ip && IPAddress.IsLoopback(ip);

    private sealed record Part(long Id, long CategoryId, string Category, string Code, string Name, string Spec, double Cost, int Stock);
    private sealed record PriceChange(long PartId, string PartCode, string PartName, double OldPrice, double NewPrice, string SkuId);
    private sealed record StockChange(long PartId, string PartCode, string PartName, int OldStock, int NewStock, string SkuId);
    private sealed record CodeChange(long PartId, string PartName, string OldCode, string NewCode);
    private sealed record SpecChange(long PartId, string PartCode, string PartName, string OldSpec, string NewSpec);
    private sealed record CategoryChange(long PartId, string PartName, long OldCategoryId, string OldCategory, long NewCategoryId, string NewCategory, string SkuId);

    private static object Run(Db db, HttpContext ctx, List<JstItem> items, bool dryRun)
    {
        var parts = db.Query("""
            SELECT p.id, p.category_id, c.name AS category, p.code, p.name, p.spec, p.cost, p.stock
            FROM parts p JOIN categories c ON c.id = p.category_id
            WHERE p.active = 1
            """).Select(r => new Part(
                r.Long("id"), r.Long("category_id"), r.Str("category"), r.Str("code"), r.Str("name"), r.Str("spec"),
                r.Num("cost"), r.Int("stock"))).ToList();

        // 聚水潭 category（归一化）→ 本系统 category_id
        var catMap = BuildCategoryMap(db);

        var byCode = new Dictionary<string, Part>(StringComparer.Ordinal);
        var byName = new Dictionary<string, List<Part>>(StringComparer.Ordinal);
        foreach (var p in parts)
        {
            var codeKey = NormCode(p.Code);
            if (codeKey.Length > 0 && !byCode.ContainsKey(codeKey)) byCode[codeKey] = p;

            foreach (var key in new[] { NormText(p.Name), NormText(p.Spec) })
            {
                if (key.Length < 2) continue;
                if (!byName.TryGetValue(key, out var list)) byName[key] = list = new List<Part>();
                if (!list.Contains(p)) list.Add(p);
            }
        }

        var claimed = new HashSet<long>();

        // 已忽略的聚水潭 SKU：不再参与匹配，也不会反复出现在待匹配里
        var ignored = new HashSet<string>(
            db.Query("SELECT sku FROM sync_ignores").Select(r => r.Str("sku").Trim()),
            StringComparer.Ordinal);

        // 人工绑定关系：聚水潭唯一 SKU → 配件，优先级最高，避免名称差异导致下次同步又出现
        var partsById = parts.ToDictionary(p => p.Id);
        var byBinding = new Dictionary<string, Part>(StringComparer.Ordinal);
        foreach (var r in db.Query("""
            SELECT b.sku, b.part_id FROM sync_bindings b
            JOIN parts p ON p.id = b.part_id AND p.active = 1
            """))
        {
            var bindKey = r.Str("sku").Trim();
            if (bindKey.Length > 0 && partsById.TryGetValue(r.Long("part_id"), out var boundPart))
                byBinding[bindKey] = boundPart;
        }

        // 一个配件只对应一个聚水潭商品：记录每个配件当前绑定的 SKU，
        // 用于拦截「未绑定的商品抢占已绑定配件」。
        // 历史数据可能有同一个配件多条绑定，优先认与配件编码一致的那条。
        var boundSkuOf = new Dictionary<long, string>();
        foreach (var (bindSku, boundPart) in byBinding)
        {
            if (!boundSkuOf.TryGetValue(boundPart.Id, out var existSku)) boundSkuOf[boundPart.Id] = bindSku;
            else if (existSku != boundPart.Code && bindSku == boundPart.Code) boundSkuOf[boundPart.Id] = bindSku;
        }
        var priceChanges = new List<PriceChange>();
        var stockChanges = new List<StockChange>();
        var codeChanges = new List<CodeChange>();
        var specChanges = new List<SpecChange>();
        var categoryChanges = new List<CategoryChange>();
        var matchedBindings = new List<(string Sku, long PartId)>();
        var unmatched = new List<object>();
        var ambiguous = new List<object>();
        var noPrice = new List<object>();
        var nonSingle = new List<object>();
        var unchanged = 0;
        var matched = 0;
        // 待匹配工作台：记录本次没对上/有冲突的商品，供配件库页面处理
        // BindSku 用聚水潭唯一 SKU 编码（同系列商品常共用商品编码，不能用它绑定）
        var pending = new List<(string Kind, string Sku, string BindSku, string Name, string Category, string Candidates)>();
        var diag = new List<object>();
        var seenItems = new HashSet<string>(StringComparer.Ordinal);

        foreach (var item in items)
        {
            var sku = (item.SkuId ?? "").Trim();
            var code = (item.ProductCode ?? "").Trim();
            if (code.Length == 0) code = sku;
            var name = (item.Name ?? "").Trim();
            if (sku.Length == 0 && code.Length == 0 && name.Length == 0) continue;

            // 门户和后台上报的数据可能重复：同一 SKU 只处理一次，避免第一个占用了配件、
            // 第二个被判为「已被其它编码占用」而反复出现在待匹配里
            var itemKey = sku.Length > 0 ? "s:" + sku : "c:" + code + "\u0001" + name;
            if (!seenItems.Add(itemKey)) continue;

            if ((sku.Length > 0 && ignored.Contains(sku)) || (code.Length > 0 && ignored.Contains(code)))
                continue;

            // 母盘不参与同步与待匹配
            if (name.Contains("母盘", StringComparison.Ordinal)
                || (item.Category ?? "").Contains("母盘", StringComparison.Ordinal))
                continue;

            // 带「测试」的物料也跳过
            if (name.Contains("测试", StringComparison.Ordinal)
                || (item.Category ?? "").Contains("测试", StringComparison.Ordinal)
                || sku.Contains("测试", StringComparison.Ordinal)
                || code.Contains("测试", StringComparison.Ordinal))
                continue;

            // 整机/测试机不是单件，按需求不记录（聚水潭里整机编码以 ZJ 开头）
            if (name.Contains("整机", StringComparison.Ordinal)
                || name.Contains("测试机", StringComparison.Ordinal)
                || code.StartsWith("ZJ", StringComparison.OrdinalIgnoreCase)
                || sku.StartsWith("ZJ", StringComparison.OrdinalIgnoreCase))
            {
                nonSingle.Add(new { skuId = code, name });
                continue;
            }

            Part? part;
            List<Part> candidates;
            var isBound = false;
            if (sku.Length > 0 && byBinding.TryGetValue(sku, out var bound))
            {
                part = bound;
                candidates = new List<Part>();
                isBound = true;
            }
            else
            {
                (part, candidates) = Match(item, parts, byCode, byName);
            }
            if (part == null)
            {
                diag.Add(new { skuId = sku, productCode = code, name, qty = item.Qty, partId = (long?)null, partCode = "", partName = "" });
                var pendingSku = code.Length > 0 ? code : sku;
                var bindSku = sku.Length > 0 ? sku : pendingSku;
                if (candidates.Count > 0)
                {
                    var why = sku.Length > 0
                        ? $"聚水潭款式编码 {sku} 与配件编码不一致，未自动写入"
                        : "聚水潭没有款式编码，未自动写入";
                    var hint = why + "：" + string.Join(" / ", candidates.Select(c => c.Code + " " + c.Name));
                    ambiguous.Add(new { skuId = code, name, candidates = new[] { hint } });
                    pending.Add(("ambiguous", pendingSku, bindSku, name, item.Category ?? "", hint));
                }
                else
                {
                    unmatched.Add(new { skuId = code, name, category = item.Category ?? "" });
                    pending.Add(("unmatched", pendingSku, bindSku, name, item.Category ?? "", ""));
                }
                continue;
            }

            // 该配件已被另一个聚水潭 SKU 绑定：这条商品不能把它抢走，
            // 否则会拿别的商品的库存覆盖它，还会把配件编码改掉。
            var claimKey = sku.Length > 0 ? sku : code;
            if (!isBound && claimKey.Length > 0
                && boundSkuOf.TryGetValue(part.Id, out var ownerSku) && ownerSku != claimKey)
            {
                var occupiedBy = part.Code + " " + part.Name + "（已被聚水潭编码 " + ownerSku + " 绑定）";
                ambiguous.Add(new { skuId = code, name, candidates = new[] { occupiedBy } });
                pending.Add(("ambiguous", code.Length > 0 ? code : sku, claimKey, name, item.Category ?? "", occupiedBy));
                continue;
            }

            if (!claimed.Add(part.Id))
            {
                // 同一商品在门户/后台各上报一次，或是已绑定的 SKU：配件已被自己占用，直接忽略
                if (isBound || (sku.Length > 0 && NormCode(sku) == NormCode(part.Code))) continue;

                var occupied = part.Code + " " + part.Name + "（已被其它编码占用）";
                ambiguous.Add(new { skuId = code, name, candidates = new[] { occupied } });
                pending.Add(("ambiguous", code.Length > 0 ? code : sku, sku.Length > 0 ? sku : code, name, item.Category ?? "", occupied));
                continue;
            }
            matched++;
            var jstCategoryRaw = (item.Category ?? "").Trim();
            var jstCatId = jstCategoryRaw.Length > 0 ? LookupCategory(catMap, jstCategoryRaw) : (long?)null;
            var catChanged = jstCatId.HasValue && jstCatId.Value > 0 && jstCatId.Value != part.CategoryId;
            diag.Add(new {
                skuId = sku, productCode = code, name, qty = item.Qty,
                partId = (long?)part.Id, partCode = part.Code, partName = part.Name,
                jst_category = item.Category ?? "", cur_category = part.Category,
            });

            // 编码以聚水潭为准：匹配成功后把配件编码校正为唯一 SKU，并固化绑定关系
            var canonical = sku.Length > 0 ? sku : code;
            if (canonical.Length > 0 && !string.Equals(part.Code, canonical, StringComparison.Ordinal))
            {
                var clash = db.First("SELECT id FROM parts WHERE code = ? AND id <> ? AND active = 1", canonical, part.Id);
                if (clash == null) codeChanges.Add(new CodeChange(part.Id, part.Name, part.Code, canonical));
            }
            if (sku.Length > 0) matchedBindings.Add((sku, part.Id));

            // 分类以聚水潭为准：聚水潭返回的 Category 归一化后查到 category_id，
            // 与配件当前分类不一致时标记待变更（空 category 或找不到映射时跳过，不乱改）
            if (catChanged && jstCatId.HasValue)
            {
                var newCat = catMap.FirstOrDefault(kv => kv.Value == jstCatId.Value).Key ?? part.Category;
                categoryChanges.Add(new CategoryChange(part.Id, part.Name,
                    part.CategoryId, part.Category,
                    jstCatId.Value, newCat,
                    code));
            }

            var newPrice = item.PurchasePrice is { } pp && pp > 0 ? Math.Round(pp, 2) : (double?)null;
            // 实际库存可能为负数（订单占有数超过现货），负数也必须同步。
            var newStock = item.Qty is { } q ? (int)Math.Round(q) : (int?)null;

            if (newPrice == null)
                noPrice.Add(new { skuId = code, name, partCode = part.Code, partName = part.Name, note = "无采购价，仅同步库存" });

            var priceChanged = newPrice is { } np && Math.Abs(np - part.Cost) >= 0.005;
            var stockChanged = newStock is { } ns && ns != part.Stock;

            // 规格首次填空：聚水潭有 spec 且配件当前 spec 为空时自动补上，
            // 避免覆盖用户已经手动编辑过的规格
            var jstSpec = (item.Spec ?? "").Trim();
            var curSpec = (part.Spec ?? "").Trim();
            var specFilled = jstSpec.Length > 0 && curSpec.Length == 0;

            if (priceChanged)
                priceChanges.Add(new PriceChange(part.Id, part.Code, part.Name, part.Cost, newPrice!.Value, code));
            if (stockChanged)
                stockChanges.Add(new StockChange(part.Id, part.Code, part.Name, part.Stock, newStock!.Value, code));
            if (specFilled)
                specChanges.Add(new SpecChange(part.Id, part.Code, part.Name, curSpec, jstSpec));
            if (!priceChanged && !stockChanged && !specFilled && !catChanged) unchanged++;
        }

        // 每次同步（含预览）都刷新待匹配列表，方便在配件库里逐条处理
        SavePending(db, pending);

        try
        {
            var logDir = Path.Combine(AppContext.BaseDirectory, "logs");
            Directory.CreateDirectory(logDir);
            File.WriteAllText(Path.Combine(logDir, "jst-last-sync.json"),
                JsonSerializer.Serialize(diag, new JsonSerializerOptions
                {
                    WriteIndented = true,
                    Encoder = System.Text.Encodings.Web.JavaScriptEncoder.UnsafeRelaxedJsonEscaping,
                }));
        }
        catch { /* 诊断日志失败不影响同步 */ }

        if (!dryRun)
        {
            db.Tx(() =>
            {
                foreach (var c in categoryChanges)
                    db.Execute("UPDATE parts SET category_id = ?, updated_at = ? WHERE id = ?",
                        c.NewCategoryId, Database.Now, c.PartId);

                foreach (var c in codeChanges)
                    db.Execute("UPDATE parts SET code = ?, updated_at = ? WHERE id = ?",
                        c.NewCode, Database.Now, c.PartId);

                foreach (var b in matchedBindings)
                    db.Execute("""
                        INSERT INTO sync_bindings(sku, part_id, created_at) VALUES(?,?,?)
                        ON CONFLICT(sku) DO UPDATE SET part_id = excluded.part_id, created_at = excluded.created_at
                        """, b.Sku, b.PartId, Database.Now);

                foreach (var c in priceChanges)
                    db.Execute("UPDATE parts SET cost = ?, updated_at = ? WHERE id = ?",
                        c.NewPrice, Database.Now, c.PartId);

                foreach (var c in stockChanges)
                {
                    db.Execute("UPDATE parts SET stock = ?, updated_at = ? WHERE id = ?",
                        c.NewStock, Database.Now, c.PartId);
                    db.Insert("""
                        INSERT INTO stock_logs(part_id,part_name,delta,before_qty,after_qty,reason,user_name,created_at)
                        VALUES(?,?,?,?,?,?,?,?)
                        """,
                        c.PartId, c.PartName, c.NewStock - c.OldStock,
                        c.OldStock, c.NewStock, "聚水潭同步", "聚水潭同步", Database.Now);
                }

                foreach (var c in specChanges)
                    db.Execute("UPDATE parts SET spec = ?, updated_at = ? WHERE id = ?",
                        c.NewSpec, Database.Now, c.PartId);
            });

            // audit_logs 只存摘要计数，详细字段级 diff 另存到 logs/jst-last-sync.json
            // （那条 JSON 本来就是为运维排查准备的，audit 不该膨胀到每条 30+ 行）
            Audit.Log(db, ctx, "聚水潭同步", "采购价/库存/分类", new
            {
                snapshot = "info",
                summary = $"共更新 {categoryChanges.Count + codeChanges.Count + priceChanges.Count + stockChanges.Count} 项",
                category_changes = categoryChanges.Count,
                code_changes = codeChanges.Count,
                price_changes = priceChanges.Count,
                stock_changes = stockChanges.Count,
                unmatched = unmatched.Count,
            }, new UserInfo(0, "jst-sync", "聚水潭同步", "system"));
        }

        return new
        {
            dryRun,
            total = items.Count,
            matched,
            unchanged,
            categoryChangedCount = categoryChanges.Count,
            priceChangedCount = priceChanges.Count,
            stockChangedCount = stockChanges.Count,
            codeChangedCount = codeChanges.Count,
            specFilledCount = specChanges.Count,
            categoryChanges,
            codeChanges,
            priceChanges,
            stockChanges,
            specChanges,
            noPrice,
            nonSingle,
            unmatched,
            ambiguous,
        };
    }

    private static Dictionary<string, object?>? FindPending(Db db, long id, string? sku)
    {
        var row = db.First("SELECT id, sku, bind_sku FROM sync_pending WHERE id = ?", id);
        if (row != null) return row;
        // 页面可能停留在上一次同步结果，行 ID 已变化：按聚水潭编码兜底
        if (!string.IsNullOrWhiteSpace(sku))
            return db.First("SELECT id, sku, bind_sku FROM sync_pending WHERE sku = ? OR bind_sku = ? ORDER BY id LIMIT 1",
                sku.Trim(), sku.Trim());
        return null;
    }

    private static void SavePending(Db db, List<(string Kind, string Sku, string BindSku, string Name, string Category, string Candidates)> rows)
    {
        db.Tx(() =>
        {
            var now = Database.Now;
            var existing = db.Query("SELECT id, kind, sku, name FROM sync_pending");
            var byKey = new Dictionary<string, long>(StringComparer.Ordinal);
            foreach (var e in existing)
                byKey[e.Str("kind") + "\u0001" + e.Str("sku") + "\u0001" + e.Str("name")] = e.Long("id");

            var keep = new HashSet<long>();
            var seen = new HashSet<string>(StringComparer.Ordinal);
            foreach (var r in rows)
            {
                var key = r.Kind + "\u0001" + r.Sku + "\u0001" + r.Name;
                if (!seen.Add(key)) continue;

                // 同一商品保留原行 ID，避免已打开的页面绑定时报「待匹配项不存在」
                if (byKey.TryGetValue(key, out var oldId))
                {
                    db.Execute("UPDATE sync_pending SET bind_sku = ?, category = ?, candidates = ?, run_at = ? WHERE id = ?",
                        r.BindSku, r.Category, r.Candidates, now, oldId);
                    keep.Add(oldId);
                }
                else
                {
                    keep.Add(db.Insert(
                        "INSERT INTO sync_pending(kind,sku,bind_sku,name,category,candidates,run_at) VALUES(?,?,?,?,?,?,?)",
                        r.Kind, r.Sku, r.BindSku, r.Name, r.Category, r.Candidates, now));
                }
            }

            foreach (var e in existing)
                if (!keep.Contains(e.Long("id"))) db.Execute("DELETE FROM sync_pending WHERE id = ?", e.Long("id"));

            db.Execute("""
                INSERT INTO settings(key,value) VALUES('jst_last_sync',?)
                ON CONFLICT(key) DO UPDATE SET value=excluded.value
                """, now);
        });
    }

    /// <summary>
    /// 匹配规则：只认聚水潭「款式编码」。
    /// 款式编码与配件编码（归一化后）一致才算同一件，名称只做二次确认；
    /// 款式编码不一致时一律不自动写入，只给名称相近的候选供人工确认，
    /// 避免「有品牌的内存条」被无品牌的同型号商品静默覆盖。
    /// </summary>
    private static (Part? Part, List<Part> Candidates) Match(
        JstItem item,
        List<Part> parts,
        Dictionary<string, Part> byCode,
        Dictionary<string, List<Part>> byName)
    {
        var sku = (item.SkuId ?? "").Trim();
        var names = new[] { item.Name, item.Spec }
            .Select(NormText)
            .Where(x => x.Length >= 2)
            .Distinct()
            .ToArray();

        // 1) 款式编码命中配件编码
        var skuKey = NormCode(sku);
        if (skuKey.Length > 0 && byCode.TryGetValue(skuKey, out var hit))
        {
            // 编码对上但名称明显不是同一件（如内部 CPU-5 与聚水潭 CPU-5）：交人工确认
            return NameAgrees(names, hit) ? (hit, new List<Part>()) : (null, new List<Part> { hit });
        }

        // 2) 款式编码没命中：只给候选线索，绝不自动写入
        return (null, SuggestCandidates(names, parts, byName));
    }

    /// <summary>按名称给出候选配件（只用于人工确认提示，不参与自动匹配）。</summary>
    private static List<Part> SuggestCandidates(string[] names, List<Part> parts, Dictionary<string, List<Part>> byName)
    {
        var hits = new List<Part>();
        foreach (var n in names)
            if (byName.TryGetValue(n, out var list))
                foreach (var p in list)
                    if (!hits.Contains(p)) hits.Add(p);

        if (hits.Count == 0)
        {
            foreach (var p in parts)
            {
                var pn = NormText(p.Name);
                if (pn.Length < 3) continue;
                if (names.Any(n => n.Contains(pn, StringComparison.Ordinal) || pn.Contains(n, StringComparison.Ordinal)))
                    hits.Add(p);
            }
        }
        return hits.Take(6).ToList();
    }

    /// <summary>编码命中后，再用名称确认是否为同一件（名称缺失时以编码为准）。</summary>
    private static bool NameAgrees(string[] names, Part part)
    {
        if (names.Length == 0) return true;
        var pn = NormText(part.Name);
        if (pn.Length == 0) return true;
        foreach (var n in names)
        {
            if (n == pn) return true;
            if (pn.Length >= 3 && n.Length >= 3
                && (n.Contains(pn, StringComparison.Ordinal) || pn.Contains(n, StringComparison.Ordinal))) return true;
        }
        return false;
    }

    /// <summary>归一化编码：全小写，非字母数字视为分隔，数字段去掉前导零。</summary>
    private static string NormCode(string code)
    {
        var groups = new List<string>();
        var buf = "";
        foreach (var ch in (code ?? "").ToLowerInvariant())
        {
            if (char.IsLetterOrDigit(ch)) buf += ch;
            else if (buf.Length > 0) { groups.Add(buf); buf = ""; }
        }
        if (buf.Length > 0) groups.Add(buf);

        return string.Join("-", groups.Select(g =>
            g.All(char.IsDigit) ? g.TrimStart('0').PadLeft(1, '0') : g));
    }

    private static string NormText(string? text)
        => new((text ?? "").ToLowerInvariant().Where(char.IsLetterOrDigit).ToArray());

    private static string CatKey(string? category)
    {
        var t = NormText(category);
        // 层级路径（如 "电脑整机/显卡"、"电脑配件/CPU 风扇"）：先按 / 或 - 切，对每段判断
        // 取第一个命中我们分类库的段；全部没命中时，退到整串 NormText
        foreach (var seg in (category ?? "").Split('/', '\\', '-'))
        {
            var s = NormText(seg);
            if (s.Length == 0) continue;
            // 硬编码别名（聚水潭实际分类名与我们分类名不一致时）
            if (s.Contains("cpu") || s.Contains("处理器")) return "cpu";
            if (s.Contains("内存") || s.Contains("memory") || s.Contains("ram")) return "内存";
            if (s.Contains("主板") || s.Contains("mb") || s.Contains("mainboard")) return "主板";
            if (s.Contains("显卡") || s.Contains("gpu") || s.Contains("video") || s.Contains("显示卡")) return "显卡";
            if (s.Contains("硬盘") || s.Contains("ssd") || s.Contains("hdd") || s.Contains("存储")) return "硬盘";
            if (s.Contains("散热") || s.Contains("风扇") || s.Contains("冷")) return "散热器";
            if (s.Contains("电源") || s.Contains("psu") || s.Contains("power")) return "电源";
            if (s.Contains("机箱") || s.Contains("case")) return "机箱";
            if (s.Contains("显示") || s.Contains("monitor") || s.Contains("屏幕")) return "显示器";
            if (s.Contains("赠品") || s.Contains("礼品") || s.Contains("other") || s.Contains("其它")) return "赠品";
            if (s.Contains("配件")) { /* "电脑配件" 是层级前缀，不是具体分类，跳过 */ continue; }
            if (s.Contains("整机")) { continue; }
        }
        return t;
    }

    /// <summary>把 categories 表加载出来，key = 归一化后的名称，value = category_id</summary>
    private static Dictionary<string, long> BuildCategoryMap(Db db)
    {
        var map = new Dictionary<string, long>(StringComparer.Ordinal);
        foreach (var r in db.Query("SELECT id, name, code FROM categories"))
        {
            var id = r.Long("id");
            var name = r.Str("name").Trim();
            var code = r.Str("code").Trim();
            if (name.Length > 0) map[NormText(name)] = id;
            if (code.Length > 0) map[NormText(code)] = id;
            // 额外注入别名（避免聚水潭别名对不上我们的分类名）
            if (name.Contains("CPU") || name.Contains("处理器")) map["cpu"] = id;
            if (name.Contains("内存")) { map["内存"] = id; map["ram"] = id; }
            if (name.Contains("主板")) map["mb"] = id;
            if (name.Contains("显卡")) { map["gpu"] = id; map["显卡"] = id; }
            if (name.Contains("硬盘")) { map["ssd"] = id; map["hdd"] = id; map["硬盘"] = id; }
            if (name.Contains("散热")) { map["散热"] = id; map["风扇"] = id; }
            if (name.Contains("电源")) map["psu"] = id;
            if (name.Contains("机箱")) map["case"] = id;
            if (name.Contains("显示")) { map["显示器"] = id; map["monitor"] = id; map["显示"] = id; }
            if (name.Contains("赠品")) { map["赠品"] = id; map["other"] = id; map["其它"] = id; }
        }
        return map;
    }

    /// <summary>给定聚水潭原始 category 文本，返回我们 categories 表里的 category_id；找不到返回 null。</summary>
    private static long? LookupCategory(Dictionary<string, long> catMap, string jstRaw)
    {
        if (string.IsNullOrWhiteSpace(jstRaw)) return null;
        var key = CatKey(jstRaw);
        if (catMap.TryGetValue(key, out var id)) return id;
        // 兜底：层级路径逐段查
        foreach (var seg in jstRaw.Split('/', '\\', '-'))
        {
            var s = NormText(seg);
            if (s.Length > 0 && catMap.TryGetValue(s, out id)) return id;
        }
        return null;
    }
}
