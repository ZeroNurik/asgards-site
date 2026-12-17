// Раздел «Арктос»: расчёт из index.html против таблиц каталога «Воздухораспределители», изд. 10,
// и примеров «Указаний по расчёту и применению воздухораспределителей» (разд. 11 каталога).
// Запуск: node --test (из корня репозитория)
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const html = fs.readFileSync(new URL("../index.html", import.meta.url), "utf8");
const src = html.match(/<script id="arktos-calc">([\s\S]*?)<\/script>/)[1];
const ctx = {};
vm.createContext(ctx);
vm.runInContext(src + "\nthis.ArktosCalc = ArktosCalc;", ctx);
const AC = ctx.ArktosCalc;
const near = (got, want, tol, name) => assert.ok(Math.abs(got - want) <= tol, `${name}: ${got} ≠ ${want} ± ${tol}`);
const size = (s) => s.split("x").map(Number);

test("F0 по матрице с. 01.1.3–01.1.4 совпадает с таблицами подбора", () => {
  assert.equal(AC.D.F0.length, 23);
  for (const [s, r] of Object.entries(AC.D.T0)) {
    const [A, B] = size(s);
    assert.equal(AC.f0("amn", A, B), r.F0, s);
  }
  assert.equal(AC.f0("amr", 800, 350), 0.269);
  assert.equal(AC.f0("amr", 800, 450), 0.348);
});

test("точки таблицы с. 01.1.5: ΔP до 1 Па (округление каталога), шум точно, дальнобойность до 5 %", () => {
  for (const [s, r] of Object.entries(AC.D.T0)) {
    const [A, B] = size(s);
    for (const p of r.p) {
      const g = AC.calc({ series: "amn", mode: "supply", alpha: 0, A, B, flow: p.L, count: 1 });
      near(g.dp, p.dp, 0.65, `${s} ${p.db} ΔP`);
      near(g.lw.value, p.db, 1e-9, `${s} ${p.db} LwA`);
      for (const [vx, x] of Object.entries(p.t)) near(g.throws[vx] / x, 1, 0.05, `${s} ${p.db} x(${vx})`);
    }
  }
});

test("веерные жалюзи, с. 01.1.6: ΔP для АМН и АДН", () => {
  for (const [s, r] of Object.entries(AC.D.T45)) {
    const [A, B] = size(s);
    for (const p of r.p) {
      const gm = AC.calc({ series: "amn", mode: "supply", alpha: 45, A, B, flow: p.L, count: 1 });
      const gd = AC.calc({ series: "adn", mode: "supply", alpha: 45, A, B, flow: p.L, count: 1 });
      near(gm.dp, p.dp, 0.65, `${s} ${p.db} АМН`);
      near(gd.dp, p.dpa, 0.65, `${s} ${p.db} АДН`);
      near(gm.lw.value, p.db, 1e-9, `${s} ${p.db} LwA`);
    }
  }
});

test("решётки НС: таблицы с. 01.19.4–01.19.7", () => {
  for (const ser of ["ns1", "ns2", "ns3"]) for (const mode of ["supply", "extract"]) {
    for (const [s, r] of Object.entries(AC.tableFor(ser, mode, 0))) {
      const [A, B] = size(s);
      for (const p of r.p) {
        const g = AC.calc({ series: ser, mode, A, B, flow: p.L, count: 1 });
        near(g.dp, p.dp, 0.65, `${ser} ${mode} ${s} ${p.db} ΔP`);
        // При одинаковом L₀ у двух уровней (НС Тип 2, удаление 100×100) расчёт берёт бо́льший.
        const db = Math.max(...r.p.filter((o) => o.L === p.L).map((o) => o.db));
        near(g.lw.value, db, 1e-9, `${ser} ${mode} ${s} ${p.db} LwA`);
      }
    }
  }
});

test("поправки регулятора АМР: K = 1,2 и +2 дБ(А) при 100 %, K = 3,7 и +15 дБ(А) при 50 %", () => {
  const n = AC.calc({ series: "amn", mode: "supply", alpha: 0, A: 200, B: 200, flow: 510, count: 1 });
  const r = AC.calc({ series: "amr", mode: "supply", alpha: 0, rr: 100, A: 200, B: 200, flow: 510, count: 1 });
  const h = AC.calc({ series: "amr", mode: "extract", rr: 50, A: 200, B: 200, flow: 510, count: 1 });
  near(r.dp / n.dp, 1.2, 1e-9, "K 100 %");
  near(r.LwA - n.LwA, 2, 1e-9, "ΔLwA 100 %");
  near(h.dp / n.dp, 3.7, 1e-9, "K 50 %");
  near(h.LwA, 35 + 15, 1e-9, "LwA 50 %");
});

test("типоразмер вне таблицы — аппроксимация, расход делится на решётки", () => {
  const g = AC.calc({ series: "amr", mode: "supply", alpha: 0, rr: 100, A: 800, B: 350, flow: 18000, count: 12 });
  assert.equal(g.lw.kind, "fit");
  near(g.q, 1500, 1e-9, "L на решётку");
  near(g.V0, 1500 / 3600 / 0.269, 1e-9, "v0");
  assert.ok(g.lw.fit.maxRes < 1.3, "отклонение аппроксимации от таблицы");
});

test("«Указания», схема А, пример 2: АМР 300×200, охлаждённая струя → Vx = 0,56 м/с", () => {
  const g = AC.calc({ series: "amr", mode: "supply", alpha: 0, rr: 100, A: 300, B: 200, flow: 1000, count: 1 });
  const R = AC.jet(g, { scheme: "A", a: 18, b: 12, h: 4, h0: 4, hoz: 2, tz: 22, t0: 19, Vn: 0.5, dtn: 1.5, Kc: 0.8, Kv: 1, N: 1 });
  near(R.H, 24, 0.7, "H");
  near(R.xotr, 12, 0.4, "x отрыва");
  near(R.x, 14, 0.4, "x");
  near(R.Vx, 0.56, 0.005, "Vx");
  const I = AC.jet(g, { scheme: "A", a: 18, b: 12, h: 4, h0: 4, hoz: 2, tz: 22, t0: 22, Vn: 0.5, dtn: 1.5, Kc: 0.8, Kv: 1, N: 1 });
  near(I.x, 20, 1e-9, "x изотермической");
  near(I.F0need, 0.035, 0.0005, "F0 для Vн");
});

test("«Указания», схема Г, пример (с. 531): нагретая струя, m = 6,7, n = 5,7 → Kн = 0,44, Vx = 0,44 м/с, Δtx = 4,6 °C", () => {
  // В примере — диффузор ДКВ 315; формулы схемы Г общие, подставляем его m, n и F0 через решётку с тем же v0.
  const MN = AC.MN.G.a0.slice();
  AC.MN.G.a0[0] = 6.7; AC.MN.G.a0[1] = 5.7;
  try {
    const g = { ok: true, series: "amn", mode: "supply", alpha: 0, F0: 0.078, q: 1000, V0: 1000 / 3600 / 0.078 };
    const R = AC.jet(g, { scheme: "G", a: 8, b: 8, h: 8, h0: 8, hoz: 2, tz: 18, t0: 25, Vn: 0.5, dtn: 6, Kc: 0.9, Kv: 1, N: 1 });
    near(R.H, 11, 0.15, "H");
    near(R.Kn, 0.44, 0.005, "Kн");
    near(R.Vx, 0.44, 0.005, "Vx");
    near(R.dtx, 4.6, 0.06, "Δtx");
  } finally { AC.MN.G.a0[0] = MN[0]; AC.MN.G.a0[1] = MN[1]; }
});

test("схема В, пример 4ПСМ (с. 528): m = 6, F0 = 0,196 м², Fп = 64 м² → Vобр = 0,29 м/с", () => {
  const MN = AC.MN.V.a0.slice();
  AC.MN.V.a0[0] = 6; AC.MN.V.a0[1] = 5.1;
  try {
    const g = { ok: true, series: "amn", mode: "supply", alpha: 0, F0: 0.196, q: 2500, V0: 2500 / 3600 / 0.196 };
    const R = AC.jet(g, { scheme: "V", a: 36, b: 8, h: 8, h0: 6, hoz: 2, tz: 20, t0: 20, Vn: 0.5, dtn: 2, Kc: 1, Kv: 1, N: 1 });
    near(R.Vobr, 0.29, 0.005, "Vобр");
    assert.equal(R.mNast, true);
    assert.ok(R.checks.every((c) => c.ok), "условия (В.1)–(В.3)");
  } finally { AC.MN.V.a0[0] = MN[0]; AC.MN.V.a0[1] = MN[1]; }
});

// Расчёты в Comfort Air 2020.06 (НИЛАА «Арктос»), 17.12.2026: АМР, РР b = 0°, Kв = 1.
// Программа выводит Vx с точностью 0,01 м/с, Δtx и xотр — 0,1.
const ca = (o) => {
  const g = AC.calc({ series: "amr", mode: "supply", alpha: o.al || 0, rr: 100, A: o.A, B: o.B, flow: o.L, count: 1 });
  const j = Object.assign({ b: 6, h0: 4, N: 1, Vn: 0.5, dtn: 2, Kc: o.scheme === "A" ? 0.8 : o.scheme === "G" ? 0.9 : 1, Kv: 1, tz: 22, t0: 22 }, o);
  return [g, AC.jet(g, j)];
};
test("Comfort Air, схема А: совпадение Vx, Δtx, xотр", () => {
  let [g, R] = ca({ scheme: "A", A: 600, B: 300, L: 1000, a: 5, h: 5, hoz: 2, t0: 25 });
  near(g.dp, 3, 0.5, "ΔP 600×300"); near(R.Vx, 0.56, 0.005, "Vx"); near(R.dtx, 1.4, 0.05, "Δtx");
  [g, R] = ca({ scheme: "A", A: 300, B: 200, L: 1000, a: 9, h: 4, hoz: 2, t0: 16 });
  near(g.dp, 25, 0.6, "ΔP 300×200"); near(R.Vx, 0.75, 0.005, "Vx"); near(R.dtx, 1.2, 0.05, "Δtx"); near(R.xotr, 8.5, 0.15, "xотр");
  [g, R] = ca({ scheme: "A", al: 45, A: 300, B: 200, L: 500, a: 25, h: 4, hoz: 2, t0: 16 });
  near(R.Vx, 0.45, 0.005, "Vx веерно"); near(R.dtx, 1.4, 0.05, "Δtx веерно"); near(R.xotr, 3.3, 0.05, "xотр веерно, 0,5H");
});
test("Comfort Air, схема В: обратный поток и прямая струя у стены", () => {
  const cases = [
    [{ A: 300, B: 200, L: 1000, a: 25, b: 5, h: 4, h0: 2.5, hoz: 2 }, 0.40, "obr"],
    [{ A: 300, B: 200, L: 2000, a: 25, b: 5, h: 4, h0: 2.5, hoz: 2 }, 0.80, "obr"],
    [{ A: 300, B: 200, L: 500, a: 25, b: 5, h: 4, h0: 2.5, hoz: 2 }, 0.20, "obr"],
    [{ A: 300, B: 200, L: 1000, a: 25, b: 5, h: 4, h0: 4, hoz: 2 }, 0.40, "obr"],
    [{ al: 45, A: 300, B: 200, L: 1000, a: 25, b: 5, h: 4, h0: 2.5, hoz: 2 }, 0.35, "obr"],
    [{ al: 45, A: 300, B: 200, L: 2000, a: 25, b: 5, h: 4, h0: 2.5, hoz: 2 }, 0.70, "obr"],
    [{ al: 45, A: 300, B: 200, L: 1000, a: 25, b: 20, h: 4, h0: 2.5, hoz: 2 }, 0.18, "obr"],
    [{ al: 45, A: 300, B: 200, L: 3000, a: 25, b: 5, h: 4, h0: 2.5, hoz: 2 }, 1.05, "obr"],
    [{ A: 300, B: 200, L: 1000, a: 25, b: 20, h: 4, h0: 2.5, hoz: 2 }, 0.28, "wall"]
  ];
  for (const [o, want, gov] of cases) {
    const [, R] = ca(Object.assign({ scheme: "V" }, o));
    near(R.Vx, want, 0.006, JSON.stringify(o)); // 0,005 — округление вывода, плюс 0,1 % расхождения
    assert.equal(R.governs, gov, JSON.stringify(o));
  }
  // При h0 ≥ 0,75h «Указания» требуют m = 1,4m для прямой струи; Comfort Air даёт 0,64 (m = 6), здесь 0,90.
  const [, W] = ca({ scheme: "V", A: 300, B: 200, L: 1000, a: 9, b: 5, h: 4, h0: 4, hoz: 2 });
  assert.equal(W.governs, "wall");
  near(W.VxWall, 0.64 * 1.4, 0.01, "прямая струя с mнаст");
});
test("Comfort Air, схема Г: Vx и Δtx в пределах 1,5 %", () => {
  for (const [t0, v, dt] of [[16, 3.23, 3.9], [25, 3.14, 2.0], [35, 3.03, 9.1]]) {
    const [, R] = ca({ scheme: "G", A: 300, B: 200, L: 1000, h: 4, h0: 4, hoz: 2, t0 });
    near(R.Vx / v, 1, 0.015, `Vx t0 = ${t0}`);
    near(R.dtx / dt, 1, 0.015, `Δtx t0 = ${t0}`);
  }
});

test("допустимые Vx и Δtx: СП РК 4.02-101-2012*, п. 5.3, табл. А.1 и Е.1", () => {
  const n = (o) => AC.norms(Object.assign({ doc: "rk", micro: "allow", room: "pub", work: "light", zone: "main", vn: 0.3, regime: "cold" }, o));
  // Kп, табл. А.1: допустимые — 1 / 1,4 / 1,6 / 1,4 (лёгкие) и 1 / 1,8 / 2 / 1,8 (IIа–III); оптимальные — 1 / 1,2 / 1,2 / 1,2
  const kp = { init: [1, 1], main: [1.4, 1.8], out: [1.6, 2], ret: [1.4, 1.8] };
  for (const [zone, [l, h]] of Object.entries(kp)) {
    assert.equal(n({ zone }).Kp, l, `допустимые, лёгкие, ${zone}`);
    assert.equal(n({ zone, work: "heavy" }).Kp, h, `допустимые, тяжёлые, ${zone}`);
  }
  for (const zone of ["main", "out", "ret"]) assert.equal(n({ micro: "opt", zone, work: "heavy" }).Kp, 1.2, `оптимальные, ${zone}`);
  near(n({}).vx, 0.42, 1e-9, "vx = 1,4 · 0,3");
  // Δt, табл. Е.1: Δt1 3 / 3,5 и Δt2 1,5 / 2 — общественные; Δt1 5 / 6 и Δt2 2 / 2,5 — производственные; оптимальные Δt1 1 / 1,5, Δt2 1 / 1
  assert.equal(n({ regime: "warm" }).dt, 3); assert.equal(n({ regime: "warm", zone: "out" }).dt, 3.5);
  assert.equal(n({}).dt, 1.5); assert.equal(n({ zone: "out" }).dt, 2);
  assert.equal(n({ room: "ind", regime: "warm" }).dt, 5); assert.equal(n({ room: "ind", regime: "warm", zone: "out" }).dt, 6);
  assert.equal(n({ room: "ind" }).dt, 2); assert.equal(n({ room: "ind", zone: "out" }).dt, 2.5);
  assert.equal(n({ micro: "opt", regime: "warm" }).dt, 1); assert.equal(n({ micro: "opt", regime: "warm", zone: "out" }).dt, 1.5);
  assert.equal(n({ micro: "opt" }).dt, 1); assert.equal(n({ micro: "opt", zone: "out" }).dt, 1);
  assert.equal(n({ regime: "iso" }).dt, null);
  // СП 60.13330.2020, табл. Д.2: отличается только Δt2 вне зоны при оптимальных параметрах — 1,5
  assert.equal(n({ doc: "sp60", micro: "opt", zone: "out" }).dt, 1.5);
  assert.equal(n({ doc: "sp60", zone: "out" }).dt, 2);
  assert.equal(n({ vn: 0 }).ok, false);
});

// СП 60.13330.2020, прил. Ж (норма РФ, в РК не подтверждена). Ожидаемые числа посчитаны отдельно
// по формулам (Ж.5), (Ж.7), (Ж.8), (Ж.12) и таблицам Ж.1, Ж.3 (scratch-сверка 17.12.2026).
test("табл. Ж.1 (Kс) и Ж.3 (Kв): узлы таблиц и интерполяция", () => {
  // Ж.1: строки F0/(b·h) 0,003 / 0,005 / 0,010 / 0,050; столбцы x/(m·√(b·h)) 0,1…0,6
  const zh1 = [[1, 1, 0.9, 0.85, 0.8, 0.75], [1, 0.9, 0.8, 0.75, 0.7, 0.65], [1, 0.9, 0.7, 0.6, 0.5, 0.4], [1, 0.8, 0.5, 0.4, 0.3, 0.3]];
  [0.003, 0.005, 0.01, 0.05].forEach((r, i) => [0.1, 0.2, 0.3, 0.4, 0.5, 0.6].forEach((c, k) =>
    near(AC.kcZh1(r, 1, c, 1).Kc, zh1[i][k], 1e-9, `Ж.1 ${r} / ${c}`)));
  assert.equal(AC.kcZh1(0.002, 1, 0.6, 1).Kc, 1, "F0/(b·h) < 0,003 → 1");
  near(AC.kcZh1(0.0075, 1, 0.45, 1).Kc, 0.638, 1e-9, "между узлами: 0,6375, округлено до 0,001");
  near(AC.kcZh1(0.1, 1, 0.9, 1).Kc, 0.3, 1e-9, "за краем — крайнее значение");
  // Ж.3 = табл. П.1 «Указаний»: строки 2 и 12 и более, выборочно 4 и 9
  assert.deepEqual([10, 20, 30, 40, 50, 60, 80, 100].map((x) => AC.kvZh3(2, x)), [1, 1.15, 1.3, 1.35, 1.35, 1.4, 1.4, 1.4]);
  assert.deepEqual([10, 20, 30, 40, 50, 60, 80, 100].map((x) => AC.kvZh3(12, x)), [1, 1.2, 1.5, 1.7, 1.9, 2.1, 2.4, 2.7]);
  assert.equal(AC.kvZh3(4, 100), 2.0); assert.equal(AC.kvZh3(9, 80), 2.35);
  assert.equal(AC.kvZh3(20, 100), 2.7, "больше 12 струй — строка «12 и более»");
  near(AC.kvZh3(4, 25), 1.35, 1e-9, "x/l = 25");
  assert.equal(AC.kvZh3(1, 50), 1, "одна струя");
});

const amr = (alpha) => AC.calc({ series: "amr", mode: "supply", alpha, rr: 100, A: 300, B: 200, flow: 1000, count: 1 });
const jt = (o) => Object.assign({ a: 9, b: 5, h: 4, h0: 4, hoz: 2, N: 1, tz: 22, t0: 16, Kc: 0.8, Kv: 1, Vn: 0.42, dtn: 1.5 }, o);
test("СП 60, Ж.6 → Ж.5 при α = 0: охлаждённая струя в схеме В опускается в рабочую зону", () => {
  // АМР 300×200, 1000 м³/ч, a 25, b 5, h 4, h0 2,8, tоз 22, t0 16: H 14,55 м, xв = ∛(3H²·0,8) = 7,98 м, Kс 1
  let R = AC.jet(amr(0), jt({ scheme: "V", a: 25, h0: 2.8 }));
  near(R.fall.H, 14.55, 0.01, "H"); near(R.fall.x, 7.98, 0.01, "xв"); assert.equal(R.fall.Kc, 1);
  near(R.fall.Vx, 0.89, 0.005, "Vx"); near(R.fall.dtx, 0.90, 0.005, "Δtx");
  near(R.Vobr, 0.40, 0.005, "Vобр не меняется");
  assert.equal(R.governs, "fall"); assert.equal(R.okV, false); assert.equal(R.okT, true);
  near(R.fall.xa, 0.32, 0.005, "xв / a"); assert.equal(R.fall.zh13, true);
  near(AC.jet(amr(0), jt({ scheme: "V", a: 25, h0: 2.8, t0: 18 })).fall.Vx, 0.78, 0.005, "t0 = 18");
  near(AC.jet(amr(45), jt({ scheme: "V", a: 25, h0: 2.8 })).fall.Vx, 0.64, 0.005, "веерная струя");
  // h0 ≥ 0,75h: m и n настилающейся струи — 1,4m, 1,4n
  R = AC.jet(amr(0), jt({ scheme: "V", a: 25, h0: 3.2 }));
  near(R.fall.m, 8.4, 1e-9, "mнаст"); near(R.fall.n, 7.14, 1e-9, "nнаст"); near(R.fall.x, 10.22, 0.01, "xв"); near(R.fall.Vx, 0.97, 0.005, "Vx");
  // струя опускается дальше стены, (В.3) не выполнено — проверка у стены, как в схеме А
  R = AC.jet(amr(0), jt({ scheme: "V", a: 5, h0: 2.8 }));
  assert.equal(R.fall.inZone, false); assert.equal(R.governs, "wall");
  near(R.dtxWall, 5.1 * 6 * Math.sqrt(0.055) / 5.8, 1e-6, "Δtx у стены");
  // нагретая и изотермическая струи в рабочую зону не опускаются
  for (const t0 of [28, 22]) { R = AC.jet(amr(0), jt({ scheme: "V", a: 25, h0: 2.8, t0 })); assert.equal(R.fall, undefined); assert.equal(R.okT, null); }
});
test("методика СП 60: отрыв веерной струи 0,4H (Ж.4), Kс в схеме Г по табл. Ж.1", () => {
  let R = AC.jet(amr(45), jt({ scheme: "A", method: "sp60" }));
  assert.equal(R.kotr, 0.4); near(R.xotr, 5.28, 0.01, "xотр"); near(R.Vx, 0.65, 0.005, "Vx"); near(R.dtx, 1.04, 0.005, "Δtx");
  assert.equal(AC.jet(amr(45), jt({ scheme: "A" })).kotr, 0.5, "«Указания» — 0,5H");
  assert.equal(AC.jet(amr(0), jt({ scheme: "A", method: "sp60" })).kotr, 0.5, "компактная струя — 0,5H (Ж.3)");
  // Г: b 3, h = h0 = 4 → F0/(b·h) = 0,0046, x/(m·√(b·h)) = 0,096 → Kс = 1
  R = AC.jet(amr(0), jt({ scheme: "G", b: 3, Kc: 0.9, method: "sp60" }));
  assert.equal(R.KcSrc, "Ж.1"); assert.equal(R.Kc, 1); near(R.Vx, 3.62, 0.005, "Vx"); near(R.dtx, 3.52, 0.005, "Δtx");
  near(AC.jet(amr(0), jt({ scheme: "G", b: 2, method: "sp60" })).Kc, 0.982, 0.001, "b = 2");
  assert.equal(AC.jet(amr(0), jt({ scheme: "G", b: 3, Kc: 0.9 })).Kc, 0.9, "«Указания» — 0,9");
  // Kв по табл. Ж.3 считается по длине струи x
  R = AC.jet(amr(0), jt({ scheme: "A", t0: 22, kvN: 4, kvL: 0.4 }));
  assert.equal(R.KvSrc, "Ж.3"); near(R.kvXL, 27.5, 1e-9, "x / l"); near(R.Kv, 1.425, 1e-9, "Kв");
});
