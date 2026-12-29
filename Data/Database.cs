using QuoteSystem.Services;

namespace QuoteSystem.Data;

public static class Database
{
    public static string Now => DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss");

    public static void Init(Db db)
    {
        db.Exec("""
            CREATE TABLE IF NOT EXISTS settings(
                key   TEXT PRIMARY KEY,
                value TEXT NOT NULL DEFAULT ''
            );

            CREATE TABLE IF NOT EXISTS users(
                id            INTEGER PRIMARY KEY AUTOINCREMENT,
                username      TEXT NOT NULL UNIQUE,
                display_name  TEXT NOT NULL DEFAULT '',
                password_hash TEXT NOT NULL,
                role          TEXT NOT NULL DEFAULT 'sales',
                active        INTEGER NOT NULL DEFAULT 1,
                created_at    TEXT NOT NULL DEFAULT ''
            );

            CREATE TABLE IF NOT EXISTS sessions(
                token      TEXT PRIMARY KEY,
                user_id    INTEGER NOT NULL,
                created_at TEXT NOT NULL,
                expires_at TEXT NOT NULL
            );

            -- 账号级权限覆盖：有记录 = 按 perms 里的权限（可为空串表示全部关闭），
            -- 无记录 = 沿用角色默认权限。只有管理员能改。
            CREATE TABLE IF NOT EXISTS user_permissions(
                user_id INTEGER PRIMARY KEY,
                perms   TEXT NOT NULL DEFAULT ''
            );

            CREATE TABLE IF NOT EXISTS categories(
                id   INTEGER PRIMARY KEY AUTOINCREMENT,
                name TEXT NOT NULL,
                code TEXT NOT NULL DEFAULT '',
                sort INTEGER NOT NULL DEFAULT 0
            );

            CREATE TABLE IF NOT EXISTS parts(
                id          INTEGER PRIMARY KEY AUTOINCREMENT,
                category_id INTEGER NOT NULL,
                code        TEXT NOT NULL DEFAULT '',
                name        TEXT NOT NULL,
                spec        TEXT NOT NULL DEFAULT '',
                cost        REAL NOT NULL DEFAULT 0,
                stock       INTEGER NOT NULL DEFAULT 0,
                active      INTEGER NOT NULL DEFAULT 1,
                note        TEXT NOT NULL DEFAULT '',
                updated_at  TEXT NOT NULL DEFAULT ''
            );

            CREATE TABLE IF NOT EXISTS configs(
                id           INTEGER PRIMARY KEY AUTOINCREMENT,
                code         TEXT NOT NULL DEFAULT '',
                name         TEXT NOT NULL,
                sell_price   REAL NOT NULL DEFAULT 0,
                gift_cost    REAL,
                dropship_fee REAL,
                note         TEXT NOT NULL DEFAULT '',
                active       INTEGER NOT NULL DEFAULT 1,
                created_at   TEXT NOT NULL DEFAULT '',
                updated_at   TEXT NOT NULL DEFAULT ''
            );

            CREATE TABLE IF NOT EXISTS config_items(
                id        INTEGER PRIMARY KEY AUTOINCREMENT,
                config_id INTEGER NOT NULL,
                part_id   INTEGER NOT NULL,
                qty       INTEGER NOT NULL DEFAULT 1,
                sort      INTEGER NOT NULL DEFAULT 0
            );

            CREATE TABLE IF NOT EXISTS custom_slots(
                slot         INTEGER PRIMARY KEY,
                name         TEXT NOT NULL DEFAULT '',
                sell_price   REAL NOT NULL DEFAULT 0,
                gift_cost    REAL,
                dropship_fee REAL,
                cells_json   TEXT NOT NULL DEFAULT '[]',
                updated_by   TEXT NOT NULL DEFAULT '',
                updated_at   TEXT NOT NULL DEFAULT ''
            );

            CREATE TABLE IF NOT EXISTS stock_logs(
                id         INTEGER PRIMARY KEY AUTOINCREMENT,
                part_id    INTEGER NOT NULL,
                part_name  TEXT NOT NULL DEFAULT '',
                delta      INTEGER NOT NULL DEFAULT 0,
                before_qty INTEGER NOT NULL DEFAULT 0,
                after_qty  INTEGER NOT NULL DEFAULT 0,
                reason     TEXT NOT NULL DEFAULT '',
                user_name  TEXT NOT NULL DEFAULT '',
                created_at TEXT NOT NULL DEFAULT ''
            );

            CREATE TABLE IF NOT EXISTS audit_logs(
                id           INTEGER PRIMARY KEY AUTOINCREMENT,
                user_id      INTEGER NOT NULL DEFAULT 0,
                username     TEXT NOT NULL DEFAULT '',
                display_name TEXT NOT NULL DEFAULT '',
                role         TEXT NOT NULL DEFAULT '',
                action       TEXT NOT NULL DEFAULT '',
                target       TEXT NOT NULL DEFAULT '',
                detail       TEXT NOT NULL DEFAULT '',
                ip           TEXT NOT NULL DEFAULT '',
                created_at   TEXT NOT NULL DEFAULT ''
            );

            CREATE TABLE IF NOT EXISTS sync_pending(
                id         INTEGER PRIMARY KEY AUTOINCREMENT,
                kind       TEXT NOT NULL DEFAULT 'unmatched',
                sku        TEXT NOT NULL DEFAULT '',
                bind_sku   TEXT NOT NULL DEFAULT '',
                name       TEXT NOT NULL DEFAULT '',
                category   TEXT NOT NULL DEFAULT '',
                candidates TEXT NOT NULL DEFAULT '',
                run_at     TEXT NOT NULL DEFAULT ''
            );

            CREATE TABLE IF NOT EXISTS sync_bindings(
                sku        TEXT PRIMARY KEY,
                part_id    INTEGER NOT NULL,
                created_at TEXT NOT NULL DEFAULT ''
            );

            CREATE TABLE IF NOT EXISTS sync_ignores(
                sku        TEXT PRIMARY KEY,
                created_at TEXT NOT NULL DEFAULT ''
            );

            CREATE INDEX IF NOT EXISTS idx_parts_cat   ON parts(category_id);
            CREATE INDEX IF NOT EXISTS idx_items_cfg   ON config_items(config_id);
            CREATE INDEX IF NOT EXISTS idx_stock_part  ON stock_logs(part_id);
            CREATE INDEX IF NOT EXISTS idx_audit_time  ON audit_logs(id);
            """);

        SettingsService.EnsureDefaults(db);

        // 旧库升级：待匹配行补充唯一的聚水潭 SKU 编码（绑定配件时使用）
        try { db.Exec("ALTER TABLE sync_pending ADD COLUMN bind_sku TEXT NOT NULL DEFAULT ''"); } catch { /* 已存在 */ }
        // 旧库升级：分类独立库存预警阈值（NULL 表示"用全局默认 low_stock_threshold"）
        try { db.Exec("ALTER TABLE categories ADD COLUMN low_stock_threshold INTEGER NULL"); } catch { /* 已存在 */ }

        // 确保默认游客账号存在（老库升级也会触发：只在不存在时创建，幂等）
        var guest = db.First("SELECT id FROM users WHERE username = 'guest'");
        if (guest == null)
        {
            db.Insert("INSERT INTO users(username,display_name,password_hash,role,active,created_at) VALUES(?,?,?,?,1,?)",
                "guest", "外部游客", QuoteSystem.Services.Password.Hash("guest123"),
                QuoteSystem.Services.Roles.Guest, Now);
        }

        // 日志表只增不减：启动时裁剪，只保留最近 20000 条，避免库文件长期膨胀
        db.Exec("""
            DELETE FROM audit_logs WHERE id NOT IN (SELECT id FROM audit_logs ORDER BY id DESC LIMIT 20000);
            DELETE FROM stock_logs WHERE id NOT IN (SELECT id FROM stock_logs ORDER BY id DESC LIMIT 20000);
            DELETE FROM sessions   WHERE expires_at < datetime('now', 'localtime');
            """);

        var count = db.First("SELECT COUNT(*) AS c FROM parts")!.Long("c");
        if (count == 0) Seed(db);
    }

    private static void Seed(Db db)
    {
        db.Tx(() =>
        {
            var now = Now;

            // 分类
            var categories = new (string Name, string Code)[]
            {
                ("CPU", "CPU"), ("主板", "MB"), ("内存", "RAM"), ("硬盘", "SSD"), ("显卡", "GPU"),
                ("散热器", "COOL"), ("电源", "PSU"), ("机箱", "CASE"), ("显示器", "MON"), ("其他", "OTH"),
            };
            var catId = new Dictionary<string, long>();
            for (var i = 0; i < categories.Length; i++)
            {
                var id = db.Insert("INSERT INTO categories(name,code,sort) VALUES(?,?,?)",
                    categories[i].Name, categories[i].Code, i + 1);
                catId[categories[i].Name] = id;
            }

            // 配件（分类, 名称, 规格, 成本, 库存）
            var parts = new (string Cat, string Name, string Spec, double Cost, int Stock)[]
            {
                ("CPU", "i3-2120", "双核四线程", 13, 58),
                ("CPU", "i5-3470", "四核四线程", 58, 77),
                ("CPU", "i7-3770", "四核八线程", 230, 42),
                ("CPU", "i7-6700", "四核八线程", 245, 1),
                ("CPU", "i7-4790", "四核八线程", 290, 11),
                ("CPU", "E5-2666V3", "十核二十线程", 118, 2),
                ("CPU", "E5-2673V3", "十二核二十四线程", 40, 24),
                ("CPU", "E5-2696V3", "十八核三十六线程", 195, 2),

                ("主板", "昂讯-B75", "DDR3", 105, 115),
                ("主板", "昂迅-X99", "DDR4", 210, 0),
                ("主板", "昂迅-H311", "DDR4", 225, 12),
                ("主板", "昂迅-B85", "DDR3", 148, 32),
                ("主板", "昂迅-X99-XD3", "DDR4 双通道", 199, 96),

                ("内存", "8G-DDR3通用条", "8G 1600", 65, 51),
                ("内存", "16G-DDR3专条", "16G 1600", 119.1, 14),
                ("内存", "16G-DDR3服务条", "16G 1600 ECC", 115, 8),
                ("内存", "无内存", "—", 0, 0),

                ("硬盘", "西数500G机械", "500G HDD", 53, 41),
                ("硬盘", "西数1TB机械", "1TB HDD", 195, 42),
                ("硬盘", "华漫云128G", "128G SSD", 88, 36),
                ("硬盘", "256G固态", "256G SSD", 158, 43),
                ("硬盘", "512G固态", "512G SSD", 300, 2),
                ("硬盘", "至龙512G", "512G SSD", 280, 13),
                ("硬盘", "无硬盘", "—", 0, 0),

                ("显卡", "核显", "集成显卡", 0, 9999),
                ("显卡", "RX580", "8G", 680, 6),
                ("显卡", "GTX1030-2G", "2G", 300, 5),
                ("显卡", "40HX-8G", "8G", 500, 2),
                ("显卡", "VEGA-8G", "8G", 0, 0),
                ("显卡", "5700XT-8G", "8G", 829, 1),
                ("显卡", "30HX-6G", "6G", 360, 2),
                ("显卡", "RX590-8G", "8G", 690, 1),
                ("显卡", "无显卡", "—", 0, 0),

                ("散热器", "K150S", "下压式", 17, 151),
                ("散热器", "K460S-1155", "塔式", 27, 61),
                ("散热器", "K460S-2011", "塔式", 27, 46),
                ("散热器", "原装下压", "原装", 0, 9999),

                ("电源", "230W", "额定230W", 61, 130),
                ("电源", "400W", "额定400W", 96, 32),
                ("电源", "500W", "额定500W", 115, 20),

                ("机箱", "AOC-CB111B", "中塔", 45, 31),
            };

            var partId = new Dictionary<string, long>();
            var seq = new Dictionary<string, int>();
            foreach (var p in parts)
            {
                var prefix = categories.First(c => c.Name == p.Cat).Code;
                seq[prefix] = seq.TryGetValue(prefix, out var n) ? n + 1 : 1;
                var code = $"{prefix}-{seq[prefix]:D3}";
                var id = db.Insert(
                    "INSERT INTO parts(category_id,code,name,spec,cost,stock,active,note,updated_at) VALUES(?,?,?,?,?,?,1,'',?)",
                    catId[p.Cat], code, p.Name, p.Spec, p.Cost, p.Stock, now);
                partId[p.Name] = id;
            }

            // 8 套配置模板
            var configs = new (string Code, string Name, double Price, string Note, (string Part, int Qty)[] Items)[]
            {
                ("C01", "套一 · 办公入门", 899, "i3 办公主机",
                    new[] { ("i3-2120", 1), ("昂讯-B75", 1), ("8G-DDR3通用条", 1), ("华漫云128G", 1), ("西数500G机械", 1), ("核显", 1), ("230W", 1), ("K150S", 1), ("AOC-CB111B", 1) }),
                ("C02", "套二 · 办公升级", 1288, "i5 办公主机",
                    new[] { ("i5-3470", 1), ("昂讯-B75", 1), ("8G-DDR3通用条", 1), ("华漫云128G", 1), ("西数500G机械", 1), ("核显", 1), ("230W", 1), ("K150S", 1), ("AOC-CB111B", 1) }),
                ("C03", "套三 · 办公高配", 1588, "i7-3770 + 16G",
                    new[] { ("i7-3770", 1), ("昂讯-B75", 1), ("8G-DDR3通用条", 2), ("华漫云128G", 1), ("西数500G机械", 1), ("核显", 1), ("230W", 1), ("K150S", 1), ("AOC-CB111B", 1) }),
                ("C04", "套四 · 家用办公", 1888, "i7-3770 + 256G + 400W",
                    new[] { ("i7-3770", 1), ("昂讯-B75", 1), ("8G-DDR3通用条", 2), ("256G固态", 1), ("西数500G机械", 1), ("核显", 1), ("400W", 1), ("K150S", 1), ("AOC-CB111B", 1) }),
                ("C05", "套五 · 至强双通道", 2288, "E5-2673V3 + 32G + 1030",
                    new[] { ("E5-2673V3", 1), ("昂迅-X99-XD3", 1), ("16G-DDR3服务条", 2), ("256G固态", 1), ("西数500G机械", 1), ("GTX1030-2G", 1), ("400W", 1), ("K460S-2011", 1), ("AOC-CB111B", 1) }),
                ("C06", "套六 · 至强四通道", 2688, "E5-2673V3 + 64G",
                    new[] { ("E5-2673V3", 1), ("昂迅-X99-XD3", 1), ("16G-DDR3服务条", 4), ("256G固态", 1), ("西数500G机械", 1), ("GTX1030-2G", 1), ("400W", 1), ("K460S-2011", 1), ("AOC-CB111B", 1) }),
                ("C07", "套七 · 游戏入门", 3088, "i7-4790 + 40HX",
                    new[] { ("i7-4790", 1), ("昂迅-H311", 1), ("16G-DDR3专条", 2), ("256G固态", 1), ("西数1TB机械", 1), ("40HX-8G", 1), ("500W", 1), ("K460S-1155", 1), ("AOC-CB111B", 1) }),
                ("C08", "套八 · 游戏进阶", 3688, "i7-4790 + RX580",
                    new[] { ("i7-4790", 1), ("昂迅-H311", 1), ("16G-DDR3专条", 2), ("至龙512G", 1), ("西数1TB机械", 1), ("RX580", 1), ("500W", 1), ("K460S-1155", 1), ("AOC-CB111B", 1) }),
            };

            foreach (var cfg in configs)
            {
                var cfgId = db.Insert(
                    "INSERT INTO configs(code,name,sell_price,gift_cost,dropship_fee,note,active,created_at,updated_at) VALUES(?,?,?,NULL,NULL,?,1,?,?)",
                    cfg.Code, cfg.Name, cfg.Price, cfg.Note, now, now);
                var sort = 0;
                foreach (var item in cfg.Items)
                {
                    if (!partId.TryGetValue(item.Part, out var pid)) continue;
                    db.Insert("INSERT INTO config_items(config_id,part_id,qty,sort) VALUES(?,?,?,?)",
                        cfgId, pid, item.Qty, sort++);
                }
            }

            // 默认管理员：admin / admin123
            db.Insert("INSERT INTO users(username,display_name,password_hash,role,active,created_at) VALUES(?,?,?,?,1,?)",
                "admin", "系统管理员", Password.Hash("admin123"), "admin", now);
        });
    }

}
