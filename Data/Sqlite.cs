using System.Runtime.InteropServices;
using System.Text;

namespace QuoteSystem.Data;

/// <summary>
/// 对 Windows 自带 winsqlite3.dll 的极简封装，避免引入外部 NuGet 依赖。
/// 单连接 + 串行访问，足够局域网内十余人使用。
/// </summary>
internal static class Native
{
    private const string Lib = "winsqlite3.dll";

    [DllImport(Lib, CallingConvention = CallingConvention.Cdecl)]
    internal static extern int sqlite3_open_v2(byte[] filename, out IntPtr db, int flags, IntPtr vfs);

    [DllImport(Lib, CallingConvention = CallingConvention.Cdecl)]
    internal static extern int sqlite3_close_v2(IntPtr db);

    [DllImport(Lib, CallingConvention = CallingConvention.Cdecl)]
    internal static extern int sqlite3_busy_timeout(IntPtr db, int ms);

    [DllImport(Lib, CallingConvention = CallingConvention.Cdecl)]
    internal static extern int sqlite3_exec(IntPtr db, byte[] sql, IntPtr callback, IntPtr arg, out IntPtr errmsg);

    [DllImport(Lib, CallingConvention = CallingConvention.Cdecl)]
    internal static extern int sqlite3_prepare_v2(IntPtr db, byte[] sql, int nByte, out IntPtr stmt, out IntPtr tail);

    [DllImport(Lib, CallingConvention = CallingConvention.Cdecl)]
    internal static extern int sqlite3_step(IntPtr stmt);

    [DllImport(Lib, CallingConvention = CallingConvention.Cdecl)]
    internal static extern int sqlite3_finalize(IntPtr stmt);

    [DllImport(Lib, CallingConvention = CallingConvention.Cdecl)]
    internal static extern int sqlite3_changes(IntPtr db);

    [DllImport(Lib, CallingConvention = CallingConvention.Cdecl)]
    internal static extern long sqlite3_last_insert_rowid(IntPtr db);

    [DllImport(Lib, CallingConvention = CallingConvention.Cdecl)]
    internal static extern int sqlite3_column_count(IntPtr stmt);

    [DllImport(Lib, CallingConvention = CallingConvention.Cdecl)]
    internal static extern IntPtr sqlite3_column_name(IntPtr stmt, int i);

    [DllImport(Lib, CallingConvention = CallingConvention.Cdecl)]
    internal static extern int sqlite3_column_type(IntPtr stmt, int i);

    [DllImport(Lib, CallingConvention = CallingConvention.Cdecl)]
    internal static extern long sqlite3_column_int64(IntPtr stmt, int i);

    [DllImport(Lib, CallingConvention = CallingConvention.Cdecl)]
    internal static extern double sqlite3_column_double(IntPtr stmt, int i);

    [DllImport(Lib, CallingConvention = CallingConvention.Cdecl)]
    internal static extern IntPtr sqlite3_column_text(IntPtr stmt, int i);

    [DllImport(Lib, CallingConvention = CallingConvention.Cdecl)]
    internal static extern int sqlite3_column_bytes(IntPtr stmt, int i);

    [DllImport(Lib, CallingConvention = CallingConvention.Cdecl)]
    internal static extern IntPtr sqlite3_column_blob(IntPtr stmt, int i);

    [DllImport(Lib, CallingConvention = CallingConvention.Cdecl)]
    internal static extern int sqlite3_bind_int64(IntPtr stmt, int i, long value);

    [DllImport(Lib, CallingConvention = CallingConvention.Cdecl)]
    internal static extern int sqlite3_bind_double(IntPtr stmt, int i, double value);

    [DllImport(Lib, CallingConvention = CallingConvention.Cdecl)]
    internal static extern int sqlite3_bind_null(IntPtr stmt, int i);

    [DllImport(Lib, CallingConvention = CallingConvention.Cdecl)]
    internal static extern int sqlite3_bind_text(IntPtr stmt, int i, byte[] value, int n, IntPtr destructor);

    [DllImport(Lib, CallingConvention = CallingConvention.Cdecl)]
    internal static extern IntPtr sqlite3_errmsg(IntPtr db);

    [DllImport(Lib, CallingConvention = CallingConvention.Cdecl)]
    internal static extern void sqlite3_free(IntPtr ptr);
}

public sealed class Db : IDisposable
{
    private static readonly IntPtr SqliteTransient = new(-1);
    private readonly IntPtr _db;
    private readonly object _gate = new();

    public Db(string path)
    {
        var full = Path.GetFullPath(path);
        var dir = Path.GetDirectoryName(full);
        if (!string.IsNullOrEmpty(dir)) Directory.CreateDirectory(dir);

        var rc = Native.sqlite3_open_v2(Utf8z(full), out _db, 0x02 | 0x04 | 0x01000000, IntPtr.Zero);
        if (rc != 0)
        {
            var msg = _db != IntPtr.Zero ? Marshal.PtrToStringUTF8(Native.sqlite3_errmsg(_db)) : null;
            throw new InvalidOperationException($"无法打开数据库 {full}：{msg ?? "code " + rc}");
        }
        Native.sqlite3_busy_timeout(_db, 5000);
        Exec("PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL; PRAGMA foreign_keys=ON;");
    }

    private string ErrMsg => Marshal.PtrToStringUTF8(Native.sqlite3_errmsg(_db)) ?? "未知错误";

    public void Exec(string sql)
    {
        lock (_gate) ExecRaw(sql);
    }

    private void ExecRaw(string sql)
    {
        var rc = Native.sqlite3_exec(_db, Utf8z(sql), IntPtr.Zero, IntPtr.Zero, out var err);
        if (rc != 0)
        {
            var msg = err != IntPtr.Zero ? Marshal.PtrToStringUTF8(err) : ErrMsg;
            if (err != IntPtr.Zero) Native.sqlite3_free(err);
            throw new InvalidOperationException($"SQL 执行失败：{msg}\n{sql}");
        }
    }

    public int Execute(string sql, params object?[] args)
    {
        lock (_gate) return ExecuteRaw(sql, args);
    }

    private int ExecuteRaw(string sql, object?[] args)
    {
        var stmt = Prepare(sql, args);
        try
        {
            var rc = Native.sqlite3_step(stmt);
            if (rc != 101 && rc != 100) throw new InvalidOperationException($"SQL 执行失败：{ErrMsg}\n{sql}");
            return Native.sqlite3_changes(_db);
        }
        finally
        {
            Native.sqlite3_finalize(stmt);
        }
    }

    public long Insert(string sql, params object?[] args)
    {
        lock (_gate)
        {
            ExecuteRaw(sql, args);
            return Native.sqlite3_last_insert_rowid(_db);
        }
    }

    public List<Dictionary<string, object?>> Query(string sql, params object?[] args)
    {
        lock (_gate)
        {
            var stmt = Prepare(sql, args);
            try
            {
                var count = Native.sqlite3_column_count(stmt);
                var names = new string[count];
                for (var i = 0; i < count; i++)
                    names[i] = Marshal.PtrToStringUTF8(Native.sqlite3_column_name(stmt, i)) ?? "col" + i;

                var rows = new List<Dictionary<string, object?>>();
                while (true)
                {
                    var rc = Native.sqlite3_step(stmt);
                    if (rc == 100)
                    {
                        var row = new Dictionary<string, object?>(count, StringComparer.OrdinalIgnoreCase);
                        for (var i = 0; i < count; i++) row[names[i]] = ReadColumn(stmt, i);
                        rows.Add(row);
                    }
                    else if (rc == 101) break;
                    else throw new InvalidOperationException($"SQL 查询失败：{ErrMsg}\n{sql}");
                }
                return rows;
            }
            finally
            {
                Native.sqlite3_finalize(stmt);
            }
        }
    }

    public Dictionary<string, object?>? First(string sql, params object?[] args)
    {
        var rows = Query(sql, args);
        return rows.Count > 0 ? rows[0] : null;
    }

    /// <summary>在一个互斥事务中执行，异常自动回滚。</summary>
    public T Tx<T>(Func<T> work)
    {
        lock (_gate)
        {
            ExecRaw("BEGIN IMMEDIATE");
            try
            {
                var result = work();
                ExecRaw("COMMIT");
                return result;
            }
            catch
            {
                try { ExecRaw("ROLLBACK"); } catch { /* ignore */ }
                throw;
            }
        }
    }

    public void Tx(Action work) => Tx<object?>(() => { work(); return null; });

    private IntPtr Prepare(string sql, object?[] args)
    {
        var rc = Native.sqlite3_prepare_v2(_db, Utf8z(sql), -1, out var stmt, out _);
        if (rc != 0) throw new InvalidOperationException($"SQL 语法错误：{ErrMsg}\n{sql}");
        for (var i = 0; i < args.Length; i++) Bind(stmt, i + 1, args[i]);
        return stmt;
    }

    private static void Bind(IntPtr stmt, int index, object? value)
    {
        switch (value)
        {
            case null:
                Native.sqlite3_bind_null(stmt, index);
                break;
            case bool b:
                Native.sqlite3_bind_int64(stmt, index, b ? 1 : 0);
                break;
            case int i:
                Native.sqlite3_bind_int64(stmt, index, i);
                break;
            case long l:
                Native.sqlite3_bind_int64(stmt, index, l);
                break;
            case double d:
                Native.sqlite3_bind_double(stmt, index, d);
                break;
            case decimal m:
                Native.sqlite3_bind_double(stmt, index, (double)m);
                break;
            case DateTime dt:
                BindText(stmt, index, dt.ToString("yyyy-MM-dd HH:mm:ss"));
                break;
            case byte[] bytes:
                Native.sqlite3_bind_text(stmt, index, bytes, bytes.Length, SqliteTransient);
                break;
            default:
                BindText(stmt, index, value.ToString() ?? "");
                break;
        }
    }

    private static void BindText(IntPtr stmt, int index, string text)
    {
        var bytes = Encoding.UTF8.GetBytes(text);
        Native.sqlite3_bind_text(stmt, index, bytes, bytes.Length, SqliteTransient);
    }

    private static object? ReadColumn(IntPtr stmt, int i)
    {
        switch (Native.sqlite3_column_type(stmt, i))
        {
            case 1: return Native.sqlite3_column_int64(stmt, i);
            case 2: return Native.sqlite3_column_double(stmt, i);
            case 3: return Marshal.PtrToStringUTF8(Native.sqlite3_column_text(stmt, i));
            case 4:
                var len = Native.sqlite3_column_bytes(stmt, i);
                var ptr = Native.sqlite3_column_blob(stmt, i);
                var buf = new byte[len];
                if (len > 0) Marshal.Copy(ptr, buf, 0, len);
                return buf;
            default: return null;
        }
    }

    private static byte[] Utf8z(string s)
    {
        var bytes = Encoding.UTF8.GetBytes(s);
        var buf = new byte[bytes.Length + 1];
        Buffer.BlockCopy(bytes, 0, buf, 0, bytes.Length);
        return buf;
    }

    public void Dispose()
    {
        if (_db != IntPtr.Zero) Native.sqlite3_close_v2(_db);
    }
}

public static class RowExt
{
    public static string Str(this IDictionary<string, object?> row, string key)
        => row.TryGetValue(key, out var v) && v != null ? Convert.ToString(v) ?? "" : "";

    public static double Num(this IDictionary<string, object?> row, string key)
        => row.TryGetValue(key, out var v) && v != null ? Convert.ToDouble(v) : 0d;

    public static long Long(this IDictionary<string, object?> row, string key)
        => row.TryGetValue(key, out var v) && v != null ? Convert.ToInt64(v) : 0L;

    public static int Int(this IDictionary<string, object?> row, string key)
        => (int)row.Long(key);

    public static bool Bool(this IDictionary<string, object?> row, string key) => row.Long(key) != 0;
}
