using System;
using System.IO;
using System.IO.Compression;

internal static class RuntimeTest
{
    private static MemoryStream Bundle(string version, bool incomplete)
    {
        var stream = new MemoryStream();
        using (var zip = new ZipArchive(stream, ZipArchiveMode.Create, true))
        {
            foreach (string name in new[] { "punktfunk-host.exe", "punktfunk-capture-worker.exe",
                "punktfunk-client-windows.exe", "punktfunk-session.exe", "SDL3.dll", "Assets/lucide.ttf",
                "Microsoft.WindowsAppRuntime.Bootstrap.dll", "WindowsAppRuntimeInstall.exe" })
            {
                if (incomplete && name == "SDL3.dll") continue;
                using (var writer = new StreamWriter(zip.CreateEntry(name).Open())) writer.Write(version);
            }
        }
        stream.Position = 0;
        return stream;
    }

    public static void Main()
    {
        string root = Path.Combine(Path.GetTempPath(), "myStream-test-" + Guid.NewGuid().ToString("N"));
        try
        {
            string current = WindowPreview.InstallRuntime(root, Bundle("one", false));
            foreach (string version in new[] { "two", "three" })
            {
                if (current != WindowPreview.InstallRuntime(root, Bundle(version, false)))
                    throw new Exception("runtime path changed");
                foreach (string file in new[] { "punktfunk-host.exe", "punktfunk-client-windows.exe" })
                    if (File.ReadAllText(Path.Combine(current, file)) != version)
                        throw new Exception("stale runtime");
            }
            try
            {
                WindowPreview.InstallRuntime(root, Bundle("bad", true));
                throw new Exception("accepted incomplete bundle");
            }
            catch (IOException) {}
            if (File.ReadAllText(Path.Combine(current, "punktfunk-host.exe")) != "three")
                throw new Exception("lost working runtime");
            Directory.Move(current, Path.Combine(root, "Interrupted"));
            try { WindowPreview.InstallRuntime(root, Bundle("bad", true)); }
            catch (IOException) {}
            if (File.ReadAllText(Path.Combine(current, "punktfunk-host.exe")) != "two")
                throw new Exception("did not restore previous runtime");
        }
        finally { if (Directory.Exists(root)) Directory.Delete(root, true); }
    }
}
