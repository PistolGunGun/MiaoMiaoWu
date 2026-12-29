' 定时自动同步：静默启动报价服务 -> 运行 node 同步（--yes --auto）
' 由 Windows 计划任务调用，不弹窗口、不抢焦点
Option Explicit

Dim fso, sh, base, exe, script, i
Set fso = CreateObject("Scripting.FileSystemObject")
Set sh = CreateObject("WScript.Shell")

base = fso.GetParentFolderName(WScript.ScriptFullName)  ' tools
base = fso.GetParentFolderName(base)                    ' 项目根目录
sh.CurrentDirectory = base
exe = base & "\publish\QuoteSystem.exe"
script = base & "\sync\jst-sync.js"

Function ServiceUp()
  Dim h
  ServiceUp = False
  On Error Resume Next
  Set h = CreateObject("MSXML2.XMLHTTP")
  h.Open "GET", "http://127.0.0.1:8080/api/health", False
  h.Send
  If Err.Number = 0 Then
    If h.Status = 200 Then ServiceUp = True
  End If
  Err.Clear
End Function

If Not ServiceUp() Then
  If fso.FileExists(exe) Then
    sh.Run """" & exe & """", 0, False
    For i = 1 To 20
      WScript.Sleep 1000
      If ServiceUp() Then Exit For
    Next
  End If
End If

sh.Run "node.exe """ & script & """ --yes --auto", 0, False
