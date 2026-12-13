#pragma once
#include "relink_inference.h"
void Selftest();
void Benchmark();
void Report(const char* mode, const RelinkFeatures&, const RelinkPrediction&,
            int index = -1, int delta = -1, uint32_t seq = 0);
