using System;
using System.Drawing;
using System.IO;
using System.Reflection;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

[assembly: AssemblyTitle("Tickspire")]
[assembly: AssemblyDescription("Tickspire charting workspace for MetaTrader 5")]
[assembly: AssemblyProduct("Tickspire")]
[assembly: AssemblyVersion("4.0.0.0")]

namespace Tickspire
{
    static class Program
    {
        public static readonly string Data = Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Tickspire");
        static readonly string LogPath = Path.Combine(Data, "session.log");
        static readonly object LogGuard = new object();
        public static void Log(string message)
        {
            lock (LogGuard) {
                try { File.AppendAllText(LogPath, DateTime.Now.ToString("HH:mm:ss.fff ") + message + Environment.NewLine); }
                catch (IOException) { }
                catch (UnauthorizedAccessException) { }
            }
        }

        [STAThread]
        static void Main()
        {
            bool first;
            using (var mutex = new Mutex(true, @"Local\Tickspire.Window", out first))
            using (var activate = new EventWaitHandle(false, EventResetMode.AutoReset, @"Local\Tickspire.Activate"))
            {
                if (!first) { activate.Set(); return; }
                Application.EnableVisualStyles();
                Application.SetCompatibleTextRenderingDefault(false);
                try {
                    Directory.CreateDirectory(Data);
                    File.WriteAllText(LogPath, "");
                    Log("Tickspire PID " + System.Diagnostics.Process.GetCurrentProcess().Id);
                    using (var window = new Workspace(activate)) Application.Run(window);
                    Log("Window closed");
                } catch (Exception error) {
                    Log("Startup error " + error.GetType().Name);
                    MessageBox.Show(error.Message, "Tickspire", MessageBoxButtons.OK, MessageBoxIcon.Error);
                }
            }
        }
    }

    sealed class Workspace : Form
    {
        readonly Server server = new Server();
        readonly WebView2 browser = new WebView2();
        readonly Label status = new Label();
        readonly System.Windows.Forms.Timer activation = new System.Windows.Forms.Timer { Interval = 250 };
        readonly TaskCompletionSource<bool> flushed = new TaskCompletionSource<bool>();
        bool closing, finished, failed, loaded;

        public Workspace(EventWaitHandle activate)
        {
            Text = "Tickspire";
            Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
            StartPosition = FormStartPosition.CenterScreen;
            Size = new Size(1320, 860);
            MinimumSize = new Size(700, 500);
            WindowState = FormWindowState.Maximized;
            BackColor = Color.FromArgb(246, 247, 252);
            ForeColor = Color.FromArgb(27, 34, 52);
            AutoScaleMode = AutoScaleMode.Dpi;
            AutoScaleDimensions = new SizeF(96, 96);

            var splash = new TableLayoutPanel { Dock = DockStyle.Fill, ColumnCount = 1, RowCount = 5 };
            splash.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100));
            splash.RowStyles.Add(new RowStyle(SizeType.Percent, 50));
            splash.RowStyles.Add(new RowStyle(SizeType.Absolute, 90));
            splash.RowStyles.Add(new RowStyle(SizeType.Absolute, 57));
            splash.RowStyles.Add(new RowStyle(SizeType.Absolute, 80));
            splash.RowStyles.Add(new RowStyle(SizeType.Percent, 50));
            splash.Controls.Add(new PictureBox {
                Image = new Bitmap(typeof(Workspace).Assembly.GetManifestResourceStream("Tickspire.png")),
                Size = new Size(84, 84), SizeMode = PictureBoxSizeMode.Zoom, Anchor = AnchorStyles.None
            }, 0, 1);
            splash.Controls.Add(new Label {
                Text = "Tickspire", Font = new Font("Segoe UI", 23, FontStyle.Bold),
                TextAlign = ContentAlignment.MiddleCenter, Dock = DockStyle.Fill
            }, 0, 2);
            status.Text = "Opening your workspace...";
            status.Dock = DockStyle.Fill;
            status.Font = new Font("Segoe UI", 11);
            status.ForeColor = Color.FromArgb(83, 93, 118);
            status.TextAlign = ContentAlignment.TopCenter;
            status.Padding = new Padding(32, 3, 32, 0);
            splash.Controls.Add(status, 0, 3);
            Controls.Add(splash);
            browser.Dock = DockStyle.Fill;
            browser.Visible = false;
            browser.DefaultBackgroundColor = BackColor;
            Controls.Add(browser);
            browser.BringToFront();
            activation.Tick += (s, e) => {
                if (!activate.WaitOne(0)) return;
                if (WindowState == FormWindowState.Minimized) WindowState = FormWindowState.Normal;
                Activate();
            };
            activation.Start();
            server.Stopped += ServerStopped;
            Shown += Open;
            FormClosing += Shutdown;
        }

        void ServerStopped()
        {
            try { BeginInvoke(new Action(() => Fail(server.Failure))); }
            catch (InvalidOperationException) { }
        }

        void Fail(string message)
        {
            if (closing || failed) return;
            failed = true;
            browser.Visible = false;
            status.Text = message;
            Program.Log("Workspace unavailable");
        }

        async void Open(object sender, EventArgs args)
        {
            try {
                server.Start();
                var environment = await CoreWebView2Environment.CreateAsync(null, Path.Combine(Program.Data, "WebView2"));
                if (closing || failed) return;
                await browser.EnsureCoreWebView2Async(environment);
                if (closing || failed) return;
                var web = browser.CoreWebView2;
                web.Settings.IsStatusBarEnabled = false;
                web.Settings.AreDevToolsEnabled = false;
                web.Settings.AreDefaultContextMenusEnabled = false;
                web.Settings.IsSwipeNavigationEnabled = false;
                web.Settings.AreHostObjectsAllowed = false;
                web.AddWebResourceRequestedFilter(Server.Origin + "/*", CoreWebView2WebResourceContext.All);
                web.WebResourceRequested += (s, request) => {
                    if (Local(request.Request.Uri))
                        request.Request.Headers.SetHeader("X-Tickspire-Session", server.Session);
                };
                web.NavigationStarting += (s, navigation) => {
                    if (!Local(navigation.Uri)) navigation.Cancel = true;
                };
                web.NewWindowRequested += (s, request) => {
                    request.Handled = true;
                    if (Local(request.Uri)) web.Navigate(request.Uri);
                };
                web.WebMessageReceived += (s, message) => {
                    if (!Local(message.Source)) return;
                    if (message.WebMessageAsJson == "\"workspace-ready\"") {
                        loaded = true;
                        Program.Log("Workspace ready");
                    } else if (closing && message.WebMessageAsJson == "\"workspace-flushed\"") {
                        Program.Log("Workspace flush complete");
                        flushed.TrySetResult(true);
                    }
                };
                web.NavigationCompleted += (s, navigation) => {
                    if (closing || failed) return;
                    if (navigation.WebErrorStatus == CoreWebView2WebErrorStatus.OperationCanceled) return;
                    if (!navigation.IsSuccess || navigation.HttpStatusCode >= 400) {
                        Fail("The workspace could not load. Close Tickspire and try again.");
                        Program.Log("Navigation failed " + navigation.HttpStatusCode + " " + navigation.WebErrorStatus);
                        return;
                    }
                    browser.Visible = true;
                    browser.Focus();
                    Program.Log("Page loaded " + navigation.HttpStatusCode);
                };
                if (await Task.WhenAny(server.Ready.Task, Task.Delay(30000)) != server.Ready.Task) {
                    Fail("Startup timed out. Close Tickspire and check your data folder before trying again.");
                    return;
                }
                if (!closing && !failed && await server.Ready.Task) web.Navigate(Server.Origin + "/");
            } catch (WebView2RuntimeNotFoundException) {
                Fail("Install Microsoft Edge WebView2 Runtime and reopen Tickspire.");
            } catch (Exception error) {
                if (closing) return;
                Program.Log("Open error " + error.GetType().Name + " " + error.HResult);
                Fail(error.Message);
            }
        }

        static bool Local(string uri)
        {
            return uri.StartsWith(Server.Origin + "/", StringComparison.Ordinal);
        }

        async void Shutdown(object sender, FormClosingEventArgs e)
        {
            if (finished) return;
            e.Cancel = true;
            if (closing) return;
            closing = true;
            activation.Dispose();
            Hide();
            Program.Log("Window closing");
            if (loaded && !failed) {
                try {
                    browser.CoreWebView2.PostWebMessageAsString("closing");
                    if (await Task.WhenAny(flushed.Task, Task.Delay(2500)) != flushed.Task)
                        Program.Log("Workspace flush timed out");
                } catch (Exception) { Program.Log("Workspace already disconnected"); }
            }
            browser.Dispose();
            await Task.Run(() => server.Dispose());
            finished = true;
            Close();
        }
    }
}
