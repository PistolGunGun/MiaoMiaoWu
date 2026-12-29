using QuoteSystem.Data;
using QuoteSystem.Services;

namespace QuoteSystem.Api;

internal static class H
{
    public static UserInfo? Cur(this HttpContext ctx) => ctx.Items["user"] as UserInfo;

    public static IResult Fail(string message, int status = 400) => Results.Json(new { error = message }, statusCode: status);

    public static IResult Forbid() => Fail("没有该操作权限", 403);

    public static IResult Ok(object? data = null) => Results.Json(data ?? new { ok = true });

    /// <summary>权限校验，返回 null 表示通过。</summary>
    public static IResult? Guard(this HttpContext ctx, string permission)
    {
        if (Perm.Can(ctx.Cur(), permission)) return null;
        // 游客是只读账号：统一提示「游客账号无权修改」，不暴露内部权限规则
        return ctx.Cur()?.Role == Roles.Guest ? Fail("游客账号无权修改", 403) : Forbid();
    }

    /// <summary>
    /// 只读接口的校验：登录即可，不看具体权限。
    /// 游客要能打开所有页面，页面结构/参数照常返回，敏感数字由各接口自行脱敏。
    /// </summary>
    public static IResult? GuardLogin(this HttpContext ctx)
        => ctx.Cur() == null ? Fail("请先登录", 401) : null;

}

