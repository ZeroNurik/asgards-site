// Раздел «Бассейн»: расчёт из index.html против значений книги Excel (лист «Бассейн», Р НП АВОК 7.5-2020, разд. 6).
// Запуск: node --test (из корня репозитория)
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const html = fs.readFileSync(new URL("../index.html", import.meta.url), "utf8");
const src = html.match(/<script id="pool-calc">([\s\S]*?)<\/script>/)[1];
const ctx = {};
vm.createContext(ctx);
vm.runInContext(src, ctx);
const PC = ctx.PoolCalc;

// Исходные данные книги: две ванны, 30 °C / 60 %, вода 28 °C, 96 770 Па, климат Астаны
const book = () => PC.example();
const near = (got, want, tol, name) => assert.ok(Math.abs(got - want) <= tol, `${name}: ${got} ≠ ${want} ± ${tol}`);

test("без выбора p_D.W итогов нет", () => {
  const R = PC.calc(book());
  assert.equal(R.ok, true);
  assert.equal(R.has, false);
  assert.equal(R.Vsup, undefined);
});

test("p_D.W по температуре воздуха (выбор 2 в книге)", () => {
  const R = PC.calc(book(), "air");
  near(R.psW, 3779.33, 0.01, "p нас. вода");
  near(R.psR, 4243.21, 0.01, "p нас. воздух");
  near(R.pDL, 2545.93, 0.01, "p_D.L");
  near(R.xDL, 16.806, 0.001, "x_D.L");
  near(R.T, 302.15, 1e-9, "T");
  near(R.baths[0].M, 93.720, 0.001, "M1");
  near(R.baths[1].M, 12.361, 0.001, "M2");
  near(R.M, 106.081, 0.001, "M");
  near(R.rho, 1.11205, 0.00001, "ρ");
  assert.equal(R.Nsw, 60);
  near(R.Vppl, 4800, 0, "по людям");
  near(R.pDAt, 1682.86, 0.01, "p_DA тёплый");
  near(R.xT, 11.008, 0.001, "x тёплый");
  near(R.per[0].G, 18295.7, 0.1, "G тёплый");
  near(R.per[0].V, 16452.2, 0.1, "V тёплый");
  near(R.xP, 6.533, 0.001, "x переходный");
  near(R.per[1].G, 10325.6, 0.1, "G переходный");
  near(R.per[1].V, 9285.2, 0.1, "V переходный");
  near(R.pDAx, 25.16, 0.001, "p_DA холодный");
  near(R.xX, 0.162, 0.001, "x холодный");
  near(R.per[2].G, 6373.3, 0.1, "G холодный");
  near(R.per[2].V, 5731.1, 0.1, "V холодный");
  near(R.VoutW, 5731.1, 0.1, "наружный зимой");
  near(R.Qw, 108.89, 0.01, "Q зимой");
  near(R.Vsup, 16452.2, 0.1, "приток");
  assert.equal(R.by, "t");
  near(R.Vex, 17274.8, 0.1, "вытяжка");
  near(R.n, 3.444, 0.001, "кратность");
  near(R.V4, 19109.3, 0.1, "кратность 4");
  near(R.Vavok, 21934.3, 0.1, "сравнение п. 6.4");
});

test("p_D.W по температуре воды (выбор 1 в книге)", () => {
  const R = PC.calc(book(), "water");
  near(R.M, 77.09, 0.01, "M");
  near(R.per[0].V, 11955.7, 0.1, "V тёплый");
  near(R.per[1].V, 6747.5, 0.1, "V переходный");
  near(R.per[2].V, 4164.8, 0.1, "V холодный");
  near(R.Vsup, 11955.7, 0.1, "приток");
  near(R.Vex, 12553.5, 0.1, "вытяжка");
  near(R.VoutW, 4800, 0, "наружный зимой = по людям");
  near(R.Qw, 91.2, 0.01, "Q зимой");
});

test("формула (3) совпадает с таблицей 8 и примерами АВОК", () => {
  near(PC.pSat(28), 3779, 0.5, "28 °C");
  near(PC.pSat(30), 4243, 0.5, "30 °C");
  near(PC.pSat(32), 4755, 0.5, "32 °C");
  const M = (b, tw, tr, A) => b / (461.52 * ((tw + tr) / 2 + 273.15)) * (PC.pSat(tw) - 0.6 * PC.pSat(tr)) * A;
  near(M(21, 28, 30, 200), 37.2, 0.06, "пример 6.1, большая ванна (в примере T = 302 К и давления округлены)");
  near(M(21, 32, 30, 10), 3.3, 0.05, "пример 6.1, малая ванна");
  near(M(28, 28, 30, 1250), 310, 0.5, "пример 6.2");
});

test("ввод: запятая и точка, мусор не принимается", () => {
  const s = book(); s.pdw = "air";
  s.p.tR = "30,0"; s.p.pB = "967.7";
  assert.equal(PC.calc(s).ok, true);
  s.p.tR = "30abc";
  const R = PC.calc(s);
  assert.equal(R.ok, false);
  assert.ok(R.bad.includes("tR"));
  s.p.tR = "30"; s.baths[0].A = "1 000";
  assert.ok(PC.calc(s).bad.includes("A0"));
});

test("влажный наружный воздух: период без осушения отмечается", () => {
  const s = book(); s.pdw = "air"; s.p.phT = 95;
  const R = PC.calc(s);
  assert.equal(R.per[0].dry, true);
  assert.equal(R.dryFail, true);
});

test("холодный период не удаляет влагу — зимний расход и тепло не считаются", () => {
  const s = PC.example();
  s.pdw = "air";
  Object.assign(s.p, { tX: "26", phX: "90", EX: "3361" });
  const R = PC.calc(s);
  assert.ok(R.ok && R.dryFail);
  assert.ok(Number.isNaN(R.VoutW) && Number.isNaN(R.Qw));
});

test("вода холоднее точки испарения — нет отрицательных расходов", () => {
  const s = PC.example();
  s.pdw = "water";
  s.p.tW = "20";
  const R = PC.calc(s);
  assert.ok(R.ok && R.noEvap && R.stop);
  for (const o of R.per) assert.ok(Number.isNaN(o.V));
  assert.ok(Number.isNaN(R.VoutW) && Number.isNaN(R.Qw));
  assert.ok(R.W.some((w) => w[0] === "bad"));
});

test("сравнение по п. 6.4 не уходит в минус при прохладной воде", () => {
  const s = PC.example();
  s.pdw = "water";
  Object.assign(s.p, { tW: "18", tR: "20", pB: "1013,25", tT: "18", phT: "43" });
  const R = PC.calc(s);
  assert.ok(R.ok && !R.noEvap);
  assert.ok(Number.isNaN(R.Vavok));
});
