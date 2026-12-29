using System.Net;
using System.Net.NetworkInformation;
using System.Net.Sockets;
using QuoteSystem.Api;
using QuoteSystem.Data;
using QuoteSystem.Services;

var builder = WebApplication.CreateBuilder(args);

var urls = builder.Configuration["Urls"] ?? "http://0.0.0.0:8080";
builder.WebHost.UseUrls(urls);
builder.Logging.ClearProviders();
builder.Logging.AddSimpleConsole(o => { o.SingleLine = true; o.TimestampFormat = "HH:mm:ss "; });

var dbPath = builder.Configuration["DbPath"] ?? "data/quotes.db";
if (!Path.IsPathRooted(dbPath)) dbPath = Path.Combine(builder.Environment.ContentRootPath, dbPath);

var db = new Db(dbPath);
Database.Init(db);

builder.Services.AddSingleton(db);
builder.Services.AddMemoryCache();
builder.Services.AddSingleton<SettingsService>();
builder.Services.AddSingleton<AuthService>();

var app = builder.Build();

app.UseDefaultFiles();
app.UseWebSockets();

// 静态资源版本号自动跟随文件修改时间：不用再手改 index.html 里的 ?v=NNN
var webRoot = Path.Combine(app.Environment.ContentRootPath, "wwwroot");
var indexHtmlPath = Path.Combine(webRoot, "index.html");
app.Use(async (ctx, next) =>
{
    if (ctx.Request.Path.Equals("/index.html", StringComparison.OrdinalIgnoreCase)
        && HttpMethods.IsGet(ctx.Request.Method))
    {
        try
        {
            var html = await File.ReadAllTextAsync(indexHtmlPath, ctx.RequestAborted);
            static string Ver(string path)
            {
                try { return File.GetLastWriteTimeUtc(path).Ticks.ToString("x"); }
                catch { return "0"; }
            }
            html = System.Text.RegularExpressions.Regex.Replace(
                html, @"(styles\.css\?v=)[^""']*", "${1}" + Ver(Path.Combine(webRoot, "styles.css")));
            html = System.Text.RegularExpressions.Regex.Replace(
                html, @"(app\.js\?v=)[^""']*", "${1}" + Ver(Path.Combine(webRoot, "app.js")));
            ctx.Response.ContentType = "text/html; charset=utf-8";
            ctx.Response.Headers.CacheControl = "no-cache, must-revalidate";
            await ctx.Response.WriteAsync(html, ctx.RequestAborted);
            return;
        }
        catch { /* 文件异常时退回静态文件中间件 */ }
    }
    await next();
});

var contentTypes = new Microsoft.AspNetCore.StaticFiles.FileExtensionContentTypeProvider();
contentTypes.Mappings[".crx"] = "application/x-chrome-extension";
app.UseStaticFiles(new StaticFileOptions
{
    ContentTypeProvider = contentTypes,
    OnPrepareResponse = ctx =>
    {
        // 内部工具，避免同事浏览器缓存旧页面
        ctx.Context.Response.Headers.CacheControl = "no-cache, must-revalidate";
    },
});

app.Use(async (ctx, next) =>
{
    try
    {
        var auth = ctx.RequestServices.GetRequiredService<AuthService>();
        ctx.Items["user"] = auth.Resolve(ctx);

        var path = ctx.Request.Path;
        // 本机回环访问聚水潭同步接口时免登录（由 sync/jst-sync.js 在本机调用）
        // 注意：cloudflared 也在本机转发，源 IP 同样是 127.0.0.1；公网请求会带
        // CF-Connecting-IP 头，据此判定为非本机，避免隧道把写接口变成匿名开放
        var viaTunnel = ctx.Request.Headers.ContainsKey("CF-Connecting-IP");
        var localSync = path.StartsWithSegments("/api/sync/jst")
            && !viaTunnel
            && ctx.Connection.RemoteIpAddress is { } remote && IPAddress.IsLoopback(remote);
        // Edge 扩展后台轮询手动同步 trigger 时间戳：免登录
        var syncTrigger = path.StartsWithSegments("/api/sync/trigger")
            && ctx.Request.Method == HttpMethods.Get;
        // 本机飞书机器人读取配置表（发配置存图 / 库存预警 / 零库存清单）：只允许本机回环且非公网隧道
        var localBot = path.StartsWithSegments("/api/bot")
            && !viaTunnel
            && ctx.Connection.RemoteIpAddress is { } remoteBot && IPAddress.IsLoopback(remoteBot);
        if (path.StartsWithSegments("/api") && ctx.Items["user"] == null && !localSync && !syncTrigger && !localBot
            && !path.StartsWithSegments("/api/login")
            && !path.StartsWithSegments("/api/health"))
        {
            ctx.Response.StatusCode = StatusCodes.Status401Unauthorized;
            await ctx.Response.WriteAsJsonAsync(new { error = "未登录或登录已过期" });
            return;
        }

        await next();
    }
    catch (Exception ex)
    {
        app.Logger.LogError(ex, "请求处理失败 {Path}", ctx.Request.Path);
        if (!ctx.Response.HasStarted)
        {
            ctx.Response.Clear();
            ctx.Response.StatusCode = StatusCodes.Status500InternalServerError;
            // 详情只写服务端日志，不回传给前端，避免泄露路径/SQL 等内部信息
            await ctx.Response.WriteAsJsonAsync(new { error = "服务器内部错误，请稍后重试" });
        }
    }
});

app.MapAuth();
app.MapParts();
app.MapConfigs();
app.MapSheet();
app.MapSettings();
app.MapUsers();
app.MapAudit();
app.MapSync();
app.MapCustomLock();
app.MapCustom();
app.MapEmbedProxy();

Console.WriteLine();
Console.WriteLine("========================================");
Console.WriteLine("  米奇妙妙屋 已启动");
Console.WriteLine($"  本机访问:   http://localhost:{PortOf(urls)}");
foreach (var ip in LanAddresses()) Console.WriteLine($"  局域网访问: http://{ip}:{PortOf(urls)}");
Console.WriteLine($"  数据文件:   {dbPath}");
Console.WriteLine("========================================");
Console.WriteLine();

app.Run();

static string PortOf(string urls)
{
    var last = urls.Split(';').Select(u => u.Trim()).LastOrDefault() ?? "";
    var idx = last.LastIndexOf(':');
    return idx >= 0 ? last[(idx + 1)..].TrimEnd('/') : "8080";
}

static IEnumerable<string> LanAddresses()
{
    foreach (var nic in NetworkInterface.GetAllNetworkInterfaces())
    {
        if (nic.OperationalStatus != OperationalStatus.Up) continue;
        if (nic.NetworkInterfaceType is NetworkInterfaceType.Loopback or NetworkInterfaceType.Tunnel) continue;
        foreach (var info in nic.GetIPProperties().UnicastAddresses)
        {
            if (info.Address.AddressFamily == AddressFamily.InterNetwork
                && !IPAddress.IsLoopback(info.Address)
                && !info.Address.ToString().StartsWith("169.254."))
                yield return info.Address.ToString();
        }
    }
}
