using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Net;
using System.Net.NetworkInformation;
using System.Net.Sockets;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows.Forms;

[assembly: AssemblyTitle("myStream")]
[assembly: AssemblyProduct("myStream")]

internal static class WindowPreview
{
    [STAThread]
    private static void Main()
    {
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        var messages = LoadMessages();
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

        Application.Run(new PreviewForm(directory, Path.Combine(root, "WindowPreview"), messages));
    }

    internal static Dictionary<string, string> LoadMessages()
    {
        using (var resource = Assembly.GetExecutingAssembly().GetManifestResourceStream("myStream.messages.json"))
        using (var reader = new StreamReader(resource))
        {
            var catalog = new JavaScriptSerializer().Deserialize<Dictionary<string, object>>(reader.ReadToEnd());
            return catalog.Where(entry => entry.Key.StartsWith("tools_window_preview_", StringComparison.Ordinal))
                          .ToDictionary(entry => entry.Key, entry => (string)entry.Value);
        }
    }

    internal static string PrepareRuntime(string root)
    {
        using (var bundle = Assembly.GetExecutingAssembly().GetManifestResourceStream("myStream.runtime.zip"))
        using (var sha = SHA256.Create())
        {
            if (bundle == null) throw new IOException("missing host and capture worker");
            string id = BitConverter.ToString(sha.ComputeHash(bundle)).Replace("-", "");
            string directory = Path.Combine(root, id);
            Directory.CreateDirectory(directory);
            bundle.Position = 0;
            using (var archive = new ZipArchive(bundle, ZipArchiveMode.Read))
            {
                ExtractRuntimeFile(archive, directory, "punktfunk-host.exe");
                ExtractRuntimeFile(archive, directory, "punktfunk-capture-worker.exe");
            }
            return directory;
        }
    }

    private static void ExtractRuntimeFile(ZipArchive archive, string directory, string name)
    {
        string path = Path.Combine(directory, name);
        if (File.Exists(path)) return;
        var entry = archive.GetEntry(name);
        if (entry == null) throw new IOException("missing " + name);
        string temp = path + "." + Guid.NewGuid().ToString("N") + ".tmp";
        try
        {
            using (var input = entry.Open())
            using (var output = new FileStream(temp, FileMode.CreateNew, FileAccess.Write))
                input.CopyTo(output);
            try { File.Move(temp, path); }
            catch (IOException) { if (!File.Exists(path)) throw; }
        }
        finally { File.Delete(temp); }
    }
}

internal sealed class PreviewForm : Form
{
    private const int NativePort = 48100;
    private const int ManagementPort = 48101;

    private readonly string directory;
    private readonly string config;
    private readonly Dictionary<string, string> messages;
    private readonly int self = Process.GetCurrentProcess().Id;
    private readonly ComboBox apps = new ComboBox();
    private readonly Button refresh = new Button();
    private readonly Button share = new Button();
    private readonly Button renew = new Button();
    private readonly TextBox pin = new TextBox();
    private readonly Label status = new Label();
    private readonly Timer timer = new Timer();
    private Process host;
    private AppWindow active;
    private bool arming;
    private DateTime expires;

    [DllImport("user32.dll")]
    private static extern uint GetWindowThreadProcessId(IntPtr handle, out uint processId);
    private delegate bool WindowVisitor(IntPtr window, IntPtr parameter);
    [DllImport("user32.dll")]
    private static extern bool EnumWindows(WindowVisitor visitor, IntPtr parameter);
    [DllImport("user32.dll")]
    private static extern bool IsWindowVisible(IntPtr window);
    [DllImport("user32.dll")]
    private static extern IntPtr GetWindow(IntPtr window, uint relationship);
    [DllImport("user32.dll")]
    private static extern IntPtr GetShellWindow();
    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    private static extern int GetWindowText(IntPtr window, StringBuilder text, int capacity);

    internal PreviewForm(string directory, string config, Dictionary<string, string> messages)
    {
        this.directory = directory;
        this.config = config;
        this.messages = messages;
        Text = "myStream";
        StartPosition = FormStartPosition.CenterScreen;
        ClientSize = new Size(476, 276);
        FormBorderStyle = FormBorderStyle.FixedSingle;
        ShowInTaskbar = true;
        Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
        MaximizeBox = false;
        AutoScaleMode = AutoScaleMode.Font;

        var layout = new TableLayoutPanel { Dock = DockStyle.Fill, Padding = new Padding(20), ColumnCount = 2, RowCount = 7 };
        layout.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100));
        layout.ColumnStyles.Add(new ColumnStyle(SizeType.Absolute, 110));
        for (int row = 0; row < 6; row++)
            layout.RowStyles.Add(new RowStyle(SizeType.Absolute, row == 2 || row == 4 ? 40 : 27));
        layout.RowStyles.Add(new RowStyle(SizeType.Percent, 100));

        AddLabel(layout, Message("app"), 0);
        apps.DropDownStyle = ComboBoxStyle.DropDownList;
        apps.DisplayMember = "Title";
        apps.AccessibleName = Message("app");
        apps.Dock = DockStyle.Fill;
        apps.SelectedIndexChanged += delegate { share.Enabled = active != null || apps.SelectedItem != null; };
        layout.Controls.Add(apps, 0, 1);
        AddButton(layout, refresh, Message("refresh"), 1, RefreshApps);
        AddButton(layout, share, Message("start"), 2, ToggleSharing);

        AddLabel(layout, Message("pin"), 3);
        pin.ReadOnly = true;
        pin.AccessibleName = Message("pin");
        pin.Font = new Font(Font.FontFamily, 19);
        pin.Dock = DockStyle.Fill;
        layout.Controls.Add(pin, 0, 4);
        AddButton(layout, renew, Message("new_pin"), 4, RenewPin);

        var address = new Label { AutoSize = true, Text = Message("address") + "  " + HostAddress() };
        layout.Controls.Add(address, 0, 5);
        layout.SetColumnSpan(address, 2);
        status.Dock = DockStyle.Fill;
        layout.Controls.Add(status, 0, 6);
        layout.SetColumnSpan(status, 2);
        Controls.Add(layout);

        AcceptButton = share;
        Shown += async delegate { await StartHost(null); };
        FormClosed += delegate { timer.Stop(); timer.Dispose(); StopHost(); };
        timer.Interval = 350;
        timer.Tick += UpdateSession;
        timer.Start();
        RefreshApps(this, EventArgs.Empty);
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

    private static string HostAddress()
    {
        var addresses = NetworkInterface.GetAllNetworkInterfaces()
            .Where(adapter => adapter.OperationalStatus == OperationalStatus.Up)
            .Select(adapter => adapter.GetIPProperties())
            .OrderByDescending(properties => properties.GatewayAddresses.Any(gateway =>
                gateway.Address.AddressFamily == AddressFamily.InterNetwork && !gateway.Address.Equals(IPAddress.Any)))
            .SelectMany(properties => properties.UnicastAddresses)
            .Select(address => address.Address);
        var lan = addresses.FirstOrDefault(address => address.AddressFamily == AddressFamily.InterNetwork &&
            !IPAddress.IsLoopback(address) && address.GetAddressBytes()[0] != 169);
        return (lan == null ? Environment.MachineName : lan.ToString()) + ":" + NativePort;
    }

    private void RefreshApps(object sender, EventArgs args)
    {
        var visible = new List<AppWindow>();
        var shell = GetShellWindow();
        const uint Owner = 4;
        EnumWindows(delegate(IntPtr window, IntPtr unused) {
            if (window == shell || !IsWindowVisible(window) || GetWindow(window, Owner) != IntPtr.Zero)
                return true;
            uint owner;
            if (GetWindowThreadProcessId(window, out owner) == 0 || owner == self) return true;
            var title = new StringBuilder(512);
            if (GetWindowText(window, title, title.Capacity) > 0)
                visible.Add(new AppWindow { Id = (int)owner, Handle = window, Title = title.ToString() });
            return true;
        }, IntPtr.Zero);
        apps.Items.Clear();
        apps.Items.AddRange(visible.OrderBy(window => window.Title, StringComparer.CurrentCultureIgnoreCase).ToArray());
        share.Enabled = apps.SelectedItem != null;
        if (host == null) status.Text = Message(visible.Count == 0 ? "empty" : "select");
    }

    private async void ToggleSharing(object sender, EventArgs args)
    {
        if (active != null)
        {
            await StartHost(null);
            return;
        }

        var selected = apps.SelectedItem as AppWindow;
        if (selected == null || !selected.IsLive())
        {
            RefreshApps(this, EventArgs.Empty);
            return;
        }

        await StartHost(selected);
    }

    private async Task StartHost(AppWindow window)
    {
        StopHost();
        var start = HostCommand("serve --native-port " + NativePort + " --mgmt-bind 127.0.0.1:" + ManagementPort);
        start.EnvironmentVariables["PUNKTFUNK_SINGLE_WINDOW"] = window == null
            ? "waiting"
            : window.Id + ":" + window.Handle.ToInt64();
        try
        {
            host = Process.Start(start);
        }
        catch (System.ComponentModel.Win32Exception)
        {
            SetIdle("start_failed");
            return;
        }
        active = window;
        apps.Enabled = active == null;
        refresh.Enabled = active == null;
        share.Enabled = active != null || apps.SelectedItem != null;
        share.Text = Message(active == null ? "start" : "stop");
        await ArmPin(host);
    }

    private async void RenewPin(object sender, EventArgs args)
    {
        if (host != null && !arming) await ArmPin(host);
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
                status.Text = Message("ready");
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

    private PairingPin ReadPin()
    {
        var start = HostCommand("ctl pair arm --preset view --json");
        start.RedirectStandardOutput = true;
        try
        {
            using (var ctl = Process.Start(start))
            {
                if (!ctl.WaitForExit(3000))
                {
                    EndProcess(ctl);
                    return null;
                }
                if (ctl.ExitCode != 0) return null;
                var json = new JavaScriptSerializer().Deserialize<Dictionary<string, object>>(ctl.StandardOutput.ReadToEnd());
                var data = (Dictionary<string, object>)json["data"];
                var code = (string)data["pin"];
                return new PairingPin { Pin = code, Lifetime = Convert.ToInt32(data["expires_in_secs"]) };
            }
        }
        catch (System.ComponentModel.Win32Exception) { return null; }
        catch (InvalidOperationException) { return null; }
        catch (ArgumentException) { return null; }
        catch (KeyNotFoundException) { return null; }
    }

    private async void UpdateSession(object sender, EventArgs args)
    {
        if (host == null) return;
        if (active != null && !active.IsLive())
        {
            StopHost();
            RefreshApps(this, EventArgs.Empty);
            await StartHost(null);
        }
        else if (host.HasExited)
        {
            StopHost();
            SetIdle("start_failed");
        }
        else if (pin.TextLength > 0 && DateTime.UtcNow >= expires)
        {
            pin.Clear();
            status.Text = Message("expired");
        }
    }

    private void SetIdle(string reason)
    {
        apps.Enabled = true;
        refresh.Enabled = true;
        share.Enabled = apps.SelectedItem != null;
        share.Text = Message("start");
        renew.Enabled = false;
        pin.Clear();
        status.Text = Message(reason);
    }

    private void StopHost()
    {
        if (host != null)
        {
            EndProcess(host);
            host.WaitForExit(2000);
            host.Dispose();
            host = null;
        }
        active = null;
        arming = false;
    }

    private static void EndProcess(Process process)
    {
        try { if (!process.HasExited) process.Kill(); }
        catch (InvalidOperationException) { }
        catch (System.ComponentModel.Win32Exception) { }
    }

    private sealed class AppWindow
    {
        public int Id;
        public IntPtr Handle;
        public string Title { get; set; }

        public bool IsLive()
        {
            uint owner;
            return GetWindowThreadProcessId(Handle, out owner) != 0 && owner == Id;
        }
    }

    private sealed class PairingPin
    {
        public string Pin;
        public int Lifetime;
    }
}
