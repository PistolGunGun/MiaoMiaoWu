using QuoteSystem.Data;
using QuoteSystem.Services;

namespace QuoteSystem.Api;

public record UserCreateReq(string? Username, string? DisplayName, string? Password, string? Role);
public record UserUpdateReq(string? DisplayName, string? Role, bool? Active);
public record UserPasswordReq(string? Password);
public record UserPermReq(List<string>? Permissions);
public record UserDeleteReq(string? SelfPassword);

public static class UsersApi
{
    /// <summary>权限点的中文名与分组，账号管理的权限弹窗直接使用，避免前后端各写一份。</summary>
    private static readonly (string Key, string Label, string Group)[] PermMeta =
    {
        ("configs.read", "查看配置表", "查看"),
        ("parts.read", "查看配件库", "查看"),
        ("stock.read", "查看库存", "查看"),
        ("cost.read", "查看成本价", "查看"),
        ("profit.read", "查看毛利", "查看"),
        ("audit.read", "查看操作记录", "查看"),
        ("goofish.read", "查看闲鱼监控", "查看"),
        ("invoice.read", "查看发票管理", "查看"),
        ("tutorial.read", "查看聚水潭教程", "查看"),
        ("aibot.read", "查看AI助手", "查看"),
        ("configs.write", "编辑配置表", "编辑"),
        ("custom.write", "自配试算与占锁", "编辑"),
        ("parts.write", "配件增删改", "编辑"),
        ("parts.stock", "库存变更", "编辑"),
        ("settings.write", "参数设置", "管理"),
        ("users.write", "账号管理", "管理"),
    };

    public static void MapUsers(this WebApplication app)
    {
        // 权限点清单（仅账号管理权限可见），前端弹窗据此渲染开关
        app.MapGet("/api/permissions", (HttpContext ctx) =>
        {
            var deny = ctx.Guard("users.write");
            if (deny != null) return deny;
            return H.Ok(PermMeta.Select(p => new { key = p.Key, label = p.Label, group = p.Group }));
        });

        app.MapGet("/api/users", (HttpContext ctx, Db db) =>
        {
            // 账号管理不对游客开放（涉及内部人员信息），只给有账号管理权限的角色
            var deny = ctx.Guard("users.write");
            if (deny != null) return deny;

            var customMap = new Dictionary<long, string>();
            foreach (var p in db.Query("SELECT user_id, perms FROM user_permissions"))
                customMap[p.Long("user_id")] = p.Str("perms");

            var rows = db.Query("SELECT id,username,display_name,role,active,created_at FROM users ORDER BY id");
            return H.Ok(rows.Select(r =>
            {
                var id = r.Long("id");
                var role = r.Str("role");
                HashSet<string>? custom = customMap.TryGetValue(id, out var text)
                    ? text.Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries)
                        .ToHashSet(StringComparer.Ordinal)
                    : null;
                var info = new UserInfo(id, r.Str("username"), r.Str("display_name"), role, custom);
                return new
                {
                    id,
                    username = r.Str("username"),
                    displayName = r.Str("display_name"),
                    role,
                    roleLabel = Roles.Label(role),
                    active = r.Bool("active"),
                    createdAt = r.Str("created_at"),
                    // 实际生效的权限（已合并账号级开关）
                    permissions = Perm.All.Where(p => Perm.Can(info, p)),
                    // 是否单独配置过（false 表示沿用的是角色默认）
                    permCustom = custom != null,
                };
            }));
        });

        app.MapPost("/api/users", (UserCreateReq req, HttpContext ctx, Db db) =>
        {
            var deny = ctx.Guard("users.write");
            if (deny != null) return deny;
            if (string.IsNullOrWhiteSpace(req.Username)) return H.Fail("账号不能为空");
            if (req.Username!.Trim().Length < 2) return H.Fail("账号至少 2 个字符");
            if (string.IsNullOrWhiteSpace(req.Password) || req.Password!.Length < 4) return H.Fail("密码至少 4 位");
            if (db.First("SELECT id FROM users WHERE username = ?", req.Username.Trim()) != null)
                return H.Fail("该账号已存在");

            var id = db.Insert("INSERT INTO users(username,display_name,password_hash,role,active,created_at) VALUES(?,?,?,?,1,?)",
                req.Username.Trim(), (req.DisplayName ?? req.Username).Trim(),
                Password.Hash(req.Password!), Roles.Normalize(req.Role ?? Roles.Sales), Database.Now);
            Audit.LogDiff(db, ctx, "新增账号", req.Username.Trim(),
                before: new Dictionary<string, object?>(),
                after: new Dictionary<string, object?>
                {
                    ["username"] = req.Username.Trim(),
                    ["display_name"] = (req.DisplayName ?? req.Username).Trim(),
                    ["role"] = Roles.Label(Roles.Normalize(req.Role ?? Roles.Sales)),
                    ["active"] = true
                },
                labels: new[] { "username=账号", "display_name=显示名", "role=角色", "active=启用状态" });
            return H.Ok(new { id });
        });

        app.MapPut("/api/users/{id:long}", (long id, UserUpdateReq req, HttpContext ctx, Db db) =>
        {
            var deny = ctx.Guard("users.write");
            if (deny != null) return deny;
            var row = db.First("SELECT * FROM users WHERE id = ?", id);
            if (row == null) return H.Fail("账号不存在", 404);

            var me = ctx.Cur()!;
            var role = req.Role == null ? row.Str("role") : Roles.Normalize(req.Role);
            var active = req.Active ?? row.Bool("active");

            if (id == me.Id && !active) return H.Fail("不能停用当前登录的账号");
            if (row.Str("role") == Roles.Admin && (role != Roles.Admin || !active))
            {
                var admins = db.First("SELECT COUNT(*) AS c FROM users WHERE role = 'admin' AND active = 1")!.Long("c");
                if (admins <= 1) return H.Fail("至少需要保留一名启用状态的管理员");
            }

            var beforeDict = new Dictionary<string, object?>
            {
                ["display_name"] = row.Str("display_name"),
                ["role"] = Roles.Label(row.Str("role")),
                ["active"] = row.Bool("active")
            };
            db.Execute("UPDATE users SET display_name = ?, role = ?, active = ? WHERE id = ?",
                (req.DisplayName ?? row.Str("display_name")).Trim(), role, active ? 1 : 0, id);
            if (!active) db.Execute("DELETE FROM sessions WHERE user_id = ?", id);

            var afterDict = new Dictionary<string, object?>
            {
                ["display_name"] = (req.DisplayName ?? row.Str("display_name")).Trim(),
                ["role"] = Roles.Label(role),
                ["active"] = active
            };
            Audit.LogDiff(db, ctx, active ? "修改账号" : "停用账号", row.Str("username"),
                beforeDict, afterDict,
                labels: new[] { "display_name=显示名", "role=角色", "active=启用状态" });
            return H.Ok();
        });

        app.MapPost("/api/users/{id:long}/password", (long id, UserPasswordReq req, HttpContext ctx, Db db) =>
        {
            var deny = ctx.Guard("users.write");
            if (deny != null) return deny;
            if (string.IsNullOrWhiteSpace(req.Password) || req.Password!.Length < 4) return H.Fail("密码至少 4 位");
            if (db.First("SELECT id FROM users WHERE id = ?", id) == null) return H.Fail("账号不存在", 404);
            db.Execute("UPDATE users SET password_hash = ? WHERE id = ?", Password.Hash(req.Password!), id);
            db.Execute("DELETE FROM sessions WHERE user_id = ?", id);
            var target = db.First("SELECT username FROM users WHERE id = ?", id);
            Audit.Log(db, ctx, "重置密码", target?.Str("username") ?? ("#" + id), "该账号已登录会话已失效");
            return H.Ok();
        });

        // 单独调整某个账号的权限开关：传 null 表示恢复角色默认
        app.MapPut("/api/users/{id:long}/permissions", (long id, UserPermReq req, HttpContext ctx, Db db) =>
        {
            var deny = ctx.Guard("users.write");
            if (deny != null) return deny;
            var row = db.First("SELECT id, username, role FROM users WHERE id = ?", id);
            if (row == null) return H.Fail("账号不存在", 404);

            var username = row.Str("username");
            var role = row.Str("role");
            var me = ctx.Cur()!;

            if (req.Permissions == null)
            {
                db.Execute("DELETE FROM user_permissions WHERE user_id = ?", id);
                Audit.Log(db, ctx, "恢复默认权限", username, "权限已回到角色默认值");
                return H.Ok();
            }

            // 只接受已定义的权限点，防止写进无效字符串
            var set = req.Permissions.Where(p => Perm.All.Contains(p)).ToHashSet(StringComparer.Ordinal);
            // 管理员账号至少保留「账号管理」，避免把自己锁在门外
            if (role == Roles.Admin) set.Add("users.write");
            if (id == me.Id && !set.Contains("users.write")) return H.Fail("不能关闭自己的账号管理权限");

            db.Execute("INSERT OR REPLACE INTO user_permissions(user_id, perms) VALUES(?, ?)",
                id, string.Join(",", Perm.All.Where(set.Contains)));

            var labels = PermMeta.ToDictionary(p => p.Key, p => p.Label, StringComparer.Ordinal);
            var detail = set.Count == 0
                ? "已关闭全部权限"
                : string.Join("、", Perm.All.Where(set.Contains).Select(p => labels.TryGetValue(p, out var l) ? l : p));
            Audit.Log(db, ctx, "调整权限", username, detail);
            return H.Ok(new
            {
                permissions = Perm.All.Where(p => Perm.Can(new UserInfo(id, username, "", role, set), p)),
            });
        });

        // 删除账号（仅 admin 可操作，且不能删自己、不能删最后一个 admin、不能删游客）
        // 🔒 三层安全锁：总开关（settings）→ admin 角色 → 自己的密码验证
        app.MapDelete("/api/users/{id:long}", (long id, [Microsoft.AspNetCore.Mvc.FromBody] UserDeleteReq req, HttpContext ctx, Db db, SettingsService settings) =>
        {
            // 🔒 锁 1：总开关（默认 false）—— 管理员必须手动在 settings 里打开才生效
            if (!settings.Flag("allow_user_delete"))
                return H.Fail("账号删除功能未开放，请在系统设置中开启后再试");

            var deny = ctx.Guard("users.write");
            if (deny != null) return deny;

            var me = ctx.Cur()!;

            // 🔒 锁 2：仅 admin 角色
            if (me.Role != Roles.Admin) return H.Fail("仅管理员可删除账号", 403);

            // 🔒 锁 3：必须验证「当前登录者自己的密码」—— 防止误操作、防止 token 被盗用
            if (string.IsNullOrWhiteSpace(req.SelfPassword))
                return H.Fail("请输入当前登录账号的密码以确认删除操作");
            var meHashRow = db.First("SELECT password_hash FROM users WHERE id = ?", me.Id);
            if (meHashRow == null || !Password.Verify(req.SelfPassword, meHashRow.Str("password_hash")))
                return H.Fail("当前账号密码不正确，无法执行删除操作");

            var row = db.First("SELECT id, username, role, active FROM users WHERE id = ?", id);
            if (row == null) return H.Fail("账号不存在", 404);

            var username = row.Str("username");
            var role = row.Str("role");

            if (id == me.Id) return H.Fail("不能删除当前登录的自己");
            if (username == "guest") return H.Fail("游客账号受系统保护，不能删除");

            // 至少保留一个启用状态的管理员
            if (role == Roles.Admin)
            {
                var admins = db.First("SELECT COUNT(*) AS c FROM users WHERE role = 'admin' AND active = 1")!.Long("c");
                if (admins <= 1) return H.Fail("至少需要保留一名启用状态的管理员");
            }

            db.Tx(() =>
            {
                db.Execute("DELETE FROM sessions WHERE user_id = ?", id);
                db.Execute("DELETE FROM user_permissions WHERE user_id = ?", id);
                db.Execute("DELETE FROM users WHERE id = ?", id);
            });

            Audit.Log(db, ctx, "删除账号", username,
                $"账号已彻底删除（角色：{Roles.Label(role)}，状态：{(row.Bool("active") ? "启用" : "停用")}）。" +
                "关联的登录会话和权限配置已一并清理。");

            return H.Ok();
        });
    }
}
