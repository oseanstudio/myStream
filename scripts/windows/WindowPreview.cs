using System;
using System.Collections;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Net;
using System.Net.Sockets;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Threading;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows.Forms;

[assembly: AssemblyTitle("myStream")]
[assembly: AssemblyProduct("myStream")]

internal static class WindowPreview
{
    [DllImport("shell32.dll", CharSet = CharSet.Unicode, ExactSpelling = true)]
    private static extern int SetCurrentProcessExplicitAppUserModelID(string id);

    [STAThread]
    private static void Main(string[] args)
    {
        if (args.Length == 1 && args[0] == "--preview-update-available")
        {
            try { Environment.ExitCode = PreviewUpdate.Check() == null ? 1 : 0; }
            catch (Exception error) { if (!PreviewUpdate.ExpectedFailure(error)) throw; Environment.ExitCode = 1; }
            return;
        }
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        var messages = LoadMessages();
        if (args.Length > 0 && args[0] == "--apply-update")
        {
            PreviewUpdate.Install(args, messages);
            return;
        }
        Task.Run((Action)PreviewUpdate.Cleanup);
        SetCurrentProcessExplicitAppUserModelID("io.unom.punktfunk.client");
        bool first;
        bool startInTray = args.Length == 1 && args[0] == "--start-in-tray";
        using (var open = new EventWaitHandle(false, EventResetMode.AutoReset, @"Local\myStream.Open"))
        using (var update = new EventWaitHandle(false, EventResetMode.AutoReset, @"Local\myStream.Update"))
        using (var install = new EventWaitHandle(false, EventResetMode.AutoReset, @"Local\myStream.Install"))
        using (var instance = new Mutex(true, @"Local\myStream.Windows", out first))
        {
            if (!first)
            {
                if (args.Length == 1 && args[0] == "--preview-show-update") update.Set();
                else if (args.Length == 1 && args[0] == "--preview-install-update") install.Set();
                else if (!startInTray) open.Set();
                return;
            }
            Run(open, update, install, messages, startInTray);
        }
    }

    private static void Run(EventWaitHandle open, EventWaitHandle update, EventWaitHandle install, Dictionary<string, string> messages,
        bool startInTray)
    {
        string root = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "myStream");
        string directory;
        try
        {
            directory = PrepareRuntime(Path.Combine(root, "Runtime"));
        }
        catch (IOException)
        {
            MessageBox.Show(messages["tools_window_preview_runtime_failed"], "myStream");
            return;
        }
        catch (UnauthorizedAccessException)
        {
            MessageBox.Show(messages["tools_window_preview_runtime_failed"], "myStream");
            return;
        }

        // The tray owns the message loop. The controls open on demand.
        using (var controls = new PreviewForm(directory, Path.Combine(root, "WindowPreview"), messages, open, update, install))
        {
            controls.FormClosed += delegate { Application.ExitThread(); };
            controls.StartInTray(startInTray);
            Application.Run();
        }
    }

    internal static Dictionary<string, string> LoadMessages()
    {
        using (var resource = Assembly.GetExecutingAssembly().GetManifestResourceStream("myStream.messages.json"))
        using (var reader = new StreamReader(resource))
        {
            var catalog = new JavaScriptSerializer().Deserialize<Dictionary<string, object>>(reader.ReadToEnd());
            return catalog.Where(entry => entry.Key.StartsWith("tools_window_preview_", StringComparison.Ordinal)
                || entry.Key == "tray_approve_pairing" || entry.Key == "tray_mac_pending_approve" || entry.Key == "tray_mac_pending_deny")
                          .ToDictionary(entry => entry.Key, entry => (string)entry.Value);
        }
    }

    private static readonly string[] RuntimeFiles = {
        "punktfunk-host.exe", "punktfunk-capture-worker.exe", "punktfunk-client-windows.exe",
        "punktfunk-session.exe", "SDL3.dll", "Assets/lucide.ttf",
        "Microsoft.WindowsAppRuntime.Bootstrap.dll", "WindowsAppRuntimeInstall.exe"
    };

    internal static string PrepareRuntime(string root)
    {
        using (var bundle = Assembly.GetExecutingAssembly().GetManifestResourceStream("myStream.runtime.zip"))
        {
            if (bundle == null) throw new IOException("missing host and capture worker");
            return InstallRuntime(root, bundle);
        }
    }

    // Firewall rules follow executable paths. Replace the complete runtime before starting any child.
    internal static string InstallRuntime(string root, Stream bundle)
    {
        Directory.CreateDirectory(root);
        string current = Path.Combine(root, "Current");
        string previous = Path.Combine(root, "Previous");
        using (var gate = new FileStream(Path.Combine(root, "install.lock"), FileMode.OpenOrCreate,
            FileAccess.ReadWrite, FileShare.None))
        using (var sha = SHA256.Create())
        {
            if (!Directory.Exists(current) && Directory.Exists(previous))
                Directory.Move(previous, current);
            string id = BitConverter.ToString(sha.ComputeHash(bundle)).Replace("-", "");
            string stamp = Path.Combine(current, "bundle.sha256");
            if (File.Exists(stamp) && File.ReadAllText(stamp) == id
                && RuntimeFiles.All(name => File.Exists(Path.Combine(current, name))))
                return current;

            string staging = Path.Combine(root, "stage-" + Guid.NewGuid().ToString("N"));
            Directory.CreateDirectory(staging);
            try
            {
                bundle.Position = 0;
                using (var archive = new ZipArchive(bundle, ZipArchiveMode.Read, true))
                {
                    foreach (string name in RuntimeFiles)
                    {
                        var entry = archive.GetEntry(name);
                        if (entry == null || entry.Length == 0) throw new IOException("missing " + name);
                        string path = Path.Combine(staging, name);
                        Directory.CreateDirectory(Path.GetDirectoryName(path));
                        using (var input = entry.Open())
                        using (var output = new FileStream(path, FileMode.CreateNew, FileAccess.Write))
                        {
                            input.CopyTo(output);
                            if (output.Length != entry.Length) throw new IOException("incomplete " + name);
                        }
                    }
                }
                File.WriteAllText(Path.Combine(staging, "bundle.sha256"), id);
                if (Directory.Exists(previous)) RemoveRuntime(previous);
                if (Directory.Exists(current)) Directory.Move(current, previous);
                try { Directory.Move(staging, current); }
                catch
                {
                    if (!Directory.Exists(current) && Directory.Exists(previous))
                        Directory.Move(previous, current);
                    throw;
                }
                return current;
            }
            catch (InvalidDataException error) { throw new IOException("read runtime archive", error); }
            finally
            {
                if (Directory.Exists(staging)) RemoveRuntime(staging);
            }
        }
    }

    // Leave unrelated files alone even if a previous installation was interrupted.
    private static void RemoveRuntime(string directory)
    {
        foreach (string name in RuntimeFiles) File.Delete(Path.Combine(directory, name));
        File.Delete(Path.Combine(directory, "bundle.sha256"));
        string assets = Path.Combine(directory, "Assets");
        if (Directory.Exists(assets)) Directory.Delete(assets);
        Directory.Delete(directory);
    }
}

internal sealed class PreviewForm : Form
{
    private const int NativePort = 48100;
    private const int ManagementPort = 48101;

    private readonly string directory;
    private readonly string config;
    private readonly Dictionary<string, string> messages;
    private readonly EventWaitHandle open;
    private readonly EventWaitHandle showUpdate;
    private readonly EventWaitHandle installUpdate;
    private readonly string statePath;
    private string hostState = "starting";
    private readonly bool systemHost = SystemHostInstalled();
    private readonly NotifyIcon tray;
    private readonly ToolStripMenuItem approvePairing;
    private readonly ToolStripMenuItem appSharing;
    private readonly ToolStripMenuItem pairPin;
    private PairingNotice notice;
    private bool deciding;
    private DateTime nextPendingCheck;
    private bool readingPending;
    private readonly HashSet<uint> dismissed = new HashSet<uint>();
    private Process pairingWatch;
    private bool watchingPairings;
    private DateTime nextPairingWatch;
    private readonly Button renew = new Button();
    private readonly Button update = new Button();
    private readonly TextBox pin = new TextBox();
    private readonly Label address = new Label { AutoSize = true };
    private readonly Label status = new Label();
    private readonly Label updateStatus = new Label();
    private readonly System.Windows.Forms.Timer timer = new System.Windows.Forms.Timer();
    private Process host;
    private Process client;
    private bool arming;
    private bool quitting;
    private bool launchingClient;
    private DateTime expires;
    private PreviewUpdate availableUpdate;
    private PreviewUpdate stagedUpdate;
    private readonly ToolStripMenuItem automatic;
    private DateTime nextCheck = DateTime.MaxValue;
    private const string Preferences = @"HKEY_CURRENT_USER\Software\myStream";

    internal PreviewForm(string directory, string config, Dictionary<string, string> messages,
        EventWaitHandle open, EventWaitHandle showUpdate, EventWaitHandle installUpdate)
    {
        this.directory = directory;
        this.config = config;
        this.messages = messages;
        this.open = open;
        this.showUpdate = showUpdate;
        this.installUpdate = installUpdate;
        statePath = Path.Combine(Path.GetDirectoryName(config), "preview-" + Process.GetCurrentProcess().Id + ".state");
        Text = "myStream";
        StartPosition = FormStartPosition.CenterScreen;
        ClientSize = new Size(500, 224);
        FormBorderStyle = FormBorderStyle.FixedSingle;
        ShowInTaskbar = false;
        Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
        MaximizeBox = false;
        renew.Enabled = false;
        AutoScaleMode = AutoScaleMode.Font;

        var layout = new TableLayoutPanel { Dock = DockStyle.Fill, Padding = new Padding(20), ColumnCount = 2, RowCount = 5 };
        layout.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100));
        layout.ColumnStyles.Add(new ColumnStyle(SizeType.Absolute, 148));
        layout.RowStyles.Add(new RowStyle(SizeType.Absolute, 27));
        layout.RowStyles.Add(new RowStyle(SizeType.Absolute, 40));
        layout.RowStyles.Add(new RowStyle(SizeType.Absolute, 27));
        layout.RowStyles.Add(new RowStyle(SizeType.Percent, 100));
        layout.RowStyles.Add(new RowStyle(SizeType.Absolute, 42));

        AddLabel(layout, Message("pin"), 0);
        pin.ReadOnly = true;
        pin.AccessibleName = Message("pin");
        pin.Font = new Font(Font.FontFamily, 19);
        pin.Dock = DockStyle.Fill;
        layout.Controls.Add(pin, 0, 1);
        AddButton(layout, renew, Message("new_pin"), 1, RenewPin);

        SetHostAddress(null);
        layout.Controls.Add(address, 0, 2);
        layout.SetColumnSpan(address, 2);
        status.Dock = DockStyle.Fill;
        layout.Controls.Add(status, 0, 3);
        layout.SetColumnSpan(status, 2);
        status.Text = Message(systemHost ? "system_host" : "apps_stopped");
        updateStatus.Dock = DockStyle.Fill;
        updateStatus.TextAlign = ContentAlignment.MiddleLeft;
        layout.Controls.Add(updateStatus, 0, 4);
        AddButton(layout, update, Message("update_check"), 4, UpdateApp);
        Controls.Add(layout);

        var menu = new ContextMenuStrip();
        menu.Items.Add(Message("menu_open"), null, delegate { OpenClient(); });
        appSharing = new ToolStripMenuItem(Message("menu_share_apps"), null, ToggleAppSharing);
        menu.Items.Add(appSharing);
        menu.Items.Add(Message("control"), null, ManageAppControl);
        approvePairing = new ToolStripMenuItem(messages["tray_approve_pairing"], null, ApprovePairing) {
            Enabled = false
        };
        menu.Items.Add(approvePairing);
        pairPin = new ToolStripMenuItem(Message("pin"), null, async delegate {
            ShowControls();
            if (host != null && !arming && pin.TextLength == 0) await ArmPin(host);
        }) { Enabled = false };
        menu.Items.Add(pairPin);
        menu.Items.Add(Message("update_check"), null, async delegate {
            ShowControls();
            await RunUpdate(false);
        });
        automatic = new ToolStripMenuItem(Message("auto_install")) {
            CheckOnClick = true,
            Checked = Equals(Microsoft.Win32.Registry.GetValue(Preferences, "AutoInstall", 0), 1)
        };
        automatic.Click += async delegate {
            try {
                Microsoft.Win32.Registry.SetValue(Preferences, "AutoInstall", automatic.Checked ? 1 : 0);
            } catch (Exception error) {
                if (!PreviewUpdate.ExpectedFailure(error) && !(error is System.Security.SecurityException)) throw;
                automatic.Checked = !automatic.Checked;
                ShowControls();
                updateStatus.Text = Message("update_install_failed");
                return;
            }
            if (automatic.Checked) await RunUpdate(false);
            else stagedUpdate = null;
        };
        menu.Items.Add(automatic);
        menu.Items.Add(Message("menu_allow_lan"), null, AllowLan);
        menu.Items.Add(new ToolStripSeparator());
        menu.Items.Add(Message("menu_quit"), null, delegate { Quit(); });
        tray = new NotifyIcon { Icon = Icon, Text = "myStream", ContextMenuStrip = menu, Visible = true };
        tray.DoubleClick += delegate { OpenClient(); };
        FormClosing += delegate(object sender, FormClosingEventArgs args) {
            if (!quitting && args.CloseReason == CloseReason.UserClosing)
            {
                args.Cancel = true;
                Hide();
            }
        };
        FormClosed += delegate {
            quitting = true;
            tray.Dispose();
            menu.Dispose();
            timer.Stop();
            timer.Dispose();
            if (client != null)
            {
                if (!client.HasExited && client.CloseMainWindow()) client.WaitForExit(2000);
                EndProcess(client);
                client.Dispose();
            }
            StopHost();
            try { File.Delete(statePath); }
            catch (IOException) { }
            catch (UnauthorizedAccessException) { }
        };
        timer.Interval = 350;
        timer.Tick += UpdateSession;
    }

    internal void StartInTray(bool startInTray)
    {
        CreateHandle();
        BeginInvoke((Action)(async delegate {
            timer.Start();
            if (!startInTray) OpenClient();
            await StartHost(armPin: !startInTray && !systemHost);
            if (!IsDisposed && !quitting) await RunUpdate(false);
        }));
    }

    // The installed Windows service owns its network listener and pairing controls.
    private static bool SystemHostInstalled()
    {
        try
        {
            using (var service = Microsoft.Win32.Registry.LocalMachine.OpenSubKey(
                @"SYSTEM\CurrentControlSet\Services\PunktfunkHost"))
            {
                return service != null;
            }
        }
        catch (UnauthorizedAccessException) { return false; }
        catch (System.Security.SecurityException) { return false; }
    }

    private string Message(string key)
    {
        return messages["tools_window_preview_" + key];
    }

    private static void AddLabel(TableLayoutPanel layout, string text, int row)
    {
        var label = new Label { AutoSize = true, Text = text };
        layout.Controls.Add(label, 0, row);
        layout.SetColumnSpan(label, 2);
    }

    private static void AddButton(TableLayoutPanel layout, Button button, string text, int row, EventHandler click)
    {
        button.Dock = DockStyle.Fill;
        button.Text = text;
        button.Click += click;
        layout.Controls.Add(button, 1, row);
    }

    private void SetHostAddress(string candidate)
    {
        IPAddress ip;
        string lan = IPAddress.TryParse(candidate, out ip) &&
            ip.AddressFamily == AddressFamily.InterNetwork && !IPAddress.IsLoopback(ip) &&
            !ip.Equals(IPAddress.Any) ? ip.ToString() : Environment.MachineName;
        address.Text = Message("address") + "  " + lan + ":" + NativePort;
    }

    private async void ToggleAppSharing(object sender, EventArgs args)
    {
        if (host != null)
        {
            StopHost();
            SetIdle(systemHost ? "system_host" : "apps_stopped");
            return;
        }
        ShowControls();
        await StartHost(armPin: true);
    }

    // Publish readiness only after the host accepts a management request.
    private void PublishState()
    {
        if (quitting) return;
        var state = hostState + (availableUpdate == null ? "|current" : "|update");
        var temp = statePath + ".new";
        try
        {
            File.WriteAllText(temp, state);
            if (File.Exists(statePath)) File.Replace(temp, statePath, null);
            else File.Move(temp, statePath);
        }
        catch (IOException) { }
        catch (UnauthorizedAccessException) { }
    }

    private async Task StartHost(bool armPin)
    {
        hostState = "starting";
        PublishState();
        var start = HostCommand("serve --native-port " + NativePort + " --mgmt-bind 127.0.0.1:" + ManagementPort);
        start.EnvironmentVariables["PUNKTFUNK_SINGLE_WINDOW"] = "remote";
        if (systemHost)
            start.EnvironmentVariables["PUNKTFUNK_HOST_NAME"] =
                Message("app_host_name").Replace("{host}", Environment.MachineName);
        try
        {
            host = Process.Start(start);
        }
        catch (System.ComponentModel.Win32Exception)
        {
            SetIdle("start_failed");
            return;
        }
        appSharing.Text = Message("menu_stop_apps");
        approvePairing.Enabled = true;
        pairPin.Enabled = true;
        renew.Enabled = true;
        status.Text = Message("apps_ready");
        if (armPin) await ArmPin(host);
    }

    private async void RenewPin(object sender, EventArgs args)
    {
        if (host != null && !arming) await ArmPin(host);
    }

    private async void UpdateApp(object sender, EventArgs args)
    {
        await RunUpdate(availableUpdate != null);
    }

    private async Task RunUpdate(bool install)
    {
        if (!update.Enabled) return;
        nextCheck = DateTime.UtcNow.AddHours(6);
        update.Enabled = false;
        updateStatus.Text = Message(install ? "update_downloading" : "update_checking");
        try
        {
            if (install)
            {
                if (stagedUpdate != availableUpdate) await Task.Run((Action)availableUpdate.Download);
                if (quitting || IsDisposed) return;
                updateStatus.Text = Message("installing");
                updateStatus.Refresh();
                availableUpdate.StartInstaller(true);
                stagedUpdate = null;
                Quit();
                return;
            }

            availableUpdate = await Task.Run((Func<PreviewUpdate>)PreviewUpdate.Check);
            if (availableUpdate != null && automatic.Checked)
            {
                if (stagedUpdate != null && stagedUpdate.SameRelease(availableUpdate))
                    availableUpdate = stagedUpdate;
                else
                {
                    stagedUpdate = null;
                    await Task.Run((Action)availableUpdate.Download);
                    if (automatic.Checked) stagedUpdate = availableUpdate;
                }
            }
            else stagedUpdate = null;
            updateStatus.Text = Message(availableUpdate == null ? "update_latest" : "update_available");
        }
        catch (Exception error)
        {
            if (!PreviewUpdate.ExpectedFailure(error)) throw;
            updateStatus.Text = Message(install ? "update_download_failed" : "update_check_failed");
        }
        update.Text = Message(availableUpdate == null ? "update_check" : "update_install");
        update.Enabled = true;
        PublishState();
    }

    private async void ShowControls()
    {
        Show();
        WindowState = FormWindowState.Normal;
        Activate();
        var lan = await Task.Run(() => ReadHostData("--preview-lan-address")) as string;
        if (!IsDisposed && !quitting) SetHostAddress(lan);
    }

    private void Quit()
    {
        if (stagedUpdate != null && automatic.Checked)
        {
            try { stagedUpdate.StartInstaller(false); }
            catch (Exception error) { if (!PreviewUpdate.ExpectedFailure(error)) throw; }
        }
        quitting = true;
        Close();
    }

    private async void AllowLan(object sender, EventArgs args)
    {
        var item = (ToolStripItem)sender;
        item.Enabled = false;
        try
        {
            bool allowed = await Task.Run(() => {
                string netsh = Path.Combine(Environment.SystemDirectory, "netsh.exe");
                const string rule = "\"myStream Private LAN\"";
                var inspect = new ProcessStartInfo(netsh, "advfirewall firewall show rule name=" + rule) {
                    UseShellExecute = false, CreateNoWindow = true, RedirectStandardOutput = true
                };
                using (var existing = Process.Start(inspect))
                {
                    existing.StandardOutput.ReadToEnd();
                    existing.WaitForExit();
                    if (existing.ExitCode == 0) return true;
                }
                var add = new ProcessStartInfo(netsh, "advfirewall firewall add rule name=" + rule
                    + " dir=in action=allow protocol=UDP localport=" + NativePort
                    + " remoteip=localsubnet profile=private") {
                    UseShellExecute = true, Verb = "runas", WindowStyle = ProcessWindowStyle.Hidden
                };
                using (var permission = Process.Start(add))
                {
                    permission.WaitForExit();
                    return permission.ExitCode == 0;
                }
            });
            updateStatus.Text = Message(allowed ? "menu_lan_allowed" : "menu_lan_failed");
        }
        catch (System.ComponentModel.Win32Exception)
        {
            updateStatus.Text = Message("menu_lan_failed");
        }
        finally
        {
            item.Enabled = true;
            if (!IsDisposed) ShowControls();
        }
    }

    [DllImport("user32.dll")]
    private static extern bool ShowWindow(IntPtr window, int command);
    [DllImport("user32.dll")]
    private static extern bool SetForegroundWindow(IntPtr window);

    private async void OpenClient()
    {
        if (launchingClient) return;
        if (client != null && !client.HasExited)
        {
            client.Refresh();
            if (client.MainWindowHandle != IntPtr.Zero)
            {
                ShowWindow(client.MainWindowHandle, 9);
                SetForegroundWindow(client.MainWindowHandle);
            }
            return;
        }
        if (client != null) client.Dispose();
        client = null;
        launchingClient = true;
        try
        {
            await Task.Run((Action)PrepareClientRuntime);
            if (IsDisposed || quitting) return;
            var start = new ProcessStartInfo(Path.Combine(directory, "punktfunk-client-windows.exe")) {
                WorkingDirectory = directory, UseShellExecute = false
            };
            start.EnvironmentVariables["MYSTREAM_PREVIEW_LAUNCHER"] = Application.ExecutablePath;
            start.EnvironmentVariables["MYSTREAM_PREVIEW_STATUS"] = statePath;
            client = Process.Start(start);
        }
        catch (Exception error)
        {
            if (!PreviewUpdate.ExpectedFailure(error)) throw;
            updateStatus.Text = Message("menu_open_failed");
            if (!IsDisposed) ShowControls();
        }
        finally { launchingClient = false; }
    }

    private void PrepareClientRuntime()
    {
        string state = Path.Combine(Path.GetDirectoryName(config), "WindowsAppRuntime-2.6.4.ready");
        if (File.Exists(state)) return;
        var setup = new ProcessStartInfo(Path.Combine(directory, "WindowsAppRuntimeInstall.exe"), "--quiet") {
            UseShellExecute = false, CreateNoWindow = true
        };
        using (var installer = Process.Start(setup))
        {
            if (!installer.WaitForExit(120000) || installer.ExitCode != 0)
                throw new IOException("install the Windows App Runtime");
        }
        File.WriteAllText(state, "ready");
    }

    private async Task ArmPin(Process expectedHost)
    {
        arming = true;
        pin.Clear();
        renew.Enabled = false;
        status.Text = Message("starting");
        for (int attempt = 0; attempt < 12 && host == expectedHost; attempt++)
        {
            await Task.Delay(350);
            if (host != expectedHost) return;
            var pair = await Task.Run(() => ReadPin());
            if (host != expectedHost) return;
            if (pair != null)
            {
                pin.Text = pair.Pin;
                expires = DateTime.UtcNow.AddSeconds(pair.Lifetime);
                status.Text = Message("ready_control");
                break;
            }
        }
        if (host == expectedHost)
        {
            arming = false;
            renew.Enabled = true;
            if (pin.TextLength == 0) status.Text = Message("pair_failed");
        }
    }

    private ProcessStartInfo HostCommand(string arguments)
    {
        var start = new ProcessStartInfo(Path.Combine(directory, "punktfunk-host.exe"), arguments) {
            WorkingDirectory = directory, UseShellExecute = false, CreateNoWindow = true
        };
        start.EnvironmentVariables["PUNKTFUNK_CONFIG_DIR"] = config;
        start.EnvironmentVariables.Remove("PUNKTFUNK_SINGLE_WINDOW");
        return start;
    }

    private async void ManageAppControl(object sender, EventArgs args)
    {
        var item = (ToolStripItem)sender;
        Process expected = host;
        if (expected == null || expected.HasExited)
        {
            ShowControlResult("apps_stopped");
            return;
        }
        item.Enabled = false;
        try
        {
            var clients = await Task.Run(() => ReadHostData("ctl clients --json")) as Dictionary<string, object>;
            if (IsDisposed || quitting) return;
            object native;
            if (clients == null || !clients.TryGetValue("native", out native) || !(native is IList)
                || host != expected || expected.HasExited)
            {
                ShowControlResult("control_failed");
                return;
            }
            var devices = ((IList)native).Cast<object>().Select(PairingRequest.PairedDevice)
                .Where(device => device != null).ToArray();
            if (devices.Length == 0)
            {
                ShowControlResult("control_empty");
                return;
            }
            var chosen = PairingRequest.Choose(this, devices, messages);
            if (chosen == null || IsDisposed || quitting || host != expected || expected.HasExited) return;
            var result = await Task.Run(() => ReadHostData(chosen.AccessCommand));
            if (!IsDisposed && !quitting)
                ShowControlResult(result != null ? "control_saved" : "control_failed");
        }
        finally
        {
            if (!IsDisposed) item.Enabled = true;
        }
    }

    private void ShowControlResult(string message)
    {
        MessageBox.Show(this, Message(message), Message("control"),
            MessageBoxButtons.OK, MessageBoxIcon.Information);
    }

    private async void ApprovePairing(object sender, EventArgs args)
    {
        if (host == null || deciding || quitting) return;
        dismissed.Clear();
        if (notice != null && !notice.IsDisposed) notice.BringToFront();
        else await CheckPairingRequests(host, true);
    }

    private void CloseNotice()
    {
        if (notice == null) return;
        if (!notice.IsDisposed) notice.Close();
        notice = null;
    }

    // A request id belongs to one running host. Recheck the device before acting.
    private async void Decide(Process expected, PairingRequest chosen, bool approve)
    {
        if (deciding || quitting || host != expected || expected.HasExited) return;
        deciding = true;
        CloseNotice();
        try
        {
            var rows = await Task.Run(() => ReadHostData("ctl pending --json")) as IList;
            if (quitting || expected != host || expected.HasExited) return;
            if (rows == null || !LocalPairingRequests(rows).Any(chosen.Matches))
            {
                ShowPairingResult("pending_failed");
                return;
            }
            var command = approve ? chosen.ApprovalCommand : chosen.DenialCommand;
            bool success = await Task.Run(() => ReadHostData(command, true) != null);
            if (!success && !quitting && expected == host)
                ShowPairingResult(approve ? "approve_failed" : "deny_failed");
        }
        finally
        {
            deciding = false;
            nextPendingCheck = DateTime.MinValue;
        }
    }

    private static PairingRequest[] LocalPairingRequests(IList rows)
    {
        return rows.Cast<object>().Select(PairingRequest.Parse).Where(row => row != null).ToArray();
    }

    private async Task WatchPairingRequests(Process expected)
    {
        watchingPairings = true;
        nextPairingWatch = DateTime.UtcNow.AddSeconds(3);
        var start = HostCommand("ctl watch --kinds pairing.pending");
        start.RedirectStandardOutput = true;
        try
        {
            using (var watcher = Process.Start(start))
            {
                pairingWatch = watcher;
                try
                {
                    var json = new JavaScriptSerializer();
                    string line;
                    while ((line = await watcher.StandardOutput.ReadLineAsync()) != null
                        && !quitting && !IsDisposed && expected == host)
                    {
                        var frame = json.Deserialize<Dictionary<string, object>>(line);
                        object kind;
                        if (frame != null && frame.TryGetValue("kind", out kind)
                            && (Equals(kind, "pairing.pending") || Equals(kind, "live") || Equals(kind, "ctl.resync")))
                            await CheckPairingRequests(expected);
                    }
                }
                finally
                {
                    EndProcess(watcher);
                    pairingWatch = null;
                }
            }
        }
        catch (System.ComponentModel.Win32Exception) { }
        catch (IOException) { }
        catch (ArgumentException) { }
        catch (InvalidOperationException) { }
        finally
        {
            watchingPairings = false;
        }
    }

    // Reconcile on events and periodically so an expired or missed request cannot linger.
    private async Task CheckPairingRequests(Process expected, bool interactive = false)
    {
        if (readingPending || deciding) return;
        readingPending = true;
        try
        {
            var rows = await Task.Run(() => ReadHostData("ctl pending --json")) as IList;
            if (quitting || IsDisposed || expected != host || expected.HasExited || deciding) return;
            if (rows == null)
            {
                if (hostState == "ready")
                {
                    hostState = "starting";
                    PublishState();
                }
                if (interactive) ShowPairingResult("pending_failed");
                return;
            }
            if (hostState != "ready")
            {
                hostState = "ready";
                PublishState();
            }
            var requests = LocalPairingRequests(rows);
            dismissed.IntersectWith(requests.Select(request => request.Id));
            if (notice != null && !notice.IsDisposed && requests.Any(notice.Request.Matches)) return;
            CloseNotice();
            var next = requests.FirstOrDefault(request => !dismissed.Contains(request.Id));
            if (next == null)
            {
                if (interactive) ShowPairingResult(rows.Count == 0 ? "pending_empty" : "pending_pin_only");
                return;
            }
            notice = new PairingNotice(next, messages,
                approve => Decide(expected, next, approve), delegate {
                    dismissed.Add(next.Id);
                    CloseNotice();
                    nextPendingCheck = DateTime.MinValue;
                });
            notice.Show();
        }
        finally
        {
            readingPending = false;
            nextPendingCheck = DateTime.UtcNow.AddSeconds(hostState == "ready" && notice == null ? 10 : 2);
        }
    }

    private void ShowPairingResult(string message)
    {
        MessageBox.Show(this, Message(message), messages["tray_approve_pairing"],
            MessageBoxButtons.OK, MessageBoxIcon.Information);
    }

    private PairingPin ReadPin()
    {
        var data = ReadHostData("ctl pair arm --preset keyboard-pointer --json") as Dictionary<string, object>;
        if (data == null) return null;
        try
        {
            var code = data["pin"] as string;
            return new PairingPin { Pin = code, Lifetime = Convert.ToInt32(data["expires_in_secs"]) };
        }
        catch (FormatException) { return null; }
        catch (OverflowException) { return null; }
        catch (InvalidCastException) { return null; }
        catch (KeyNotFoundException) { return null; }
    }

    private object ReadHostData(string arguments, bool acceptEmpty = false)
    {
        var start = HostCommand(arguments);
        start.RedirectStandardOutput = true;
        try
        {
            using (var ctl = Process.Start(start))
            {
                var output = ctl.StandardOutput.ReadToEndAsync();
                if (!ctl.WaitForExit(3000))
                {
                    EndProcess(ctl);
                    return null;
                }
                if (ctl.ExitCode != 0) return null;
                var json = new JavaScriptSerializer().Deserialize<Dictionary<string, object>>(
                    output.GetAwaiter().GetResult());
                object data;
                if (json == null || !json.TryGetValue("data", out data)) return null;
                // Denial succeeds with HTTP 204, represented by a null data field.
                return acceptEmpty && data == null ? (object)true : data;
            }
        }
        catch (System.ComponentModel.Win32Exception) { return null; }
        catch (InvalidOperationException) { return null; }
        catch (ArgumentException) { return null; }
        catch (IOException) { return null; }
    }

    private async void UpdateSession(object sender, EventArgs args)
    {
        if (open.WaitOne(0)) OpenClient();
        if (DateTime.UtcNow >= nextCheck && update.Enabled)
        {
            await RunUpdate(false);
            return;
        }
        if (update.Enabled && installUpdate.WaitOne(0))
        {
            ShowControls();
            await RunUpdate(availableUpdate != null);
            if (IsDisposed || quitting) return;
        }
        if (update.Enabled && showUpdate.WaitOne(0))
        {
            ShowControls();
            await RunUpdate(false);
            if (IsDisposed || quitting) return;
        }
        if (host == null) return;
        if (host.HasExited)
        {
            StopHost();
            SetIdle("start_failed");
        }
        else if (pin.TextLength > 0 && DateTime.UtcNow >= expires)
        {
            pin.Clear();
            status.Text = Message("expired");
        }
        if (host != null && !readingPending && !deciding && DateTime.UtcNow >= nextPendingCheck)
            await CheckPairingRequests(host);
        if (host != null && !watchingPairings && DateTime.UtcNow >= nextPairingWatch)
            await WatchPairingRequests(host);
    }

    private void SetIdle(string reason)
    {
        hostState = "off";
        PublishState();
        renew.Enabled = false;
        pin.Clear();
        status.Text = Message(reason);
    }

    private void StopHost()
    {
        if (pairingWatch != null) EndProcess(pairingWatch);
        if (host != null)
        {
            EndProcess(host);
            host.WaitForExit(2000);
            host.Dispose();
            host = null;
        }
        arming = false;
        dismissed.Clear();
        CloseNotice();
        nextPendingCheck = DateTime.MinValue;
        appSharing.Text = Message("menu_share_apps");
        approvePairing.Enabled = false;
        pairPin.Enabled = false;
    }

    private static void EndProcess(Process process)
    {
        try { if (!process.HasExited) process.Kill(); }
        catch (InvalidOperationException) { }
        catch (System.ComponentModel.Win32Exception) { }
    }

    private sealed class PairingPin
    {
        public string Pin;
        public int Lifetime;
    }
}
