// Раздел «Арктос»: расчёт из index.html против таблиц каталога «Воздухораспределители», изд. 10.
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

// Дальнобойность в каталоге: до 10 м — с одним знаком, от 10 м — целые метры.
const nearThrow = (got, want, name) => near(got, want, want >= 10 ? 0.51 : 0.035 * want, name);

test("дальнобойность: веерные жалюзи (с. 01.1.6) и НС — по m из таблицы, в пределах округления каталога", () => {
  near(AC.mCatalogue(AC.D.T0, "a0"), 6.0, 0.01, "m при α1 = 0°");
  near(AC.mCatalogue(AC.D.T45, "a45"), 3.6, 0.01, "m веерно");
  for (const [s, r] of Object.entries(AC.D.T45)) {
    const [A, B] = size(s);
    for (const p of r.p) {
      const g = AC.calc({ series: "amn", mode: "supply", alpha: 45, A, B, flow: p.L, count: 1 });
      for (const [vx, x] of Object.entries(p.t)) nearThrow(g.throws[vx], x, `${s} ${p.db} x(${vx})`);
    }
  }
  for (const ser of ["ns1", "ns2"]) for (const [s, r] of Object.entries(AC.tableFor(ser, "supply", 0))) {
    const [A, B] = size(s);
    for (const p of r.p) {
      const g = AC.calc({ series: ser, mode: "supply", A, B, flow: p.L, count: 1 });
      for (const [vx, x] of Object.entries(p.t || {})) nearThrow(g.throws[vx], x, `${ser} ${s} ${p.db} x(${vx})`);
    }
  }
});

test("настилание струи — дальнобойность × 1,4; у вытяжки и НС Тип 3 дальнобойности нет", () => {
  const base = { series: "amr", mode: "supply", alpha: 0, rr: 100, A: 300, B: 200, flow: 1000, count: 1 };
  const f = AC.calc(base), s = AC.calc({ ...base, surface: true });
  near(s.throws[0.5] / f.throws[0.5], 1.4, 1e-9, "× 1,4");
  assert.equal(AC.calc({ ...base, mode: "extract" }).throws, null);
  assert.equal(AC.calc({ series: "ns3", mode: "supply", A: 200, B: 200, flow: 100, count: 1 }).throws, null);
});

test("в разделе только подбор по каталогу: расчёта струй и норм нет", () => {
  assert.equal(AC.jet, undefined);
  assert.equal(AC.norms, undefined);
  assert.equal(AC.MN, undefined);
});
