import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { createInterface } from 'node:readline';

export function createMT5Worker(role, spawnProcess = spawn) {
  const pending = new Map();
  let processHandle;
  let nextId = 0;

  function disconnect(child, reason) {
    if (processHandle !== child) return;
    processHandle = undefined;
    for (const { reject, timer } of pending.values()) {
      clearTimeout(timer);
      reject(reason);
    }
    pending.clear();
    child.kill();
  }

  function launch() {
    const embedded = '.venv/Scripts/python.exe';
    const python = process.env.MT5_PYTHON || (existsSync(embedded) ? resolve(embedded) : 'python');
    const child = spawnProcess(python, ['-u', 'bridge/mt5_workspace.py', role], {
      stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true
    });
    processHandle = child;
    child.stderr.resume();
    child.on('error', () => disconnect(child, Error('Could not start the MT5 workspace bridge')));
    child.on('exit', () => disconnect(child, Error('The MT5 workspace bridge disconnected')));
    child.stdin.on('error', () => disconnect(child, Error('Lost connection to the MT5 workspace bridge')));
    const lines = createInterface({ input: child.stdout });
    lines.on('line', (line) => {
      if (child !== processHandle) return;
      let reply;
      try { reply = JSON.parse(line); } catch { return; }
      const request = pending.get(reply.id);
      if (!request) return;
      pending.delete(reply.id);
      clearTimeout(request.timer);
      if (reply.error) request.reject(Object.assign(Error(reply.error), { definitive: true }));
      else request.resolve(reply.result);
    });
    return child;
  }

  return {
    call(command, timeoutMs = 14000) {
      if (pending.size >= 24) return Promise.reject(Error('MT5 workspace bridge is busy'));
      const child = processHandle || launch();
      const id = ++nextId;
      return new Promise((resolveReply, reject) => {
        const timer = setTimeout(() => disconnect(child, Error('MT5 workspace bridge timed out')), timeoutMs);
        timer.unref?.();
        pending.set(id, { resolve: resolveReply, reject, timer });
        child.stdin.write(`${JSON.stringify({ ...command, id })}\n`);
      });
    },
    stop() {
      if (processHandle) disconnect(processHandle, Error('MT5 workspace bridge stopped'));
    }
  };
}
