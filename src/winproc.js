'use strict';
// Windows has no lsof · ps. One hidden PowerShell stays up and answers both (a new one each time would compile the C# again, about a
// second of CPU): which process holds a lock file open (Restart Manager), and every process's parent. It ends when CCM's end of its stdin closes
const path = require('path'), { spawn } = require('child_process');
const CS = `
using System; using System.Collections.Generic; using System.IO; using System.Runtime.InteropServices; using System.Text;
public static class CcmProc {
  [StructLayout(LayoutKind.Sequential)] struct UP { public int pid; public System.Runtime.InteropServices.ComTypes.FILETIME start; }
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)] struct PI { public UP p; [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 256)] public string app;
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 64)] public string svc; public int type; public uint status; public uint ts; [MarshalAs(UnmanagedType.Bool)] public bool restart; }
  [DllImport("rstrtmgr.dll", CharSet = CharSet.Unicode)] static extern int RmStartSession(out uint h, int flags, StringBuilder key);
  [DllImport("rstrtmgr.dll")] static extern int RmEndSession(uint h);
  [DllImport("rstrtmgr.dll", CharSet = CharSet.Unicode)] static extern int RmRegisterResources(uint h, uint nf, string[] f, uint na, IntPtr a, uint ns, string[] s);
  [DllImport("rstrtmgr.dll")] static extern int RmGetList(uint h, out uint need, ref uint n, [In, Out] PI[] list, ref uint why);
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)] struct PE { public uint size; public uint usage; public uint pid; public IntPtr heap; public uint mod; public uint threads; public uint parent; public int pri; public uint flags;
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 260)] public string exe; }
  [DllImport("kernel32.dll", SetLastError = true)] static extern IntPtr CreateToolhelp32Snapshot(uint flags, uint pid);
  [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern bool Process32FirstW(IntPtr h, ref PE e);
  [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern bool Process32NextW(IntPtr h, ref PE e);
  [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr h);
  static int Holder(string file) {
    uint h; if (RmStartSession(out h, 0, new StringBuilder(64)) != 0) return 0;
    try {
      if (RmRegisterResources(h, 1, new[] { file }, 0, IntPtr.Zero, 0, null) != 0) return 0;
      uint need, n = 8, why = 0; var l = new PI[n]; int r = RmGetList(h, out need, ref n, l, ref why);
      return r == 0 && n > 0 ? l[0].p.pid : 0;
    } finally { RmEndSession(h); }
  }
  public static string Holders(string dir) {
    var o = new List<string>();
    foreach (var f in Directory.GetFiles(dir, "*.lock")) { int p = Holder(f); if (p > 0) o.Add(Path.GetFileNameWithoutExtension(f) + "=" + p); }
    return string.Join(" ", o.ToArray());
  }
  public static string Parents() {
    var o = new List<string>(); IntPtr h = CreateToolhelp32Snapshot(2, 0); if (h == new IntPtr(-1)) return "";
    var e = new PE(); e.size = (uint)Marshal.SizeOf(typeof(PE));
    for (bool ok = Process32FirstW(h, ref e); ok; ok = Process32NextW(h, ref e)) o.Add(e.pid + "=" + e.parent);
    CloseHandle(h); return string.Join(" ", o.ToArray());
  }
}`;
// a request is one line, the folder in base64 (any path, any code page) or empty for the parents; so is an answer, after a # (nothing else printed counts)
const PS = `$ProgressPreference='SilentlyContinue'; $ErrorActionPreference='Stop'; Add-Type -TypeDefinition @'${CS}
'@
while ($null -ne ($l = [Console]::In.ReadLine())) {
  try { if ($l) { $r = [CcmProc]::Holders([Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($l))) } else { $r = [CcmProc]::Parents() } } catch { $r = '' }
  [Console]::Out.WriteLine('#' + $r); [Console]::Out.Flush()
}`;
let ps = null, wait = [], downUntil = 0;
function start() {
  const exe = path.win32.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const c = ps = spawn(exe, ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(PS, 'utf16le').toString('base64')], { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] });
  let buf = '';
  const down = () => { if (ps !== c) return; ps = null; downUntil = Date.now() + 60000; for (const w of wait.splice(0)) w(''); }; // blocked by policy, killed …: nothing known, tried again in a minute
  c.on('error', down); c.on('exit', down); c.stdin.on('error', down);
  c.stdout.setEncoding('utf8').on('data', (d) => { if (ps !== c) return; buf += d; for (let i; (i = buf.indexOf('\n')) >= 0; buf = buf.slice(i + 1)) if (buf[0] === '#') wait.shift()?.(buf.slice(1, i).trim()); });
  for (const h of [c, c.stdin, c.stdout]) h.unref?.(); // never keeps the app from quitting (the timer in ask holds while an answer is due)
}
const ask = (line) => new Promise((res) => {
  if (!ps && Date.now() < downUntil) return res('');
  if (!ps) start();
  const c = ps, t = setTimeout(() => c.kill(), 20000); // its exit answers everyone waiting
  wait.push((r) => { clearTimeout(t); res(r); });
  c.stdin.write(line + '\n');
}).then((r) => new Map(r.split(' ').filter(Boolean).map((x) => x.split('=')).map(([k, v]) => [k, Number(v)])));
const holders = (dir) => ask(Buffer.from(dir, 'utf8').toString('base64')); // Map<lock file name without .lock, pid holding it open>
const parents = async () => new Map([...await ask('')].map(([k, v]) => [Number(k), v])); // Map<pid, parent pid>
module.exports = { holders, parents };
