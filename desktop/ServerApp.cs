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

    readonly Strings strings = new Strings();
    readonly Words status = Line(), detail = new Words(), address = Line(), song = Line(), step = Line();
    readonly Words percent = Line(), section = Line(), processNote = Line(), saved = Line();
    readonly ProgressLine progress = new ProgressLine();
    readonly FlatButton connect = new FlatButton(), copy = new FlatButton(), view = new FlatButton(), openFolder = new FlatButton(), clear = new FlatButton();
    readonly Panel options = new Panel();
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
        ClientSize = new Size(Look.Px(560), Look.Px(600));
        MinimumSize = Size;
        StartPosition = FormStartPosition.CenterScreen;
        BackColor = Look.Back;
        ForeColor = Look.Ink;
        Font = Look.Body;

        const AnchorStyles wide = AnchorStyles.Top | AnchorStyles.Left | AnchorStyles.Right, right = AnchorStyles.Top | AnchorStyles.Right;
        var card = new Card();
        Place(this, strings, 0, 0, 560, 88, wide);
        Place(this, status, 24, 108, 360, 36, wide, Look.Title);
        Place(this, connect, 400, 104, 136, 44, right);
        Place(this, detail, 24, 152, 512, 40, wide, Look.Body, Look.Dim);
        Place(this, card, 24, 204, 512, 128, wide);
        Place(this, section, 24, 348, 200, 32, AnchorStyles.Top | AnchorStyles.Left, Look.Medium);
        Place(this, view, 416, 348, 120, 32, right);
        Place(this, options, 24, 384, 512, 192, wide);
        Place(this, log, 24, 392, 512, 184, wide | AnchorStyles.Bottom, Look.Log, Look.Dim);

        Place(card, new Words { TextAlign = ContentAlignment.MiddleLeft, Text = "Address" }, 16, 12, 72, 32, AnchorStyles.Left, Look.Body, Look.Dim);
        Place(card, address, 88, 12, 328, 32, wide);
        Place(card, copy, 424, 12, 72, 32, right);
        Place(card, song, 16, 64, 400, 24, wide, Look.Medium);
        Place(card, step, 16, 86, 400, 20, wide, Look.Small, Look.Dim);
        Place(card, percent, 424, 64, 72, 24, right, Look.Mono);
        Place(card, progress, 16, 112, 480, 4, wide);
        percent.TextAlign = ContentAlignment.MiddleRight;
        copy.Text = "Copy";
        copy.AccessibleName = "Copy address";
        copy.Click += delegate { Clipboard.SetDataObject(address.Text, true, 10, 50); copy.Text = "Copied"; };
        copy.Leave += delegate { copy.Text = "Copy"; };

        AddSwitch("Connect when the app opens", 0, !Setting("manual"), on => Save("manual", !on));
        AddSwitch("Keep running in the tray when closed", 48, Setting("tray"), on => Save("tray", on));
        Place(options, new Words { TextAlign = ContentAlignment.MiddleLeft, Text = "Process with" }, 0, 96, 96, 48, AnchorStyles.Left | AnchorStyles.Top);
        Place(options, processNote, 96, 96, 176, 48, wide, Look.Small, Look.Dim);
        var automatic = new Choice { Text = "Automatic", Checked = !Setting("cpu") };
        var processor = new Choice { Text = "Processor only", Checked = Setting("cpu") };
        automatic.AccessibleDescription = "Uses an NVIDIA graphics card when there is one";
        Place(options, automatic, 288, 104, 96, 32, right);
        Place(options, processor, 392, 104, 120, 32, right);
        processor.CheckedChanged += delegate { Save("cpu", processor.Checked); ShowProcessNote(); };
        Place(options, new Words { TextAlign = ContentAlignment.MiddleLeft, Text = "Saved imports" }, 0, 144, 104, 48, AnchorStyles.Left | AnchorStyles.Top);
        Place(options, saved, 104, 144, 200, 48, wide, Look.Mono, Look.Dim);
        Place(options, openFolder, 320, 152, 112, 32, right);
        Place(options, clear, 440, 152, 72, 32, right);
        openFolder.Text = "Open folder";
        openFolder.Click += delegate { Directory.CreateDirectory(Jobs); Process.Start(Jobs); };
        clear.Text = "Clear";
        clear.AccessibleName = "Clear saved imports";
        clear.Click += delegate { ClearImports(); };

        log.Multiline = log.ReadOnly = true;
        log.ScrollBars = ScrollBars.Vertical;
        log.BorderStyle = BorderStyle.None;
        log.BackColor = Look.Back;
        log.AccessibleName = "Server log";
        log.HandleCreated += delegate { Look.SetWindowTheme(log.Handle, "DarkMode_Explorer", null); };
        view.Click += delegate { ShowLog(options.Visible); };
        ShowLog(false);

        connect.Click += delegate { if (state == State.Busy || state == State.On) Disconnect(); else Connect(); };
        tray.Icon = Icon;
        tray.Text = Text;
        tray.DoubleClick += delegate { Reveal(); };
        tray.ContextMenuStrip = new ContextMenuStrip();
        tray.ContextMenuStrip.Items.Add("Open", null, delegate { Reveal(); });
        tray.ContextMenuStrip.Items.Add("Disconnect and quit", null, delegate { quitting = true; Close(); quitting = false; });
        NetworkChange.NetworkAddressChanged += delegate { Post(ShowAddress); };

        SetState(State.Off, "Disconnected", "Connect to let your phone import songs");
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

    void AddSwitch(string text, int y, bool on, Action<bool> changed)
    {
        var toggle = new Toggle { Text = text, Checked = on };
        toggle.CheckedChanged += delegate { changed(toggle.Checked); };
        Place(options, toggle, 0, y, 512, 48, AnchorStyles.Top | AnchorStyles.Left | AnchorStyles.Right);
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
        connect.Text = next == State.On ? "Disconnect" : active ? "Cancel" : "Connect";
        connect.Primary = !active;
        strings.Lit = next == State.On;
        ShowAddress();
        ShowProcessNote();
    }

    void ShowAddress()
    {
        string own = state == State.On ? Address() : null;
        address.Text = own ?? (state == State.On ? "No network" : "Shown when connected");
        address.ForeColor = own != null ? Look.Ink : Look.Dim;
        address.Font = own != null ? Look.Mono : Look.Body;
        copy.Enabled = own != null;
    }

    void ShowProcessNote()
    {
        processNote.Text = state == State.On && processorOnly != Setting("cpu") ? "From the next connect" : "";
    }

    void ShowLog(bool on)
    {
        log.Visible = on;
        options.Visible = !on;
        section.Text = on ? "Log" : "Options";
        view.Text = on ? "Show options" : "Show log";
    }

    /// Shows the import that is furthest along, or how the last one ended.
    void ShowImport(Import last)
    {
        Import now = imports.Values.OrderByDescending(i => i.progress).FirstOrDefault();
        percent.Visible = progress.Visible = now != null;
        clear.Enabled = now == null;
        if (now != null)
        {
            song.Text = now.title == "" ? "New import" : now.title;
            step.Text = now.stepLabel + (imports.Count > 1 ? ", " + (imports.Count - 1) + " more waiting" : "");
            percent.Text = now.progress + "%";
            progress.Value = now.progress;
        }
        else if (last != null)
        {
            song.Text = last.title == "" ? "Last import" : last.title;
            step.Text = last.stepLabel;
        }
        else
        {
            song.Text = "No imports yet";
            step.Text = "Songs you import on your phone show here";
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
            string size = bytes == 0 ? "None" : bytes < 1e9 ? Math.Ceiling(bytes / 1e6) + " MB" : (bytes / 1e9).ToString("0.0") + " GB";
            Post(delegate { saved.Text = size; });
        }) { IsBackground = true }.Start();
    }

    void ClearImports()
    {
        if (!Confirm("Delete the audio and tabs saved on this PC? Songs marked Offline ready on your phone stay there. Any other song will lose its audio.") || imports.Count > 0) return;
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
        return MessageBox.Show(this, question, Text, MessageBoxButtons.OKCancel, MessageBoxIcon.None, MessageBoxDefaultButton.Button2) == DialogResult.OK;
    }

    bool MayStop()
    {
        return imports.Count == 0 || Confirm("A song is still importing. Stop it? You would have to import it again.");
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
                reason = "The log may say why. Connect to try again.";
            }
            catch (Exception e) { reason = e.Message; }
            Post(delegate
            {
                Import stopped = imports.Values.OrderByDescending(i => i.progress).FirstOrDefault();
                imports.Clear();
                if (stopped != null)
                {
                    stopped.stepLabel = "Stopped before it finished, import it again";
                    ShowImport(stopped);
                }
                if (cancelled) SetState(State.Off, "Disconnected", "Connect to let your phone import songs");
                else
                {
                    SetState(State.Failed, state == State.On ? "The server stopped" : "Could not connect", reason);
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
            throw new Exception("Port " + Port + " is already in use. The server may already be open in another window.");

        Install("uv", "astral-sh.uv", () => Find("uv.exe") != null);
        Install("ffmpeg", "Gyan.FFmpeg", () => Find("ffmpeg.exe") != null);
        // PyTorch needs it, and a fresh Windows does not have it.
        Install("Microsoft C++ runtime", "Microsoft.VCRedist.2015+.x64",
            () => File.Exists(Path.Combine(Environment.SystemDirectory, "vcruntime140_1.dll")));

        // Written last, so an interrupted or outdated setup is finished on the next start.
        string marker = Path.Combine(Data, "venv", "installed.txt");
        string requirements = Path.Combine(Backend, "requirements.txt");
        if (File.Exists(marker) && File.ReadAllText(marker) == File.ReadAllText(requirements)) return;
        Report("Setting up", "The first time downloads several GB, so it can take a while.\nAfter that, connecting takes about a minute.");
        const string failed = "Setup did not finish. Check your internet connection and free disk space, then try again.";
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
        Report("Connecting", "If Windows asks about the firewall, choose Allow");
        Run(Python, "-m uvicorn main:app --host 0.0.0.0 --port " + Port);
    }

    static string Python { get { return Path.Combine(Data, "venv", "Scripts", "python.exe"); } }

    void Install(string name, string package, Func<bool> isInstalled)
    {
        if (isInstalled()) return;
        string winget = Find("winget.exe");
        if (winget == null) throw new Exception("Install \"App Installer\" from the Microsoft Store, then try again.");
        Report("Installing " + name, "Windows may ask for permission");
        Run(winget, "install --id " + package + " --exact --source winget --accept-source-agreements --accept-package-agreements --disable-interactivity");
        if (!isInstalled()) throw new Exception(name + " could not be installed. Check your internet connection, then try again.");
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
            Post(delegate { if (!cancelled) SetState(State.On, "Connected", "Open Bass Tab Studio on your phone and tap Find my PC.\nBoth need to be on the same Wi-Fi or network."); });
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
