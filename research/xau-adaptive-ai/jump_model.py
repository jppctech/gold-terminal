"""Statistical Jump Model (JM) for Persistent Market Regime Identification
Reference: Shu, Yu & Mulvey (2024/2025), 'Downside Risk Reduction Using Regime-Switching Signals:
A Statistical Jump Model Approach' (arXiv:2402.05272, J. Asset Management / J. Portfolio Management).

Key properties:
- Fits K cluster centroids via coordinate descent minimizing squared Euclidean distance
  + explicit jump penalty lambda * 1[s_t != s_{t-1}] (solved globally via Viterbi DP!).
- Provides STRICTLY CAUSAL online forward decoding (predict_online) for OOS & live trading
  (never peeks at future t+1 observations!).
"""
import numpy as np


class StatisticalJumpModel:
    def __init__(self, n_states: int = 3, jump_penalty: float = 50.0, max_iter: int = 25,
                 n_init: int = 5, seed: int = 42):
        self.K = n_states
        self.lam = float(jump_penalty)
        self.max_iter = max_iter
        self.n_init = n_init
        self.seed = seed
        self.mu_ = None
        self.sd_ = None
        self.centers_ = None
        self.state_order_ = None  # optional mapping for interpretable labeling

    def _standardize(self, X: np.ndarray, fit: bool = False) -> np.ndarray:
        if fit:
            self.mu_ = np.nanmean(X, axis=0)
            self.sd_ = np.nanstd(X, axis=0)
            self.sd_[self.sd_ < 1e-8] = 1.0
        Z = (X - self.mu_) / self.sd_
        return np.clip(np.nan_to_num(Z, nan=0.0, posinf=5.0, neginf=-5.0), -6.0, 6.0)

    def _viterbi(self, loss_mat: np.ndarray) -> tuple:
        """Exact DP solving min_{s_0..s_{T-1}} sum_t loss(t, s_t) + lam * 1[s_t != s_{t-1}]."""
        T, K = loss_mat.shape
        dp = np.empty((T, K), dtype=np.float64)
        ptr = np.empty((T, K), dtype=np.int32)
        dp[0] = loss_mat[0]
        lam = self.lam
        for t in range(1, T):
            prev = dp[t - 1]
            best_prev_k = int(np.argmin(prev))
            best_prev_v = prev[best_prev_k]
            for k in range(K):
                stay = prev[k]
                jump = best_prev_v + lam
                if stay <= jump:
                    dp[t, k] = stay + loss_mat[t, k]
                    ptr[t, k] = k
                else:
                    dp[t, k] = jump + loss_mat[t, k]
                    ptr[t, k] = best_prev_k
        states = np.empty(T, dtype=np.int32)
        states[T - 1] = int(np.argmin(dp[T - 1]))
        for t in range(T - 2, -1, -1):
            states[t] = ptr[t + 1, states[t + 1]]
        obj = float(dp[T - 1, states[T - 1]])
        return states, obj

    def fit(self, X: np.ndarray, sort_col: int = 0) -> "StatisticalJumpModel":
        """Fit centroids on TRAINING data ONLY. Sorts states ascending by sort_col for stable semantics."""
        Z = self._standardize(X, fit=True)
        T, D = Z.shape
        K = self.K
        rng = np.random.default_rng(self.seed)
        best_obj = np.inf
        best_centers = None
        for _ in range(self.n_init):
            # k-means++ style spread initialization
            c_idx = [int(rng.integers(0, T))]
            for _ in range(1, K):
                d2 = np.min(np.sum((Z[:, None, :] - Z[c_idx][None, :, :]) ** 2, axis=2), axis=1)
                p = d2 / max(d2.sum(), 1e-12)
                c_idx.append(int(rng.choice(T, p=p)))
            centers = Z[c_idx].copy()
            prev_states = None
            obj = np.inf
            for _it in range(self.max_iter):
                # Squared Euclidean loss (T, K) * 0.5
                diff = Z[:, None, :] - centers[None, :, :]
                loss = 0.5 * np.sum(diff ** 2, axis=2)
                states, obj = self._viterbi(loss)
                if prev_states is not None and np.array_equal(states, prev_states):
                    break
                prev_states = states
                for k in range(K):
                    m = states == k
                    if m.sum() >= 5:
                        centers[k] = Z[m].mean(axis=0)
            if obj < best_obj:
                best_obj = obj
                best_centers = centers.copy()
        # Sort states deterministically by sort_col (e.g. volatility or trend strength)
        order = np.argsort(best_centers[:, sort_col])
        self.centers_ = best_centers[order]
        return self

    def predict_online(self, X: np.ndarray, init_state: int = -1) -> tuple:
        """STRICTLY CAUSAL forward online Viterbi DP filtering:
        At each step t, state s_t uses ONLY observations 0..t (ZERO future lookahead!).
        Returns (states[T], soft_probs[T, K])."""
        Z = self._standardize(X, fit=False)
        T, K = Z.shape[0], self.K
        diff = Z[:, None, :] - self.centers_[None, :, :]
        loss = 0.5 * np.sum(diff ** 2, axis=2)
        dp = np.empty(K, dtype=np.float64)
        states = np.empty(T, dtype=np.int32)
        probs = np.empty((T, K), dtype=np.float64)
        dp[:] = loss[0]
        if 0 <= init_state < K:
            dp += self.lam
            dp[init_state] -= self.lam
        for t in range(T):
            if t > 0:
                best_v = float(np.min(dp))
                stay = dp
                jump = best_v + self.lam
                dp = np.minimum(stay, jump) + loss[t]
            # Normalize DP values to prevent float growth over long horizons
            dp -= float(np.min(dp))
            states[t] = int(np.argmin(dp))
            # Soft probability proxy from negative energy (temperature = 2.0)
            logits = -0.5 * dp
            logits -= np.max(logits)
            ex = np.exp(logits)
            probs[t] = ex / np.sum(ex)
        return states, probs
