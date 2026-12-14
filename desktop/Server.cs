using System;
using System.ComponentModel;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Threading.Tasks;

namespace Tickspire
{
    // Own Node without forcing MetaTrader into our job. Each Python worker
    // separately watches the lifetime of this specific Node process.
    sealed class WorkerJob : IDisposable
    {
        [StructLayout(LayoutKind.Sequential)]
        struct BasicLimits
        {
            public long ProcessTime, JobTime;
            public uint Flags;
            public UIntPtr MinWorkingSet, MaxWorkingSet;
            public uint ActiveProcesses;
            public UIntPtr Affinity;
            public uint Priority, Scheduling;
        }
        [StructLayout(LayoutKind.Sequential)]
        struct Limits
        {
            public BasicLimits Basic;
            public ulong ReadOps, WriteOps, OtherOps, ReadBytes, WriteBytes, OtherBytes;
            public UIntPtr ProcessMemory, JobMemory, PeakProcessMemory, PeakJobMemory;
        }
        [DllImport("kernel32.dll", CharSet=CharSet.Unicode, SetLastError=true)]
        static extern IntPtr CreateJobObject(IntPtr attributes, string name);
        [DllImport("kernel32.dll", SetLastError=true)]
        static extern bool SetInformationJobObject(IntPtr job, int type, ref Limits limits, int length);
        [DllImport("kernel32.dll", SetLastError=true)]
        static extern bool AssignProcessToJobObject(IntPtr job, IntPtr process);
        [DllImport("kernel32.dll")]
        static extern bool CloseHandle(IntPtr handle);

        IntPtr handle;
        public WorkerJob()
        {
            handle = CreateJobObject(IntPtr.Zero, null);
            if (handle == IntPtr.Zero) throw new Win32Exception();
            var limits = new Limits();
            limits.Basic.Flags = 0x2000 | 0x1000; // KILL_ON_JOB_CLOSE | SILENT_BREAKAWAY_OK
            if (!SetInformationJobObject(handle, 9, ref limits, Marshal.SizeOf(limits))) {
                var error = new Win32Exception();
                Dispose();
                throw error;
            }
        }
        public void Track(Process server)
        {
            if (!AssignProcessToJobObject(handle, server.Handle)) throw new Win32Exception();
        }
        public void Dispose()
        {
            if (handle != IntPtr.Zero) CloseHandle(handle);
            handle = IntPtr.Zero;
        }
    }

    sealed class Server : IDisposable
    {
        public const string Origin = "http://127.0.0.1:38473";
        public readonly string Session = Guid.NewGuid().ToString("N");
        public readonly TaskCompletionSource<bool> Ready = new TaskCompletionSource<bool>();
        public event Action Stopped;
        public string Failure = "The local server stopped. Rebuild Tickspire with setup-windows.cmd and try again.";
        WorkerJob job;
        Process process;

        public void Start()
        {
            var folder = AppDomain.CurrentDomain.BaseDirectory;
            var root = Path.GetFullPath(Path.Combine(folder, @"..\.."));
            if (!File.Exists(Path.Combine(root, @".tickspire-next\BUILD_ID")))
                throw new Exception("The desktop build is missing. Run setup-windows.cmd in the project folder.");
            var node = File.ReadAllText(Path.Combine(folder, "node.path")).Trim();
            if (!File.Exists(node))
                throw new Exception("Node.js has moved. Run setup-windows.cmd to update the launcher.");
            job = new WorkerJob();
            var info = new ProcessStartInfo(node, "server/index.mjs --desktop") {
                WorkingDirectory = root, UseShellExecute = false, CreateNoWindow = true,
                RedirectStandardInput = true, RedirectStandardOutput = true, RedirectStandardError = true
            };
            info.EnvironmentVariables["TICKSPIRE_SESSION"] = Session;
            info.EnvironmentVariables["NODE_ENV"] = "production";
            var child = new Process { StartInfo = info, EnableRaisingEvents = true };
            child.OutputDataReceived += (s, e) => {
                if (e.Data == "TICKSPIRE_MT5_READY") Program.Log("MT5 live and history connected");
                if (e.Data == "TICKSPIRE_READY " + Origin) {
                    Program.Log("Server ready");
                    Ready.TrySetResult(true);
                }
            };
            child.ErrorDataReceived += (s, e) => {
                // Never persist environment values, trading data or request details.
                if (e.Data == "TICKSPIRE_ERROR EADDRINUSE")
                    Failure = "Port 38473 is in use. Close the app using that port and reopen Tickspire.";
                else if (e.Data != null && e.Data.Contains("database disk image is malformed"))
                    Failure = "SQLite reported a damaged database. Check DATA_DIR and restore a verified backup.";
                else return;
                Program.Log(Failure);
            };
            child.Exited += (s, e) => {
                Ready.TrySetResult(false);
                var handler = Stopped;
                if (handler != null) handler();
            };
            if (!child.Start()) throw new Exception("Could not start Node.js.");
            process = child;
            job.Track(child);
            child.BeginOutputReadLine();
            child.BeginErrorReadLine();
            Program.Log("Server PID " + child.Id);
        }

        public void Dispose()
        {
            try {
                if (process != null) {
                    if (!process.HasExited) {
                        try {
                            process.StandardInput.WriteLine("shutdown");
                            process.StandardInput.Close();
                        } catch (IOException) { }
                        if (!process.WaitForExit(8000)) {
                            Program.Log("Shutdown timed out");
                            process.Kill();
                            process.WaitForExit(2000);
                        }
                    }
                    if (process.HasExited) Program.Log("Server exit " + process.ExitCode);
                }
            } catch (Exception error) {
                Program.Log("Shutdown error " + error.GetType().Name);
            } finally {
                if (job != null) job.Dispose();
                if (process != null) process.Dispose();
                job = null;
                process = null;
            }
        }
    }
}
