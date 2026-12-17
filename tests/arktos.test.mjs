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

test("схема В: скорость обратного потока по (В.6) для примера 4ПСМ (m = 6, F0 = 0,196 м², Fп = 64 м²)", () => {
  const MN = AC.MN.V.a0.slice();
  AC.MN.V.a0[0] = 6; AC.MN.V.a0[1] = 5.1;
  try {
    const g = { ok: true, series: "amn", mode: "supply", alpha: 0, F0: 0.196, q: 2500, V0: 2500 / 3600 / 0.196 };
    const R = AC.jet(g, { scheme: "V", a: 36, b: 8, h: 8, h0: 6, hoz: 2, tz: 20, t0: 20, Vn: 0.5, dtn: 2, Kc: 1, Kv: 1, N: 1 });
    near(R.Vobr, 0.29 * 6 * (2500 / 3600 / 0.196) * Math.sqrt(0.196 / 64), 1e-9, "Vобр");
    assert.equal(R.mNast, true);
    assert.ok(R.checks.every((c) => c.ok), "условия (В.1)–(В.3)");
  } finally { AC.MN.V.a0[0] = MN[0]; AC.MN.V.a0[1] = MN[1]; }
});

test("решётки объекта считаются без ошибок", () => {
  const obj = JSON.parse(html.match(/var OBJECT = (\[[\s\S]*?\]);/)[1]);
  assert.equal(obj.length, 53);
  assert.equal(obj.reduce((s, o) => s + o[6], 0), 168);
  for (const [sys, series, mode, A, B, L] of obj) {
    const g = AC.calc({ series, mode, A, B, flow: L, count: 1, alpha: 0, rr: 100 });
    assert.equal(g.ok, true, `${sys} ${A}x${B}`);
    assert.ok(g.LwA < 45 && g.dp < 20, `${sys} ${A}x${B} ${L}`);
  }
});
