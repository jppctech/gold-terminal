import { runPineJob } from '../lib/pine-jobs.mjs';

self.onmessage = async ({ data }) => {
  try {
    self.postMessage({ results: await runPineJob(data) });
  } catch (error) {
    self.postMessage({ error: error.message || 'Pine calculation failed' });
  }
};
