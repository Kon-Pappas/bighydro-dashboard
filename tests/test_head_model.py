# D132: μοντέλο ενέργειας με όρο ύψους πτώσης — ενέργεια φράγματος = V·(γραμμικός + ύψους·V/χωρητικότητα).
import sys, os, json
import numpy as np
from datetime import date, timedelta
from scipy.optimize import nnls
HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.dirname(HERE); sys.path.insert(0, os.path.join(ROOT, 'scripts'))
import calibrate_energy as C
import build_energy_climatology as E
PASS = FAIL = 0
def check(n, c, e=""):
    global PASS, FAIL
    if c: PASS += 1; print("  PASS", n)
    else: FAIL += 1; print("  FAIL", n, e)

meta = {"Rivers": [{"Id": "r1", "Order": ["A", "B"]}, {"Id": "r2", "Order": ["C"]}]}
keys = ["A", "B", "C"]; capv = np.array([1000.0, 50.0, 400.0])
rng = np.random.default_rng(7)
T = 60
fill = np.clip(0.55 + np.cumsum(rng.normal(0, 0.03, (T, 3)), axis=0), 0.15, 0.98)
V = fill * capv; V2 = V ** 2 / capv
kL = np.array([300.0, 0.0, 500.0]); kQ = np.array([120.0, 0.0, 90.0])       # αληθινοί συντελεστές (ανά σταθμό)
X = C.design_q(V, V2, keys, meta)
y = X @ np.concatenate([kL, kQ])

print("TEST 1: design and per-river energy")
check("design = [cascade(V) | cascade(V²/capacity)], 2×dams columns", X.shape == (T, 6) and np.allclose(X[:, :3], C.cascade_design(V, keys, meta)) and np.allclose(X[:, 3:], C.cascade_design(V2, keys, meta)))
eL, eQ = C.e_from_k(kL, keys, meta), C.e_from_k(kQ, keys, meta)
re = C.river_energy_q(eL, eQ, V[-1], capv, keys, meta)
check("river energy = Σ V·(eL + eQ·V/capacity) and the rivers add up to the model total", abs(sum(re.values()) - y[-1] / 1000) < 1e-9 and abs(re["r2"] - V[-1, 2] * (eL[2] + eQ[2] * V[-1, 2] / capv[2]) / 1000) < 1e-12, (re, y[-1]))
check("with no head term it is the linear model", abs(sum(C.river_energy_q(eL, eL * 0, V[-1], capv, keys, meta).values()) - sum(C.river_energy(eL, V[-1], keys, meta).values())) < 1e-9)

print("TEST 2: recovery on synthetic data where the value of a hm³ grows with the level")
p = nnls(X, y)[0]
check("NNLS on the head design reproduces the totals exactly", np.allclose(X @ p, y, atol=1e-6))
pl = nnls(C.cascade_design(V, keys, meta), y)[0]
rl = C.cascade_design(V, keys, meta) @ pl - y
check("the linear model cannot (it leaves a clear error) — the reason for D132", C.rms(rl) > 100 * C.rms(X @ p - y) and C.rms(rl) > 1.0, C.rms(rl))
# αξία του hm³ που μπαίνει σε άδειο ταμιευτήρα < αξία στο γεμάτο
m_low, m_high = eL[0] + 2 * eQ[0] * 0.2, eL[0] + 2 * eQ[0] * 0.9
check("marginal value of a hm³ at 20% fill < at 90% fill", m_low < m_high, (m_low, m_high))

print("TEST 3: build_energy_climatology uses the head term")
d0 = date(2026, 1, 5); days = [d0 + timedelta(i) for i in range(21)]
f = {"A": {d: 40.0 + i for i, d in enumerate(days)}, "B": {d: 60.0 for d in days}}
caps = {"A": 1000.0, "B": 400.0}
fac = {"A": (300.0, 120.0), "B": (500.0, 0.0)}
_, stock = E.equivalent_inflow(f, {d: 0.0 for d in days}, {d: 0.0 for d in days}, fac, caps, ["A", "B"], days[0], days[-1], 2026)
want = lambda d: (f["A"][d] / 100 * 1000 * (300 + 120 * f["A"][d] / 100) + 240 * 500) / 1000
check("stock = Σ V·(linear + head·V/capacity) / 1000 on every day", all(abs(stock[d] - want(d)) < 1e-9 for d in days), (stock[days[0]], want(days[0])))
_, stock_l = E.equivalent_inflow(f, {d: 0.0 for d in days}, {d: 0.0 for d in days}, {"A": 300.0, "B": 500.0}, caps, ["A", "B"], days[0], days[-1], 2026)
check("plain numbers (an old factors file) still work, linear", abs(stock_l[days[0]] - (400 * 300 + 240 * 500) / 1000) < 1e-9)

print("TEST 4: the real factors file")
ef = json.load(open(os.path.join(ROOT, "data", "energy_factors.json"), encoding="utf-8"))
F = ef["Factors"]
check("schema 2, model « cascade+head », every dam has a head term and its capacity", ef.get("Schema") == 2 and ef.get("Model") == "cascade+head" and all("HeadTermMWhPerHm3" in v and v["HeadTermMWhPerHm3"] >= 0 and v["CapacityHm3"] > 0 for v in F.values()))
check("leave-one-out error under 0.2% of the mean (it was 0.19% with the linear model)", ef["Fit"]["LeaveOneOutPercentOfMean"] < 0.2, ef["Fit"])
check("the linear model is kept as one of the alternatives for the spread per river", "cascade-linear" in ef["Latest"]["TotalGWhAcrossModels"]["Models"])

print(f"\n{PASS} passed, {FAIL} failed")
sys.exit(1 if FAIL else 0)
