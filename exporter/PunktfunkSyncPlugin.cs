using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text.RegularExpressions;
using System.Timers;
using Playnite.SDK;
using Playnite.SDK.Data;
using Playnite.SDK.Events;
using Playnite.SDK.Models;
using Playnite.SDK.Plugins;

namespace PunktfunkSync
{
    /// <summary>
    /// Writes the Playnite library to <c>punktfunk-library.json</c> whenever it changes, to two
    /// places: this plugin's data directory (<c>…/Playnite/ExtensionsData/&lt;this-id&gt;/</c>) and —
    /// best-effort — the host's ingest inbox (<c>%ProgramData%\punktfunk\ingest\playnite\</c>). The
    /// second matters because the host's plugin runner is de-privileged (<c>NT AUTHORITY\LocalService</c>)
    /// and cannot read this user's <c>%APPDATA%</c>; <c>punktfunk-host plugins enable</c> makes the
    /// ingest inbox user-writable so we can drop the file where the runner can read it. This side
    /// stays a dumb, dependency-free exporter.
    /// </summary>
    public class PunktfunkSyncPlugin : GenericPlugin
    {
        private const int Schema = 1;
        /// <summary>Schema of the RUNNING export — its own document, so its own version.</summary>
        private const int RunningSchema = 1;
        private static readonly ILogger logger = LogManager.GetLogger();

        // Stable id → stable ExtensionsData folder. Never change it (it's the folder name the reader
        // finds), and keep it distinct from every other extension.
        public override Guid Id { get; } = Guid.Parse("d9f1b3a2-7c64-4e58-9a1b-6f2e3c4d5a6b");

        /// <summary>
        /// How often the running export is re-stamped while anything is running.
        ///
        /// Its only job is to prove Playnite is still here. The host stops believing a report it has
        /// not heard restated (90s at the time of writing), which is what lets it keep a streaming
        /// session open for a game it cannot see any other way — so this must sit comfortably inside
        /// that window, with room for a missed beat. It costs the reader one re-read of an unchanged
        /// library on the same interval; that read is fingerprinted and reconciles nothing.
        /// </summary>
        private const int RunningHeartbeatMs = 30000;

        private readonly string exportPath;
        private readonly string ingestPath;
        private readonly string runningPath;
        private readonly string runningIngestPath;
        private readonly Timer debounce;
        private readonly Timer heartbeat;

        /// <summary>Every game Playnite currently reports running, and the pid it started for it.</summary>
        /// <remarks>
        /// Playnite raises the start/stop events on its UI thread while the heartbeat fires on a
        /// timer thread, so every read and write of this goes through <see cref="runningLock"/>.
        /// </remarks>
        private readonly Dictionary<Guid, int> running = new Dictionary<Guid, int>();
        private readonly object runningLock = new object();

        public PunktfunkSyncPlugin(IPlayniteAPI api) : base(api)
        {
            Properties = new GenericPluginProperties { HasSettings = false };
            exportPath = Path.Combine(GetPluginUserDataPath(), "punktfunk-library.json");
            runningPath = Path.Combine(GetPluginUserDataPath(), "punktfunk-running.json");
            // The host runner is de-privileged and can't read our %APPDATA%; drop a copy in the
            // host's user-writable ingest inbox too (see WriteAtomic). Keep this in lockstep with the
            // TS reader's `ingestDir()` (`<config_dir>/ingest/playnite`).
            var inbox = Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData),
                "punktfunk", "ingest", "playnite");
            ingestPath = Path.Combine(inbox, "punktfunk-library.json");
            runningIngestPath = Path.Combine(inbox, "punktfunk-running.json");

            // Coalesce bursts of per-item events (a metadata download touches many games) into one write.
            debounce = new Timer(3000) { AutoReset = false };
            debounce.Elapsed += (s, e) => Export("changed");

            // NOT debounced, unlike the library export: a start or a stop is a single event that the
            // host acts on, and delaying a stop by three seconds delays the end of a streaming
            // session by three seconds for no gain.
            heartbeat = new Timer(RunningHeartbeatMs) { AutoReset = true };
            heartbeat.Elapsed += (s, e) => ExportRunning("heartbeat");
        }

        public override void OnApplicationStarted(OnApplicationStartedEventArgs args)
        {
            // Initial export, then react to any subsequent library mutation. Named handlers, not
            // lambdas, for one reason: a lambda cannot be detached again (see OnApplicationStopped).
            Export("app-started");
            PlayniteApi.Database.Games.ItemCollectionChanged += OnGamesCollectionChanged;
            PlayniteApi.Database.Games.ItemUpdated += OnGamesUpdated;

            // Seed the running set from whatever Playnite already believes, rather than starting
            // empty and waiting for an edge. Playnite can be restarted (or this extension installed)
            // while a game is up, and an empty report would tell the host that game had stopped.
            SeedRunning();
            ExportRunning("app-started");
            heartbeat.Start();
        }

        /// <summary>
        /// Give back everything <see cref="OnApplicationStarted"/> took: the two database handlers
        /// and the debounce timer.
        /// </summary>
        /// <remarks>
        /// The database outlives this plugin instance, so a handler left attached to it keeps a dead
        /// instance alive and keeps firing into it — and the timer would still be free to land one
        /// last export mid-shutdown, while the library is being torn down around it. Stopping before
        /// disposing is deliberate: it is the only order in which a pending callback cannot be
        /// running against a disposed timer.
        /// </remarks>
        public override void OnApplicationStopped(OnApplicationStoppedEventArgs args)
        {
            PlayniteApi.Database.Games.ItemCollectionChanged -= OnGamesCollectionChanged;
            PlayniteApi.Database.Games.ItemUpdated -= OnGamesUpdated;
            debounce.Stop();
            debounce.Dispose();
            heartbeat.Stop();
            heartbeat.Dispose();
            // DELETE the running export rather than writing an empty one.
            //
            // The two say different things and only one of them is true. An empty document asserts
            // "nothing is running", and the host would end a streaming session on it — but a game
            // Playnite launched keeps running perfectly well after Playnite closes, so that assertion
            // could be a lie. No document at all says "no information", which is honest: the reader
            // stops reporting, the host's claim expires, and it falls back to recognizing the game by
            // its own process signals exactly as it does with no plugin at all.
            DeleteRunning();
        }

        /// <summary>
        /// A game has actually started — the authoritative edge, and the pid Playnite started.
        /// </summary>
        /// <remarks>
        /// This is the whole point of the running export. The host otherwise has to recognize the
        /// game by scanning for the signals in <see cref="Describe"/>, which needs something
        /// identifiable on disk; an emulated title, a manually added one, or a library plugin that
        /// records no install directory has none, and Playnite's launch is a `playnite://` hand-off,
        /// so the host holds no process either. Playnite has known all along.
        /// </remarks>
        public override void OnGameStarted(OnGameStartedEventArgs args)
        {
            if (args?.Game == null) return;
            lock (runningLock)
            {
                running[args.Game.Id] = args.StartedProcessId;
            }
            ExportRunning("game-started");
        }

        public override void OnGameStopped(OnGameStoppedEventArgs args)
        {
            if (args?.Game == null) return;
            lock (runningLock)
            {
                running.Remove(args.Game.Id);
            }
            ExportRunning("game-stopped");
        }

        /// <summary>A launch that never became a game — the player cancelled it, or a startup
        /// condition refused. No stop event follows one of these, so without this the title would
        /// stay in the set until Playnite closed.</summary>
        public override void OnGameStartupCancelled(OnGameStartupCancelledEventArgs args)
        {
            if (args?.Game == null) return;
            bool had;
            lock (runningLock)
            {
                had = running.Remove(args.Game.Id);
            }
            if (had) ExportRunning("startup-cancelled");
        }

        private void OnGamesCollectionChanged(object sender, ItemCollectionChangedEventArgs<Game> args)
        {
            ScheduleExport();
        }

        private void OnGamesUpdated(object sender, ItemUpdatedEventArgs<Game> args)
        {
            ScheduleExport();
        }

        public override void OnLibraryUpdated(OnLibraryUpdatedEventArgs args)
        {
            Export("library-updated");
        }

        public override IEnumerable<MainMenuItem> GetMainMenuItems(GetMainMenuItemsArgs args)
        {
            yield return new MainMenuItem
            {
                Description = "Export library to Punktfunk now",
                MenuSection = "@Punktfunk Sync",
                Action = a => Export("manual"),
            };
        }

        private void ScheduleExport()
        {
            debounce.Stop();
            debounce.Start();
        }

        /// <summary>Resolve a Playnite media reference to an absolute path (remote URLs pass through).</summary>
        private string ResolveArt(string reference)
        {
            if (string.IsNullOrEmpty(reference)) return null;
            if (reference.StartsWith("http", StringComparison.OrdinalIgnoreCase)) return reference;
            try
            {
                var full = PlayniteApi.Database.GetFullFilePath(reference);
                return File.Exists(full) ? full : null;
            }
            catch (Exception ex)
            {
                logger.Warn(ex, $"Punktfunk Sync: could not resolve art path '{reference}'");
                return null;
            }
        }

        /// <summary>The game's install directory as an absolute path, or null when Playnite has none
        /// (an uninstalled game) or the recorded one is gone. Playnite stores it already-expanded for
        /// most library plugins, but some record it with its own `{PlayniteDir}`-style variables — so
        /// expand before checking, or a perfectly good path reads as missing.</summary>
        private string ResolveInstallDir(Game game)
        {
            return ExistingDir(game, game.InstallDirectory);
        }

        /// <summary>
        /// The action Playnite's Play button runs, or null.
        /// </summary>
        /// <remarks>
        /// Only an action Playnite itself marked <c>IsPlayAction</c> counts. Guessing at the first
        /// action instead would happily pick a "Configure" or "Mod manager" entry and point the host
        /// at the wrong process — and the host ENDS processes it matches, so a wrong guess is worse
        /// than no answer. A game whose library plugin supplies the action at runtime
        /// (<c>IncludeLibraryPluginAction</c>) has none here, which costs nothing: those are exactly
        /// the games that do have an install directory.
        /// </remarks>
        private static GameAction PlayAction(Game game)
        {
            return game.GameActions?.FirstOrDefault(a => a != null && a.IsPlayAction);
        }

        /// <summary>The executable Playnite starts for this game, absolute, or null — the sharpest
        /// signal available, because it names the process rather than a directory it sits under, and
        /// the only one a game with no install directory has at all.</summary>
        private string ResolveExe(Game game, GameAction action, string installDir)
        {
            if (action == null) return null;
            string raw;
            if (action.Type == GameActionType.File) raw = action.Path;
            else if (action.Type == GameActionType.Emulator) raw = EmulatorExecutable(action);
            // A URL or Script action starts no process of its own that we could name.
            else return null;
            return ExistingFile(game, raw, installDir);
        }

        /// <summary>A directory whose processes ARE this game, for a game whose own install
        /// directory told us nothing.</summary>
        /// <remarks>
        /// Playnite's Directory tracking path comes first: it is a person telling Playnite precisely
        /// this, and it is the same claim the host's <c>install_dir</c> hint makes. An emulated
        /// game's emulator directory is the fallback — the emulator process is the game's lifetime,
        /// so watching it is correct. ⚠ It also matches any OTHER game run under that emulator,
        /// which is why it ranks last and why the executable above is preferred; the host only ever
        /// adopts processes started after its own launch, so a one-game-at-a-time session is safe.
        /// </remarks>
        private string ResolveTrackedDir(Game game, GameAction action)
        {
            if (action == null) return null;
            if (action.TrackingMode == TrackingMode.Directory)
            {
                var tracked = ExistingDir(game, action.TrackingPath);
                if (tracked != null) return tracked;
            }
            if (action.Type != GameActionType.Emulator) return null;
            var emu = FindEmulator(action);
            return emu == null ? null : ExistingDir(game, emu.InstallDir);
        }

        /// <summary>A process name to watch (`Hades.exe`), or null — the weakest signal, and the
        /// last one standing when no path resolved.</summary>
        /// <remarks>
        /// Playnite's Process tracking path is a person naming this game's process outright, so it
        /// is sent whenever it is set. Failing that, and only when nothing above resolved to a real
        /// file, a File action's own path still names the binary even when the path it sits on is
        /// stale or hides behind a variable we could not expand — which is the difference between a
        /// game the host can recognize and one it cannot see at all.
        /// </remarks>
        private static string ResolveProcessName(GameAction action, string exe)
        {
            if (action == null) return null;
            if (action.TrackingMode == TrackingMode.Process)
            {
                var tracked = FileNameOf(action.TrackingPath);
                if (tracked != null) return tracked;
            }
            if (exe != null || action.Type != GameActionType.File) return null;
            return FileNameOf(action.Path);
        }

        /// <summary>The emulator executable an <c>Emulator</c> action runs, rooted, or null. Only a
        /// CUSTOM profile names its own executable; a built-in profile's lives in Playnite's bundled
        /// emulator definitions, which the SDK does not expose — so those fall through to the
        /// emulator's install directory in <see cref="ResolveTrackedDir"/>.</summary>
        private string EmulatorExecutable(GameAction action)
        {
            var emu = FindEmulator(action);
            var exe = emu?.CustomProfiles?
                .FirstOrDefault(p => p != null && p.Id == action.EmulatorProfileId)?.Executable;
            if (string.IsNullOrEmpty(exe)) return null;
            if (Path.IsPathRooted(exe)) return exe;
            // Rooted against the emulator's own directory, never the game's: a ROM lives nowhere
            // near the emulator binary, and combining the two would invent a path.
            return string.IsNullOrEmpty(emu.InstallDir) ? null : Path.Combine(emu.InstallDir, exe);
        }

        private Emulator FindEmulator(GameAction action)
        {
            if (action.EmulatorId == Guid.Empty) return null;
            try
            {
                return PlayniteApi.Database.Emulators?.Get(action.EmulatorId);
            }
            catch (Exception ex)
            {
                logger.Warn(ex, $"Punktfunk Sync: could not resolve emulator {action.EmulatorId}");
                return null;
            }
        }

        /// <summary>Expand Playnite's variables and keep the result only if that directory is really
        /// there. A hint the host cannot match costs it a scan and buys nothing.</summary>
        private string ExistingDir(Game game, string raw)
        {
            if (string.IsNullOrEmpty(raw)) return null;
            try
            {
                var full = PlayniteApi.ExpandGameVariables(game, raw);
                return Directory.Exists(full) ? Path.GetFullPath(full) : null;
            }
            catch (Exception ex)
            {
                logger.Warn(ex, $"Punktfunk Sync: could not resolve directory '{raw}' for '{game.Name}'");
                return null;
            }
        }

        /// <summary>The same, for a file — rooting a relative path against the install directory,
        /// which is how Playnite stores a File action's path when it has one.</summary>
        private string ExistingFile(Game game, string raw, string baseDir)
        {
            if (string.IsNullOrEmpty(raw)) return null;
            try
            {
                var expanded = PlayniteApi.ExpandGameVariables(game, raw);
                if (string.IsNullOrEmpty(expanded)) return null;
                string full;
                if (Path.IsPathRooted(expanded)) full = expanded;
                else if (!string.IsNullOrEmpty(baseDir)) full = Path.Combine(baseDir, expanded);
                else return null;
                return File.Exists(full) ? Path.GetFullPath(full) : null;
            }
            catch (Exception ex)
            {
                logger.Warn(ex, $"Punktfunk Sync: could not resolve file '{raw}' for '{game.Name}'");
                return null;
            }
        }

        /// <summary>The file-name part of a path, or null when there is nothing usable. Guarded
        /// because <c>Path.GetFileName</c> throws on invalid path characters on .NET Framework, and
        /// a tracking path is hand-typed.</summary>
        private static string FileNameOf(string raw)
        {
            if (string.IsNullOrWhiteSpace(raw)) return null;
            try
            {
                var name = Path.GetFileName(raw.Trim());
                return string.IsNullOrEmpty(name) ? null : name;
            }
            catch
            {
                return null;
            }
        }

        /// <summary>
        /// One game, with everything the host needs to recognize its process once Playnite has
        /// handed the launch off and exited.
        /// </summary>
        /// <remarks>
        /// Three signals, strongest first, and every one of them optional: a game that yields none
        /// is honestly untrackable and the host says so. This used to be the install directory
        /// alone, so a game Playnite had no install directory for — an emulated title, a manually
        /// added one, a library plugin that never records it — reached the host with nothing to
        /// recognize at all, and quitting it could not end the streaming session.
        /// </remarks>
        private ExportedGame Describe(Game g)
        {
            var action = PlayAction(g);
            var installDir = ResolveInstallDir(g) ?? ResolveTrackedDir(g, action);
            var exe = ResolveExe(g, action, installDir);
            return new ExportedGame
            {
                Id = g.Id.ToString("D"),
                Name = g.Name ?? string.Empty,
                Installed = g.IsInstalled,
                Hidden = g.Hidden,
                Source = g.Source?.Name,
                Platforms = g.Platforms?.Select(p => p.Name).ToList() ?? new List<string>(),
                Cover = ResolveArt(g.CoverImage),
                Background = ResolveArt(g.BackgroundImage),
                Icon = ResolveArt(g.Icon),
                InstallDir = installDir,
                Exe = exe,
                ProcessName = ResolveProcessName(action, exe),
                Developers = Names(g.Developers),
                Publishers = Names(g.Publishers),
                Genres = Names(g.Genres),
                AgeRatings = Names(g.AgeRatings),
                Categories = Names(g.Categories),
                Features = Names(g.Features),
                Tags = Names(g.Tags),
                ReleaseYear = g.ReleaseDate?.Year,
                Description = PlainText(g.Description),
            };
        }

        private static List<string> Names<T>(IEnumerable<T> items) where T : DatabaseObject =>
            items?.Select(i => i.Name).Where(n => !string.IsNullOrWhiteSpace(n)).ToList()
                ?? new List<string>();

        /// <summary>
        /// Playnite's HTML description as one plain paragraph, cut at a word near 600 characters.
        /// Clients show it as text, and a whole store page per game would bloat every export.
        /// </summary>
        private static string PlainText(string html)
        {
            if (string.IsNullOrWhiteSpace(html)) return null;
            var text = System.Net.WebUtility.HtmlDecode(Regex.Replace(html, "<[^>]+>", " "));
            text = Regex.Replace(text, @"\s+", " ").Trim();
            if (text.Length == 0) return null;
            if (text.Length <= 600) return text;
            var cut = text.LastIndexOf(' ', 600);
            return text.Substring(0, cut > 400 ? cut : 600) + "…";
        }

        private void Export(string reason)
        {
            try
            {
                var games = PlayniteApi.Database.Games.Select(g => Describe(g)).ToList();

                var export = new LibraryExport
                {
                    Schema = Schema,
                    GeneratedAt = DateTime.UtcNow.ToString("yyyy-MM-ddTHH:mm:ssZ"),
                    Playnite = new PlayniteInfo
                    {
                        Version = PlayniteApi.ApplicationInfo.ApplicationVersion?.ToString(),
                        Mode = PlayniteApi.ApplicationInfo.Mode.ToString(),
                        // The csproj <Version>, which a plugin test keeps equal to extension.yaml.
                        ExporterVersion = typeof(PunktfunkSyncPlugin).Assembly.GetName().Version?.ToString(3),
                    },
                    Games = games,
                };

                WriteAtomic(Serialization.ToJson(export, true));
                // Count the recognizable ones too: on a box where games stop ending their streaming
                // session, "0 of 214 with a detect signal" is the whole diagnosis in one line.
                var recognizable = games.Count(x =>
                    x.InstallDir != null || x.Exe != null || x.ProcessName != null);
                logger.Info(
                    $"Punktfunk Sync: exported {games.Count} game(s), {recognizable} with a detect signal " +
                    $"({reason}) to {exportPath}");
            }
            catch (Exception ex)
            {
                logger.Error(ex, "Punktfunk Sync: export failed");
            }
        }

        /// <summary>Take Playnite's own word for what is running right now.</summary>
        /// <remarks>
        /// <c>Game.IsRunning</c> is live state, not something the database persists, so this is only
        /// meaningful while Playnite is up — which is exactly when it is read. It exists so a restart
        /// (of Playnite, or of this extension) converges on the truth instead of on an empty set.
        /// </remarks>
        private void SeedRunning()
        {
            try
            {
                var live = PlayniteApi.Database.Games.Where(g => g != null && g.IsRunning).ToList();
                lock (runningLock)
                {
                    running.Clear();
                    foreach (var g in live) running[g.Id] = 0;
                }
                if (live.Count > 0)
                {
                    logger.Info($"Punktfunk Sync: {live.Count} game(s) already running at startup");
                }
            }
            catch (Exception ex)
            {
                logger.Warn(ex, "Punktfunk Sync: could not read the running set at startup");
            }
        }

        /// <summary>Write the running export to both drop points.</summary>
        private void ExportRunning(string reason)
        {
            try
            {
                List<RunningGame> games;
                lock (runningLock)
                {
                    games = running
                        .Select(kv => new RunningGame { Id = kv.Key.ToString("D"), Pid = kv.Value })
                        .ToList();
                }
                var doc = new RunningExport
                {
                    Schema = RunningSchema,
                    GeneratedAt = DateTime.UtcNow.ToString("yyyy-MM-ddTHH:mm:ssZ"),
                    Running = games,
                };
                WriteBoth(runningPath, runningIngestPath, Serialization.ToJson(doc, true));
                // Debug, not Info: the heartbeat writes this every 30s while a game is up, and an
                // Info line each time would bury the log the moment anyone actually played anything.
                logger.Debug($"Punktfunk Sync: {games.Count} game(s) running ({reason})");
            }
            catch (Exception ex)
            {
                logger.Error(ex, "Punktfunk Sync: running export failed");
            }
        }

        /// <summary>Remove the running export from both drop points — see
        /// <see cref="OnApplicationStopped"/> for why absence beats an empty document.</summary>
        private void DeleteRunning()
        {
            foreach (var path in new[] { runningPath, runningIngestPath })
            {
                try
                {
                    if (File.Exists(path)) File.Delete(path);
                }
                catch (Exception ex)
                {
                    logger.Info($"Punktfunk Sync: could not remove '{path}' ({ex.Message})");
                }
            }
        }

        /// <summary>
        /// Write the export to its ExtensionsData home (always) and to the host ingest inbox
        /// (best-effort — only when a punktfunk host is present on this box, so we never create a
        /// stray %ProgramData%\punktfunk on a machine that has no host).
        /// </summary>
        private void WriteAtomic(string json)
        {
            WriteBoth(exportPath, ingestPath, json);
        }

        /// <summary>The two-destination write both exports share.</summary>
        private void WriteBoth(string ownPath, string inboxPath, string json)
        {
            WriteAtomicTo(ownPath, json);
            try
            {
                var pfDir = Path.Combine(
                    Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData),
                    "punktfunk");
                if (Directory.Exists(pfDir)) WriteAtomicTo(inboxPath, json);
            }
            catch (Exception ex)
            {
                // The inbox only exists (and is writable) where `plugins enable` has run; a failure
                // here just means the de-privileged runner falls back to the ExtensionsData scan.
                logger.Info($"Punktfunk Sync: ingest drop skipped ({ex.Message})");
            }
        }

        /// <summary>Write via a temp file + an atomic replace, so a reader never sees a half-written
        /// export — and never sees NO export either.</summary>
        /// <remarks>
        /// The delete-then-move this replaced was atomic only against a HALF-written file. Between
        /// the delete and the move the export did not exist at all, and the reader on the other side
        /// watches this very directory: a change event landing in that window reads ENOENT and
        /// surfaces in the console as "no exporter output — is the Sync extension installed?", which
        /// is a lie about a file that is merely mid-write. <c>File.Replace</c> is the one-step
        /// primitive (present on .NET Framework 4.6.2) and additionally keeps the DESTINATION's ACL,
        /// which is what the host's ingest inbox is granted through.
        ///
        /// It needs a destination to replace, so the first write is still a plain move; and it can
        /// refuse on filesystems that cannot do it (a Playnite library on a network share), where
        /// the old two-step is still better than no export at all.
        /// </remarks>
        private static void WriteAtomicTo(string path, string json)
        {
            Directory.CreateDirectory(Path.GetDirectoryName(path));
            var tmp = path + ".tmp";
            File.WriteAllText(tmp, json);
            if (!File.Exists(path))
            {
                File.Move(tmp, path);
                return;
            }
            try
            {
                File.Replace(tmp, path, null);
            }
            catch (Exception ex)
            {
                logger.Warn(ex, $"Punktfunk Sync: atomic replace unavailable for '{path}', falling back");
                File.Delete(path);
                File.Move(tmp, path);
            }
        }
    }
}
