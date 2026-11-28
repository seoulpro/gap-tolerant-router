import assert from "node:assert/strict";
import test from "node:test";

import { GapRouter, buildInstructions } from "../src/index.js";

const segment = (id, from, to, coordinates, extra = {}) => ({
  id,
  from,
  to,
  coordinates,
  speed: 10,
  ...extra,
});

test("returns a zero-length route when start and goal are identical", () => {
  const router = new GapRouter({
    nodes: [
      { id: "a", x: 0, y: 0 },
      { id: "b", x: 10, y: 0 },
    ],
    segments: [segment("line", "a", "b", [[0, 0], [10, 0]])],
    options: { maxGapDistance: 0, mergeTolerance: 0 },
  });

  assert.deepEqual(
    router.route(
      { x: 5, y: 0 },
      { x: 5, y: 0 },
      { maxSnapDistance: 0 },
    ),
    {
      ok: true,
      coordinates: [[5, 0]],
      legs: [],
      distance: 0,
      cost: 0,
      distanceBreakdown: { network: 0, access: 0, unmapped: 0 },
      snapDistance: { start: 0, goal: 0 },
      diagnostics: {
        mergedNodes: 0,
        gapConnectors: 0,
        projectedDeadEnds: 0,
        fallbackBridges: 0,
      },
    },
  );
  assert.deepEqual(
    router.route(
      { x: 50, y: 50 },
      { x: 50, y: 50 },
      { maxSnapDistance: 1 },
    ),
    { ok: false, reason: "start-not-near-network" },
  );
});

test("reuses a junction node when an anchor lands on a segment endpoint", () => {
  const router = new GapRouter({
    nodes: [
      { id: "origin", x: 0, y: 0 },
      { id: "east", x: 10, y: 0 },
      { id: "north", x: 0, y: 10 },
    ],
    segments: [
      segment("east", "origin", "east", [[0, 0], [10, 0]], { speed: 1 }),
      segment("north", "origin", "north", [[0, 0], [0, 10]], { speed: 1 }),
    ],
    options: { maxGapDistance: 0, mergeTolerance: 0 },
  });

  const result = router.route(
    { x: 0, y: 0 },
    { x: 0, y: 9 },
    { anchorCandidateCount: 1, maxSnapDistance: 0 },
  );

  assert.equal(result.ok, true);
  assert.equal(result.distance, 9);
  assert.equal(result.cost, 9);
  assert.deepEqual(result.coordinates, [[0, 0], [0, 9]]);
  assert.deepEqual(
    result.legs.map((leg) => leg.segmentId),
    ["north"],
  );
});

test("snaps exactly to decimal segment endpoints at zero tolerance", () => {
  const router = new GapRouter({
    nodes: [
      { id: "a", x: 0, y: 0.0009 },
      { id: "b", x: 100, y: 300.0009 },
    ],
    segments: [
      segment(
        "line",
        "b",
        "a",
        [[100, 300.0009], [0, 0.0009]],
      ),
    ],
    options: { maxGapDistance: 0, mergeTolerance: 0 },
  });

  const result = router.route(
    { x: 100, y: 300.0009 },
    { x: 0, y: 0.0009 },
    { maxSnapDistance: 0 },
  );

  assert.equal(result.ok, true);
  assert.deepEqual(result.coordinates[0], [100, 300.0009]);
  assert.deepEqual(result.coordinates.at(-1), [0, 0.0009]);
});

test("keeps projected decimal geometry continuous through a junction", () => {
  const router = new GapRouter({
    nodes: [
      { id: "a", x: 0, y: 0.0009 },
      { id: "b", x: 100, y: 300.0009 },
      { id: "c", x: -100, y: -99.9991 },
    ],
    segments: [
      segment(
        "ba",
        "b",
        "a",
        [[100, 300.0009], [0, 0.0009]],
        { speed: 1 },
      ),
      segment(
        "ac",
        "a",
        "c",
        [[0, 0.0009], [-100, -99.9991]],
        { speed: 1 },
      ),
    ],
    options: { maxGapDistance: 0, mergeTolerance: 0 },
  });

  const result = router.route(
    { x: 50, y: 150.0009 },
    { x: -100, y: -99.9991 },
    { maxSnapDistance: 1e-12 },
  );

  assert.equal(result.ok, true);
  for (let index = 1; index < result.legs.length; index += 1) {
    assert.deepEqual(
      result.legs[index - 1].coordinates.at(-1),
      result.legs[index].coordinates[0],
    );
  }
  assert.deepEqual(result.coordinates, [
    [50, 150.0009],
    [0, 0.0009],
    [-100, -99.9991],
  ]);
});

test("charges the exact snap distance when coordinates round together", () => {
  const base = 1e16;
  const router = new GapRouter({
    nodes: [
      { id: "a", x: base, y: base },
      { id: "b", x: base + 4, y: base + 8 },
    ],
    segments: [
      segment(
        "line",
        "a",
        "b",
        [[base, base], [base + 4, base + 8]],
        { speed: 1 },
      ),
    ],
    options: {
      gapCostFactor: 1,
      gapFixedCost: 0,
      gapSpeed: 1,
      maxGapDistance: 0,
      mergeTolerance: 0,
    },
  });

  const result = router.route(
    { x: base + 2, y: base + 2 },
    { x: base + 4, y: base + 8 },
    { anchorCandidateCount: 1, maxSnapDistance: 1 },
  );

  assert.equal(result.ok, true);
  const snap = result.legs.find((leg) => leg.reason === "anchor-snap");
  assert.ok(snap);
  assert.equal(snap.length, Math.sqrt(0.8));
  assert.equal(snap.cost, Math.sqrt(0.8));
  assert.equal(result.snapDistance.start, Math.sqrt(0.8));
  assert.equal(
    result.distance,
    Math.sqrt(0.8) + Math.hypot(4, 8) * 0.7,
  );
});

test("charges an exact dead-end gap when coordinates round together", () => {
  const base = 1e16;
  const router = new GapRouter({
    nodes: [
      { id: "bar-a", x: base, y: base },
      { id: "bar-b", x: base + 4, y: base + 8 },
      { id: "stem-a", x: base + 2, y: base - 8 },
      { id: "stem-b", x: base + 2, y: base + 2 },
    ],
    segments: [
      segment(
        "bar",
        "bar-a",
        "bar-b",
        [[base, base], [base + 4, base + 8]],
        { speed: 1 },
      ),
      segment(
        "stem",
        "stem-a",
        "stem-b",
        [[base + 2, base - 8], [base + 2, base + 2]],
        { speed: 1 },
      ),
    ],
    options: {
      gapCostFactor: 1,
      gapFixedCost: 0,
      gapSpeed: 1,
      maxGapDistance: 1,
      mergeTolerance: 0,
      projectionMinGain: 0,
      segmentSampleStep: 16,
    },
  });

  const result = router.route(
    { x: base + 2, y: base - 8 },
    { x: base + 4, y: base + 8 },
    { anchorCandidateCount: 1, maxSnapDistance: 0 },
  );

  assert.equal(result.ok, true);
  const gap = result.legs.find(
    (leg) => leg.reason === "dead-end-projection",
  );
  assert.ok(gap);
  assert.equal(gap.length, Math.sqrt(0.8));
  assert.equal(gap.cost, Math.sqrt(0.8));
  assert.equal(result.diagnostics.projectedDeadEnds, 1);
});

test("keeps a subnormal projection connected to its nearby endpoint", () => {
  const minimum = Number.MIN_VALUE;
  const router = new GapRouter({
    nodes: [
      { id: "a", x: -5, y: -7 },
      { id: "b", x: 0, y: 0 },
    ],
    segments: [
      segment(
        "line",
        "a",
        "b",
        [[-5, -7], [0, 0]],
        { oneWay: true, speed: 1 },
      ),
    ],
    options: {
      gapCostFactor: 1,
      gapFixedCost: 0,
      gapSpeed: 1,
      maxGapDistance: 0,
      mergeTolerance: 0,
    },
  });

  const result = router.route(
    { x: 0, y: -minimum },
    { x: 0, y: 0 },
    { anchorCandidateCount: 1, maxSnapDistance: minimum },
  );

  assert.equal(result.ok, true);
  assert.equal(result.snapDistance.start, minimum);
  assert.equal(result.distance, 2 * minimum);
  const network = result.legs.find((leg) => leg.kind === "network");
  assert.ok(network);
  assert.equal(network.length, minimum);
  assert.deepEqual(network.coordinates, [[0, -minimum], [0, 0]]);
});

test("orders distinct projections whose fractions round together", () => {
  const minimum = Number.MIN_VALUE;
  const router = new GapRouter({
    nodes: [
      { id: "a", x: -5, y: -7 },
      { id: "b", x: 0, y: 0 },
    ],
    segments: [
      segment(
        "line",
        "a",
        "b",
        [[-5, -7], [0, 0]],
        { oneWay: true, speed: 1 },
      ),
    ],
    options: {
      gapCostFactor: 1,
      gapFixedCost: 0,
      gapSpeed: 1,
      maxGapDistance: 0,
      mergeTolerance: 0,
    },
  });
  const routeOptions = {
    anchorCandidateCount: 1,
    maxSnapDistance: minimum,
  };

  const forward = router.route(
    { x: 0, y: -2 * minimum },
    { x: 0, y: -minimum },
    routeOptions,
  );
  const reverse = router.route(
    { x: 0, y: -minimum },
    { x: 0, y: -2 * minimum },
    routeOptions,
  );

  assert.equal(forward.ok, true);
  assert.equal(forward.distance, 3 * minimum);
  assert.equal(
    forward.legs.filter((leg) => leg.kind === "network").length,
    1,
  );
  assert.deepEqual(reverse, { ok: false, reason: "no-route" });
});

test("orders projections even when every public position field ties", () => {
  const minimum = Number.MIN_VALUE;
  const early = { x: -64 * minimum, y: 34 * minimum };
  const late = { x: -64 * minimum, y: 33 * minimum };
  const router = new GapRouter({
    nodes: [
      { id: "a", x: 0, y: 0 },
      { id: "b", x: -5, y: -7 },
    ],
    segments: [
      segment(
        "line",
        "a",
        "b",
        [[0, 0], [-5, -7]],
        { oneWay: true, speed: 1 },
      ),
    ],
    options: {
      gapCostFactor: 1,
      gapFixedCost: 0,
      gapSpeed: 1,
      maxGapDistance: 0,
      mergeTolerance: 0,
    },
  });
  const routeOptions = {
    anchorCandidateCount: 1,
    maxSnapDistance: 4e-322,
  };

  const forward = router.route(early, late, routeOptions);
  const reverse = router.route(late, early, routeOptions);

  assert.equal(forward.ok, true);
  assert.equal(
    forward.legs.filter((leg) => leg.kind === "network").length,
    1,
  );
  assert.deepEqual(reverse, { ok: false, reason: "no-route" });
});

test("splits a tiny geometry with a large finite logical length", () => {
  const minimum = Number.MIN_VALUE;
  const maximum = Number.MAX_VALUE;
  const router = new GapRouter({
    nodes: [
      { id: "a", x: 0, y: 0 },
      { id: "b", x: minimum, y: minimum },
    ],
    segments: [
      segment(
        "line",
        "a",
        "b",
        [[0, 0], [minimum, minimum]],
        { length: maximum, oneWay: true, speed: maximum },
      ),
    ],
    options: {
      gapCostFactor: 1,
      gapFixedCost: 0,
      gapSpeed: 1,
      maxGapDistance: 0,
      mergeTolerance: 0,
    },
  });

  const result = router.route(
    { x: minimum, y: 0 },
    { x: minimum, y: minimum },
    { anchorCandidateCount: 1, maxSnapDistance: minimum },
  );

  assert.equal(result.ok, true);
  const network = result.legs.find((leg) => leg.kind === "network");
  assert.ok(network);
  assert.equal(network.length, maximum / 2);
  assert.equal(network.cost, 0.5);
  assert.equal(result.distance, maximum / 2);
  assert.equal(result.cost, 0.5);
});

test("keeps complementary splits within a maximum finite length", () => {
  const maximum = Number.MAX_VALUE;
  const router = new GapRouter({
    nodes: [
      { id: "target-a", x: 0, y: 0 },
      { id: "target-b", x: 337_906, y: 0 },
      { id: "source-a", x: 8, y: 3 },
      { id: "source-b", x: 8, y: 1 },
    ],
    segments: [
      segment(
        "target",
        "target-a",
        "target-b",
        [[0, 0], [337_906, 0]],
        { length: maximum, speed: 1 },
      ),
      segment(
        "source",
        "source-a",
        "source-b",
        [[8, 3], [8, 1]],
        { speed: 1 },
      ),
    ],
    options: {
      gapConnectorsPerNode: 0,
      gapCostFactor: 1,
      gapFixedCost: 0,
      gapSpeed: 1,
      maxGapDistance: 1,
      mergeTolerance: 0,
      projectionMinGain: 0,
    },
  });

  const result = router.route(
    { x: 0, y: 0 },
    { x: 337_906, y: 0 },
    { anchorCandidateCount: 1, maxSnapDistance: 0 },
  );

  assert.equal(result.ok, true);
  assert.equal(result.distance, maximum);
  assert.equal(result.cost, maximum);
  assert.equal(result.diagnostics.projectedDeadEnds, 1);
});

test("keeps returned route data isolated from later searches", () => {
  const router = new GapRouter({
    nodes: [0, 1, 2, 3].map((id) => ({ id, x: id * 10, y: 0 })),
    segments: [0, 1, 2].map((id) => (
      segment(id, id, id + 1, [[id * 10, 0], [(id + 1) * 10, 0]])
    )),
    options: { maxGapDistance: 0, mergeTolerance: 0 },
  });

  const first = router.route(
    { x: 2, y: 0 },
    { x: 28, y: 0 },
    { anchorCandidateCount: 1, maxSnapDistance: 1 },
  );
  assert.equal(first.ok, true);
  const middle = first.legs.find((leg) => leg.segmentId === 1);
  middle.cost = 999;
  middle.coordinates[0][0] = 777;
  first.coordinates[0][0] = -100;

  const second = router.route(
    { x: 2, y: 0 },
    { x: 28, y: 0 },
    { anchorCandidateCount: 1, maxSnapDistance: 1 },
  );
  assert.equal(second.ok, true);
  assert.equal(second.cost, 2.6);
  assert.deepEqual(second.coordinates, [[2, 0], [10, 0], [20, 0], [28, 0]]);
});

test("preserves instruction distance when nearby turns are combined", () => {
  const instructions = buildInstructions([
    {
      kind: "network",
      length: 30,
      cost: 30,
      coordinates: [[0, 0], [10, 0], [18, 4], [18, 14]],
    },
  ], {
    minimumEventSpacing: 20,
    turnThresholdDegrees: 10,
  });

  assert.deepEqual(
    instructions.map((instruction) => instruction.kind),
    ["depart", "turn", "arrive"],
  );
  assert.equal(
    instructions.reduce((sum, instruction) => sum + instruction.distance, 0),
    30,
  );
  assert.equal(
    instructions.reduce((sum, instruction) => sum + instruction.cost, 0),
    30,
  );
  assert.deepEqual(instructions[1].at, { x: 18, y: 4 });
});

test("routes around a self-loop in either direction", () => {
  const input = {
    nodes: [{ id: "loop", x: 0, y: 0 }],
    segments: [
      segment(
        "loop",
        "loop",
        "loop",
        [[0, 0], [10, 0], [10, 10], [0, 10], [0, 0]],
        { length: 40, oneWay: true, speed: 10 },
      ),
    ],
    options: { maxGapDistance: 0, mergeTolerance: 0 },
  };
  const router = new GapRouter(input);

  const forward = router.route(
    { x: 2, y: 0 },
    { x: 0, y: 2 },
    { maxSnapDistance: 0 },
  );
  const aroundEnd = router.route(
    { x: 0, y: 2 },
    { x: 2, y: 0 },
    { maxSnapDistance: 0 },
  );

  assert.equal(forward.ok, true);
  assert.equal(forward.distance, 36);
  assert.equal(aroundEnd.ok, true);
  assert.equal(aroundEnd.distance, 4);
});

test("can explicitly ignore one-way restrictions at construction", () => {
  const router = new GapRouter({
    nodes: [
      { id: "a", x: 0, y: 0 },
      { id: "b", x: 10, y: 0 },
    ],
    segments: [
      segment("line", "a", "b", [[0, 0], [10, 0]], { oneWay: true }),
    ],
    options: {
      maxGapDistance: 0,
      mergeTolerance: 0,
      respectOneWay: false,
    },
  });

  const result = router.route(
    { x: 9, y: 0 },
    { x: 1, y: 0 },
    { maxSnapDistance: 0 },
  );
  assert.equal(result.ok, true);
  assert.equal(result.distance, 8);
});

test("does not use fallback bridges to bypass a one-way segment", () => {
  const router = new GapRouter({
    nodes: [
      { id: "a", x: 0, y: 0 },
      { id: "b", x: 10, y: 0 },
    ],
    segments: [
      segment("line", "a", "b", [[0, 0], [10, 0]], { oneWay: true }),
    ],
    options: { maxGapDistance: 0, mergeTolerance: 0 },
  });

  assert.deepEqual(
    router.route(
      { x: 9, y: 0 },
      { x: 1, y: 0 },
      {
        maxFallbackBridges: 1,
        maxFallbackBridgeDistance: 20,
        maxSnapDistance: 0,
      },
    ),
    { ok: false, reason: "no-route" },
  );
});

test("normalizes merged segment endpoints to continuous route geometry", () => {
  const router = new GapRouter({
    nodes: [
      { id: "a", x: 0, y: 0 },
      { id: "b", x: 10, y: 0 },
      { id: "b-copy", x: 10.4, y: 0.2 },
      { id: "c", x: 20, y: 0 },
    ],
    segments: [
      segment("left", "a", "b", [[0, 0], [10, 0]]),
      segment("right", "b-copy", "c", [[10.4, 0.2], [20, 0]]),
    ],
    options: { maxGapDistance: 0, mergeTolerance: 1 },
  });

  const result = router.route(
    { x: 1, y: 0 },
    { x: 19, y: 0 },
    { maxSnapDistance: 2 },
  );

  assert.equal(result.ok, true);
  for (let index = 1; index < result.legs.length; index += 1) {
    assert.deepEqual(
      result.legs[index - 1].coordinates.at(-1),
      result.legs[index].coordinates[0],
    );
  }
});

test("does not merge the two endpoints of a real short segment", () => {
  const router = new GapRouter({
    nodes: [
      { id: "a", x: 0, y: 0 },
      { id: "b", x: 0.5, y: 0 },
    ],
    segments: [
      segment("short", "a", "b", [[0, 0], [0.5, 0]], { speed: 1 }),
    ],
    options: { maxGapDistance: 0, mergeTolerance: 1 },
  });

  const result = router.route(
    { x: 0, y: 0 },
    { x: 0.5, y: 0 },
    { maxSnapDistance: 0 },
  );
  assert.equal(result.ok, true);
  assert.equal(result.distance, 0.5);
  assert.equal(result.diagnostics.mergedNodes, 0);
});

test("uses exactly the allowed number of fallback bridges", () => {
  const router = new GapRouter({
    nodes: [0, 10, 100, 110, 200, 210].map((x) => ({
      id: String(x),
      x,
      y: 0,
    })),
    segments: [
      segment("a", "0", "10", [[0, 0], [10, 0]]),
      segment("b", "100", "110", [[100, 0], [110, 0]]),
      segment("c", "200", "210", [[200, 0], [210, 0]]),
    ],
    options: { maxGapDistance: 0, mergeTolerance: 0 },
  });

  assert.deepEqual(
    router.route(
      { x: 1, y: 0 },
      { x: 209, y: 0 },
      {
        maxFallbackBridges: 1,
        maxFallbackBridgeDistance: 100,
        maxSnapDistance: 1,
      },
    ),
    { ok: false, reason: "no-route" },
  );

  const result = router.route(
    { x: 1, y: 0 },
    { x: 209, y: 0 },
    {
      maxFallbackBridges: 2,
      maxFallbackBridgeDistance: 100,
      maxSnapDistance: 1,
    },
  );
  assert.equal(result.ok, true);
  assert.equal(result.diagnostics.fallbackBridges, 2);
  assert.deepEqual(
    result.legs
      .filter((leg) => leg.reason === "fallback-bridge")
      .map((leg) => leg.coordinates),
    [
      [[10, 0], [100, 0]],
      [[110, 0], [200, 0]],
    ],
  );
});

test("does not add duplicate gaps into the same connected component", () => {
  const router = new GapRouter({
    nodes: [
      { id: "a0", x: 0, y: 0 },
      { id: "a1", x: 0, y: 1 },
      { id: "b0", x: 4, y: 0 },
      { id: "b1", x: 4, y: 1 },
    ],
    segments: [
      segment("a", "a0", "a1", [[0, 0], [0, 1]]),
      segment("b", "b0", "b1", [[4, 0], [4, 1]]),
    ],
    options: {
      gapConnectorsPerNode: 2,
      maxGapDistance: 5,
      mergeTolerance: 0,
      projectionMinGain: 10,
    },
  });

  const result = router.route(
    { x: 0, y: 0 },
    { x: 4, y: 1 },
    { maxSnapDistance: 0 },
  );
  assert.equal(result.ok, true);
  assert.equal(result.diagnostics.gapConnectors, 1);
});

test("separate layers block merging, nearby repairs and fallback bridges, including at projections", () => {
  for (const separation of [0, 2, 9]) {
    for (const layer of [0, 1]) {
      const router = new GapRouter({
        nodes: [
          { id: 1, x: 0, y: 0 }, { id: 2, x: 10, y: 0 },
          { id: 3, x: 10 + separation, y: 0 }, { id: 4, x: 30, y: 0 },
        ],
        segments: [
          segment("left", 1, 2, [[0, 0], [10, 0]]),
          segment("right", 3, 4, [[10 + separation, 0], [30, 0]], { layer }),
        ],
        options: { maxGapDistance: 4, maxFallbackBridges: 1 },
      });
      const route = router.route({ x: 4, y: 0 }, { x: 25, y: 0 }, {
        maxSnapDistance: 0, preference: "shortest", preferMapped: true,
      });
      assert.equal(route.ok, layer === 0);
      if (route.ok) assert.equal(route.distanceBreakdown.unmapped, separation);
    }
  }
});

test("filters dead-end projections by layer and keeps explicitly shared junctions", () => {
  for (const layer of [-1, 0]) {
    const router = new GapRouter({
      nodes: [{ id: 1, x: 0, y: 0 }, { id: 2, x: 100, y: 0 },
        { id: 3, x: 50, y: 2 }, { id: 4, x: 50, y: 20 }, { id: 5, x: 100, y: 30 }],
      segments: [segment("base", 1, 2, [[0, 0], [100, 0]]),
        segment("stem", 3, 4, [[50, 2], [50, 20]], { layer }),
        segment("ramp", 2, 5, [[100, 0], [100, 30]], { layer: 2 })],
      options: { maxGapDistance: 4 },
    });
    const query = { maxSnapDistance: 0, preferMapped: true };
    assert.equal(router.route({ x: 50, y: 20 }, { x: 1, y: 0 }, query).ok, layer === 0);
    assert.equal(router.route({ x: 0, y: 0, layer: 0 }, { x: 100, y: 30, layer: 2 }, query).ok, true);
  }
});

test("distinguishes coincident locations on stacked lines and shares one-way interior projections", () => {
  const input = {
    nodes: [{ id: 1, x: 0, y: 0 }, { id: 2, x: 1200, y: 0 },
      { id: 3, x: 0, y: 0 }, { id: 4, x: 1200, y: 0 }],
    segments: [
      segment("bottom", 1, 2, [[0, 0], [1200, 0]], { oneWay: true }),
      segment("top", 3, 4, [[0, 0], [1200, 0]], { layer: 1 }),
    ],
  };
  const router = new GapRouter(input);
  const start = { x: 450, y: 0, layer: 0 };
  assert.deepEqual(router.route(start, { ...start, layer: 1 }), { ok: false, reason: "no-route" });
  assert.deepEqual(router.route(start, { ...start, layer: 2 }), { ok: false, reason: "goal-not-near-network" });
  const same = router.route(start, { ...start, y: 1 }, { maxSnapDistance: 1 });
  assert.deepEqual(same.distanceBreakdown, { network: 0, access: 1, unmapped: 0 });
  const forward = router.route(start, { ...start, x: 550 }, { maxSnapDistance: 0 });
  assert.deepEqual(forward.distanceBreakdown, { network: 100, access: 0, unmapped: 0 });
  assert.equal(router.route({ ...start, x: 550 }, start).ok, false);
  assert.throws(() => router.route({ ...start, layer: null }, start), /layer/);
  input.segments[0].layer = 0.5;
  assert.throws(() => new GapRouter(input), /layer/);
});
