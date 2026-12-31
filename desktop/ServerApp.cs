// Windows app that installs what the server needs, runs it, and shows how it is doing.
// Built with the C# 5 compiler that ships in Windows, so it needs no runtime download; see build.ps1.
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
using System.Windows.Forms;

[assembly: AssemblyTitle("Bass Tab Studio Server")]
[assembly: AssemblyProduct("Bass Tab Studio Server")]
[assembly: AssemblyVersion("1.0.0.0")]

class ServerApp : Form
{
    const int Port = 8000;
    static readonly Color Back = Color.FromArgb(0x0B, 0x0D, 0x12), Panel = Color.FromArgb(0x14, 0x18, 0x21);
    static readonly Color Ink = Color.FromArgb(0xEC, 0xED, 0xEF), Dim = Color.FromArgb(0xA3, 0xA6, 0xAD);
    static readonly Color Mint = Color.FromArgb(0x00, 0xE5, 0xA8), Danger = Color.FromArgb(0xF0, 0x8A, 0x84);

    static readonly string LocalData = Environment.GetEnvironmentVariable("LOCALAPPDATA");
    static readonly string Data = Path.Combine(LocalData, "BassTabStudio");
    static readonly string Backend = Path.Combine(Path.GetDirectoryName(Application.ExecutablePath), "backend");

    readonly Label status = new Label(), detail = new Label();
    readonly TextBox log = new TextBox();
    readonly Button retry = new Button();

    ServerApp()
    {
        Text = "Bass Tab Studio Server";
        Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
        AutoScaleDimensions = new SizeF(96, 96);
        AutoScaleMode = AutoScaleMode.Dpi;
        ClientSize = new Size(560, 400);
        MinimumSize = new Size(440, 320);
        StartPosition = FormStartPosition.CenterScreen;
        BackColor = Back;
        ForeColor = Ink;
        Font = new Font("Segoe UI", 10);

        status.SetBounds(24, 20, 512, 36);
        status.Font = new Font("Segoe UI", 16);
        status.Anchor = AnchorStyles.Top | AnchorStyles.Left | AnchorStyles.Right;
        detail.SetBounds(26, 60, 508, 48);
        detail.ForeColor = Dim;
        detail.Anchor = status.Anchor;
        log.SetBounds(24, 120, 512, 216);
        log.Anchor = AnchorStyles.Top | AnchorStyles.Bottom | AnchorStyles.Left | AnchorStyles.Right;
        log.Multiline = log.ReadOnly = true;
        log.ScrollBars = ScrollBars.Vertical;
        log.BorderStyle = BorderStyle.None;
        log.BackColor = Panel;
        log.ForeColor = Dim;
        log.Font = new Font("Consolas", 9);
        log.AccessibleName = "Server log";
        retry.SetBounds(24, 348, 120, 36);
        retry.Anchor = AnchorStyles.Bottom | AnchorStyles.Left;
        retry.Text = "Try again";
        retry.FlatStyle = FlatStyle.Flat;
        retry.BackColor = Ink;
        retry.ForeColor = Back;
        retry.Visible = false;
        retry.Click += delegate { Start(); };
        Controls.AddRange(new Control[] { status, detail, retry, log });
        Shown += delegate { Start(); };
    }

    void Start()
    {
        retry.Visible = false;
        log.Clear();
        new Thread(delegate()
        {
            string reason;
            try
            {
                Prepare();
                Serve();
                reason = "The server stopped. The log below may say why.";
            }
            catch (Exception e) { reason = e.Message; }
            Report("Not running", reason, Danger);
            Post(delegate { retry.Visible = true; });
        }) { IsBackground = true }.Start();
    }

    void Prepare()
    {
        Report("Starting", "", Ink);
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
        Report("Setting up", "The first run downloads several GB, so it can take a while.\nLater starts take about a minute.", Ink);
        const string failed = "Setup did not finish. Check your internet connection and free disk space, then try again.";
        if (!File.Exists(Python) && Run(Find("uv.exe"), "venv --python 3.11 --clear \"" + Path.Combine(Data, "venv") + "\"") != 0)
            throw new Exception(failed);
        // "auto" picks the PyTorch build that matches this PC's graphics card, or the CPU one.
        if (Run(Find("uv.exe"), "pip install --python \"" + Python + "\" --torch-backend auto -r \"" + requirements + "\"") != 0)
            throw new Exception(failed);
        File.Copy(requirements, marker, true);
    }

    void Serve()
    {
        Report("Starting", "If Windows asks about the firewall, choose Allow", Ink);
        Run(Python, "-m uvicorn main:app --host 0.0.0.0 --port " + Port);
    }

    static string Python { get { return Path.Combine(Data, "venv", "Scripts", "python.exe"); } }

    void Install(string name, string package, Func<bool> isInstalled)
    {
        if (isInstalled()) return;
        string winget = Find("winget.exe");
        if (winget == null) throw new Exception("Install \"App Installer\" from the Microsoft Store, then try again.");
        Report("Installing " + name, "Windows may ask for permission", Ink);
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
        info.EnvironmentVariables["JOBS_DIR"] = Path.Combine(Data, "jobs");
        info.EnvironmentVariables["PYTHONUTF8"] = "1";
        info.EnvironmentVariables["PYTHONUNBUFFERED"] = "1";
        using (var process = new Process { StartInfo = info })
        {
            process.OutputDataReceived += OnLine;
            process.ErrorDataReceived += OnLine;
            process.Start();
            process.BeginOutputReadLine();
            process.BeginErrorReadLine();
            process.WaitForExit();
            return process.ExitCode;
        }
    }

    void OnLine(object sender, DataReceivedEventArgs e)
    {
        if (string.IsNullOrWhiteSpace(e.Data)) return;
        Post(delegate
        {
            if (log.TextLength > 200000) log.Clear();
            log.AppendText(e.Data.Trim() + Environment.NewLine);
        });
        if (e.Data.Contains("Application startup complete"))
            Report("Ready", "Open Bass Tab Studio on your phone and tap Find my PC.\nKeep this window open while importing.  Address: " + Address(), Mint);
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
        return addresses.FirstOrDefault() ?? "no network";
    }

    void Report(string title, string text, Color color)
    {
        Post(delegate
        {
            status.Text = title;
            status.ForeColor = color;
            detail.Text = text;
        });
    }

    void Post(MethodInvoker action)
    {
        try { BeginInvoke(action); }
        catch (InvalidOperationException) { } // the window is closing
    }

    [STAThread]
    static void Main()
    {
        ChildProcesses.EndWithThisApp();
        SetProcessDPIAware();
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        Application.Run(new ServerApp());
    }

    [DllImport("user32.dll")]
    static extern bool SetProcessDPIAware();
}

/// Puts the app in a Windows job that ends with it, so the server never outlives its window, even after a crash.
static class ChildProcesses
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

    public static void EndWithThisApp()
    {
        IntPtr job = CreateJobObject(IntPtr.Zero, null);
        var limits = new Limits { Flags = KillOnJobClose };
        SetInformationJobObject(job, ExtendedLimitInformation, ref limits, Marshal.SizeOf(limits));
        AssignProcessToJobObject(job, Process.GetCurrentProcess().Handle);
    }
}
