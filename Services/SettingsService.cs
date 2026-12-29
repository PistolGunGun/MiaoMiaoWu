using QuoteSystem.Data;

namespace QuoteSystem.Services;

public sealed record SettingMeta(
    string Key,
    string Label,
    string Group,
    string Type,      // percent | money | int | text | bool | textarea | select
    string Default,
    string Help = "",
    string Unit = "",
    string Options = "");   // select 用：value|显示名,value|显示名

public sealed class SettingsService
{
    private readonly Db _db;
    // 原子替换的不可变字典：Reload 时构建新字典再整体赋值，读线程要么看到旧版、要么看到新版，
    // 不会遇到 Clear 到一半的中间状态（普通 Dictionary 并发读写会抛异常或读到坏数据）。
    private volatile Dictionary<string, string> _cache = new(StringComparer.OrdinalIgnoreCase);

    public static readonly List<SettingMeta> Meta = new()
    {
        // ── 计价参数 ──────────────────────────────────────────────
        new("tax_rate",         "税率",           "计价参数", "percent", "0",     "按到手价计提（与配置表口径一致）"),
        new("return_rate",      "退货损耗率",      "计价参数", "percent", "0.075", "按到手价计提，7.5% 填写 0.075"),
        new("return_fixed_loss","退货固定损耗",    "计价参数", "money",   "20",    "每单预留的固定退货损失"),
        new("acquisition_mode", "获客成本方式",    "计价参数", "select",  "fixed", "固定金额：每单固定值；销售额百分比：按到手价占比计提", "", "fixed|固定金额,percent|销售额百分比"),
        new("acquisition_rate", "获客成本占比",    "计价参数", "percent", "0",     "仅「销售额百分比」方式生效，25% 填写 0.25"),
        new("acquisition_cost", "获客成本（固定）", "计价参数", "money",   "500",   "仅「固定金额」方式生效，每单营销获客成本"),
        new("labor_cost",       "人工成本",        "计价参数", "money",   "50",    "装机/客服人工成本"),
        new("platform_rate",    "平台扣点",        "计价参数", "percent", "0.03",  "按到手价计提，3% 填写 0.03"),
        new("gift_price",       "赠品成本",        "计价参数", "money",   "50",    "默认赠品成本，可单套配置覆盖"),
        new("monitor_estimate", "显示器估算成本",  "计价参数", "money",   "100",   "「最终利润（包含显示器）」按此金额扣减，不随显示器实际采购成本变化"),
        new("gift_name",        "赠品名称",        "计价参数", "text",    "五件套", ""),
        new("dropship_fee",     "代发费",          "计价参数", "money",   "85",    "默认代发/散料费用，可单套配置覆盖"),
        new("shipping_fee",     "运费",            "计价参数", "money",   "0",     "计入成本的运费，含运费报价时填写"),

        // ── 报价参数 ──────────────────────────────────────────────
        new("quote_prefix",     "报价单号前缀",    "报价参数", "text",    "BJ",    "单号格式：前缀+日期+序号"),
        new("quote_valid_days", "报价有效期（天）", "报价参数", "int",     "7",     ""),
        new("target_profit",    "目标净利润",      "报价参数", "money",   "300",   "用于反算建议售价"),
        new("quote_footer",     "报价单说明",      "报价参数", "textarea","以上报价含整机装配与测试，不含显示器与外设。", ""),

        // ── 显示与权限 ────────────────────────────────────────────
        new("company_name",     "店铺/公司名称",   "显示与权限", "text",  "装机配置报价", ""),
        new("currency",         "货币符号",        "显示与权限", "text",  "¥",     ""),
        new("allow_sales_discount", "销售可修改到手价", "显示与权限", "bool", "1", "关闭后仅管理员可定价"),
        new("sales_view_stock", "销售可见库存",    "显示与权限", "bool",   "1",     ""),
        new("low_stock_threshold", "低库存预警值", "显示与权限", "int",    "5",     "库存低于该值：配件库高亮、配置表弹窗提醒"),
        // 安全功能默认全关，需要管理员手动打开
        new("allow_user_delete", "允许管理员删除账号", "系统安全", "bool", "0",
            "打开后：账号管理页出现红色「删除」按钮，删除前需验证当前登录密码。默认关闭防止误操作。"),
    };

    public SettingsService(Db db)
    {
        _db = db;
        Reload();
    }

    public static void EnsureDefaults(Db db)
    {
        foreach (var m in Meta)
            db.Execute("INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO NOTHING", m.Key, m.Default);
    }

    public void Reload()
    {
        var next = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        foreach (var m in Meta) next[m.Key] = m.Default;
        foreach (var row in _db.Query("SELECT key,value FROM settings"))
            next[row.Str("key")] = row.Str("value");
        _cache = next; // 整体替换引用（原子），读方不会读到半成品
    }

    public string Get(string key)
    {
        var cache = _cache;
        return cache.TryGetValue(key, out var v) ? v : "";
    }

    public double Num(string key) => double.TryParse(Get(key), out var v) ? v : 0d;

    public int Int(string key) => int.TryParse(Get(key), out var v) ? v : 0;

    public bool Flag(string key) => Get(key) is "1" or "true" or "True" or "on";

    public Dictionary<string, string> All() => new(_cache, StringComparer.OrdinalIgnoreCase);
    public void Save(Dictionary<string, string> values)
    {
        var allowed = Meta.Select(m => m.Key).ToHashSet(StringComparer.OrdinalIgnoreCase);
        _db.Tx(() =>
        {
            foreach (var kv in values)
            {
                if (!allowed.Contains(kv.Key)) continue;
                _db.Execute("INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
                    kv.Key, kv.Value ?? "");
            }
        });
        Reload();
    }
}
