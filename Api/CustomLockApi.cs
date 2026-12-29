using QuoteSystem.Services;

namespace QuoteSystem.Api;

public record SlotReq(int? Slot);

/// <summary>
/// 自配试算页的占用锁：3 份配置表按列独立加锁，同一列同一时间只允许一个人编辑。
/// 状态放在内存里，心跳超时（30 秒）自动释放。
/// </summary>
public static class CustomLockApi
{
    private sealed class Slot
    {
        public long UserId;
        public string Client = "";
        public string Name = "";
        public DateTime Seen = DateTime.MinValue;
    }

    private static readonly object Gate = new();
    private static readonly Slot[] Slots = { new(), new(), new(), new(), new() };
    private const int TtlSeconds = 30;

    /// <summary>
    /// 同一账号可能同时登录多台设备（本机 + 公网手机）。只按用户 ID 判锁会把两台设备
    /// 当成同一个人，导致「使用中」不显示、两边同时改同一份表。前端在 localStorage
    /// 里保留一个稳定的客户端 ID，随请求头 X-Client-Id 带上来区分设备。
    /// </summary>
    public static string ClientIdOf(HttpContext ctx)
    {
        var id = ctx.Request.Headers["X-Client-Id"].ToString().Trim();
        return id.Length > 64 ? id[..64] : id;
    }

    public static void MapCustomLock(this WebApplication app)
    {
        app.MapPost("/api/custom/enter", (SlotReq req, HttpContext ctx) =>
        {
            var user = ctx.Cur()!;
            // 占锁是写操作的前置条件：游客只有 configs.read，不能占锁把销售挡在外面
            var deny = ctx.Guard("custom.write");
            if (deny != null) return deny;
            if (req.Slot is < 0 or > 4) return H.Fail("配置列不存在");
            return H.Ok(new { slots = Acquire(user, req.Slot.Value, ClientIdOf(ctx)) });
        });

        app.MapPost("/api/custom/heartbeat", (HttpContext ctx) =>
        {
            var user = ctx.Cur()!;
            var deny = ctx.Guard("custom.write");
            if (deny != null) return deny;
            return H.Ok(new { slots = Renew(user, ClientIdOf(ctx)) });
        });

        app.MapPost("/api/custom/leave", (int? slot, HttpContext ctx) =>
        {
            var user = ctx.Cur()!;
            return H.Ok(new { slots = Release(user, ClientIdOf(ctx), slot) });
        });
    }

    /// <summary>该列当前是否可以由这个用户（这台设备）写入（空闲或本人持有）。</summary>
    public static bool CanWrite(long userId, string client, int slot)
    {
        if (slot < 0 || slot >= Slots.Length) return false;
        lock (Gate)
        {
            var s = Slots[slot];
            var alive = s.UserId != 0 && (DateTime.UtcNow - s.Seen).TotalSeconds < TtlSeconds;
            return !alive || (s.UserId == userId && s.Client == client);
        }
    }

    private static object[] Acquire(UserInfo user, int index, string client)
    {
        lock (Gate)
        {
            var now = DateTime.UtcNow;
            var slot = Slots[index];
            var alive = slot.UserId != 0 && (now - slot.Seen).TotalSeconds < TtlSeconds;
            var mine = slot.UserId == user.Id && slot.Client == client;
            if (!alive || mine)
            {
                slot.UserId = user.Id;
                slot.Client = client;
                slot.Name = DisplayOf(user);
                slot.Seen = now;
            }
            return Snapshot(user.Id, client);
        }
    }

    private static object[] Renew(UserInfo user, string client)
    {
        lock (Gate)
        {
            var now = DateTime.UtcNow;
            foreach (var s in Slots)
                if (s.UserId == user.Id && s.Client == client) s.Seen = now;
            return Snapshot(user.Id, client);
        }
    }

    private static object[] Release(UserInfo user, string client, int? index)
    {
        lock (Gate)
        {
            for (var i = 0; i < Slots.Length; i++)
            {
                if (index is { } only && only != i) continue;
                if (Slots[i].UserId == user.Id && Slots[i].Client == client) Clear(Slots[i]);
            }
            return Snapshot(user.Id, client);
        }
    }

    private static object[] Snapshot(long userId, string client)
    {
        var now = DateTime.UtcNow;
        var list = new object[Slots.Length];
        for (var i = 0; i < Slots.Length; i++)
        {
            var s = Slots[i];
            var alive = s.UserId != 0 && (now - s.Seen).TotalSeconds < TtlSeconds;
            var mine = alive && s.UserId == userId && s.Client == client;
            list[i] = new
            {
                slot = i,
                locked = alive && !mine,
                self = mine,
                holder = alive ? s.Name : "",
            };
        }
        return list;
    }

    private static void Clear(Slot slot)
    {
        slot.UserId = 0;
        slot.Client = "";
        slot.Name = "";
        slot.Seen = DateTime.MinValue;
    }

    private static string DisplayOf(UserInfo user)
        => string.IsNullOrWhiteSpace(user.DisplayName) ? user.Username : user.DisplayName;
}
