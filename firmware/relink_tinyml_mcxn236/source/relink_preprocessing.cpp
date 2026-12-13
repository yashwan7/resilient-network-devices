#include "relink_preprocessing.h"
#include <cmath>

namespace {
constexpr float mean[6] = {-68.54324340820312f, 2.757456064224243f, 0.09581968188285828f,
                           0.14054621756076813f, 9.800107955932617f, 4.577888011932373f};
constexpr float stddev[6] = {9.571941375732422f, 1.2361037731170654f, 0.20860081911087036f,
                             0.2452200949192047f, 6.966182231903076f, 4.671909332275391f};
}

bool Normalize(const RelinkFeatures& f, float (&norm)[6]) {
    float v[6];
    f.unpack(v);
    for (float a : v) if (!std::isfinite(a)) return false;
    if (f.per < 0 || f.per > 1 || f.retry_rate < 0 || f.retry_rate > 1 ||
        f.rssi_std_db < 0 || f.rtt_ms < 0 || f.jitter_ms < 0) return false;
    for (int i=0; i<6; ++i) norm[i] = (v[i] - mean[i]) / stddev[i];
    return true;
}

// NumPy round uses ties-to-even. Clamp before the integer conversion for large inputs.
int8_t RoundClamp(float x) {
    if (x <= -128) return -128;
    if (x >= 127) return 127;
    const int n = static_cast<int>(x);
    const float frac = std::fabs(x - n);
    return static_cast<int8_t>(n + ((frac > .5f || (frac == .5f && n % 2 != 0))
                                      ? (x < 0 ? -1 : 1) : 0));
}

void Quantize(const float (&norm)[6], int8_t* tensor) {
    for (int i=0; i<6; ++i) tensor[i] = RoundClamp(norm[i] / kInputScale + kInputZero);
}
