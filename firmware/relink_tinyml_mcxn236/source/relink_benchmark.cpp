#include "relink_benchmark.h"
#include "relink_test_vectors.h"
#include "line.h"
#include <algorithm>
#include <cstdlib>
#include <cstring>

void Selftest() {
    unsigned bad = 0, changed = 0;
    for (unsigned i=0; i<kCount; ++i) {
        const auto& v = kGolden[i];
        RelinkPrediction p;
        if (!Relink_Predict(v.raw, p)) return Error(Relink_Info().error);
        int delta = 0;
        for (int j=0; j<3; ++j) delta = std::max(delta, std::abs(p.output[j]-v.output[j]));
        bool ok = !std::memcmp(p.input, v.input, 6) && delta <= 1 &&
                  v.output[p.predicted_class] == v.output[v.prediction];
        if (!ok) ++bad;
        if (delta) ++changed;
        Report("synthetic_validation", v.raw, p, i, delta);
    }
    (Line() << "{\"mode\":\"selftest\",\"count\":" << kCount << ",\"failed\":" << bad
            << ",\"different_outputs\":" << changed << "}").send();
}

namespace {
constexpr unsigned kWarm = 10, kRuns = 100;
uint32_t samples[STAGES][kRuns];
constexpr const char* stages[STAGES] = {"normalize","quantize","invoke","decode","total"};
}

void Benchmark() {
    // Keep UART, sorting and formatting out of all timed intervals.
    for (unsigned i=0; i<kWarm+kRuns; ++i) {
        RelinkPrediction p;
        if (!Relink_Predict(kGolden[i%kCount].raw, p)) return Error(Relink_Info().error);
        if (i >= kWarm)
            for (int j=0; j<STAGES; ++j) samples[j][i-kWarm] = p.cycles[j];
    }
    const uint32_t hz = Relink_Info().clock;
    for (int j=0; j<STAGES; ++j) {
        auto& s = samples[j];
        // Transmit raw samples for independent host recomputation.
        (Line() << "{\"samples\":\"" << stages[j] << "\",\"cycles\":").array(s).operator<<("}").send();
        std::sort(s, s+kRuns);
        uint64_t sum = 0;
        for (auto value : s) sum += value;
        const float us = 1000000.f/hz;
        (Line() << "{\"mode\":\"synthetic_bench\",\"stage\":\"" << stages[j]
           << "\",\"min_us\":" << s[0]*us << ",\"mean_us\":" << float(sum)*us/kRuns
           << ",\"median_us\":" << (s[49]+s[50])*.5f*us << ",\"p95_us\":" << s[94]*us
           << ",\"max_us\":" << s[99]*us << ",\"per_second\":" << float(hz)*kRuns/float(sum)
           << "}").send();
    }
    (Line() << "{\"mode\":\"bench\",\"warmup\":" << kWarm << ",\"count\":" << kRuns << "}").send();
}
