// Windows app that installs what the server needs, runs it, and shows how it is doing.
// Controls.cs holds how it looks. Built with the C# 5 compiler that ships in Windows, so it needs no runtime download; see build.ps1.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Linq;
using System.Net.NetworkInformation;
using System.Net.Sockets;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;
using System.Windows.Forms;

[assembly: AssemblyTitle("Bass Tab Studio Server")]
[assembly: AssemblyProduct("Bass Tab Studio Server")]
[assembly: AssemblyVersion("1.1.0.0")]

class ServerApp : Form
{
    enum State { Off, Busy, On, Failed }

    const int Port = 8000;
    const string OpenSignal = "BassTabStudioServer.Open";

    static readonly string LocalData = Environment.GetEnvironmentVariable("LOCALAPPDATA");
    static readonly string Data = Path.Combine(LocalData, "BassTabStudio");
    static readonly string Jobs = Path.Combine(Data, "jobs");
    static readonly string Backend = Path.Combine(Path.GetDirectoryName(Application.ExecutablePath), "backend");

    readonly Dot dot = new Dot();
    readonly Words status = Line(), detail = new Words(), song = Line(), step = Line(), percent = Line(), saved = Line(), address = Line();
    readonly ProgressLine progress = new ProgressLine();
    readonly FlatButton connect = new FlatButton(), view = new FlatButton(), copy, clear;
    readonly Toggle graphics;
    readonly Panel main = new Panel(), settings = new Panel();
    readonly TextBox log = new TextBox();
    readonly NotifyIcon tray = new NotifyIcon();

    // Only touched on the window's thread.
    readonly Dictionary<string, Import> imports = new Dictionary<string, Import>();
    State state = State.Off;
    bool processorOnly, quitting;

    // Shared with the thread that runs the server; hold "gate" to change them.
    readonly object gate = new object();
    ChildProcesses running;
    bool cancelled;

    class Import
    {
        public string id = "", title = "", status = "", stepLabel = "";
        public int progress = 0;
    }

    ServerApp()
    {
        Text = "Bass Tab Studio Server";
        Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
        AutoScaleMode = AutoScaleMode.None; // Look.Px does it
        ClientSize = new Size(Look.Px(560), Look.Px(532));
        MinimumSize = Size;
        StartPosition = FormStartPosition.CenterScreen;
        BackColor = Look.Back;
        ForeColor = Look.Ink;
        Font = Look.Body;

        const AnchorStyles wide = AnchorStyles.Top | AnchorStyles.Left | AnchorStyles.Right, right = AnchorStyles.Top | AnchorStyles.Right;
        Place(this, dot, 24, 34, 12, 12, AnchorStyles.Top | AnchorStyles.Left);
        Place(this, status, 48, 20, 336, 36, wide, Look.Title);
        Place(this, connect, 400, 16, 136, 44, right);
        Place(this, detail, 24, 68, 512, 40, wide, Look.Body, Look.Dim);
        foreach (Control page in new Control[] { main, settings, log }) Place(this, page, 24, 120, 512, 336, wide | AnchorStyles.Bottom);
        Place(this, view, 24, 472, 96, 36, AnchorStyles.Bottom | AnchorStyles.Left);

        Words phone = Line(), songs = Line();
        phone.Text = "On your phone";
        songs.Text = "Your song";
        Place(main, phone, 0, 8, 512, 24, wide, Look.Medium);
        Place(main, new Step(1, "Open the Bass Tab Studio app"), 0, 40, 512, 48, wide);
        Place(main, new Step(2, "First time only: tap Connect your PC, then Find my PC"), 0, 88, 512, 48, wide);
        Place(main, new Step(3, "Add a song. This PC writes the bass tab and sends it back"), 0, 136, 512, 48, wide);
        Place(main, songs, 0, 200, 512, 24, wide, Look.Medium);
        var card = new Card();
        Place(main, card, 0, 232, 512, 88, wide);
        Place(card, song, 16, 12, 400, 24, wide, Look.Medium);
        Place(card, step, 16, 36, 480, 20, wide, Look.Small, Look.Dim);
        Place(card, percent, 424, 12, 72, 24, right, Look.Mono);
        Place(card, progress, 16, 68, 480, 4, wide);
        percent.TextAlign = ContentAlignment.MiddleRight;

        AddSwitch(0, "Connect when I open this app", "Turn off to press Connect yourself", !Setting("manual"), on => Save("manual", !on));
        AddSwitch(1, "Keep going when I close the window", "Find it again next to the clock", Setting("tray"), on => Save("tray", on));
        graphics = AddSwitch(2, "Use the graphics card", "", !Setting("cpu"), on => { Save("cpu", !on); ShowGraphicsNote(); });
        AddRow(3, "Songs kept on this PC", saved);
        AddButton(3, "Show files", "Show files", 304, 96).Click += delegate { Directory.CreateDirectory(Jobs); Process.Start(Jobs); };
        clear = AddButton(3, "Delete", "Delete songs kept on this PC", 408, 104);
        clear.Click += delegate { ClearImports(); };
        AddRow(4, "If Find my PC does not work, type this on your phone", address);
        copy = AddButton(4, "Copy", "Copy address", 408, 104);
        copy.Click += delegate { Clipboard.SetDataObject(address.Text, true, 10, 50); copy.Text = "Copied"; };
        copy.Leave += delegate { copy.Text = "Copy"; };
        Words help = Line();
        help.Text = "Useful when you ask someone for help";
        AddRow(5, "Technical details", help);
        AddButton(5, "Show", "Show technical details", 408, 104).Click += delegate { ShowPage(log); };

        log.Multiline = log.ReadOnly = true;
        log.ScrollBars = ScrollBars.Vertical;
        log.BorderStyle = BorderStyle.None;
        log.BackColor = Look.Back;
        log.Font = Look.Log;
        log.ForeColor = Look.Dim;
        log.AccessibleName = "Technical details";
        log.HandleCreated += delegate { Look.SetWindowTheme(log.Handle, "DarkMode_Explorer", null); };
        view.Click += delegate { ShowPage(settings.Visible ? main : (Control)settings); };
        ShowPage(main);

        connect.Click += delegate { if (state == State.Busy || state == State.On) Disconnect(); else Connect(); };
        tray.Icon = Icon;
        tray.Text = Text;
        tray.DoubleClick += delegate { Reveal(); };
        tray.ContextMenuStrip = new ContextMenuStrip();
        tray.ContextMenuStrip.Items.Add("Open", null, delegate { Reveal(); });
        tray.ContextMenuStrip.Items.Add("Disconnect and close", null, delegate { quitting = true; Close(); quitting = false; });
        NetworkChange.NetworkAddressChanged += delegate { Post(ShowAddress); };

        ShowOff();
        ShowImport(null);
        Look.DarkFrame(this); // creates the window, which MeasureImports reports back to
        MeasureImports();
        Shown += delegate { connect.Select(); if (!Setting("manual")) Connect(); };
    }

    static Words Line() { return new Words { TextAlign = ContentAlignment.MiddleLeft }; }

    static void Place(Control parent, Control c, int x, int y, int width, int height, AnchorStyles anchor, Font font = null, Color? color = null)
    {
        c.SetBounds(Look.Px(x), Look.Px(y), Look.Px(width), Look.Px(height));
        c.Anchor = anchor;
        if (font != null) c.Font = font;
        if (color != null) c.ForeColor = color.Value;
        parent.Controls.Add(c);
    }

    // The settings page is six rows of the same height: a name, a line that explains it, and something to press.
    const int Row = 56;

    Toggle AddSwitch(int row, string text, string note, bool on, Action<bool> changed)
    {
        var toggle = new Toggle { Text = text, Note = note, Checked = on };
        toggle.CheckedChanged += delegate { changed(toggle.Checked); };
        Place(settings, toggle, 0, row * Row, 512, Row, AnchorStyles.Top | AnchorStyles.Left | AnchorStyles.Right);
        return toggle;
    }

    void AddRow(int row, string text, Words note)
    {
        Words name = Line();
        name.Text = text;
        Place(settings, name, 0, row * Row + 8, 400, 20, AnchorStyles.Top | AnchorStyles.Left);
        Place(settings, note, 0, row * Row + 28, 296, 20, AnchorStyles.Top | AnchorStyles.Left, Look.Small, Look.Dim);
    }

    FlatButton AddButton(int row, string text, string spokenName, int x, int width)
    {
        var button = new FlatButton { Text = text, AccessibleName = spokenName };
        Place(settings, button, x, row * Row + 12, width, 32, AnchorStyles.Top | AnchorStyles.Right);
        return button;
    }

    // The settings that differ from the defaults, one word per line.
    static string SettingsFile { get { return Path.Combine(Data, "settings.txt"); } }

    static string[] Settings { get { return File.Exists(SettingsFile) ? File.ReadAllLines(SettingsFile) : new string[0]; } }

    static bool Setting(string name) { return Settings.Contains(name); }

    static void Save(string name, bool on)
    {
        Directory.CreateDirectory(Data);
        File.WriteAllLines(SettingsFile, Settings.Where(s => s != name).Concat(on ? new[] { name } : new string[0]).ToArray());
    }

    void SetState(State next, string title, string text)
    {
        state = next;
        bool active = next == State.Busy || next == State.On;
        status.Text = title;
        status.ForeColor = next == State.Failed ? Look.Danger : Look.Ink;
        detail.Text = text;
        connect.Text = next == State.On ? "Disconnect" : active ? "Cancel" : next == State.Failed ? "Try again" : "Connect";
        connect.Primary = !active;
        dot.Color = next == State.On ? Look.Mint : next == State.Failed ? Look.Danger : Look.Track;
        foreach (Step s in main.Controls.OfType<Step>()) s.Active = next == State.On;
        ShowAddress();
        ShowGraphicsNote();
    }

    void ShowOff() { SetState(State.Off, "Disconnected", "Press Connect so your phone can use this PC to make bass tabs."); }

    void ShowAddress()
    {
        string own = state == State.On ? Address() : null;
        address.Text = own ?? (state == State.On ? "This PC is not on a network" : "Connect first to see it");
        address.Font = own != null ? Look.Mono : Look.Small;
        copy.Enabled = own != null;
    }

    void ShowGraphicsNote()
    {
        graphics.Note = state == State.On && processorOnly != Setting("cpu")
            ? "Changes the next time you connect" : "Faster on PCs with an NVIDIA card. Turn off if songs fail";
    }

    void ShowPage(Control page)
    {
        foreach (Control each in new Control[] { main, settings, log }) each.Visible = each == page;
        view.Text = page == main ? "Settings" : "Back";
    }

    /// Shows the import that is furthest along, or how the last one ended.
    void ShowImport(Import last)
    {
        Import now = imports.Values.OrderByDescending(i => i.progress).FirstOrDefault();
        percent.Visible = progress.Visible = now != null;
        clear.Enabled = now == null;
        if (now != null)
        {
            song.Text = now.title == "" ? "New song" : now.title;
            step.Text = now.stepLabel + (imports.Count > 1 ? ", " + (imports.Count - 1) + " more waiting" : "");
            percent.Text = now.progress + "%";
            progress.Value = now.progress;
        }
        else if (last != null)
        {
            song.Text = last.title == "" ? "Last song" : last.title;
            step.Text = last.stepLabel;
        }
        else
        {
            song.Text = "No song yet";
            step.Text = "Add one on your phone and watch it here";
        }
    }

    void OnImport(Import import)
    {
        bool ended = import.status == "completed" || import.status == "failed";
        if (ended) imports.Remove(import.id); else imports[import.id] = import;
        ShowImport(import);
        if (ended) MeasureImports();
    }

    void MeasureImports()
    {
        new Thread(delegate()
        {
            long bytes = 0;
            try
            {
                if (Directory.Exists(Jobs)) bytes = new DirectoryInfo(Jobs).EnumerateFiles("*", SearchOption.AllDirectories).Sum(f => f.Length);
            }
            catch (IOException) { } // a file went away while counting; the next import counts again
            catch (UnauthorizedAccessException) { }
            string size = bytes == 0 ? "None" : (bytes < 1e9 ? Math.Ceiling(bytes / 1e6) + " MB" : (bytes / 1e9).ToString("0.0") + " GB") + " of space used";
            Post(delegate { saved.Text = size; });
        }) { IsBackground = true }.Start();
    }

    void ClearImports()
    {
        if (!Confirm("Delete the songs kept on this PC?\n\nSongs that say Offline ready on your phone are safe. Any other song will lose its sound.") || imports.Count > 0) return;
        try
        {
            if (Directory.Exists(Jobs))
                foreach (string folder in Directory.GetDirectories(Jobs)) Directory.Delete(folder, true);
        }
        catch (Exception e)
        {
            if (!(e is IOException || e is UnauthorizedAccessException)) throw;
            MessageBox.Show(this, "Some files are in use. Try again in a moment.", Text);
        }
        MeasureImports();
    }

    bool Confirm(string question)
    {
        return MessageBox.Show(this, question, Text, MessageBoxButtons.YesNo, MessageBoxIcon.None, MessageBoxDefaultButton.Button2) == DialogResult.Yes;
    }

    bool MayStop()
    {
        return imports.Count == 0 || Confirm("This PC is still working on a song. Stop it?\n\nYou would have to add the song again on your phone.");
    }

    void Reveal()
    {
        Show();
        if (WindowState == FormWindowState.Minimized) WindowState = FormWindowState.Normal;
        Activate();
        tray.Visible = false;
    }

    protected override void OnFormClosing(FormClosingEventArgs e)
    {
        base.OnFormClosing(e);
        if (e.CloseReason == CloseReason.UserClosing)
        {
            if (!quitting && Setting("tray") && (state == State.Busy || state == State.On))
            {
                e.Cancel = tray.Visible = true;
                Hide();
            }
            else e.Cancel = !MayStop();
        }
    }

    protected override void OnFormClosed(FormClosedEventArgs e)
    {
        tray.Dispose(); // or its icon stays behind until the mouse passes over it
        base.OnFormClosed(e);
    }

    void Connect()
    {
        log.Clear();
        cancelled = false;
        processorOnly = Setting("cpu");
        SetState(State.Busy, "Connecting", "");
        new Thread(delegate()
        {
            string reason;
            try
            {
                Prepare();
                Serve();
                reason = "Press Try again. If it keeps happening, open Settings and show the technical details to someone who can help.";
            }
            catch (Exception e) { reason = e.Message; }
            Post(delegate
            {
                Import stopped = imports.Values.OrderByDescending(i => i.progress).FirstOrDefault();
                imports.Clear();
                if (stopped != null)
                {
                    stopped.stepLabel = "Stopped before it was done. Add it again on your phone";
                    ShowImport(stopped);
                }
                if (cancelled) ShowOff();
                else
                {
                    SetState(State.Failed, state == State.On ? "Stopped working" : "Could not connect", reason);
                    if (tray.Visible) Reveal();
                }
                connect.Enabled = true;
            });
        }) { IsBackground = true }.Start();
    }

    void Disconnect()
    {
        if (!MayStop() || state == State.Off || state == State.Failed) return;
        connect.Enabled = false; // until the thread above has seen it end
        lock (gate)
        {
            cancelled = true;
            if (running != null) running.End();
        }
    }

    void Prepare()
    {
        if (IPGlobalProperties.GetIPGlobalProperties().GetActiveTcpListeners().Any(l => l.Port == Port))
            throw new Exception("Another program is in the way. Restart this PC, then try again. (Port " + Port + " is in use.)");

        Install("uv", "astral-sh.uv", () => Find("uv.exe") != null);
        Install("ffmpeg", "Gyan.FFmpeg", () => Find("ffmpeg.exe") != null);
        // PyTorch needs it, and a fresh Windows does not have it.
        Install("Microsoft C++ runtime", "Microsoft.VCRedist.2015+.x64",
            () => File.Exists(Path.Combine(Environment.SystemDirectory, "vcruntime140_1.dll")));

        // Written last, so an interrupted or outdated setup is finished on the next start.
        string marker = Path.Combine(Data, "venv", "installed.txt");
        string requirements = Path.Combine(Backend, "requirements.txt");
        if (File.Exists(marker) && File.ReadAllText(marker) == File.ReadAllText(requirements)) return;
        Report("Getting ready", "The first time downloads several GB and can take a while. You can keep using your PC, but leave this window open. Next time takes about a minute.");
        const string failed = "Getting ready did not finish. Check that you are online and that your disk is not full, then try again.";
        // Always from scratch: a setup that was cancelled halfway can look complete. Downloads are kept by uv.
        if (Run(Find("uv.exe"), "venv --python 3.11 --clear \"" + Path.Combine(Data, "venv") + "\"") != 0)
            throw new Exception(failed);
        // "auto" picks the PyTorch build that matches this PC's graphics card, or the CPU one.
        if (Run(Find("uv.exe"), "pip install --python \"" + Python + "\" --torch-backend auto -r \"" + requirements + "\"") != 0)
            throw new Exception(failed);
        File.Copy(requirements, marker, true);
    }

    void Serve()
    {
        Report("Connecting", "This takes about a minute. If Windows asks about the firewall, choose Allow.");
        Run(Python, "-m uvicorn main:app --host 0.0.0.0 --port " + Port);
    }

    static string Python { get { return Path.Combine(Data, "venv", "Scripts", "python.exe"); } }

    void Install(string name, string package, Func<bool> isInstalled)
    {
        if (isInstalled()) return;
        string winget = Find("winget.exe");
        if (winget == null) throw new Exception("Install \"App Installer\" from the Microsoft Store, then try again.");
        Report("Getting ready", "Adding " + name + ", which this app needs. If Windows asks for permission, choose Yes.");
        Run(winget, "install --id " + package + " --exact --source winget --accept-source-agreements --accept-package-agreements --disable-interactivity");
        if (!isInstalled()) throw new Exception("This app needs " + name + ", and it could not be added. Check that you are online, then try again.");
    }

    /// The registry is read each time because installers change it while this app is open.
    static string SearchPath
    {
        get
        {
            return string.Join(";",
                Environment.GetEnvironmentVariable("PATH"),
                Environment.GetEnvironmentVariable("Path", EnvironmentVariableTarget.Machine),
                Environment.GetEnvironmentVariable("Path", EnvironmentVariableTarget.User),
                Path.Combine(LocalData, "Microsoft", "WinGet", "Links"),
                Path.Combine(LocalData, "Microsoft", "WindowsApps"));
        }
    }

    static string Find(string file)
    {
        foreach (string folder in SearchPath.Split(';'))
            try
            {
                string path = Path.Combine(folder.Trim('"', ' '), file);
                if (File.Exists(path)) return path;
            }
            catch (ArgumentException) { } // a malformed PATH entry
        return null;
    }

    int Run(string program, string arguments)
    {
        var info = new ProcessStartInfo(program, arguments)
        {
            UseShellExecute = false, CreateNoWindow = true, WorkingDirectory = Backend,
            RedirectStandardOutput = true, RedirectStandardError = true,
            StandardOutputEncoding = Encoding.UTF8, StandardErrorEncoding = Encoding.UTF8
        };
        info.EnvironmentVariables["PATH"] = SearchPath;
        info.EnvironmentVariables["JOBS_DIR"] = Jobs;
        info.EnvironmentVariables["PYTHONUTF8"] = "1";
        info.EnvironmentVariables["PYTHONUNBUFFERED"] = "1";
        if (processorOnly) info.EnvironmentVariables["CUDA_VISIBLE_DEVICES"] = "-1"; // hides the graphics card from PyTorch
        using (var group = new ChildProcesses())
        using (var process = new Process { StartInfo = info })
        {
            process.OutputDataReceived += OnLine;
            process.ErrorDataReceived += OnLine;
            lock (gate)
            {
                if (cancelled) throw new OperationCanceledException();
                process.Start();
                group.Add(process);
                running = group;
            }
            process.BeginOutputReadLine();
            process.BeginErrorReadLine();
            process.WaitForExit();
            lock (gate)
            {
                running = null;
                if (cancelled) throw new OperationCanceledException();
            }
            return process.ExitCode;
        }
    }

    void OnLine(object sender, DataReceivedEventArgs e)
    {
        const string import = "IMPORT ";
        string line = e.Data;
        // The phone asks for progress every few seconds, which would bury the rest of the log.
        if (string.IsNullOrWhiteSpace(line) || line.Contains("\"GET /api/status/")) return;
        if (line.StartsWith(import))
        {
            var update = new JavaScriptSerializer().Deserialize<Import>(line.Substring(import.Length));
            Post(delegate { OnImport(update); });
            line = update.progress + "% " + update.stepLabel;
        }
        Post(delegate
        {
            if (log.TextLength > 200000) log.Clear();
            log.AppendText(line.Trim() + Environment.NewLine);
        });
        if (line.Contains("Application startup complete"))
            Post(delegate { if (!cancelled) SetState(State.On, "Connected", "Your phone can use this PC now. Keep both on the same Wi-Fi."); });
    }

    static string Address()
    {
        var addresses =
            from adapter in NetworkInterface.GetAllNetworkInterfaces()
            where adapter.OperationalStatus == OperationalStatus.Up
            let ip = adapter.GetIPProperties()
            where ip.GatewayAddresses.Any(g => g.Address.AddressFamily == AddressFamily.InterNetwork)
            from own in ip.UnicastAddresses
            where own.Address.AddressFamily == AddressFamily.InterNetwork
            select "http://" + own.Address + ":" + Port;
        return addresses.FirstOrDefault();
    }

    void Report(string title, string text)
    {
        Post(delegate { if (!cancelled) SetState(State.Busy, title, text); });
    }

    void Post(MethodInvoker action)
    {
        try { BeginInvoke(action); }
        catch (InvalidOperationException) { } // the window is closing
    }

    [STAThread]
    static void Main()
    {
        bool first;
        // Opening it again shows the window that is already running, which may be hidden in the tray.
        using (var open = new EventWaitHandle(false, EventResetMode.AutoReset, OpenSignal, out first))
        using (new Mutex(false, "BassTabStudioServer.Running")) // setup.iss waits for it, so nothing is replaced or removed while in use
        {
            if (!first) { open.Set(); return; }
            new ChildProcesses().Add(Process.GetCurrentProcess());
            SetProcessDPIAware();
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            var app = new ServerApp();
            new Thread(delegate() { while (open.WaitOne()) app.Post(app.Reveal); }) { IsBackground = true }.Start();
            Application.Run(app);
        }
    }

    [DllImport("user32.dll")]
    static extern bool SetProcessDPIAware();
}

/// A Windows job: a group of processes that ends together. The app is in one that lasts as long as it does,
/// so the server never outlives its window, even after a crash. Each program it runs gets its own, for Disconnect.
class ChildProcesses : IDisposable
{
    const int ExtendedLimitInformation = 9;
    const uint KillOnJobClose = 0x2000;

    [StructLayout(LayoutKind.Sequential)]
    struct Limits
    {
        public long ProcessTime, JobTime;
        public uint Flags;
        public UIntPtr MinWorkingSet, MaxWorkingSet;
        public uint ActiveProcesses;
        public UIntPtr Affinity;
        public uint Priority, Scheduling;
        public ulong Io1, Io2, Io3, Io4, Io5, Io6;
        public UIntPtr ProcessMemory, JobMemory, PeakProcessMemory, PeakJobMemory;
    }

    [DllImport("kernel32.dll", CharSet = CharSet.Unicode)]
    static extern IntPtr CreateJobObject(IntPtr attributes, string name);
    [DllImport("kernel32.dll")]
    static extern bool SetInformationJobObject(IntPtr job, int kind, ref Limits limits, int size);
    [DllImport("kernel32.dll")]
    static extern bool AssignProcessToJobObject(IntPtr job, IntPtr process);
    [DllImport("kernel32.dll")]
    static extern bool TerminateJobObject(IntPtr job, uint exitCode);
    [DllImport("kernel32.dll")]
    static extern bool CloseHandle(IntPtr handle);

    readonly IntPtr job = CreateJobObject(IntPtr.Zero, null);

    public ChildProcesses()
    {
        var limits = new Limits { Flags = KillOnJobClose };
        SetInformationJobObject(job, ExtendedLimitInformation, ref limits, Marshal.SizeOf(limits));
    }

    public void Add(Process process) { AssignProcessToJobObject(job, process.Handle); }
    public void End() { TerminateJobObject(job, 1); }
    public void Dispose() { CloseHandle(job); }
}
