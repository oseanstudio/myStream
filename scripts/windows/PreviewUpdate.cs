using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Net;
using System.Reflection;
using System.Security.Cryptography;
using System.Text.RegularExpressions;
using System.Web.Script.Serialization;
using System.Windows.Forms;

internal sealed class PreviewUpdate
{
    private const string Releases = "https://api.github.com/repos/oseanstudio/myStream/releases?per_page=100";
    private const string AssetRoot = "https://github.com/oseanstudio/myStream/releases/download/";
    private const long MaxBytes = 256L * 1024 * 1024;
    private Asset asset;
    private string tag;
    private DateTimeOffset published;

    public sealed class Release
    {
        public string tag_name { get; set; }
        public string published_at { get; set; }
        public bool draft { get; set; }
        public Asset[] assets { get; set; }
    }

    public sealed class Asset
    {
        public string name { get; set; }
        public string state { get; set; }
        public string browser_download_url { get; set; }
        public string digest { get; set; }
        public long size { get; set; }
    }

    internal static PreviewUpdate Check()
    {
        string[] built;
        using (var resource = Assembly.GetExecutingAssembly().GetManifestResourceStream("myStream.build.txt"))
        using (var reader = new StreamReader(resource))
            built = reader.ReadToEnd().Trim().Split('|');
        var builtAt = DateTimeOffset.Parse(built[1], CultureInfo.InvariantCulture);
        using (var client = new GitHubClient())
        {
            var json = new JavaScriptSerializer { MaxJsonLength = 16 * 1024 * 1024 };
            var releases = json.Deserialize<Release[]>(client.DownloadString(Releases));
            var latest = releases
                .Where(release => !release.draft && release.assets != null
                    && Regex.IsMatch(release.tag_name ?? "", @"^hosts-(windows-window-)?[0-9a-f]{12}$"))
                .Select(release => Candidate(release, builtAt))
                .Where(candidate => candidate != null)
                .OrderByDescending(candidate => candidate.published)
                .FirstOrDefault();
            return latest == null || latest.tag.EndsWith("-" + built[0], StringComparison.Ordinal)
                ? null : latest;
        }
    }

    private static PreviewUpdate Candidate(Release release, DateTimeOffset builtAt)
    {
        DateTimeOffset published;
        if (!DateTimeOffset.TryParse(release.published_at, CultureInfo.InvariantCulture,
                DateTimeStyles.AssumeUniversal, out published) || published <= builtAt)
            return null;
        string download = AssetRoot + release.tag_name + "/myStream.exe";
        var asset = release.assets.FirstOrDefault(item => item.name == "myStream.exe"
            && item.state == "uploaded" && item.browser_download_url == download
            && item.size > 0 && item.size <= MaxBytes
            && Regex.IsMatch(item.digest ?? "", "^sha256:[0-9a-f]{64}$"));
        return asset == null ? null : new PreviewUpdate { asset = asset, tag = release.tag_name, published = published };
    }

    internal bool SameRelease(PreviewUpdate other)
    {
        return tag == other.tag && asset.digest == other.asset.digest;
    }

    private string staged;

    internal void Download()
    {
        string staging = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
            "myStream", "Updates", Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(staging);
        string path = Path.Combine(staging, "myStream.exe");
        try
        {
            using (var client = new GitHubClient())
            using (var input = client.OpenRead(asset.browser_download_url))
            using (var output = new FileStream(path, FileMode.CreateNew, FileAccess.Write))
            {
                var buffer = new byte[65536];
                int count;
                while ((count = input.Read(buffer, 0, buffer.Length)) > 0)
                {
                    if (output.Length + count > asset.size) throw new IOException("update size");
                    output.Write(buffer, 0, count);
                }
            }
            if (new FileInfo(path).Length != asset.size || Digest(path) != asset.digest)
                throw new IOException("update digest");
            staged = path;
        }
        catch
        {
            TryDelete(path);
            TryRemoveDirectory(staging);
            throw;
        }
    }

    internal void StartInstaller(bool reopen)
    {
        if (staged == null || Digest(staged) != asset.digest) throw new IOException("update digest");
        var start = new ProcessStartInfo(staged, "--apply-update " + Process.GetCurrentProcess().Id
            + " \"" + Application.ExecutablePath + "\" " + asset.digest + (reopen ? "" : " --quiet"))
            { UseShellExecute = false };
        using (Process.Start(start)) { }
    }

    internal static void Install(string[] args, Dictionary<string, string> messages)
    {
        bool quiet = args.Length == 5 && args[4] == "--quiet";
        if ((!quiet && args.Length != 4) || args[0] != "--apply-update") return;
        string source = Application.ExecutablePath;
        string destination = Path.GetFullPath(args[2]);
        string transaction = destination + "." + Guid.NewGuid().ToString("N");
        string next = transaction + ".new";
        string backup = transaction + ".bak";
        bool replaced = false;
        try
        {
            if (source == destination || !File.Exists(destination) || Digest(source) != args[3])
                throw new IOException("verify installer");
            File.Copy(source, next);
            Process parent = null;
            try { parent = Process.GetProcessById(int.Parse(args[1], CultureInfo.InvariantCulture)); }
            catch (ArgumentException) { }
            using (parent)
            {
                if (parent != null && !parent.WaitForExit(15000))
                    throw new IOException("wait for myStream");
            }
            File.Replace(next, destination, backup);
            replaced = true;
            if (!quiet) Start(destination);
            TryDelete(backup);
        }
        catch (Exception ex)
        {
            if (!ExpectedFailure(ex)) throw;
            if (replaced)
            {
                try { File.Replace(backup, destination, null); }
                catch (Exception error) { if (!ExpectedFailure(error)) throw; }
            }
            TryDelete(next);
            if (quiet) return;
            MessageBox.Show(messages["tools_window_preview_update_install_failed"], "myStream");
            try { Start(destination); }
            catch (Exception error) { if (!ExpectedFailure(error)) throw; }
        }
    }

    internal static void Cleanup()
    {
        string staging = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
            "myStream", "Updates");
        if (!Directory.Exists(staging)) return;
        foreach (var folder in Directory.EnumerateDirectories(staging))
        {
            if (Directory.GetLastWriteTimeUtc(folder) > DateTime.UtcNow.AddDays(-1)) continue;
            TryDelete(Path.Combine(folder, "myStream.exe"));
            TryRemoveDirectory(folder);
        }
    }

    internal static bool ExpectedFailure(Exception ex)
    {
        return ex is IOException || ex is UnauthorizedAccessException || ex is WebException
            || ex is InvalidOperationException || ex is ArgumentException
            || ex is FormatException || ex is System.ComponentModel.Win32Exception;
    }

    private static void Start(string path)
    {
        using (Process.Start(new ProcessStartInfo(path) { UseShellExecute = false })) { }
    }

    private static void TryDelete(string path)
    {
        try { File.Delete(path); }
        catch (IOException) { }
        catch (UnauthorizedAccessException) { }
    }

    private static void TryRemoveDirectory(string path)
    {
        try { Directory.Delete(path); }
        catch (IOException) { }
        catch (UnauthorizedAccessException) { }
    }

    private static string Digest(string path)
    {
        using (var input = File.OpenRead(path))
        using (var sha = SHA256.Create())
            return "sha256:" + BitConverter.ToString(sha.ComputeHash(input)).Replace("-", "").ToLowerInvariant();
    }

    private sealed class GitHubClient : WebClient
    {
        internal GitHubClient()
        {
            ServicePointManager.SecurityProtocol = SecurityProtocolType.Tls12;
            Headers[HttpRequestHeader.UserAgent] = "myStream Windows";
        }

        protected override WebRequest GetWebRequest(Uri address)
        {
            var request = (HttpWebRequest)base.GetWebRequest(address);
            request.Timeout = 15000;
            request.ReadWriteTimeout = 15000;
            return request;
        }
    }
}
