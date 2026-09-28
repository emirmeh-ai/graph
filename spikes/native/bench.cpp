// Pure libavoid benchmark, no JS bindings. Same scenario as scripts/bench-libavoid.mjs:
// initial route of all connectors, then 60 one-shape moves each with a transaction.
#include <libavoid/libavoid.h>
#include <algorithm>
#include <chrono>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <vector>
using namespace Avoid;
using Clock = std::chrono::steady_clock;
static double ms(Clock::time_point a) { return std::chrono::duration<double, std::milli>(Clock::now() - a).count(); }

int main(int argc, char** argv) {
  if (argc < 2) { std::fprintf(stderr, "usage: bench <graph.txt> [nodes-to-move...]\n"); return 2; }
  FILE* f = std::fopen(argv[1], "r");
  if (!f) { std::fprintf(stderr, "cannot open %s\n", argv[1]); return 2; }
  int n, e;
  if (std::fscanf(f, "%d %d", &n, &e) != 2) return 2;
  bool noNudge = false, noCross = false;
  std::vector<int> movers;
  for (int i = 2; i < argc; i++) {
    if (!std::strcmp(argv[i], "--nonudge")) noNudge = true;
    else if (!std::strcmp(argv[i], "--nocross")) noCross = true;
    else movers.push_back(std::atoi(argv[i]));
  }
  Router router(OrthogonalRouting);
  router.setRoutingParameter(segmentPenalty, 10);
  router.setRoutingParameter(crossingPenalty, noCross ? 0 : 50);
  router.setRoutingParameter(idealNudgingDistance, 8);
  router.setRoutingOption(nudgeOrthogonalSegmentsConnectedToShapes, !noNudge);
  router.setRoutingOption(nudgeSharedPathsWithCommonEndPoint, !noNudge);
  if (noNudge) {
    router.setRoutingOption(nudgeOrthogonalTouchingColinearSegments, false);
    router.setRoutingOption(performUnifyingNudgingPreprocessingStep, false);
  }
  std::vector<ShapeRef*> shapes;
  for (int i = 0; i < n; i++) {
    double x, y, w, h;
    if (std::fscanf(f, "%lf %lf %lf %lf", &x, &y, &w, &h) != 4) return 2;
    Rectangle rect(Point(x, y), Point(x + w, y + h));
    ShapeRef* s = new ShapeRef(&router, rect);
    new ShapeConnectionPin(s, 1, 0.5, 0.5, true, 0, ConnDirAll);
    shapes.push_back(s);
  }
  std::vector<ConnRef*> conns;
  for (int i = 0; i < e; i++) {
    int a, b;
    if (std::fscanf(f, "%d %d", &a, &b) != 2) return 2;
    ConnRef* c = new ConnRef(&router, ConnEnd(shapes[a], 1), ConnEnd(shapes[b], 1));
    c->setRoutingType(ConnType_Orthogonal);
    conns.push_back(c);
  }
  std::fclose(f);
  auto t0 = Clock::now();
  router.processTransaction();
  double initial = ms(t0);
  size_t pts = 0;
  for (auto* c : conns) pts += c->displayRoute().size();
  std::printf("graph %d nodes / %d edges | initial %.1f ms | route points %zu\n", n, e, initial, pts);
  std::fflush(stdout);
  if (movers.empty()) movers = {0, n / 2, n - 1};
  for (int id : movers) {
    std::vector<double> t;
    for (int i = 0; i < 60; i++) {
      auto s = Clock::now();
      router.moveShape(shapes[id], (i % 2) ? 4 : -4, 3);
      router.processTransaction();
      t.push_back(ms(s));
    }
    std::sort(t.begin(), t.end());
    std::printf("move n%d: median %.1f  p95 %.1f  max %.1f ms\n", id, t[t.size() / 2], t[(size_t)(t.size() * 0.95)], t.back());
    std::fflush(stdout);
  }
  return 0;
}
