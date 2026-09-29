import type { EdgeInput, Route, ShapeInput, Tier } from './core';

export interface RouteRequest {
  seq: number;
  shapes: ShapeInput[];
  edges: EdgeInput[];
  tier: Tier;
}

export interface RouteResponse {
  seq: number;
  routes: Route[];
  degraded: boolean;
}
