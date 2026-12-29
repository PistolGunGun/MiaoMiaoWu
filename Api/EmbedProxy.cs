using System.Net;

namespace QuoteSystem.Api;

/// <summary>
/// 内嵌独立服务的同源反向代理。
/// 手机通过 cloudflared 隧道访问时只有 443→8080 一条通路，
/// 直接访问 hostname:8000 必然白屏，所以统一收口到主站路径下转发。
/// </summary>
public static class EmbedProxy
{
    private static readonly HttpClient Http = new(new SocketsHttpHandler
    {
        AllowAutoRedirect = false,
        UseCookies = false,
        AutomaticDecompression = DecompressionMethods.None,
        ConnectTimeout = TimeSpan.FromSeconds(5),
        PooledConnectionLifetime = TimeSpan.FromMinutes(5),
    });

    /// <summary>需要改写为前缀路径的文本类型（页面里的绝对路径）。</summary>
    private static readonly string[] RewriteTypes =
    {
        "text/html", "text/css", "application/javascript", "text/javascript", "application/x-javascript"
    };

    private static readonly HashSet<string> SkipRequestHeaders = new(StringComparer.OrdinalIgnoreCase)
    {
        "Host", "Connection", "Keep-Alive", "Transfer-Encoding", "Upgrade",
        "Accept-Encoding", "Content-Length", "Proxy-Connection",
        // 身份头只能由主站注入，浏览器自带的同名头一律丢弃，防止外部伪造
        "X-QS-User-Id", "X-QS-User-Name", "X-QS-User-Role",
        // 转发头不能透传给上游：手机走公网隧道时 cloudflared 会带 X-Forwarded-For，
        // 上游 uvicorn 默认会用它覆盖客户端 IP，导致「来源不是本机」被拒（请通过主站访问）。
        // 子应用只信任本机反代，不需要真实客户端 IP。
        "X-Forwarded-For", "X-Forwarded-Host", "X-Forwarded-Proto", "X-Forwarded-Port",
        "X-Real-IP", "CF-Connecting-IP", "CF-Ray", "Forwarded"
    };

    private static readonly HashSet<string> SkipResponseHeaders = new(StringComparer.OrdinalIgnoreCase)
    {
        "Transfer-Encoding", "Content-Encoding", "Content-Length", "Connection", "Keep-Alive"
    };

    public static void MapEmbedProxy(this WebApplication app)
    {
        MapOne(app, "/gf", 8000, "闲鱼监控", "goofish.read");
        // 发票管理（Vue 3 + FastAPI，监听 127.0.0.1:3490）
        // 前端用 hash 路由 + 相对资源路径（/invoice/#/list、./assets/xxx.js），
        // 所以不需要改写 Location / Origin，也不需要改 body 里的绝对路径；
        // 只需要把登录用户身份注入成请求头，后端据此做「本人/管理员」权限判断。
        MapOne(app, "/invoice", 3490, "发票管理", "invoice.read",
            rewriteLocation: false, rewriteOrigin: false,
            injectIdentity: true, rewriteBody: false);
        // AI助手（飞书机器人管理面板 + DeepSeek 配置，监听 127.0.0.1:8090）
        // 页面用相对路径请求 api/...，无需改写响应体；身份由反代注入请求头，面板据此判定管理员可编辑。
        MapOne(app, "/aibot", 8090, "AI助手", "aibot.read",
            rewriteLocation: false, rewriteOrigin: false,
            injectIdentity: true, rewriteBody: false);

        // 闲鱼监控的实时推送按 location.host 拼成 ws://host/ws，页面内是同源根路径
        app.Map("/ws", (HttpContext ctx) => ForwardWebSocket(ctx, 8000, "/ws"));
    }

    private static void MapOne(WebApplication app, string prefix, int port, string name, string requiredPerm,
        bool rewriteLocation = false, bool rewriteOrigin = false,
        bool injectIdentity = false, bool rewriteBody = true, bool rewriteJson = false, params string[] extraPaths)
    {
        app.Map($"{prefix}/{{**rest}}", (HttpContext ctx, string? rest) =>
            Forward(ctx, prefix, port, name, requiredPerm, rewriteLocation, rewriteOrigin, injectIdentity, rewriteBody, rewriteJson, extraPaths));

        // 让 /gf 也能落到应用根
        app.Map(prefix, (HttpContext ctx) =>
            Forward(ctx, prefix, port, name, requiredPerm, rewriteLocation, rewriteOrigin, injectIdentity, rewriteBody, rewriteJson, extraPaths));
    }

    private static async Task Forward(HttpContext ctx, string prefix, int port, string name, string requiredPerm,
        bool rewriteLocation = false, bool rewriteOrigin = false,
        bool injectIdentity = false, bool rewriteBody = true, bool rewriteJson = false,
        string[]? extraPaths = null)
    {
        // 同源代理必须要求登录：/gf、/invoice、/aibot 不在 /api 前缀下，不经过全局登录中间件的校验，
        // 否则公网隧道（cloudflared）会把内网监控后台直接暴露给匿名访问者。
        // 游客可以查看子应用页面，但只读：非 GET/HEAD 的请求一律拦住，
        // 避免外部人员通过页面上的按钮触发上传、删除、保存等写操作。
        var proxyUser = ctx.Cur();
        if (proxyUser == null)
        {
            ctx.Response.StatusCode = StatusCodes.Status401Unauthorized;
            ctx.Response.ContentType = "text/html; charset=utf-8";
            await ctx.Response.WriteAsync("""
                <!doctype html><meta charset="utf-8">
                <title>无权访问</title>
                <div style="font:15px/1.7 -apple-system,'Segoe UI',sans-serif;color:#1d1d1f;padding:40px 24px;text-align:center">
                  <p style="font-weight:600;font-size:17px;margin:12px 0 6px">无权访问该页面</p>
                  <p style="color:#86868b;margin:0">该页面仅限内部人员使用，请使用内部账号登录后再打开。</p>
                </div>
                """);
            return;
        }
        // 细粒度权限：只有拥有对应 read 权限的账号才能打开子应用
        if (!QuoteSystem.Services.Perm.Can(proxyUser, requiredPerm))
        {
            ctx.Response.StatusCode = StatusCodes.Status403Forbidden;
            ctx.Response.ContentType = "text/html; charset=utf-8";
            await ctx.Response.WriteAsync($"""
                <!doctype html><meta charset="utf-8">
                <title>无权访问</title>
                <div style="font:15px/1.7 -apple-system,'Segoe UI',sans-serif;color:#1d1d1f;padding:40px 24px;text-align:center">
                  <p style="font-weight:600;font-size:17px;margin:12px 0 6px">无权访问「{name}」</p>
                  <p style="color:#86868b;margin:0">您的账号未授予该页面的访问权限，请联系管理员开启。</p>
                </div>
                """);
            return;
        }
        if (proxyUser.Role == QuoteSystem.Services.Roles.Guest
            && !HttpMethods.IsGet(ctx.Request.Method)
            && !HttpMethods.IsHead(ctx.Request.Method))
        {
            ctx.Response.StatusCode = StatusCodes.Status403Forbidden;
            ctx.Response.ContentType = "application/json; charset=utf-8";
            await ctx.Response.WriteAsync("""{"error":"游客账号无权修改"}""");
            return;
        }

        var rest = ctx.Request.RouteValues.TryGetValue("rest", out var r) ? r?.ToString() : null;
        var target = $"http://127.0.0.1:{port}/{(rest ?? "").TrimStart('/')}{ctx.Request.QueryString}";

        using var req = new HttpRequestMessage(new HttpMethod(ctx.Request.Method), target);

        foreach (var header in ctx.Request.Headers)
        {
            if (SkipRequestHeaders.Contains(header.Key)) continue;
            // Django admin 的 CSRF 会比对 Origin 与 Host 是否同源：经代理后外部 Host 是
            // 8080（或隧道域名），与上游 127.0.0.1:3488 不一致会直接 403，
            // 所以把这两个头的 scheme+host 换成上游地址，表单才能正常提交。
            if (rewriteOrigin && header.Key.Equals("Origin", StringComparison.OrdinalIgnoreCase))
            {
                req.Headers.TryAddWithoutValidation("Origin", $"http://127.0.0.1:{port}");
                continue;
            }
            if (rewriteOrigin && header.Key.Equals("Referer", StringComparison.OrdinalIgnoreCase))
            {
                var referer = header.Value.ToString();
                var mark = referer.IndexOf("://", StringComparison.Ordinal);
                if (mark > 0)
                {
                    var slash = referer.IndexOf('/', mark + 3);
                    referer = $"http://127.0.0.1:{port}" + (slash >= 0 ? referer[slash..] : "/");
                }
                req.Headers.TryAddWithoutValidation("Referer", referer);
                continue;
            }
            req.Headers.TryAddWithoutValidation(header.Key, header.Value.ToArray());
        }

        // 注入登录用户身份。发票服务不自己做登录：它只监听 127.0.0.1 并校验来源是回环，
        // 因此这三个头就是它唯一的身份来源，用于「只能看自己上传的 / 管理员看全部」判定。
        if (injectIdentity)
        {
            req.Headers.TryAddWithoutValidation("X-QS-User-Id", proxyUser.Id.ToString());
            req.Headers.TryAddWithoutValidation("X-QS-User-Name", Uri.EscapeDataString(proxyUser.DisplayName ?? proxyUser.Username ?? ""));
            req.Headers.TryAddWithoutValidation("X-QS-User-Role", proxyUser.Role ?? QuoteSystem.Services.Roles.Guest);
        }

        if (!HttpMethods.IsGet(ctx.Request.Method) && !HttpMethods.IsHead(ctx.Request.Method)
            && (ctx.Request.ContentLength is > 0 || ctx.Request.Headers.ContainsKey("Transfer-Encoding")))
        {
            req.Content = new StreamContent(ctx.Request.Body);
            // 必须回填 Content-Length：否则 HttpClient 会改用 chunked，
            // 而 Django 的 runserver 读不到 CONTENT_LENGTH 就把表单当成空 body（CSRF token 丢失→403）
            if (ctx.Request.ContentLength is { } length) req.Content.Headers.ContentLength = length;
            if (ctx.Request.ContentType is { } ct)
                req.Content.Headers.TryAddWithoutValidation("Content-Type", ct);
        }

        HttpResponseMessage res;
        try
        {
            res = await Http.SendAsync(req, HttpCompletionOption.ResponseHeadersRead, ctx.RequestAborted);
        }
        catch (Exception ex)
        {
            // 上游没启动时给出明确提示，而不是让 iframe 一片空白
            ctx.Response.StatusCode = StatusCodes.Status502BadGateway;
            ctx.Response.ContentType = "text/html; charset=utf-8";
            await ctx.Response.WriteAsync($"""
                <!doctype html><meta charset="utf-8">
                <title>{name} 未启动</title>
                <div style="font:15px/1.7 -apple-system,'Segoe UI',sans-serif;color:#1d1d1f;padding:40px 24px;text-align:center">
                  <div style="font-size:34px">⚠️</div>
                  <p style="font-weight:600;font-size:17px;margin:12px 0 6px">{name}服务未运行</p>
                  <p style="color:#86868b;margin:0">本机端口 {port} 无法连接，请在服务器上启动该服务后刷新。</p>
                  <p style="color:#c7c7cc;font-size:12px;margin-top:18px">{System.Net.WebUtility.HtmlEncode(ex.Message)}</p>
                </div>
                """);
            return;
        }

        using (res)
        {
            ctx.Response.StatusCode = (int)res.StatusCode;
            foreach (var header in res.Headers.Concat(res.Content.Headers))
            {
                if (SkipResponseHeaders.Contains(header.Key)) continue;
                ctx.Response.Headers[header.Key] = header.Value.ToArray();
            }

            var type = res.Content.Headers.ContentType?.MediaType ?? "";
            var isJson = type.StartsWith("application/json", StringComparison.OrdinalIgnoreCase);
            var needRewrite = rewriteBody && (
                RewriteTypes.Any(t => type.StartsWith(t, StringComparison.OrdinalIgnoreCase))
                || (rewriteJson && isJson));

            // 入口 HTML 一律不缓存：子应用改版后浏览器必须重新拿到新的 bundle 文件名，
            // 否则 iframe 会停在旧版本（这条对「不改写 body」的发票子应用同样必要）。
            if (type.StartsWith("text/html", StringComparison.OrdinalIgnoreCase))
                ctx.Response.Headers.CacheControl = "no-cache, must-revalidate";

            // 上游 302/301 的 Location 是站内绝对路径（如 /admin/login/），补上前缀再回给浏览器
            if (rewriteLocation && res.Headers.Location is { } location)
            {
                var raw = location.IsAbsoluteUri ? location.PathAndQuery : location.OriginalString;
                if (!raw.StartsWith('/')) raw = "/" + raw;
                if (!raw.StartsWith(prefix + "/", StringComparison.OrdinalIgnoreCase)
                    && !raw.Equals(prefix, StringComparison.OrdinalIgnoreCase))
                    ctx.Response.Headers.Location = prefix + raw;
            }

            if (needRewrite)
            {
                var text = await res.Content.ReadAsStringAsync(ctx.RequestAborted);
                var rewrites = new List<string> { "/assets/", "/static/", "/api/", "/auth/" };
                if (extraPaths is { Length: > 0 }) rewrites.AddRange(extraPaths);
                foreach (var path in rewrites)
                    text = text.Replace(path, prefix + path);
                ctx.Response.ContentType = (res.Content.Headers.ContentType?.ToString() ?? type) + "";
                await ctx.Response.WriteAsync(text, ctx.RequestAborted);
            }
            else
            {
                ctx.Response.Headers.Remove("Content-Length");
                await res.Content.CopyToAsync(ctx.Response.Body, ctx.RequestAborted);
            }
        }
    }

    /// <summary>WebSocket 双向透传（闲鱼监控的实时进度推送）。</summary>
    private static async Task ForwardWebSocket(HttpContext ctx, int port, string path)
    {
        // WebSocket 用于闲鱼监控的实时数据推送（只读），需拥有 goofish.read 权限；
        // 未登录仍然拒绝，避免匿名者直连内网服务。
        var wsUser = ctx.Cur();
        if (wsUser == null)
        {
            ctx.Response.StatusCode = StatusCodes.Status401Unauthorized;
            return;
        }
        if (!QuoteSystem.Services.Perm.Can(wsUser, "goofish.read"))
        {
            ctx.Response.StatusCode = StatusCodes.Status403Forbidden;
            return;
        }
        if (!ctx.WebSockets.IsWebSocketRequest)
        {
            ctx.Response.StatusCode = StatusCodes.Status400BadRequest;
            return;
        }

        using var client = await ctx.WebSockets.AcceptWebSocketAsync();
        using var upstream = new System.Net.WebSockets.ClientWebSocket();
        using var cts = CancellationTokenSource.CreateLinkedTokenSource(ctx.RequestAborted);

        try
        {
            await upstream.ConnectAsync(new Uri($"ws://127.0.0.1:{port}{path}"), cts.Token);
        }
        catch
        {
            await client.CloseAsync(System.Net.WebSockets.WebSocketCloseStatus.EndpointUnavailable,
                "upstream unavailable", CancellationToken.None);
            return;
        }

        var up = Pump(client, upstream, cts.Token);
        var down = Pump(upstream, client, cts.Token);
        await Task.WhenAny(up, down);
        cts.Cancel();
    }

    private static async Task Pump(System.Net.WebSockets.WebSocket from, System.Net.WebSockets.WebSocket to, CancellationToken ct)
    {
        var buffer = new byte[8192];
        try
        {
            while (from.State == System.Net.WebSockets.WebSocketState.Open && !ct.IsCancellationRequested)
            {
                var result = await from.ReceiveAsync(buffer, ct);
                if (result.MessageType == System.Net.WebSockets.WebSocketMessageType.Close)
                {
                    if (to.State == System.Net.WebSockets.WebSocketState.Open)
                        await to.CloseOutputAsync(System.Net.WebSockets.WebSocketCloseStatus.NormalClosure, "", CancellationToken.None);
                    return;
                }
                await to.SendAsync(buffer.AsMemory(0, result.Count), result.MessageType, result.EndOfMessage, ct);
            }
        }
        catch
        {
            // 任一端断开都正常收尾
        }
    }
}
