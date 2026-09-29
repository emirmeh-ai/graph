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
  /** Set only when the worker threw; routes is empty and must not be applied. */
  error?: true;
}
