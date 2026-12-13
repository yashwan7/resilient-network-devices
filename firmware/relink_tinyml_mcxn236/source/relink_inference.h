#pragma once
#include "relink_preprocessing.h"

enum class LinkState : uint8_t { HEALTHY, DEGRADING, CRITICAL };
constexpr const char* kLabels[] = {"HEALTHY", "DEGRADING", "CRITICAL"};
enum Stage { NORMALIZE, QUANTIZE, INVOKE, DECODE, TOTAL, STAGES };

struct RelinkPrediction {
    int8_t input[6], output[3];
    float scores[3];
    uint8_t predicted_class;
    uint32_t cycles[STAGES], inference_time_us;
    bool valid;
};

struct ModelInfo {
    uint32_t bytes, schema, input_size, output_size, arena_bytes, arena_used, clock;
    float input_scale, output_scale;
    int input_zero, output_zero;
    const char* error;
};

bool Relink_Init();
bool Relink_Predict(const RelinkFeatures&, RelinkPrediction&);
const ModelInfo& Relink_Info();
