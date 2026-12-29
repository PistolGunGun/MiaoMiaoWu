using System.Text;
using System.Text.RegularExpressions;

namespace QuoteSystem.Services;

/// <summary>
/// 联网搜索配件规格候选。
/// 策略：cn.bing.com 搜 "{name} {code} 规格参数"，从 snippet 里提特征短语；
/// 如果命中太平洋电脑网 / 中关村在线 等规格站的详情页，进一步抓参数表。
/// </summary>
public static partial class SpecLookup
{
    private static readonly HttpClient _hc = new(new SocketsHttpHandler
    {
        PooledConnectionLifetime = TimeSpan.FromMinutes(5),
        ConnectTimeout = TimeSpan.FromSeconds(8),
    })
    {
        Timeout = TimeSpan.FromSeconds(15),
        DefaultRequestHeaders =
        {
            { "User-Agent", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36" },
            { "Accept-Language", "zh-CN,zh;q=0.9" },
            { "Accept", "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8" },
        }
    };

    private static readonly Regex SnippetRe = new(
        @"<li class=""b_algo""[\s\S]*?<p[^>]*>([\s\S]*?)</p>",
        RegexOptions.Compiled | RegexOptions.IgnoreCase);

    private static readonly Regex CleanTagRe = new("<[^>]+>",
        RegexOptions.Compiled);

    private static readonly Regex ScriptBlockRe = new(
        @"<script[\s\S]*?</script>",
        RegexOptions.Compiled | RegexOptions.IgnoreCase);

    private static readonly Regex StyleBlockRe = new(
        @"<style[\s\S]*?</style>",
        RegexOptions.Compiled | RegexOptions.IgnoreCase);

    private static readonly Regex JsUrlRe = new(
        @"""((?:https?|ftp):\\?/\\?/[^""\\]+(?:pconline\.com\.cn|zol\.com\.cn|it168\.com)[^""\\]*)""",
        RegexOptions.Compiled | RegexOptions.IgnoreCase);

    private static readonly string[] SpecKeywords =
    {
        "规格", "参数", "核心", "插槽", "频率", "容量", "接口", "接口类型",
        "电压", "功率", "尺寸", "重量", "材质", "颜色", "分辨率", "刷新率",
        "亮度", "对比度", "响应时间", "制程", "线程", "缓存", "TDP", "风扇",
        "端口", "供电", "主芯片组", "主板板型", "内存类型", "内存插槽",
    };

    public record Candidate(string Spec, string Source, string Snippet);

    public static List<Candidate> Lookup(string name, string code)
    {
        var query = BuildQuery(name, code);
        var results = new List<Candidate>();
        var seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);

        // 主爬：cn.bing.com（但 Intel/AMD 官网 SEO 强经常盖过规格站，所以 Baidu 作 fallback）
        var html = FetchHtml($"https://cn.bing.com/search?q={Uri.EscapeDataString(query)}");
        if (html == null) return new List<Candidate>();

        // 1. 直接从 snippet 里提短特征短语
        CollectFromSnippets(html, results, seen);

        // 2. 尝试命中规格站详情页
        var detailLinks = ExtractDetailLinks(html).Take(2).ToList();

        // 如果 cn.bing.com 完全没返回规格站链接（常见：Intel CPU 被官网盖过），切 Baidu
        if (detailLinks.Count == 0 && results.Count == 0)
        {
            html = FetchHtml($"https://www.baidu.com/s?wd={Uri.EscapeDataString(query)}");
            if (html != null)
            {
                CollectFromSnippets(html, results, seen);
                detailLinks = ExtractDetailLinks(html).Take(2).ToList();
            }
        }

        // 3. 爬规格站详情页的参数表
        foreach (var link in detailLinks)
        {
            try
            {
                var detailHtml = FetchHtml(link.Url);
                if (detailHtml == null) continue;

                // 从详情页里抠规格表
                foreach (var kv in ExtractParamTable(detailHtml))
                {
                    if (!seen.Add(kv)) continue;
                    results.Add(new Candidate(kv, link.Source + " 参数表", ""));
                    if (results.Count >= 8) break;
                }
            }
            catch { /* 单个详情页失败不影响其他 */ }
            if (results.Count >= 8) break;
        }

        // 去重 + 按质量排序（含越多规格关键词排越前）
        results = results
            .GroupBy(r => r.Spec, StringComparer.OrdinalIgnoreCase)
            .Select(g => g.First())
            .OrderByDescending(r => Score(r.Spec))
            .Take(5)
            .ToList();

        return results;
    }

    private static void CollectFromSnippets(string html, List<Candidate> results, HashSet<string> seen)
    {
        // 第一优先级：Bing 的 b_algo 结构（最精准，不会抓到噪音）
        bool bingHit = false;
        foreach (Match m in SnippetRe.Matches(html))
        {
            bingHit = true;
            var raw = CleanTagRe.Replace(m.Groups[1].Value, "").Trim();
            raw = System.Net.WebUtility.HtmlDecode(raw);
            if (raw.Length < 15) continue;

            var srcGuess = GuessSource(m.Groups[0].Value);
            foreach (var chip in ExtractSpecChips(raw))
            {
                if (!seen.Add(chip)) continue;
                results.Add(new Candidate(chip, srcGuess, Truncate(raw, 120)));
                if (results.Count >= 10) return;
            }
        }

        // 第二优先级：通用文本段提取（覆盖 Baidu、搜狗、360 等非 Bing 搜索结果）
        if (!bingHit || results.Count < 3)
        {
            CollectFromPlainText(html, results, seen);
        }
    }

    /// <summary>通用 snippet 提取：清理 HTML → 切段 → 找含规格特征的段</summary>
    private static void CollectFromPlainText(string html, List<Candidate> results, HashSet<string> seen)
    {
        // 去掉 script/style 块，防止 JS 变量和 CSS 噪音
        var clean = ScriptBlockRe.Replace(html, " ");
        clean = StyleBlockRe.Replace(clean, " ");
        clean = CleanTagRe.Replace(clean, " ");
        clean = System.Net.WebUtility.HtmlDecode(clean);

        // 清除 URL 编码片段（Baidu/Google 搜索结果里大量 %E9%87%91 这种）
        clean = Regex.Replace(clean, "%[0-9a-fA-F]{2}", " ", RegexOptions.Compiled);

        // 折叠空白
        clean = Regex.Replace(clean, @"\s+", " ").Trim();

        if (clean.Length < 30) return;

        // 页面框架噪音关键词（含这些的句子直接跳过）
        var noiseWords = new[]
        {
            "跳至内容", "自适应缩放", "辅助功能", "打开链接", "条结果",
            "国内版", "国际版", "时间不限", "学术", "词典", "航班",
            "在新选项卡", "反馈", "菜单", "登录", "注册", "首页",
            "浏览器", "下载", "App Store", "应用商店", "工具",
            "图片", "视频", "地图", "更多", "网页", "全部",
            "newmap", "bd_page_type", "resourceid", "AppleWebKit",
            "Mozilla", "Chrome", "Safari", "Gecko", "Trident",
        };

        // 按中文标点/换行切段；英文句点只有后面跟空白时才切，
        // 否则会把 "4.60 GHz" 切成 "4" 和 "60 GHz"，产出 60GHz 这种错误规格
        var sentences = Regex.Split(clean, @"[。！？\n]|\.(?=\s)");
        foreach (var sent in sentences)
        {
            var s = sent.Trim();
            if (s.Length < 15 || s.Length > 300) continue;

            // 含 = 的大概率是 JS 变量/URL 参数段（如 newmap=1&ie=utf-8）
            if (s.Contains('=')) continue;

            // 含 & 且无空格的是 URL query 串
            if (s.Contains('&') && !s.Contains(' ')) continue;

            // 含 JSON 引号的是 script 残留
            if (s.Contains('"') || s.Contains('{') || s.Contains('}') || s.Contains('[')) continue;

            // 噪音检测
            bool isNoise = false;
            foreach (var nw in noiseWords)
                if (s.Contains(nw, StringComparison.Ordinal)) { isNoise = true; break; }
            if (isNoise) continue;

            // 必须含规格特征（数字+单位 或 规格关键词）
            bool hasNumber = Regex.IsMatch(s, @"\d+(?:\.\d+)?\s*(?:核|线程|GHz|MHz|GB|TB|DDR|W|英寸|Hz|rpm|bit|nm|缓存|睿频|主频)",
                RegexOptions.IgnoreCase);
            bool hasKeyword = SpecKeywords.Any(kw => s.Contains(kw, StringComparison.Ordinal));
            if (!hasNumber && !hasKeyword) continue;

            foreach (var chip in ExtractSpecChips(s))
            {
                if (!seen.Add(chip)) continue;
                results.Add(new Candidate(chip, "搜索结果", Truncate(s, 120)));
                if (results.Count >= 10) return;
            }
        }
    }

    // ─── 内部 ──────────────────────────────────────────────────────────

    private static string BuildQuery(string name, string code)
    {
        // cn.bing.com 不认 OR site:，加"太平洋/中关村在线"能把规格站推到前 5 条
        var core = code.Length > 0 ? $"{name} {code}" : name;
        return $"{core} 太平洋 中关村在线 参数";
    }

    static SpecLookup()
    {
        // .NET Core 默认只带 UTF-8/Unicode，注册后才能解析 GBK/GB2312 的中文规格页
        Encoding.RegisterProvider(CodePagesEncodingProvider.Instance);
    }

    private static string? FetchHtml(string url)
    {
        try
        {
            using var cts = new CancellationTokenSource(TimeSpan.FromSeconds(12));
            var resp = _hc.GetAsync(url, cts.Token).GetAwaiter().GetResult();
            if (!resp.IsSuccessStatusCode) return null;
            var bytes = resp.Content.ReadAsByteArrayAsync().GetAwaiter().GetResult();

            // 1) 优先用响应头里的 charset
            var charset = resp.Content.Headers.ContentType?.CharSet;
            if (!string.IsNullOrWhiteSpace(charset))
            {
                var decoded = TryDecode(bytes, charset.Trim('"', '\'', ' '));
                if (decoded != null) return decoded;
            }

            // 2) 没有 charset 时从 HTML 头部 <meta charset> 嗅探（中关村/太平洋部分页面是 GBK）
            var head = Encoding.ASCII.GetString(bytes, 0, Math.Min(bytes.Length, 4096));
            var mm = Regex.Match(head, @"charset\s*=\s*[""']?\s*([A-Za-z0-9_\-]+)", RegexOptions.IgnoreCase);
            if (mm.Success)
            {
                var decoded = TryDecode(bytes, mm.Groups[1].Value);
                if (decoded != null) return decoded;
            }

            // 3) 兜底 UTF-8
            return Encoding.UTF8.GetString(bytes);
        }
        catch
        {
            return null;
        }
    }

    private static string? TryDecode(byte[] bytes, string charset)
    {
        try { return Encoding.GetEncoding(charset).GetString(bytes); }
        catch { return null; }
    }

    /// <summary>从 snippet 里抽短特征短语（≤25 字符，纯特征不要上下文）</summary>
    private static IEnumerable<string> ExtractSpecChips(string snippet)
    {
        var chips = new List<string>();

        // 模板 1：数字+核/线程/代/线程数（CPU）
        foreach (Match m in Regex.Matches(snippet, @"\d+\s*核\s*\d+\s*线程"))
            chips.Add(m.Value.Replace(" ", ""));
        foreach (Match m in Regex.Matches(snippet, @"\d+\s*核\s*\d+\s*线程数"))
            chips.Add(m.Value.Replace(" ", "").Replace("线程数", "线程"));
        foreach (Match m in Regex.Matches(snippet, @"\d+\s*核"))
            chips.Add(m.Value.Replace(" ", ""));
        foreach (Match m in Regex.Matches(snippet, @"\d+\s*线程"))
            chips.Add(m.Value.Replace(" ", ""));

        // 模板 2：频率
        foreach (Match m in Regex.Matches(snippet, @"\d+(?:\.\d+)?\s*GHz", RegexOptions.IgnoreCase))
            chips.Add(m.Value.Replace(" ", ""));
        foreach (Match m in Regex.Matches(snippet, @"\d+\s*MHz", RegexOptions.IgnoreCase))
            chips.Add(m.Value.Replace(" ", ""));

        // 模板 3：内存/硬盘 容量+类型
        foreach (Match m in Regex.Matches(snippet, @"DDR\d(?:\s*\d+\s*MHz)?"))
            chips.Add(m.Value.Replace(" ", ""));
        foreach (Match m in Regex.Matches(snippet, @"\d+(?:\.\d+)?\s*GB(?:\s*DDR\d)?"))
            chips.Add(Regex.Replace(m.Value, @"\s+", " "));
        foreach (Match m in Regex.Matches(snippet, @"\d+(?:\.\d+)?\s*TB\s*\d*\s*rpm", RegexOptions.IgnoreCase))
            chips.Add(m.Value.Replace(" ", ""));
        foreach (Match m in Regex.Matches(snippet, @"\d+(?:\.\d+)?\s*TB\s*(?:HDD|SSD)", RegexOptions.IgnoreCase))
            chips.Add(m.Value.Replace(" ", ""));

        // 模板 4：主板规格
        foreach (Match m in Regex.Matches(snippet, @"(?:ATX|Micro\s*ATX|Mini\s*ITX|ITX)", RegexOptions.IgnoreCase))
            chips.Add(m.Value.Replace(" ", ""));
        foreach (Match m in Regex.Matches(snippet, @"(?:B|Z|H|A)\d{3}"))
            chips.Add(m.Value);
        foreach (Match m in Regex.Matches(snippet, @"LGA\s*\d{4}", RegexOptions.IgnoreCase))
            chips.Add(m.Value.Replace(" ", ""));
        foreach (Match m in Regex.Matches(snippet, @"AM\s*\d+"))
            chips.Add(m.Value.Replace(" ", ""));

        // 模板 5：显卡芯片
        foreach (Match m in Regex.Matches(snippet, @"RTX\s*\d{4}", RegexOptions.IgnoreCase))
            chips.Add(m.Value.Replace(" ", ""));
        foreach (Match m in Regex.Matches(snippet, @"GTX\s*\d{4}", RegexOptions.IgnoreCase))
            chips.Add(m.Value.Replace(" ", ""));
        foreach (Match m in Regex.Matches(snippet, @"GDDR\d(?:\s*\d+\s*bit)?"))
            chips.Add(m.Value.Replace(" ", ""));

        // 模板 6：显示器
        foreach (Match m in Regex.Matches(snippet, @"\d+\s*英寸"))
            chips.Add(m.Value.Replace(" ", ""));
        foreach (Match m in Regex.Matches(snippet, @"\d+\s*Hz", RegexOptions.IgnoreCase))
            chips.Add(m.Value.Replace(" ", ""));

        // 模板 7：电源功率（必须带电源语境，否则 URL 里的 "26w" 会被误当成功率）
        var hasPowerCtx = snippet.Contains("功率", StringComparison.Ordinal)
            || snippet.Contains("额定", StringComparison.Ordinal)
            || snippet.Contains("电源", StringComparison.Ordinal)
            || snippet.Contains("供电", StringComparison.Ordinal);
        if (hasPowerCtx)
            foreach (Match m in Regex.Matches(snippet, @"(?<![A-Za-z0-9])\d{2,4}\s*W(?![A-Za-z0-9])", RegexOptions.IgnoreCase))
                chips.Add(m.Value.Replace(" ", ""));

        // fallback：如果上面一个都没抓到，才走关键词截断；且必须含数字，
        // 避免把 "详细参数_评测" 这类无数字标题当成规格
        if (chips.Count == 0)
        {
            var fallback = ExtractKeywordShort(snippet);
            if (fallback != null && Regex.IsMatch(fallback, @"\d")) chips.Add(fallback);
        }

        // 去重 + 过滤太长
        return chips.Distinct(StringComparer.OrdinalIgnoreCase).Where(c => c.Length >= 2 && c.Length <= 25);
    }

    private static string? ExtractKeywordShort(string snippet)
    {
        foreach (var kw in SpecKeywords)
        {
            var idx = snippet.IndexOf(kw, StringComparison.Ordinal);
            if (idx < 0) continue;
            var start = Math.Max(0, idx - 8);
            while (start < idx && !"，。；：: (（[".Contains(snippet[start])) start++;
            var end = Math.Min(snippet.Length, idx + 18);
            while (end > idx && end < snippet.Length && !"，。；：,; )）]".Contains(snippet[end])) end++;
            var phrase = snippet[start..end].Trim();
            if (phrase.Length >= 3 && phrase.Length <= 25) return phrase;
        }
        return null;
    }

    private static int Score(string spec)
    {
        var s = 0;
        foreach (var kw in SpecKeywords)
            if (spec.Contains(kw, StringComparison.Ordinal)) s++;
        // 含数字/单位（如 "3.2GHz" "16GB" "2200MHz"）加分
        if (Regex.IsMatch(spec, @"\d+(\.\d+)?\s*(GHz|MHz|GB|MB|mm|W|V|A|kg|g|英寸|inch|cm)",
                RegexOptions.IgnoreCase))
            s += 2;
        return s;
    }

    private static string Truncate(string s, int max) =>
        s.Length <= max ? s : s[..max] + "…";

    private static string GuessSource(string snippetHtml)
    {
        foreach (var hint in new[]
                 {
                     ("pconline.com.cn", "太平洋电脑网"),
                     ("zol.com.cn", "中关村在线"),
                     ("it168.com", "IT168"),
                     ("intel.com", "Intel 官网"),
                     ("amd.com", "AMD 官网"),
                     ("jd.com", "京东"),
                     ("taobao.com", "淘宝"),
                 })
        {
            if (snippetHtml.Contains(hint.Item1, StringComparison.OrdinalIgnoreCase))
                return hint.Item2;
        }
        return "必应搜索";
    }

    private static List<(string Url, string Source)> ExtractDetailLinks(string html)
    {
        var list = new List<(string, string)>();
        var seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);

        // 方式 1：标准 <a href="..."> 标签（Bing、Google 等）
        foreach (Match mm in Regex.Matches(html, @"<a href=""(https?://[^""\s]+)""[^>]*>([^<]+)</a>",
                     RegexOptions.Compiled | RegexOptions.IgnoreCase))
        {
            var url = mm.Groups[1].Value;
            if (!IsSpecSiteUrl(url)) continue;
            if (seen.Add(url)) list.Add((url, GuessSource(url)));
            if (list.Count >= 4) return list;
        }

        // 方式 2：JS 数组里的转义 URL（Baidu 等把搜索结果藏在 <script> 块里）
        // 形如 "https:\/\/detail.zol.com.cn\/1441\/1440553\/param.shtml"
        foreach (Match mm in JsUrlRe.Matches(html))
        {
            var raw = mm.Groups[1].Value;
            // 还原 JS 转义：\/ → /
            var url = Regex.Replace(raw, @"\\/", "/");
            if (!IsSpecSiteUrl(url)) continue;
            if (seen.Add(url)) list.Add((url, GuessSource(url)));
            if (list.Count >= 4) return list;
        }

        return list;
    }

    private static bool IsSpecSiteUrl(string url)
    {
        if (url.Contains("/search", StringComparison.OrdinalIgnoreCase)) return false;
        if (url.Contains("/news/", StringComparison.OrdinalIgnoreCase)) return false;
        if (url.Contains("/drive", StringComparison.OrdinalIgnoreCase)) return false;
        return url.Contains("pconline.com.cn", StringComparison.Ordinal)
            || url.Contains("zol.com.cn", StringComparison.Ordinal)
            || url.Contains("it168.com", StringComparison.Ordinal);
    }

    /// <summary>从规格详情页抠参数表：找 <th>参数名</th><td>值</td> 的组合</summary>
    private static List<string> ExtractParamTable(string html)
    {
        var result = new List<string>();

        // 常见：<th>核心数</th><td>8核</td> / <td class="lbl">核心数</td><td class="val">8核</td>
        var pairs = Regex.Matches(html,
            @"<(?:th|td)[^>]*>([^<]{2,12})</(?:th|td)>\s*<(?:td|th)[^>]*>([^<]{2,80})</(?:td|th)>",
            RegexOptions.IgnoreCase | RegexOptions.Singleline);

        var seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        foreach (Match p in pairs)
        {
            var k = CleanTagRe.Replace(p.Groups[1].Value, "").Trim();
            var v = CleanTagRe.Replace(p.Groups[2].Value, "").Trim();
            k = System.Net.WebUtility.HtmlDecode(k);
            v = System.Net.WebUtility.HtmlDecode(v);
            if (k.Length < 2 || v.Length < 2 || v.Length > 25) continue;
            if (!SpecKeywords.Any(kw => k.Contains(kw, StringComparison.Ordinal))) continue;

            if (!seen.Add(v)) continue;
            result.Add(v);
            if (result.Count >= 8) break;
        }
        return result;
    }
}
