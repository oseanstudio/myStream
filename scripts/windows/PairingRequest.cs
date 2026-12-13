using System;
using System.Collections.Generic;
using System.Drawing;
using System.Globalization;
using System.Linq;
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
        device.fingerprint = fingerprint;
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
        return new PairingRequest(id, name, code);
    }

    internal static PairingRequest Choose(IWin32Window owner, PairingRequest[] requests,
        Dictionary<string, string> messages, bool manage = false)
    {
        using (var dialog = new Form {
            Text = messages[manage ? "tools_window_preview_control" : "tray_approve_pairing"], ClientSize = new Size(450, 220),
            StartPosition = FormStartPosition.CenterScreen, ShowInTaskbar = false,
            FormBorderStyle = FormBorderStyle.FixedDialog, MaximizeBox = false, MinimizeBox = false
        })
        {
            var layout = new TableLayoutPanel { Dock = DockStyle.Fill, Padding = new Padding(12), RowCount = 3 };
            layout.RowStyles.Add(new RowStyle(SizeType.AutoSize));
            layout.RowStyles.Add(new RowStyle(SizeType.Percent, 100));
            layout.RowStyles.Add(new RowStyle(SizeType.AutoSize));
            var hint = messages[manage ? "tools_window_preview_control_hint" : "tools_window_preview_pending_match"];
            layout.Controls.Add(new Label { Text = hint, AutoSize = true, MaximumSize = new Size(415, 0) }, 0, 0);
            var list = new ListBox { Dock = DockStyle.Fill, AccessibleName = hint };
            list.Items.AddRange(requests);
            layout.Controls.Add(list, 0, 1);
            var approve = new Button {
                Text = messages[manage ? "tools_window_preview_control_allow" : "tools_window_preview_approve_control"], DialogResult = DialogResult.OK,
                AutoSize = true, Enabled = false
            };
            list.SelectedIndexChanged += delegate {
                var device = list.SelectedItem as PairingRequest;
                approve.Enabled = device != null;
                if (manage && device != null)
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
