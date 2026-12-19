// Jonathan "hand": a long-lived helper that sees and acts on the Windows desktop.
// Protocol: one JSON request per line on stdin, one JSON response per line on stdout.
//   request  {"id":1,"op":"observe", ...params}
//   response {"id":1,"ok":true, ...result}  or  {"id":1,"ok":false,"error":"..."}
// All coordinates are PHYSICAL screen pixels (the process is per-monitor DPI aware).
// C# 5 only (Windows PowerShell 5.1 compiles this), so no string interpolation or ?. operators.
using System;
using System.Collections;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows.Automation;

public static class JonathanHand
{
    static JavaScriptSerializer J;
    static StreamWriter Out;
    // Every input event Jonathan sends carries this tag, so it can be told apart from the user's.
    static readonly IntPtr Tag = new IntPtr(0x4A4E5448);
    static System.Speech.Synthesis.SpeechSynthesizer synth;
    static Dictionary<uint, string> procNames = new Dictionary<uint, string>();

    // ---------------------------------------------------------------- Win32
    [StructLayout(LayoutKind.Sequential)] public struct POINT { public int X; public int Y; }
    [StructLayout(LayoutKind.Sequential)] public struct RECT { public int Left, Top, Right, Bottom; }
    [StructLayout(LayoutKind.Sequential)] public struct MONITORINFO { public int cbSize; public RECT rcMonitor; public RECT rcWork; public uint dwFlags; }
    [StructLayout(LayoutKind.Sequential)] public struct MOUSEINPUT { public int dx, dy; public uint mouseData, dwFlags, time; public IntPtr dwExtraInfo; }
    [StructLayout(LayoutKind.Sequential)] public struct KEYBDINPUT { public ushort wVk, wScan; public uint dwFlags, time; public IntPtr dwExtraInfo; }
    [StructLayout(LayoutKind.Explicit)] public struct InputUnion { [FieldOffset(0)] public MOUSEINPUT mi; [FieldOffset(0)] public KEYBDINPUT ki; }
    [StructLayout(LayoutKind.Sequential)] public struct INPUT { public uint type; public InputUnion u; }
    public delegate bool EnumProc(IntPtr h, IntPtr l);

    [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr h);
    [DllImport("user32.dll")] static extern bool BringWindowToTop(IntPtr h);
    [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr h, int cmd);
    [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
    [DllImport("user32.dll")] static extern bool IsWindow(IntPtr h);
    [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder s, int n);
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
    [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc cb, IntPtr l);
    [DllImport("user32.dll")] static extern IntPtr GetWindow(IntPtr h, uint cmd);
    [DllImport("user32.dll")] static extern int GetWindowLong(IntPtr h, int idx);
    [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h, out RECT r);
    [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr h, int attr, out int val, int size);
    [DllImport("user32.dll")] static extern bool GetCursorPos(out POINT p);
    [DllImport("user32.dll")] static extern bool SetCursorPos(int x, int y);
    [DllImport("user32.dll")] static extern int GetSystemMetrics(int index);
    [DllImport("user32.dll", SetLastError = true)] static extern uint SendInput(uint n, INPUT[] inputs, int size);
    [DllImport("user32.dll")] static extern uint MapVirtualKey(uint code, uint type);
    [DllImport("user32.dll")] static extern IntPtr MonitorFromWindow(IntPtr h, uint flags);
    [DllImport("user32.dll")] static extern IntPtr MonitorFromPoint(POINT p, uint flags);
    [DllImport("user32.dll")] static extern bool GetMonitorInfo(IntPtr m, ref MONITORINFO mi);
    [DllImport("user32.dll")] static extern bool SetProcessDpiAwarenessContext(IntPtr v);
    [DllImport("user32.dll")] static extern bool SetProcessDPIAware();
    [DllImport("user32.dll")] static extern IntPtr FindWindow(string cls, string title);

    const uint INPUT_MOUSE = 0, INPUT_KEYBOARD = 1;
    const uint KEYEVENTF_EXTENDEDKEY = 1, KEYEVENTF_KEYUP = 2, KEYEVENTF_UNICODE = 4;

    // ---------------------------------------------------------------- main loop
    public static void Run()
    {
        try { SetProcessDpiAwarenessContext(new IntPtr(-4)); } catch { try { SetProcessDPIAware(); } catch { } }
        J = new JavaScriptSerializer();
        J.MaxJsonLength = int.MaxValue;
        var input = new StreamReader(Console.OpenStandardInput(), new UTF8Encoding(false));
        Out = new StreamWriter(Console.OpenStandardOutput(), new UTF8Encoding(false));
        Out.AutoFlush = true;
        var hello = new Dictionary<string, object>();
        hello["ready"] = true;
        hello["pid"] = Process.GetCurrentProcess().Id;
        Send(hello);
        string line;
        while ((line = input.ReadLine()) != null)
        {
            if (line.Trim().Length == 0) continue;
            object id = null;
            try
            {
                var q = J.Deserialize<Dictionary<string, object>>(line);
                if (q.ContainsKey("id")) id = q["id"];
                var r = Handle(q);
                r["id"] = id;
                r["ok"] = true;
                Send(r);
            }
            catch (Exception e)
            {
                var r = new Dictionary<string, object>();
                r["id"] = id;
                r["ok"] = false;
                r["error"] = e.InnerException != null ? e.InnerException.Message : e.Message;
                Send(r);
            }
        }
    }

    static void Send(Dictionary<string, object> d) { Out.WriteLine(J.Serialize(d)); }

    static Dictionary<string, object> Handle(Dictionary<string, object> q)
    {
        string op = S(q, "op", "");
        switch (op)
        {
            case "ping": return new Dictionary<string, object>();
            case "observe": return Observe(q);
            case "foreground": { var r = new Dictionary<string, object>(); r["window"] = WinInfo(GetForegroundWindow()); return r; }
            case "windows": return Windows();
            case "focus": return Focus(q);
            case "cursor": { POINT p; GetCursorPos(out p); var r = new Dictionary<string, object>(); r["x"] = p.X; r["y"] = p.Y; return r; }
            case "move": MoveSmooth(I(q, "x", 0), I(q, "y", 0), I(q, "ms", 0)); return new Dictionary<string, object>();
            case "click": return Click(q);
            case "scroll": return Scroll(q);
            case "keys": return Keys(q);
            case "type": return TypeText(q);
            case "launch": return Launch(q);
            case "pointInfo": return PointInfo(q);
            case "thumb": return Thumb(q);
            case "waitChange": return WaitChange(q);
            case "paste": return Paste(q);
            case "clipboardText": return ClipboardText();
            case "setClipboard": return SetClipboard(q);
            case "volume": return Volume(q);
            case "recycle": return Recycle(q);
            case "saveScreenshot": return SaveScreenshot(q);
            case "theme": return Theme(q);
            case "power": return Power();
            case "say": return Say(q);
            case "stopSpeaking": if (synth != null) synth.SpeakAsyncCancelAll(); return new Dictionary<string, object>();
            case "taskbarSearch": return TaskbarSearch();
            case "searchResults": return SearchResults(q);
            case "tabs": return Tabs(q);
            case "pageText": return PageText(q);
            case "selectTab": return SelectTab(q);
            default: throw new Exception("unknown op " + op);
        }
    }

    // ---------------------------------------------------------------- params
    static string S(Dictionary<string, object> q, string k, string d) { return q.ContainsKey(k) && q[k] != null ? Convert.ToString(q[k]) : d; }
    static int I(Dictionary<string, object> q, string k, int d) { return q.ContainsKey(k) && q[k] != null ? (int)Math.Round(Convert.ToDouble(q[k])) : d; }
    static bool B(Dictionary<string, object> q, string k, bool d) { return q.ContainsKey(k) && q[k] != null ? Convert.ToBoolean(q[k]) : d; }

    // ---------------------------------------------------------------- windows
    static string ProcName(uint pid)
    {
        string n;
        if (procNames.TryGetValue(pid, out n)) return n;
        try { n = Process.GetProcessById((int)pid).ProcessName; } catch { n = ""; }
        procNames[pid] = n;
        return n;
    }

    static Dictionary<string, object> WinInfo(IntPtr h)
    {
        var d = new Dictionary<string, object>();
        d["hwnd"] = h.ToInt64();
        if (h == IntPtr.Zero) { d["title"] = ""; d["process"] = ""; d["pid"] = 0; return d; }
        var sb = new StringBuilder(512);
        GetWindowText(h, sb, 512);
        d["title"] = sb.ToString();
        var cls = new StringBuilder(256);
        GetClassName(h, cls, 256);
        d["class"] = cls.ToString();
        uint pid;
        GetWindowThreadProcessId(h, out pid);
        d["pid"] = (int)pid;
        d["process"] = ProcName(pid);
        RECT r;
        if (GetWindowRect(h, out r)) d["rect"] = new int[] { r.Left, r.Top, r.Right - r.Left, r.Bottom - r.Top };
        d["minimized"] = IsIconic(h);
        return d;
    }

    static bool IsAltTabWindow(IntPtr h)
    {
        if (!IsWindowVisible(h)) return false;
        if (GetWindow(h, 4) != IntPtr.Zero) return false; // owned windows (dialog children) are skipped
        int ex = GetWindowLong(h, -20);
        if ((ex & 0x80) != 0) return false; // WS_EX_TOOLWINDOW
        int cloaked;
        if (DwmGetWindowAttribute(h, 14, out cloaked, 4) == 0 && cloaked != 0) return false;
        var sb = new StringBuilder(8);
        return GetWindowText(h, sb, 8) > 0;
    }

    static Dictionary<string, object> Windows()
    {
        var list = new List<Dictionary<string, object>>();
        EnumWindows(delegate (IntPtr h, IntPtr l)
        {
            if (IsAltTabWindow(h)) list.Add(WinInfo(h));
            return true;
        }, IntPtr.Zero);
        var r = new Dictionary<string, object>();
        r["windows"] = list;
        r["foreground"] = GetForegroundWindow().ToInt64();
        return r;
    }

    static Dictionary<string, object> Focus(Dictionary<string, object> q)
    {
        IntPtr h = new IntPtr(Convert.ToInt64(q["hwnd"]));
        if (!IsWindow(h)) throw new Exception("window is gone");
        if (IsIconic(h)) ShowWindow(h, 9); // SW_RESTORE
        // Windows only lets the foreground owner change focus; a tagged Alt tap makes us eligible.
        KeyTap(0x12);
        SetForegroundWindow(h);
        BringWindowToTop(h);
        Thread.Sleep(80);
        var r = new Dictionary<string, object>();
        r["focused"] = GetForegroundWindow() == h;
        r["window"] = WinInfo(GetForegroundWindow());
        return r;
    }

    // ---------------------------------------------------------------- monitors
    static RECT MonitorRectFor(IntPtr hwnd)
    {
        IntPtr m = MonitorFromWindow(hwnd, 2); // nearest
        var mi = new MONITORINFO();
        mi.cbSize = Marshal.SizeOf(typeof(MONITORINFO));
        GetMonitorInfo(m, ref mi);
        return mi.rcMonitor;
    }

    // ---------------------------------------------------------------- observe
    class Snap
    {
        public List<Dictionary<string, object>> Elements = new List<Dictionary<string, object>>();
        public List<Rectangle> Masks = new List<Rectangle>();
    }

    static readonly HashSet<string> Interactive = new HashSet<string>(new string[] {
        "button", "checkbox", "combobox", "edit", "hyperlink", "listitem", "menuitem", "radiobutton",
        "tabitem", "treeitem", "splitbutton", "slider", "spinner", "dataitem", "document", "menubaritem" });

    static Snap CollectElements(IntPtr hwnd, RECT mon, int cap)
    {
        var snap = new Snap();
        AutomationElement root = AutomationElement.FromHandle(hwnd);
        var cr = new CacheRequest();
        cr.Add(AutomationElement.NameProperty);
        cr.Add(AutomationElement.ControlTypeProperty);
        cr.Add(AutomationElement.BoundingRectangleProperty);
        cr.Add(AutomationElement.IsEnabledProperty);
        cr.Add(AutomationElement.IsPasswordProperty);
        cr.Add(AutomationElement.HasKeyboardFocusProperty);
        cr.Add(ValuePattern.ValueProperty);
        cr.AutomationElementMode = AutomationElementMode.None;
        AutomationElementCollection all;
        var cond = new AndCondition(
            new PropertyCondition(AutomationElement.IsControlElementProperty, true),
            new PropertyCondition(AutomationElement.IsOffscreenProperty, false));
        using (cr.Activate()) { all = root.FindAll(TreeScope.Descendants, cond); }

        var texts = new List<Dictionary<string, object>>();
        var seen = new HashSet<string>();
        foreach (AutomationElement el in all)
        {
            try
            {
                var ct = el.GetCachedPropertyValue(AutomationElement.ControlTypeProperty) as ControlType;
                if (ct == null) continue;
                string role = ct.ProgrammaticName.Replace("ControlType.", "").ToLowerInvariant();
                var br = (System.Windows.Rect)el.GetCachedPropertyValue(AutomationElement.BoundingRectangleProperty);
                if (br.IsEmpty || double.IsInfinity(br.Width) || br.Width < 4 || br.Height < 4) continue;
                int x = (int)br.X, y = (int)br.Y, w = (int)br.Width, h = (int)br.Height;
                int cx = x + w / 2, cy = y + h / 2;
                if (cx < mon.Left || cx >= mon.Right || cy < mon.Top || cy >= mon.Bottom) continue;
                bool pwd = (bool)el.GetCachedPropertyValue(AutomationElement.IsPasswordProperty);
                if (pwd) snap.Masks.Add(new Rectangle(x, y, w, h));
                string name = (el.GetCachedPropertyValue(AutomationElement.NameProperty) as string) ?? "";
                name = Clean(name, 80);
                bool interactive = Interactive.Contains(role);
                if (!interactive && role != "text") continue;
                if (name.Length == 0 && role != "edit" && role != "document" && role != "combobox") continue;
                string key = role + "|" + name + "|" + cx / 6 + "|" + cy / 6;
                if (!seen.Add(key)) continue;
                var d = new Dictionary<string, object>();
                d["role"] = pwd ? "password" : role;
                d["name"] = name;
                if (!pwd && (role == "edit" || role == "combobox"))
                {
                    var v = el.GetCachedPropertyValue(ValuePattern.ValueProperty) as string;
                    if (!string.IsNullOrEmpty(v)) d["value"] = Clean(v, 60);
                }
                if (!(bool)el.GetCachedPropertyValue(AutomationElement.IsEnabledProperty)) d["disabled"] = true;
                if ((bool)el.GetCachedPropertyValue(AutomationElement.HasKeyboardFocusProperty)) d["focused"] = true;
                d["rect"] = new int[] { x, y, w, h };
                if (interactive) { if (snap.Elements.Count < cap) snap.Elements.Add(d); }
                else if (texts.Count < 60) texts.Add(d);
            }
            catch { }
        }
        foreach (var t in texts) { if (snap.Elements.Count >= cap + 40) break; snap.Elements.Add(t); }
        return snap;
    }

    static string Clean(string s, int max)
    {
        var sb = new StringBuilder();
        foreach (char c in s) sb.Append(char.IsControl(c) ? ' ' : c);
        string r = sb.ToString().Trim();
        while (r.Contains("  ")) r = r.Replace("  ", " ");
        return r.Length > max ? r.Substring(0, max) + "…" : r;
    }

    static Dictionary<string, object> FocusInfo(int timeoutMs, List<Rectangle> masks)
    {
        var t = Task.Run(() =>
        {
            var el = AutomationElement.FocusedElement;
            if (el == null) return null;
            var d = new Dictionary<string, object>();
            d["role"] = el.Current.ControlType.ProgrammaticName.Replace("ControlType.", "").ToLowerInvariant();
            d["name"] = Clean(el.Current.Name ?? "", 80);
            d["password"] = el.Current.IsPassword;
            d["class"] = el.Current.ClassName ?? "";
            var r = el.Current.BoundingRectangle;
            if (!r.IsEmpty && !double.IsInfinity(r.Width)) d["rect"] = new int[] { (int)r.X, (int)r.Y, (int)r.Width, (int)r.Height };
            return d;
        });
        if (!t.Wait(timeoutMs)) return null;
        var f = t.Result;
        if (f != null && (bool)f["password"] && f.ContainsKey("rect"))
        {
            var a = (int[])f["rect"];
            masks.Add(new Rectangle(a[0], a[1], a[2], a[3]));
        }
        return f;
    }

    static Dictionary<string, object> Observe(Dictionary<string, object> q)
    {
        int maxEdge = I(q, "maxEdge", 1280);
        int quality = I(q, "quality", 70);
        bool marks = B(q, "marks", true);
        bool wantEls = B(q, "elements", true);
        bool wantImage = B(q, "image", true);
        int timeout = I(q, "elementsTimeout", 2500);
        int cap = I(q, "cap", 160);

        IntPtr fg = GetForegroundWindow();
        var res = new Dictionary<string, object>();
        res["window"] = WinInfo(fg);
        RECT mon = MonitorRectFor(fg);
        int mw = mon.Right - mon.Left, mh = mon.Bottom - mon.Top;
        res["monitor"] = new int[] { mon.Left, mon.Top, mw, mh };

        var sw = Stopwatch.StartNew();
        var masks = new List<Rectangle>();
        Snap snap = null;
        if (wantEls && fg != IntPtr.Zero)
        {
            var t = Task.Run(() => CollectElements(fg, mon, cap));
            try { if (t.Wait(timeout)) snap = t.Result; else res["elementsTimedOut"] = true; }
            catch (Exception e) { res["elementsError"] = e.InnerException != null ? e.InnerException.Message : e.Message; }
        }
        res["elementsMs"] = sw.ElapsedMilliseconds;
        if (snap != null) { res["elements"] = snap.Elements; masks.AddRange(snap.Masks); }
        var focus = FocusInfo(600, masks);
        res["focus"] = focus;
        if (focus == null) res["focusUnknown"] = true;

        if (wantImage)
        {
            sw.Restart();
            using (var bmp = new Bitmap(mw, mh, PixelFormat.Format24bppRgb))
            {
                using (var g = Graphics.FromImage(bmp))
                {
                    g.CopyFromScreen(mon.Left, mon.Top, 0, 0, new Size(mw, mh), CopyPixelOperation.SourceCopy);
                    // Password fields are blacked out in every frame before it leaves this machine.
                    foreach (var m in masks) g.FillRectangle(Brushes.Black, m.X - mon.Left, m.Y - mon.Top, m.Width, m.Height);
                }
                double s = Math.Min(1.0, (double)maxEdge / Math.Max(mw, mh));
                int iw = Math.Max(1, (int)(mw * s)), ih = Math.Max(1, (int)(mh * s));
                using (var small = new Bitmap(iw, ih, PixelFormat.Format24bppRgb))
                {
                    using (var g = Graphics.FromImage(small))
                    {
                        g.InterpolationMode = InterpolationMode.HighQualityBilinear;
                        g.DrawImage(bmp, 0, 0, iw, ih);
                        if (marks && snap != null) DrawMarks(g, snap.Elements, mon, s);
                    }
                    res["image"] = Jpeg(small, quality);
                    res["imageSize"] = new int[] { iw, ih };
                }
            }
            res["imageMs"] = sw.ElapsedMilliseconds;
        }
        return res;
    }

    // Small numbered tags at each interactive element's top-left corner ("set of marks").
    static void DrawMarks(Graphics g, List<Dictionary<string, object>> els, RECT mon, double s)
    {
        g.SmoothingMode = SmoothingMode.AntiAlias;
        g.TextRenderingHint = System.Drawing.Text.TextRenderingHint.AntiAliasGridFit;
        using (var font = new Font("Segoe UI", 8f, FontStyle.Bold, GraphicsUnit.Pixel))
        using (var bg = new SolidBrush(Color.FromArgb(215, 255, 214, 0)))
        using (var outline = new Pen(Color.FromArgb(150, 255, 200, 0), 1f))
        {
            for (int i = 0; i < els.Count; i++)
            {
                var e = els[i];
                if ((string)e["role"] == "text" || (string)e["role"] == "document") continue;
                var r = (int[])e["rect"];
                float x = (float)((r[0] - mon.Left) * s), y = (float)((r[1] - mon.Top) * s);
                float w = (float)(r[2] * s), h = (float)(r[3] * s);
                g.DrawRectangle(outline, x, y, w, h);
                string label = (i + 1).ToString();
                var size = g.MeasureString(label, font);
                g.FillRectangle(bg, x, y, size.Width + 1, size.Height - 1);
                g.DrawString(label, font, Brushes.Black, x + 0.5f, y - 0.5f);
            }
        }
    }

    static string Jpeg(Bitmap b, int quality)
    {
        ImageCodecInfo codec = null;
        foreach (var c in ImageCodecInfo.GetImageEncoders()) if (c.MimeType == "image/jpeg") codec = c;
        var ep = new EncoderParameters(1);
        ep.Param[0] = new EncoderParameter(System.Drawing.Imaging.Encoder.Quality, (long)quality);
        using (var ms = new MemoryStream())
        {
            b.Save(ms, codec, ep);
            return Convert.ToBase64String(ms.ToArray());
        }
    }

    // Tiny grayscale thumbnail of a screen region, for "did anything change?" checks.
    static Dictionary<string, object> Thumb(Dictionary<string, object> q)
    {
        int x = I(q, "x", 0), y = I(q, "y", 0), w = I(q, "w", 0), h = I(q, "h", 0), n = I(q, "n", 24);
        if (w <= 0 || h <= 0)
        {
            RECT m = MonitorRectFor(GetForegroundWindow());
            x = m.Left; y = m.Top; w = m.Right - m.Left; h = m.Bottom - m.Top;
        }
        var r = new Dictionary<string, object>();
        r["px"] = GrayGrid(x, y, w, h, n);
        return r;
    }

    // A small grayscale grid of a screen region (n x n), used to notice change.
    static int[] GrayGrid(int x, int y, int w, int h, int n)
    {
        var px = new int[n * n];
        using (var bmp = new Bitmap(w, h, PixelFormat.Format24bppRgb))
        {
            using (var g = Graphics.FromImage(bmp)) g.CopyFromScreen(x, y, 0, 0, new Size(w, h), CopyPixelOperation.SourceCopy);
            using (var small = new Bitmap(n, n, PixelFormat.Format24bppRgb))
            {
                using (var g = Graphics.FromImage(small)) { g.InterpolationMode = InterpolationMode.HighQualityBilinear; g.DrawImage(bmp, 0, 0, n, n); }
                var data = small.LockBits(new Rectangle(0, 0, n, n), ImageLockMode.ReadOnly, PixelFormat.Format24bppRgb);
                try
                {
                    var row = new byte[data.Stride];
                    for (int j = 0; j < n; j++)
                    {
                        Marshal.Copy(new IntPtr(data.Scan0.ToInt64() + (long)j * data.Stride), row, 0, data.Stride);
                        for (int i = 0; i < n; i++) px[j * n + i] = (row[i * 3 + 2] * 30 + row[i * 3 + 1] * 59 + row[i * 3] * 11) / 100;
                    }
                }
                finally { small.UnlockBits(data); }
            }
        }
        return px;
    }

    static int ChangedCells(int[] a, int[] b)
    {
        if (a == null || b == null || a.Length != b.Length) return 999;
        int c = 0;
        for (int i = 0; i < a.Length; i++) if (Math.Abs(a[i] - b[i]) > 6) c++;
        return c;
    }

    // Wait until the screen reacts (any region differs from its "before" grid), then until it is quiet.
    // Replaces fixed sleeps: returns as soon as something happened, or after maxMs if nothing did.
    static Dictionary<string, object> WaitChange(Dictionary<string, object> q)
    {
        int maxMs = I(q, "maxMs", 800), settleMs = I(q, "settleMs", 600), stableMs = I(q, "stableMs", 150);
        int minCells = I(q, "minCells", 2), every = Math.Max(20, I(q, "every", 40));
        var regs = new List<int[]>();
        var bases = new List<int[]>();
        foreach (object o in (IEnumerable)q["regions"])
        {
            var d = (Dictionary<string, object>)o;
            int x = I(d, "x", 0), y = I(d, "y", 0), w = I(d, "w", 0), h = I(d, "h", 0), n = I(d, "n", 24);
            if (w <= 0 || h <= 0)
            {
                RECT m = MonitorRectFor(GetForegroundWindow());
                x = m.Left; y = m.Top; w = m.Right - m.Left; h = m.Bottom - m.Top;
            }
            regs.Add(new int[] { x, y, w, h, n });
            var b = new List<int>();
            if (d.ContainsKey("base") && d["base"] != null) foreach (object v in (IEnumerable)d["base"]) b.Add(Convert.ToInt32(v));
            bases.Add(b.ToArray());
        }
        var sw = Stopwatch.StartNew();
        int k2 = regs.Count;
        var cells = new int[k2];
        var prev = new int[k2][];
        bool changed = false, settled = false;
        long changedAt = -1, quietSince = -1, lastT = 0;
        while (true)
        {
            bool moving = false;
            for (int k = 0; k < k2; k++)
            {
                var r = regs[k];
                var now = GrayGrid(r[0], r[1], r[2], r[3], r[4]);
                cells[k] = ChangedCells(bases[k], now);
                if (cells[k] >= minCells) changed = true;
                if (prev[k] != null && ChangedCells(prev[k], now) >= minCells) moving = true;
                prev[k] = now;
            }
            long t = sw.ElapsedMilliseconds;
            if (changed)
            {
                if (changedAt < 0) { changedAt = t; quietSince = -1; }
                else if (!moving) { if (quietSince < 0) quietSince = lastT; if (t - quietSince >= stableMs) { settled = true; break; } }
                else quietSince = -1;
                if (t - changedAt >= settleMs) break;
            }
            else if (t >= maxMs) break;
            lastT = t;
            Thread.Sleep(every);
        }
        var res = new Dictionary<string, object>();
        res["changed"] = changed;
        res["settled"] = settled;
        res["ms"] = sw.ElapsedMilliseconds;
        res["cells"] = cells;
        var frac = new double[k2];
        for (int k = 0; k < k2; k++) frac[k] = (double)cells[k] / Math.Max(1, regs[k][4] * regs[k][4]);
        res["frac"] = frac;
        return res;
    }

    // Paste text into the focused app (fast for long text), then put the user's clipboard back.
    static Dictionary<string, object> ClipboardText()
    {
        string text = "";
        var th = new Thread(() =>
        {
            for (int i = 0; i < 6; i++)
            {
                try { text = System.Windows.Forms.Clipboard.ContainsText() ? System.Windows.Forms.Clipboard.GetText() : ""; return; }
                catch (ExternalException) { Thread.Sleep(60); }
            }
        });
        th.SetApartmentState(ApartmentState.STA);
        th.Start();
        th.Join(3000);
        var r = new Dictionary<string, object>();
        r["text"] = text;
        return r;
    }

    static Dictionary<string, object> SetClipboard(Dictionary<string, object> q)
    {
        string text = S(q, "text", "");
        bool ok = false;
        var th = new Thread(() =>
        {
            for (int i = 0; i < 6 && !ok; i++)
            {
                try { if (text.Length == 0) System.Windows.Forms.Clipboard.Clear(); else System.Windows.Forms.Clipboard.SetText(text); ok = true; }
                catch (ExternalException) { Thread.Sleep(60); }
            }
        });
        th.SetApartmentState(ApartmentState.STA);
        th.Start();
        th.Join(3000);
        if (!ok) throw new Exception("The clipboard is busy.");
        return new Dictionary<string, object>();
    }

    static Dictionary<string, object> Paste(Dictionary<string, object> q)
    {
        string text = S(q, "text", "");
        bool enter = B(q, "enter", false);
        Exception err = null;
        var th = new Thread(() =>
        {
            try
            {
                string old = null;
                try { if (System.Windows.Forms.Clipboard.ContainsText()) old = System.Windows.Forms.Clipboard.GetText(); } catch { }
                bool set = false;
                for (int i = 0; i < 6 && !set; i++)
                {
                    try { System.Windows.Forms.Clipboard.SetText(text.Length == 0 ? " " : text); set = true; }
                    catch (ExternalException) { Thread.Sleep(60); }
                }
                if (!set) throw new Exception("The clipboard is busy.");
                SendInputs(new List<INPUT> { Key(0x11, false), Key(0x56, false) });
                Thread.Sleep(30);
                SendInputs(new List<INPUT> { Key(0x56, true), Key(0x11, true) });
                Thread.Sleep(350);
                if (enter) { KeyTap(0x0D); Thread.Sleep(60); }
                if (q.ContainsKey("restore")) old = S(q, "restore", "");
                if (old != null && old.Length > 0) { try { System.Windows.Forms.Clipboard.SetText(old); } catch { } }
            }
            catch (Exception e) { err = e; }
        });
        th.SetApartmentState(ApartmentState.STA);
        th.Start();
        if (!th.Join(5000)) throw new Exception("Paste timed out.");
        if (err != null) throw err;
        return new Dictionary<string, object>();
    }

    // ---------------------------------------------------------------- system
    [ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")] class MMDeviceEnumeratorCo { }
    [ComImport, Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IMMDeviceEnumerator
    {
        int EnumAudioEndpoints(int dataFlow, int stateMask, out IntPtr devices);
        int GetDefaultAudioEndpoint(int dataFlow, int role, out IMMDevice device);
    }
    [ComImport, Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IMMDevice
    {
        int Activate(ref Guid iid, int clsCtx, IntPtr activationParams, [MarshalAs(UnmanagedType.IUnknown)] out object iface);
    }
    [ComImport, Guid("5CDF2C82-841E-4546-9722-0CF74078229A"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IAudioEndpointVolume
    {
        int RegisterControlChangeNotify(IntPtr notify);
        int UnregisterControlChangeNotify(IntPtr notify);
        int GetChannelCount(out uint count);
        int SetMasterVolumeLevel(float db, ref Guid ctx);
        int SetMasterVolumeLevelScalar(float level, ref Guid ctx);
        int GetMasterVolumeLevel(out float db);
        int GetMasterVolumeLevelScalar(out float level);
        int SetChannelVolumeLevel(uint ch, float db, ref Guid ctx);
        int SetChannelVolumeLevelScalar(uint ch, float level, ref Guid ctx);
        int GetChannelVolumeLevel(uint ch, out float db);
        int GetChannelVolumeLevelScalar(uint ch, out float level);
        int SetMute([MarshalAs(UnmanagedType.Bool)] bool mute, ref Guid ctx);
        int GetMute([MarshalAs(UnmanagedType.Bool)] out bool mute);
    }

    // Speaker volume: read it, set it (0-100) and/or mute or unmute.
    static Dictionary<string, object> Volume(Dictionary<string, object> q)
    {
        var en = (IMMDeviceEnumerator)new MMDeviceEnumeratorCo();
        IMMDevice dev;
        Marshal.ThrowExceptionForHR(en.GetDefaultAudioEndpoint(0 /* render */, 1 /* multimedia */, out dev));
        Guid iid = typeof(IAudioEndpointVolume).GUID;
        object o;
        Marshal.ThrowExceptionForHR(dev.Activate(ref iid, 23 /* CLSCTX_ALL */, IntPtr.Zero, out o));
        var vol = (IAudioEndpointVolume)o;
        Guid ctx = Guid.Empty;
        if (q.ContainsKey("level") && q["level"] != null)
        {
            float lv = (float)Math.Max(0, Math.Min(100, Convert.ToDouble(q["level"]))) / 100f;
            Marshal.ThrowExceptionForHR(vol.SetMasterVolumeLevelScalar(lv, ref ctx));
            if (lv > 0) vol.SetMute(false, ref ctx);
        }
        if (q.ContainsKey("mute") && q["mute"] != null) Marshal.ThrowExceptionForHR(vol.SetMute(Convert.ToBoolean(q["mute"]), ref ctx));
        float level; bool muted;
        vol.GetMasterVolumeLevelScalar(out level);
        vol.GetMute(out muted);
        var r = new Dictionary<string, object>();
        r["level"] = (int)Math.Round(level * 100);
        r["muted"] = muted;
        return r;
    }

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    struct SHFILEOPSTRUCT
    {
        public IntPtr hwnd; public uint wFunc; public string pFrom; public string pTo; public ushort fFlags;
        [MarshalAs(UnmanagedType.Bool)] public bool fAnyOperationsAborted; public IntPtr hNameMappings; public string lpszProgressTitle;
    }
    [DllImport("shell32.dll", CharSet = CharSet.Unicode)] static extern int SHFileOperation(ref SHFILEOPSTRUCT op);

    // Move a file or folder to the Recycle Bin (never a permanent delete).
    static Dictionary<string, object> Recycle(Dictionary<string, object> q)
    {
        string p = S(q, "path", "");
        if (p.Length < 4 || (!File.Exists(p) && !Directory.Exists(p))) throw new Exception("No such file or folder.");
        var op = new SHFILEOPSTRUCT();
        op.wFunc = 3; // FO_DELETE
        op.pFrom = p + "\0";
        op.fFlags = 0x40 | 0x10 | 0x4 | 0x400; // ALLOWUNDO | NOCONFIRMATION | SILENT | NOERRORUI
        int rc = SHFileOperation(ref op);
        if (rc != 0 || op.fAnyOperationsAborted) throw new Exception("Windows couldn't move it to the Recycle Bin (code " + rc + ").");
        var r = new Dictionary<string, object>();
        r["recycled"] = !File.Exists(p) && !Directory.Exists(p);
        return r;
    }

    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern IntPtr SendMessageTimeout(IntPtr h, uint msg, IntPtr w, string l, uint flags, uint timeout, out IntPtr result);

    // Dark or light mode for apps and Windows, applied live.
    static Dictionary<string, object> Theme(Dictionary<string, object> q)
    {
        const string key = @"Software\Microsoft\Windows\CurrentVersion\Themes\Personalize";
        using (var k = Microsoft.Win32.Registry.CurrentUser.CreateSubKey(key))
        {
            if (q.ContainsKey("dark") && q["dark"] != null)
            {
                int light = Convert.ToBoolean(q["dark"]) ? 0 : 1;
                k.SetValue("AppsUseLightTheme", light, Microsoft.Win32.RegistryValueKind.DWord);
                k.SetValue("SystemUsesLightTheme", light, Microsoft.Win32.RegistryValueKind.DWord);
                IntPtr res;
                SendMessageTimeout(new IntPtr(0xffff), 0x001A, IntPtr.Zero, "ImmersiveColorSet", 0x0002, 1000, out res);
            }
            var r = new Dictionary<string, object>();
            object v = k.GetValue("AppsUseLightTheme");
            r["dark"] = v != null && Convert.ToInt32(v) == 0;
            return r;
        }
    }

    // Battery level and whether the charger is plugged in.
    static Dictionary<string, object> Power()
    {
        var ps = System.Windows.Forms.SystemInformation.PowerStatus;
        var r = new Dictionary<string, object>();
        r["hasBattery"] = ps.BatteryChargeStatus != System.Windows.Forms.BatteryChargeStatus.NoSystemBattery;
        r["percent"] = (int)Math.Round(ps.BatteryLifePercent * 100);
        r["plugged"] = ps.PowerLineStatus == System.Windows.Forms.PowerLineStatus.Online;
        r["minutesLeft"] = ps.BatteryLifeRemaining > 0 ? ps.BatteryLifeRemaining / 60 : -1;
        return r;
    }

    // Save a PNG of the monitor with the foreground window.
    static Dictionary<string, object> SaveScreenshot(Dictionary<string, object> q)
    {
        // A region (physical pixels) or the whole monitor of the active window. Optionally also put it on the clipboard.
        string p = S(q, "path", "");
        if (p.Length == 0) throw new Exception("No path.");
        RECT m = MonitorRectFor(GetForegroundWindow());
        int x0 = m.Left, y0 = m.Top, w = m.Right - m.Left, h = m.Bottom - m.Top;
        var rect = q.ContainsKey("rect") ? q["rect"] as ArrayList : null;
        if (rect != null && rect.Count == 4)
        {
            x0 = Convert.ToInt32(rect[0]); y0 = Convert.ToInt32(rect[1]);
            w = Math.Max(8, Convert.ToInt32(rect[2])); h = Math.Max(8, Convert.ToInt32(rect[3]));
        }
        bool clip = B(q, "clipboard", false);
        using (var bmp = new Bitmap(w, h, PixelFormat.Format24bppRgb))
        {
            using (var g = Graphics.FromImage(bmp)) g.CopyFromScreen(x0, y0, 0, 0, new Size(w, h), CopyPixelOperation.SourceCopy);
            Directory.CreateDirectory(Path.GetDirectoryName(p));
            bmp.Save(p, ImageFormat.Png);
            if (clip)
            {
                Exception err = null;
                var th = new Thread(() =>
                {
                    for (int i = 0; i < 6; i++)
                    {
                        try { System.Windows.Forms.Clipboard.SetImage(bmp); err = null; return; }
                        catch (Exception e) { err = e; Thread.Sleep(60); }
                    }
                });
                th.SetApartmentState(ApartmentState.STA);
                th.Start();
                th.Join(4000);
                if (err != null) throw new Exception("The clipboard is busy.");
            }
        }
        var r = new Dictionary<string, object>();
        r["path"] = p;
        r["rect"] = new int[] { x0, y0, w, h };
        return r;
    }

    // What is under a point (for safety checks and aiming a raw click).
    static Dictionary<string, object> PointInfo(Dictionary<string, object> q)
    {
        int x = I(q, "x", 0), y = I(q, "y", 0);
        var t = Task.Run(() =>
        {
            var el = AutomationElement.FromPoint(new System.Windows.Point(x, y));
            var d = new Dictionary<string, object>();
            if (el == null) return d;
            AutomationElement cur = el;
            for (int i = 0; i < 4 && cur != null; i++)
            {
                string n = cur.Current.Name ?? "";
                if (n.Trim().Length > 0) break;
                cur = TreeWalker.ControlViewWalker.GetParent(cur);
            }
            if (cur == null) cur = el;
            d["role"] = cur.Current.ControlType.ProgrammaticName.Replace("ControlType.", "").ToLowerInvariant();
            d["name"] = Clean(cur.Current.Name ?? "", 80);
            d["password"] = el.Current.IsPassword;
            d["pid"] = el.Current.ProcessId;
            d["process"] = ProcName((uint)el.Current.ProcessId);
            var r = cur.Current.BoundingRectangle;
            if (!r.IsEmpty && !double.IsInfinity(r.Width)) d["rect"] = new int[] { (int)r.X, (int)r.Y, (int)r.Width, (int)r.Height };
            return d;
        });
        var res = t.Wait(1200) ? t.Result : new Dictionary<string, object>();
        if (res.Count == 0) res["unknown"] = true;
        return res;
    }

    // ---------------------------------------------------------------- input
    static void SendInputs(List<INPUT> list)
    {
        if (list.Count == 0) return;
        var arr = list.ToArray();
        uint sent = SendInput((uint)arr.Length, arr, Marshal.SizeOf(typeof(INPUT)));
        if (sent != arr.Length) throw new Exception("Windows blocked the input (an admin window may be in front)");
    }

    static INPUT Mouse(uint flags, uint data)
    {
        var i = new INPUT();
        i.type = INPUT_MOUSE;
        i.u.mi.dwFlags = flags;
        i.u.mi.mouseData = data;
        i.u.mi.dwExtraInfo = Tag;
        return i;
    }

    static bool Extended(ushort vk)
    {
        return (vk >= 0x21 && vk <= 0x28) || vk == 0x2D || vk == 0x2E || vk == 0x5B || vk == 0x5C || vk == 0x5D
            || vk == 0x6F || vk == 0x90 || vk == 0xA3 || vk == 0xA5 || vk == 0x2C;
    }

    static INPUT Key(ushort vk, bool up)
    {
        var i = new INPUT();
        i.type = INPUT_KEYBOARD;
        i.u.ki.wVk = vk;
        i.u.ki.wScan = (ushort)MapVirtualKey(vk, 0);
        i.u.ki.dwFlags = (up ? KEYEVENTF_KEYUP : 0) | (Extended(vk) ? KEYEVENTF_EXTENDEDKEY : 0);
        i.u.ki.dwExtraInfo = Tag;
        return i;
    }

    static void KeyTap(ushort vk) { SendInputs(new List<INPUT> { Key(vk, false), Key(vk, true) }); }

    static void MoveSmooth(int tx, int ty, int ms)
    {
        POINT p;
        GetCursorPos(out p);
        int steps = Math.Max(1, ms / 8);
        for (int i = 1; i <= steps; i++)
        {
            double t = (double)i / steps;
            double e = t < 0.5 ? 4 * t * t * t : 1 - Math.Pow(-2 * t + 2, 3) / 2; // ease in-out
            SetCursorPos((int)Math.Round(p.X + (tx - p.X) * e), (int)Math.Round(p.Y + (ty - p.Y) * e));
            if (i < steps) Thread.Sleep(8);
        }
        SetCursorPos(tx, ty);
    }

    // An absolute pointer move as part of a SendInput batch (virtual desktop, exact pixel). Moves inside one
    // batch are never interleaved with other input, so "move there, press, release, move back" can't land elsewhere.
    static INPUT MoveTo(int x, int y)
    {
        int vx = GetSystemMetrics(76), vy = GetSystemMetrics(77), vw = Math.Max(1, GetSystemMetrics(78)), vh = Math.Max(1, GetSystemMetrics(79));
        var i = Mouse(0x0001 | 0x2000 | 0x4000 | 0x8000, 0); // MOVE | MOVE_NOCOALESCE | VIRTUALDESK | ABSOLUTE
        // Windows maps n back to (n * width) >> 16, so round up to land on exactly this pixel.
        i.u.mi.dx = (int)Math.Ceiling((x - vx) * 65536.0 / vw);
        i.u.mi.dy = (int)Math.Ceiling((y - vy) * 65536.0 / vh);
        return i;
    }

    // Put the user's pointer back where it was. The batch move is exact to a pixel; this fixes any rounding,
    // but only if the user hasn't moved the mouse in the meantime.
    static void RestoreCursor(POINT home)
    {
        Thread.Sleep(8);
        POINT now; GetCursorPos(out now);
        if (Math.Abs(now.X - home.X) <= 2 && Math.Abs(now.Y - home.Y) <= 2 && (now.X != home.X || now.Y != home.Y)) SetCursorPos(home.X, home.Y);
    }

    // Clicks without taking the user's pointer: it jumps to the target, clicks and comes straight back
    // (about 15 ms, so it isn't seen to move). Jonathan's own on-screen pointer shows where it acts.
    // {"glide":true} moves the real pointer there visibly and leaves it, the old way.
    static Dictionary<string, object> Click(Dictionary<string, object> q)
    {
        int x = I(q, "x", 0), y = I(q, "y", 0), count = Math.Max(1, Math.Min(3, I(q, "count", 1)));
        string button = S(q, "button", "left");
        uint down = 0x2, up = 0x4;
        if (button == "right") { down = 0x8; up = 0x10; }
        else if (button == "middle") { down = 0x20; up = 0x40; }
        if (B(q, "glide", false))
        {
            MoveSmooth(x, y, I(q, "ms", 180));
            Thread.Sleep(30);
            for (int i = 0; i < count; i++)
            {
                SendInputs(new List<INPUT> { Mouse(down, 0) });
                Thread.Sleep(25);
                SendInputs(new List<INPUT> { Mouse(up, 0) });
                if (i + 1 < count) Thread.Sleep(60);
            }
            return new Dictionary<string, object>();
        }
        POINT home; GetCursorPos(out home);
        SetCursorPos(x, y); // exact pixel; the press below lands here
        var press = new List<INPUT>();
        for (int i = 0; i < count; i++)
        {
            if (i > 0) press.Add(Mouse(up, 0));
            press.Add(Mouse(down, 0));
        }
        // Down now; up a moment later with the move home in the same batch (some apps ignore a zero-length press).
        SendInputs(press);
        Thread.Sleep(12);
        SendInputs(new List<INPUT> { Mouse(up, 0), MoveTo(home.X, home.Y) });
        RestoreCursor(home);
        return new Dictionary<string, object>();
    }

    // Scrolls the window under (x, y) the same way: the wheel turns there and the pointer comes straight back.
    static Dictionary<string, object> Scroll(Dictionary<string, object> q)
    {
        int x = I(q, "x", -1), y = I(q, "y", -1);
        int dy = I(q, "dy", 0), dx = I(q, "dx", 0); // in notches; positive dy = down
        var wheel = new List<INPUT>();
        for (int i = 0; i < Math.Min(30, Math.Abs(dy)); i++) wheel.Add(Mouse(0x800, (uint)(dy > 0 ? -120 : 120)));
        for (int i = 0; i < Math.Min(30, Math.Abs(dx)); i++) wheel.Add(Mouse(0x1000, (uint)(dx > 0 ? 120 : -120)));
        if (x < 0 || y < 0)
        {
            foreach (var w in wheel) { SendInputs(new List<INPUT> { w }); Thread.Sleep(15); }
            return new Dictionary<string, object>();
        }
        POINT home; GetCursorPos(out home);
        SetCursorPos(x, y);
        var batch = new List<INPUT>();
        batch.AddRange(wheel);
        batch.Add(MoveTo(home.X, home.Y));
        SendInputs(batch);
        RestoreCursor(home);
        return new Dictionary<string, object>();
    }

    // {"vks":[17,84]} presses modifiers in order and releases in reverse.
    static Dictionary<string, object> Keys(Dictionary<string, object> q)
    {
        var vks = new List<ushort>();
        foreach (object o in (IEnumerable)q["vks"]) vks.Add((ushort)Convert.ToInt32(o));
        int repeat = Math.Max(1, Math.Min(20, I(q, "repeat", 1)));
        for (int r = 0; r < repeat; r++)
        {
            var list = new List<INPUT>();
            foreach (var v in vks) list.Add(Key(v, false));
            SendInputs(list);
            Thread.Sleep(30);
            list = new List<INPUT>();
            for (int i = vks.Count - 1; i >= 0; i--) list.Add(Key(vks[i], true));
            SendInputs(list);
            if (r + 1 < repeat) Thread.Sleep(40);
        }
        return new Dictionary<string, object>();
    }

    static Dictionary<string, object> TypeText(Dictionary<string, object> q)
    {
        string text = S(q, "text", "");
        int delay = I(q, "delay", 6);
        foreach (char c in text)
        {
            if (c == '\r') continue;
            if (c == '\n') { KeyTap(0x0D); Thread.Sleep(delay); continue; }
            if (c == '\t') { KeyTap(0x09); Thread.Sleep(delay); continue; }
            var down = new INPUT(); down.type = INPUT_KEYBOARD; down.u.ki.wScan = c; down.u.ki.dwFlags = KEYEVENTF_UNICODE; down.u.ki.dwExtraInfo = Tag;
            var up = down; up.u.ki.dwFlags = KEYEVENTF_UNICODE | KEYEVENTF_KEYUP;
            SendInputs(new List<INPUT> { down, up });
            Thread.Sleep(delay);
        }
        return new Dictionary<string, object>();
    }

    // ---------------------------------------------------------------- apps
    static Dictionary<string, object> Launch(Dictionary<string, object> q)
    {
        string appId = S(q, "appId", "");
        string target = S(q, "target", "");
        if (appId.Length > 0) Process.Start("explorer.exe", "shell:AppsFolder\\" + appId);
        else if (target.Length > 0) Process.Start(new ProcessStartInfo(target, S(q, "args", "")) { UseShellExecute = true });
        else throw new Exception("nothing to launch");
        return new Dictionary<string, object>();
    }

    // The taskbar's search box (Windows 11), so the pointer can visibly go there.
    static Dictionary<string, object> TaskbarSearch()
    {
        var r = new Dictionary<string, object>();
        var t = Task.Run(() =>
        {
            IntPtr tray = FindWindow("Shell_TrayWnd", null);
            if (tray == IntPtr.Zero) return (int[])null;
            var root = AutomationElement.FromHandle(tray);
            foreach (AutomationElement e in root.FindAll(TreeScope.Descendants, Condition.TrueCondition))
            {
                string n = (e.Current.Name ?? "").ToLowerInvariant();
                string aid = (e.Current.AutomationId ?? "").ToLowerInvariant();
                if (aid.Contains("searchbutton") || aid == "searchboxbutton" || n == "search" || n.StartsWith("search,") || n.StartsWith("type here to search"))
                {
                    var b = e.Current.BoundingRectangle;
                    if (!b.IsEmpty && b.Width > 4) return new int[] { (int)b.X, (int)b.Y, (int)b.Width, (int)b.Height };
                }
            }
            return (int[])null;
        });
        int[] rect = t.Wait(1500) ? t.Result : null;
        if (rect != null) r["rect"] = rect;
        return r;
    }

    // Reads the Start/Search flyout so Jonathan can check the best match before pressing Enter.
    static Dictionary<string, object> SearchResults(Dictionary<string, object> q)
    {
        var r = new Dictionary<string, object>();
        var t = Task.Run(() =>
        {
            var items = new List<Dictionary<string, object>>();
            IntPtr fg = GetForegroundWindow();
            var root = AutomationElement.FromHandle(fg);
            var cond = new OrCondition(
                new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.ListItem),
                new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.Button),
                new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.Text));
            foreach (AutomationElement e in root.FindAll(TreeScope.Descendants, cond))
            {
                if (items.Count >= 40) break;
                string n = Clean(e.Current.Name ?? "", 120);
                if (n.Length == 0 || e.Current.IsOffscreen) continue;
                var d = new Dictionary<string, object>();
                d["name"] = n;
                d["role"] = e.Current.ControlType.ProgrammaticName.Replace("ControlType.", "").ToLowerInvariant();
                d["id"] = e.Current.AutomationId ?? "";
                items.Add(d);
            }
            return items;
        });
        if (t.Wait(I(q, "timeout", 2000))) r["items"] = t.Result; else r["timedOut"] = true;
        r["window"] = WinInfo(GetForegroundWindow());
        return r;
    }

    // ---------------------------------------------------------------- browser tabs
    static readonly HashSet<string> Browsers = new HashSet<string>(new string[] { "chrome", "msedge", "brave", "firefox", "opera", "vivaldi", "arc" }, StringComparer.OrdinalIgnoreCase);

    // Tabs live in the browser's own UI, not the page: walk the tree but never enter a Document (web content).
    static List<AutomationElement> TabItems(IntPtr h)
    {
        var found = new List<AutomationElement>();
        var walker = TreeWalker.ControlViewWalker;
        var queue = new Queue<AutomationElement>();
        queue.Enqueue(AutomationElement.FromHandle(h));
        int visited = 0;
        while (queue.Count > 0 && visited < 3000)
        {
            var el = queue.Dequeue();
            visited++;
            ControlType ct;
            try { ct = el.Current.ControlType; } catch { continue; }
            if (ct == ControlType.Document) continue;
            if (ct == ControlType.TabItem) { found.Add(el); continue; }
            try
            {
                var c = walker.GetFirstChild(el);
                while (c != null) { queue.Enqueue(c); c = walker.GetNextSibling(c); }
            }
            catch { }
        }
        return found;
    }

    static Dictionary<string, object> Tabs(Dictionary<string, object> q)
    {
        var r = new Dictionary<string, object>();
        var t = Task.Run(() =>
        {
            var wins = new List<IntPtr>();
            EnumWindows(delegate (IntPtr h, IntPtr l)
            {
                if (IsAltTabWindow(h)) { uint pid; GetWindowThreadProcessId(h, out pid); if (Browsers.Contains(ProcName(pid))) wins.Add(h); }
                return true;
            }, IntPtr.Zero);
            var list = new List<Dictionary<string, object>>();
            foreach (var h in wins)
            {
                var w = WinInfo(h);
                var names = new List<string>();
                try { foreach (var el in TabItems(h)) names.Add(Clean(el.Current.Name ?? "", 120)); } catch { }
                w["tabs"] = names;
                list.Add(w);
            }
            return list;
        });
        if (t.Wait(I(q, "timeout", 4000))) r["browsers"] = t.Result; else r["timedOut"] = true;
        return r;
    }

    static Dictionary<string, object> SelectTab(Dictionary<string, object> q)
    {
        IntPtr h = new IntPtr(Convert.ToInt64(q["hwnd"]));
        int index = I(q, "index", 0);
        string expect = S(q, "name", "");
        if (!IsWindow(h)) throw new Exception("that browser window is gone");
        var fq = new Dictionary<string, object>();
        fq["hwnd"] = h.ToInt64();
        Focus(fq);
        Thread.Sleep(150);
        var r = new Dictionary<string, object>();
        var t = Task.Run(() =>
        {
            var tabs = TabItems(h);
            AutomationElement tab = null;
            if (index >= 0 && index < tabs.Count && (expect.Length == 0 || (tabs[index].Current.Name ?? "") == expect)) tab = tabs[index];
            if (tab == null && expect.Length > 0) foreach (var x in tabs) if ((x.Current.Name ?? "") == expect) { tab = x; break; }
            if (tab == null) return "missing";
            object pat;
            if (tab.TryGetCurrentPattern(SelectionItemPattern.Pattern, out pat)) { ((SelectionItemPattern)pat).Select(); return "selected"; }
            var b = tab.Current.BoundingRectangle;
            if (b.IsEmpty || double.IsInfinity(b.Width)) return "missing";
            return "click:" + (int)(b.X + b.Width / 2) + "," + (int)(b.Y + b.Height / 2);
        });
        string res = t.Wait(4000) ? t.Result : "timeout";
        if (res.StartsWith("click:"))
        {
            var xy = res.Substring(6).Split(',');
            var cq = new Dictionary<string, object>();
            cq["x"] = int.Parse(xy[0]); cq["y"] = int.Parse(xy[1]);
            Click(cq);
            res = "clicked";
        }
        Thread.Sleep(200);
        r["result"] = res;
        r["window"] = WinInfo(GetForegroundWindow());
        return r;
    }

    // ---------------------------------------------------------------- page text
    // The readable text of a window: for a browser, the web page (the active tab's Document); for an app, its controls.
    // Password fields are skipped. The model gets this as untrusted data.
    static Dictionary<string, object> PageText(Dictionary<string, object> q)
    {
        IntPtr h = q.ContainsKey("hwnd") ? new IntPtr(Convert.ToInt64(q["hwnd"])) : GetForegroundWindow();
        int maxChars = I(q, "maxChars", 12000);
        var r = new Dictionary<string, object>();
        r["window"] = WinInfo(h);
        var t = Task.Run(() =>
        {
            var walker = TreeWalker.ControlViewWalker;
            var root = AutomationElement.FromHandle(h);
            // Prefer the web page (a Document that is on screen), else the whole window. Search shallowly:
            // a full descendant search on a huge page (Gmail) can take many seconds.
            var sw = Stopwatch.StartNew();
            int budget = I(q, "budgetMs", 4500);
            AutomationElement doc = null;
            var bfs = new Queue<KeyValuePair<AutomationElement, int>>();
            bfs.Enqueue(new KeyValuePair<AutomationElement, int>(root, 0));
            int seen = 0;
            while (bfs.Count > 0 && doc == null && seen < 400 && sw.ElapsedMilliseconds < 1500)
            {
                var kv0 = bfs.Dequeue(); seen++;
                try
                {
                    var c0 = kv0.Key.Current;
                    if (c0.ControlType == ControlType.Document && !c0.IsOffscreen && c0.BoundingRectangle.Width > 200) { doc = kv0.Key; break; }
                    if (kv0.Value >= 14 || c0.ControlType == ControlType.Document) continue;
                    var ch0 = walker.GetFirstChild(kv0.Key);
                    while (ch0 != null) { bfs.Enqueue(new KeyValuePair<AutomationElement, int>(ch0, kv0.Value + 1)); ch0 = walker.GetNextSibling(ch0); }
                }
                catch { }
            }
            var start = doc ?? root;
            var lines = new List<string>();
            int chars = 0, nodes = 0;
            string last = "";
            var stack = new Stack<KeyValuePair<AutomationElement, int>>();
            stack.Push(new KeyValuePair<AutomationElement, int>(start, 0));
            while (stack.Count > 0 && nodes < 6000 && chars < maxChars && sw.ElapsedMilliseconds < budget)
            {
                var kv = stack.Pop();
                var el = kv.Key;
                nodes++;
                string name = "", value = "";
                ControlType ct = null;
                bool pw = false, off = false;
                try
                {
                    var c = el.Current;
                    ct = c.ControlType; name = c.Name ?? ""; pw = c.IsPassword; off = c.IsOffscreen;
                }
                catch { continue; }
                if (pw) continue;
                // Off-screen containers (rows below the fold, hidden panels): skip their whole subtree.
                if (off && kv.Value > 2) continue;
                var kids = new List<AutomationElement>();
                try
                {
                    var ch = walker.GetFirstChild(el);
                    while (ch != null && kids.Count < 400) { kids.Add(ch); ch = walker.GetNextSibling(ch); }
                }
                catch { }
                if (ct == ControlType.Edit)
                {
                    object vp;
                    try { if (el.TryGetCurrentPattern(ValuePattern.Pattern, out vp)) value = ((ValuePattern)vp).Current.Value ?? ""; } catch { }
                }
                string text = name.Trim();
                if (value.Length > 0 && value != name) text = (text.Length > 0 ? text + ": " : "") + value.Trim();
                bool leafish = kids.Count == 0 || ct == ControlType.Text || ct == ControlType.Hyperlink || ct == ControlType.DataItem
                    || ct == ControlType.ListItem || ct == ControlType.TreeItem || ct == ControlType.Header || ct == ControlType.Edit;
                if (!off && text.Length > 0 && leafish && ct != ControlType.Image)
                {
                    text = Clean(text, 600);
                    if (text != last && !last.Contains(text))
                    {
                        string prefix = (ct == ControlType.DataItem || ct == ControlType.ListItem || ct == ControlType.TreeItem) ? "• " : (ct == ControlType.Edit ? "[field] " : "");
                        lines.Add(prefix + text);
                        chars += text.Length + 1;
                        last = text;
                    }
                }
                for (int i = kids.Count - 1; i >= 0; i--) stack.Push(new KeyValuePair<AutomationElement, int>(kids[i], kv.Value + 1));
            }
            r["fromPage"] = doc != null;
            r["truncated"] = chars >= maxChars || nodes >= 6000 || sw.ElapsedMilliseconds >= budget;
            return string.Join("\n", lines);
        });
        if (t.Wait(I(q, "timeout", 6000))) r["text"] = t.Result; else { r["text"] = ""; r["timedOut"] = true; }
        return r;
    }

    // ---------------------------------------------------------------- speech out
    static Dictionary<string, object> Say(Dictionary<string, object> q)
    {
        string text = S(q, "text", "");
        if (synth == null)
        {
            synth = new System.Speech.Synthesis.SpeechSynthesizer();
            synth.SetOutputToDefaultAudioDevice();
        }
        synth.SpeakAsyncCancelAll();
        bool devanagari = false;
        foreach (char c in text) if (c >= 0x0900 && c <= 0x097F) { devanagari = true; break; }
        string want = devanagari ? "hi-IN" : "en-IN";
        string chosen = null;
        foreach (var v in synth.GetInstalledVoices())
        {
            if (!v.Enabled) continue;
            if (v.VoiceInfo.Culture.Name == want) { chosen = v.VoiceInfo.Name; break; }
        }
        if (chosen != null) synth.SelectVoice(chosen);
        synth.Rate = I(q, "rate", 1);
        synth.SpeakAsync(text);
        var r = new Dictionary<string, object>();
        r["voice"] = synth.Voice.Name;
        return r;
    }
}
