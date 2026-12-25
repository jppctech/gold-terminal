"""Institutional Validation Math:
- Purged & Embargoed Time-Series / Combinatorial Purged Cross-Validation (CPCV)
- Deflated Sharpe Ratio (DSR, Bailey & Lopez de Prado 2014)
- Probability of Backtest Overfitting (PBO, Bailey et al. 2015)
Zero leakage, pure NumPy/SciPy.
"""
from itertools import combinations
import math
from typing import Iterator, List, Sequence, Tuple
import numpy as np


def _norm_cdf(x: float) -> float:
    return 0.5 * (1.0 + math.erf(x / math.sqrt(2.0)))


def _norm_ppf(p: float) -> float:
    """Acklam's rational approximation of standard normal inverse CDF (accurate to ~1e-9)."""
    if p <= 0.0:
        return -8.0
    if p >= 1.0:
        return 8.0
    a = [-3.969683028665376e+01, 2.209460984245205e+02, -2.759285104469687e+02,
         1.383577518672690e+02, -3.066479806614716e+01, 2.506628277459239e+00]
    b = [-5.447609879822406e+01, 1.615858368580409e+02, -1.556989798598866e+02,
         6.680131188771972e+01, -1.328068155288572e+01]
    c = [-7.784894002430293e-03, -3.223964580411365e-01, -2.400758277161838e+00,
         -2.549732539343734e+00, 4.374664141464968e+00, 2.938163982698783e+00]
    d = [7.784695709041462e-03, 3.224671290700398e-01, 2.445134137142996e+00,
         3.754408661907416e+00]
    pl = 0.02425
    ph = 1.0 - pl
    if p < pl:
        q = math.sqrt(-2.0 * math.log(p))
        return (((((c[0]*q + c[1])*q + c[2])*q + c[3])*q + c[4])*q + c[5]) / ((((d[0]*q + d[1])*q + d[2])*q + d[3])*q + 1.0)
    if p <= ph:
        q = p - 0.5
        r = q * q
        return (((((a[0]*r + a[1])*r + a[2])*r + a[3])*r + a[4])*r + a[5]) * q / (((((b[0]*r + b[1])*r + b[2])*r + b[3])*r + b[4])*r + 1.0)
    q = math.sqrt(-2.0 * math.log(1.0 - p))
    return -(((((c[0]*q + c[1])*q + c[2])*q + c[3])*q + c[4])*q + c[5]) / ((((d[0]*q + d[1])*q + d[2])*q + d[3])*q + 1.0)


def expected_max_sharpe(n_trials: int, var_sr: float) -> float:
    """E[max(SR_1..SR_N)] under null using Euler-Mascheroni approximation (Bailey & Lopez de Prado 2014)."""
    if n_trials <= 1 or var_sr <= 0:
        return 0.0
    euler = 0.5772156649015329
    z1 = _norm_ppf(1.0 - 1.0 / n_trials)
    z2 = _norm_ppf(1.0 - 1.0 / (n_trials * math.e))
    return math.sqrt(var_sr) * ((1.0 - euler) * z1 + euler * z2)


def deflated_sharpe_ratio(returns: np.ndarray, n_trials: int = 1, var_sr_trials: float = 0.0,
                          periods_per_year: float = 252.0) -> dict:
    """Compute non-annualized Probabilistic Sharpe Ratio (PSR) & Deflated Sharpe Ratio (DSR).
    Returns dict with sr_ann, sr_per_obs, sr0_bench, dsr_prob (p-value equiv: >0.95 passes!), skew, kurt."""
    r = np.asarray(returns, dtype=np.float64)
    r = r[np.isfinite(r)]
    T = len(r)
    if T < 5:
        return {"sr_ann": 0.0, "dsr_prob": 0.0, "sr0_ann": 0.0, "skew": 0.0, "kurt": 3.0, "T": T}
    mean = float(np.mean(r))
    sd = float(np.std(r, ddof=1))
    if sd <= 1e-12:
        return {"sr_ann": 0.0, "dsr_prob": 0.0, "sr0_ann": 0.0, "skew": 0.0, "kurt": 3.0, "T": T}
    sr = mean / sd
    sr_ann = sr * math.sqrt(periods_per_year)
    z = (r - mean) / sd
    skew = float(np.mean(z ** 3))
    kurt = float(np.mean(z ** 4))  # Pearson kurtosis (normal = 3.0)
    # Per-observation benchmark SR0
    sr0 = expected_max_sharpe(n_trials, var_sr_trials) if (n_trials > 1 and var_sr_trials > 0) else 0.0
    denom_sq = 1.0 - skew * sr + ((kurt - 1.0) / 4.0) * (sr ** 2)
    if denom_sq <= 1e-9:
        denom_sq = 1e-9
    z_stat = (sr - sr0) * math.sqrt(max(1, T - 1)) / math.sqrt(denom_sq)
    return {
        "sr_ann": round(sr_ann, 3),
        "sr_per_obs": round(sr, 4),
        "sr0_ann": round(sr0 * math.sqrt(periods_per_year), 3),
        "dsr_z": round(z_stat, 3),
        "dsr_prob": round(_norm_cdf(z_stat), 4),
        "skew": round(skew, 3),
        "kurt": round(kurt, 3),
        "T": T,
    }


def purged_cpcv_splits(t_start: np.ndarray, t_end: np.ndarray,
                       n_groups: int = 6, n_test_groups: int = 2,
                       embargo_sec: int = 86400) -> Iterator[Tuple[np.ndarray, np.ndarray, Tuple[int, ...]]]:
    """Generate Combinatorial Purged Cross-Validation (CPCV) train/test index arrays.
    - Purges any training sample whose label interval [t_start, t_end] overlaps any test fold interval.
    - Embargoes training samples starting within [test_max, test_max + embargo_sec] after each test fold.
    With n_groups=6, n_test_groups=2 -> C(6,2)=15 splits (5 complete non-overlapping OOS paths!).
    """
    n = len(t_start)
    idx_all = np.arange(n, dtype=np.int64)
    edges = np.linspace(0, n, n_groups + 1, dtype=np.int64)
    groups = [idx_all[edges[g] : edges[g + 1]] for g in range(n_groups)]
    g_t0 = [int(t_start[g[0]]) for g in groups]
    g_t1 = [int(t_end[g[-1]]) for g in groups]

    for test_combo in combinations(range(n_groups), n_test_groups):
        test_mask = np.zeros(n, dtype=bool)
        purge_mask = np.zeros(n, dtype=bool)
        for g in test_combo:
            gi = groups[g]
            test_mask[gi] = True
            t0 = g_t0[g]
            t1 = g_t1[g]
            # Purge overlapping labels + embargo window after test fold
            overlap = (t_start <= t1 + embargo_sec) & (t_end >= t0)
            purge_mask |= overlap
        train_idx = idx_all[(~test_mask) & (~purge_mask)]
        test_idx = idx_all[test_mask]
        yield train_idx, test_idx, test_combo


def probability_of_backtest_overfitting(matrix_scores: np.ndarray) -> float:
    """Estimate PBO from a (n_splits, n_models) OOS score matrix paired with IS?
    Better: takes (is_scores, oos_scores) via pbo_from_is_oos below."""
    raise NotImplementedError("Use pbo_from_is_oos(is_scores, oos_scores)")


def pbo_from_is_oos(is_scores: np.ndarray, oos_scores: np.ndarray) -> dict:
    """Given (n_splits, n_configs) IS and OOS Sharpe matrices across CPCV splits,
    compute exact PBO = fraction of splits where the IS-optimal config ranks below median OOS."""
    S, M = is_scores.shape
    if M < 2 or S < 1:
        return {"pbo": 0.0, "median_oos_rank_pct": 0.5, "n_splits": S, "n_configs": M}
    lambdas = []
    below_med = 0
    ranks = []
    for s in range(S):
        best_m = int(np.argmax(is_scores[s]))
        oos_row = oos_scores[s]
        # Rank of best_m in OOS (0 = worst, 1 = best)
        rank = float(np.sum(oos_row <= oos_row[best_m])) / (M + 1.0)
        ranks.append(rank)
        if rank <= 0.5:
            below_med += 1
        r_clip = min(max(rank, 1e-4), 1.0 - 1e-4)
        lambdas.append(math.log(r_clip / (1.0 - r_clip)))
    return {
        "pbo": round(below_med / S, 4),
        "mean_oos_rank_pct": round(float(np.mean(ranks)), 4),
        "median_logit": round(float(np.median(lambdas)), 3),
        "n_splits": S,
        "n_configs": M,
    }
