export type NodeId = string | number;
export type Coordinate = [number, number];
export type CoordinateInput = readonly [number, number];

export interface Point {
  x: number;
  y: number;
}

export interface RoutePoint extends Point {
  layer?: number;
}

export interface RouterNode extends Point {
  id: NodeId;
}

export interface Segment<Metadata = unknown> {
  id: NodeId;
  from: NodeId;
  to: NodeId;
  coordinates: readonly CoordinateInput[];
  length?: number;
  speed?: number;
  oneWay?: boolean;
  layer?: number;
  metadata?: Metadata;
}

export interface RouterOptions {
  mergeTolerance?: number;
  endpointTolerance?: number;
  maxGapDistance?: number;
  gapConnectorsPerNode?: number;
  gapFixedCost?: number;
  gapCostFactor?: number;
  gapSpeed?: number;
  projectionMinGain?: number;
  segmentSampleStep?: number;
  respectOneWay?: boolean;
  maxFallbackBridges?: number;
  maxFallbackBridgeDistance?: number;
}

export interface RouterLimits {
  maxNodes?: number;
  maxSegments?: number;
  maxCoordinates?: number;
  maxSpatialSamplesTotal?: number;
  maxCandidateEvaluations?: number;
  maxSearchExpansions?: number;
  maxFallbackPairEvaluations?: number;
}

export type RouterLimitCode =
  | "MAX_NODES"
  | "MAX_SEGMENTS"
  | "MAX_COORDINATES"
  | "MAX_SPATIAL_SAMPLES_TOTAL"
  | "MAX_CANDIDATE_EVALUATIONS"
  | "MAX_SEARCH_EXPANSIONS"
  | "MAX_FALLBACK_PAIR_EVALUATIONS";

export type RouterLimitPhase =
  | "input"
  | "spatial-index"
  | "candidate-generation"
  | "search"
  | "fallback";

export interface RouterInput<Metadata = unknown> {
  nodes: readonly RouterNode[] | Map<NodeId, Point>;
  segments: readonly Segment<Metadata>[];
  options?: RouterOptions;
  limits?: RouterLimits;
}

export interface RouteOptions {
  preference?: "fastest" | "shortest";
  preferMapped?: boolean;
  anchorCandidateCount?: number;
  maxFallbackBridgeDistance?: number;
  maxFallbackBridges?: number;
  maxSnapDistance?: number;
}

export type GapReason =
  | "anchor-snap"
  | "dead-end-projection"
  | "fallback-bridge"
  | "nearby-components";

export interface RouteLeg<Metadata = unknown> {
  kind: "network" | "gap";
  length: number;
  cost: number;
  coordinates: Coordinate[];
  segmentId?: NodeId;
  reason?: string;
  metadata?: Metadata | null;
}

export interface RouteDiagnostics {
  mergedNodes: number;
  gapConnectors: number;
  projectedDeadEnds: number;
  fallbackBridges: number;
}

export interface RouteSuccess<Metadata = unknown> {
  ok: true;
  coordinates: Coordinate[];
  legs: RouteLeg<Metadata>[];
  distance: number;
  cost: number;
  distanceBreakdown: { network: number; access: number; unmapped: number };
  snapDistance: {
    start: number;
    goal: number;
  };
  diagnostics: RouteDiagnostics;
}

export interface RouteFailure {
  ok: false;
  reason:
    | "start-not-near-network"
    | "goal-not-near-network"
    | "no-route";
}

export type RouteResult<Metadata = unknown> =
  | RouteSuccess<Metadata>
  | RouteFailure;

export interface Projection {
  index: number;
  t: number;
  x: number;
  y: number;
  distance: number;
  distanceAlong: number;
}

export interface InstructionOptions {
  turnsAtJunctionsOnly?: boolean;
  turnThresholdDegrees?: number;
  slightTurnMaxDegrees?: number;
  sharpTurnMinDegrees?: number;
  uTurnMinDegrees?: number;
  minimumGapInstructionDistance?: number;
  minimumEventSpacing?: number;
}

export type InstructionKind =
  | "depart"
  | "turn"
  | "leave-network"
  | "resume-network"
  | "arrive";

export type InstructionModifier =
  | "slight-left"
  | "slight-right"
  | "left"
  | "right"
  | "sharp-left"
  | "sharp-right"
  | "u-turn";

export interface RouteInstruction<Metadata = unknown> {
  kind: InstructionKind;
  modifier: InstructionModifier | null;
  reason: string | null;
  metadata: Metadata | null;
  distance: number;
  cost: number;
  at: Point;
}

export class GapRouter<Metadata = unknown> {
  constructor(input: RouterInput<Metadata>);
  route(
    start: RoutePoint,
    goal: RoutePoint,
    options?: RouteOptions,
  ): RouteResult<Metadata>;
}

export class RouterLimitError extends RangeError {
  constructor(
    code: RouterLimitCode,
    phase: RouterLimitPhase,
    limit: number,
    actual: number,
  );
  readonly code: RouterLimitCode;
  readonly phase: RouterLimitPhase;
  readonly limit: number;
  readonly actual: number;
}

export function createRouter<Metadata = unknown>(
  input: RouterInput<Metadata>,
): GapRouter<Metadata>;

export function lineLength(coordinates: readonly CoordinateInput[]): number;

export function projectPointToLine(
  point: Point,
  coordinates: readonly CoordinateInput[],
): Projection | null;

export function buildInstructions<Metadata = unknown>(
  legs: readonly RouteLeg<Metadata>[],
  options?: InstructionOptions,
): RouteInstruction<Metadata>[];
