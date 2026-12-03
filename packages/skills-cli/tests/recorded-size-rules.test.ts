import { expect, test } from "bun:test";
import { metricGrowth } from "../src/recorded-size/rules.ts";

const runs = 500;

function seededRandom(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 1_103_515_245 + 12_345) % 2_147_483_648;
    return state / 2_147_483_648;
  };
}

function metricLists(seed: number): number[][] {
  const random = seededRandom(seed);
  return Array.from({ length: runs }, () =>
    Array.from({ length: 1 + Math.floor(random() * 6) }, () =>
      Math.floor(random() * 40),
    ),
  );
}

function shuffled(values: readonly number[], random: () => number): number[] {
  return values
    .map((value) => ({ value, key: random() }))
    .toSorted((a, b) => a.key - b.key)
    .map((entry) => entry.value);
}

test("metricGrowth reports no growth when head holds the same values in any order", () => {
  const random = seededRandom(7);
  const growths = metricLists(1).map((values) =>
    metricGrowth(values, shuffled(values, random)),
  );
  expect(growths.filter((growth) => growth !== undefined)).toEqual([]);
  expect(growths).toHaveLength(runs);
});

test("metricGrowth reports no growth when head drops one value", () => {
  const growths = metricLists(2).map((values) =>
    metricGrowth(values, values.slice(1)),
  );
  expect(growths.filter((growth) => growth !== undefined)).toEqual([]);
});

test("metricGrowth reports the grown value when head raises one value", () => {
  const random = seededRandom(11);
  for (const values of metricLists(3)) {
    const index = Math.floor(random() * values.length);
    const raised = values.map((value, at) =>
      at === index ? Math.max(...values) + 1 : value,
    );
    const growth = metricGrowth(values, raised);
    expect(growth).toBeDefined();
    const [before = 0, after = 0] = growth ?? [];
    expect(after).toBeGreaterThan(before);
  }
});

test("metricGrowth compares a new head value with zero when base has none", () => {
  expect(metricGrowth([], [3])).toEqual([0, 3]);
  expect(metricGrowth([5], [5, 2])).toEqual([0, 2]);
});
