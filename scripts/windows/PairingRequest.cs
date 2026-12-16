using System;
using System.Collections.Generic;
using System.Drawing;
using System.Globalization;
using System.Linq;
using System.Runtime.InteropServices;
using System.Text.RegularExpressions;
using System.Windows.Forms;

internal sealed class PairingRequest
{
    // Match the native keyboard-pointer preset.
    private const int KeyboardPointer = 0x04 | 0x02;
    private readonly uint id;
    private readonly string name;
    private readonly string code;
    private string fingerprint;
    private bool controlled;

    internal string AccessCommand
    {
        get { return "ctl access " + fingerprint + (controlled ? " view" : " keyboard-pointer") + " --json"; }
    }

    private PairingRequest(uint id, string name, string code)
    {
        this.id = id;
        this.name = name;
        this.code = code;
    }

    internal uint Id { get { return id; } }

    internal string Name { get { return name; } }
    internal string Code { get { return code; } }

    internal bool Matches(PairingRequest other)
    {
        return id == other.id && String.Equals(fingerprint, other.fingerprint, StringComparison.OrdinalIgnoreCase);
    }

    internal string DenialCommand
    {
        get { return "ctl deny " + id.ToString(CultureInfo.InvariantCulture) + " --json"; }
    }

    internal string ApprovalCommand
    {
        get { return "ctl approve " + id.ToString(CultureInfo.InvariantCulture) + " --preset keyboard-pointer --json"; }
    }

    public override string ToString()
    {
        return name.Length == 0 ? code : code + "    " + name;
    }

    internal static PairingRequest Parse(object value)
    {
        var row = value as Dictionary<string, object>;
        object idValue, fingerprintValue, source;
        uint id;
        if (row == null || !row.TryGetValue("source", out source) || (source as string) != "lan"
            || !row.TryGetValue("id", out idValue)
            || !uint.TryParse(Convert.ToString(idValue, CultureInfo.InvariantCulture), out id)
            || !row.TryGetValue("fingerprint", out fingerprintValue))
            return null;

        var fingerprint = fingerprintValue as string;
        if (fingerprint == null || !Regex.IsMatch(fingerprint, @"\A[0-9a-fA-F]{64}\z"))
            return null;

        return Describe(row, id, fingerprint);
    }

    internal static PairingRequest PairedDevice(object value)
    {
        var row = value as Dictionary<string, object>;
        object rawFingerprint, grants;
        if (row == null || !row.TryGetValue("fingerprint", out rawFingerprint)
            || !row.TryGetValue("grants", out grants) || !(grants is int)) return null;
        var fingerprint = rawFingerprint as string;
        if (fingerprint == null || !Regex.IsMatch(fingerprint, @"\A[0-9a-fA-F]{64}\z")) return null;
        // Only change the two access presets the app-sharing tray manages.
        if ((int)grants != 0 && (int)grants != KeyboardPointer) return null;
        var device = Describe(row, 0, fingerprint);
        device.controlled = (int)grants == KeyboardPointer;
        return device;
    }

    private static PairingRequest Describe(Dictionary<string, object> row, uint id, string fingerprint)
    {
        object nameValue;
        row.TryGetValue("name", out nameValue);
        var name = new string((nameValue as string ?? "").Where(character =>
            !char.IsControl(character) && char.GetUnicodeCategory(character) != UnicodeCategory.Format)
            .Take(64).ToArray()).Trim();
        var hex = fingerprint.Substring(0, 16).ToUpperInvariant();
        var code = string.Join(" ", Enumerable.Range(0, 4).Select(group => hex.Substring(group * 4, 4)));
        return new PairingRequest(id, name, code) { fingerprint = fingerprint };
    }

    internal static PairingRequest Choose(IWin32Window owner, PairingRequest[] requests,
        Dictionary<string, string> messages)
    {
        using (var dialog = new Form {
            Text = messages["tools_window_preview_control"], ClientSize = new Size(450, 220),
            StartPosition = FormStartPosition.CenterScreen, ShowInTaskbar = false,
            FormBorderStyle = FormBorderStyle.FixedDialog, MaximizeBox = false, MinimizeBox = false
        })
        {
            var layout = new TableLayoutPanel { Dock = DockStyle.Fill, Padding = new Padding(12), RowCount = 3 };
            layout.RowStyles.Add(new RowStyle(SizeType.AutoSize));
            layout.RowStyles.Add(new RowStyle(SizeType.Percent, 100));
            layout.RowStyles.Add(new RowStyle(SizeType.AutoSize));
            var hint = messages["tools_window_preview_control_hint"];
            layout.Controls.Add(new Label { Text = hint, AutoSize = true, MaximumSize = new Size(415, 0) }, 0, 0);
            var list = new ListBox { Dock = DockStyle.Fill, AccessibleName = hint };
            list.Items.AddRange(requests);
            layout.Controls.Add(list, 0, 1);
            var approve = new Button {
                Text = messages["tools_window_preview_control_allow"], DialogResult = DialogResult.OK,
                AutoSize = true, Enabled = false
            };
            list.SelectedIndexChanged += delegate {
                var device = list.SelectedItem as PairingRequest;
                approve.Enabled = device != null;
                if (device != null)
                    approve.Text = messages[device.controlled ? "tools_window_preview_control_view"
                        : "tools_window_preview_control_allow"];
            };
            var buttons = new FlowLayoutPanel {
                Dock = DockStyle.Fill, AutoSize = true, FlowDirection = FlowDirection.RightToLeft
            };
            var cancel = new Button {
                Text = messages["tools_window_preview_pending_cancel"],
                DialogResult = DialogResult.Cancel, AutoSize = true
            };
            buttons.Controls.Add(cancel);
            buttons.Controls.Add(approve);
            layout.Controls.Add(buttons, 0, 2);
            dialog.AcceptButton = approve;
            dialog.CancelButton = cancel;
            dialog.Controls.Add(layout);
            return dialog.ShowDialog(owner) == DialogResult.OK ? (PairingRequest)list.SelectedItem : null;
        }
    }
}

// A non-activating notification keeps the user's current window focused.
internal sealed class PairingNotice : Form
{
    [DllImport("dwmapi.dll")]
    private static extern int DwmSetWindowAttribute(IntPtr window, int attribute, ref int value, int size);

    internal readonly PairingRequest Request;
    protected override bool ShowWithoutActivation { get { return true; } }

    internal PairingNotice(PairingRequest request, Dictionary<string, string> messages,
        Action<bool> decide, Action dismiss)
    {
        Request = request;
        Font = new Font("Segoe UI", 10F);
        AutoScaleMode = AutoScaleMode.Dpi;
        AutoScaleDimensions = new SizeF(96, 96);
        FormBorderStyle = FormBorderStyle.None;
        ShowInTaskbar = false;
        StartPosition = FormStartPosition.Manual;
        TopMost = true;
        BackColor = SystemColors.Window;
        ForeColor = SystemColors.WindowText;
        Text = messages["tools_window_preview_request"];
        ClientSize = new Size(370, 232);
        var layout = new TableLayoutPanel {
            Dock = DockStyle.Fill, Padding = new Padding(18, 12, 18, 16), ColumnCount = 2, RowCount = 5
        };
        layout.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 50));
        layout.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 50));
        foreach (int height in new[] { 32, 32, 38, 56, 46 })
            layout.RowStyles.Add(new RowStyle(SizeType.Absolute, height));
        var header = Line(layout, "myStream  \u00b7  " + Text, 0, 9F, FontStyle.Regular);
        header.ForeColor = SystemColors.GrayText;
        var top = new Panel { Dock = DockStyle.Fill, Margin = Padding.Empty };
        layout.Controls.Remove(header);
        layout.Controls.Add(top, 0, 0);
        layout.SetColumnSpan(top, 2);
        var close = ActionButton("\u00d7", false);
        close.AccessibleName = messages["tools_window_preview_pending_cancel"];
        close.Dock = DockStyle.Right;
        close.Width = 32;
        close.Margin = Padding.Empty;
        close.Click += delegate { dismiss(); };
        close.BackColor = BackColor;
        top.Controls.Add(header);
        top.Controls.Add(close);
        Line(layout, request.Name.Length == 0 ? Text : request.Name, 1, 14F, FontStyle.Bold);
        Line(layout, request.Code, 2, 14F, FontStyle.Bold, "Consolas");
        Line(layout, messages["tools_window_preview_request_hint"], 3, 10F, FontStyle.Regular);
        var deny = ActionButton(messages["tray_mac_pending_deny"], false);
        var approve = ActionButton(messages["tray_mac_pending_approve"], true);
        deny.Click += delegate { decide(false); };
        approve.Click += delegate { decide(true); };
        layout.Controls.Add(deny, 0, 4);
        layout.Controls.Add(approve, 1, 4);
        Controls.Add(layout);
        CancelButton = close;
        Load += delegate {
            int round = 2;
            DwmSetWindowAttribute(Handle, 33, ref round, sizeof(int));
            var area = Screen.PrimaryScreen.WorkingArea;
            Location = new Point(area.Right - Width - 16, area.Bottom - Height - 16);
        };
    }

    private static Label Line(TableLayoutPanel layout, string text, int row, float size, FontStyle style, string face = "Segoe UI")
    {
        var label = new Label {
            Text = text, UseMnemonic = false, AutoEllipsis = true, Dock = DockStyle.Fill,
            Font = new Font(face, size, style), TextAlign = ContentAlignment.MiddleLeft
        };
        layout.Controls.Add(label, 0, row);
        layout.SetColumnSpan(label, 2);
        return label;
    }

    private static Button ActionButton(string text, bool accent)
    {
        var button = new Button {
            Text = text, FlatStyle = FlatStyle.Flat, Dock = DockStyle.Fill,
            BackColor = accent ? SystemColors.Highlight : SystemColors.Control,
            ForeColor = accent ? SystemColors.HighlightText : SystemColors.ControlText
        };
        button.FlatAppearance.BorderSize = 0;
        return button;
    }
}
