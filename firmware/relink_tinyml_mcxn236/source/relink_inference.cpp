#include "relink_inference.h"
#include "relink_model_data.h"
#include "fsl_device_registers.h"
#include "tensorflow/lite/micro/micro_interpreter.h"
#include "tensorflow/lite/micro/micro_mutable_op_resolver.h"
#include "tensorflow/lite/schema/schema_generated.h"
#include <cstring>

namespace {
alignas(16) uint8_t arena[32768];
tflite::MicroInterpreter* engine;
TfLiteTensor *input, *output;
ModelInfo info{};
bool attempted;

bool fail(const char* why) { info.error = why; return false; }

bool enable_timer() {
    DCB->DEMCR |= DCB_DEMCR_TRCENA_Msk;
    __DSB(); __ISB();
    if (!(DCB->DEMCR & DCB_DEMCR_TRCENA_Msk) || (DWT->CTRL & DWT_CTRL_NOCYCCNT_Msk)) return false;
    DWT->CYCCNT = 0;
    DWT->CTRL |= DWT_CTRL_CYCCNTENA_Msk;
    uint32_t start = DWT->CYCCNT;
    for (int i=0; i<32; ++i) __NOP();
    return (DWT->CTRL & DWT_CTRL_CYCCNTENA_Msk) && DWT->CYCCNT != start;
}

inline uint32_t tick() {
    __COMPILER_BARRIER();
    uint32_t t = DWT->CYCCNT;
    __COMPILER_BARRIER();
    return t;
}

bool shape(TfLiteTensor* t, int n) {
    return t && t->dims && t->dims->size == 2 && t->dims->data[0] == 1 &&
           t->dims->data[1] == n && t->bytes == unsigned(n) && t->data.int8;
}
}

const ModelInfo& Relink_Info() { return info; }

bool Relink_Init() {
    if (attempted) return engine != nullptr;
    attempted = true;
    info.clock = SystemCoreClock;
    info.bytes = g_model_len;
    info.arena_bytes = sizeof arena;
    if (!info.clock || !enable_timer()) return fail("DWT_CYCCNT_unavailable");
    if (info.bytes != 4600 || !tflite::ModelBufferHasIdentifier(g_model)) return fail("model_identifier_or_length");
    const auto* model = tflite::GetModel(g_model);
    info.schema = model->version();
    if (info.schema != TFLITE_SCHEMA_VERSION) return fail("schema_version");
    static tflite::MicroMutableOpResolver<2> resolver;
    if (resolver.AddFullyConnected(tflite::Register_FULLY_CONNECTED_INT8()) != kTfLiteOk)
        return fail("register_fc_int8");
    if (resolver.AddSoftmax(tflite::Register_SOFTMAX_INT8()) != kTfLiteOk)
        return fail("register_softmax_int8");
    static tflite::MicroInterpreter interpreter(model, resolver, arena, sizeof arena);
    if (interpreter.AllocateTensors() != kTfLiteOk) return fail("AllocateTensors");
    if (interpreter.inputs_size()!=1 || interpreter.outputs_size()!=1) return fail("tensor_count");
    input = interpreter.input(0);
    output = interpreter.output(0);
    if (!shape(input,6)) return fail("input_shape_or_storage");
    if (!shape(output,3)) return fail("output_shape_or_storage");
    if (input->type != kTfLiteInt8) return fail("input_type");
    if (output->type != kTfLiteInt8) return fail("output_type");
    info.input_size = input->dims->data[1]; info.output_size = output->dims->data[1];
    info.input_scale = input->params.scale; info.input_zero = input->params.zero_point;
    info.output_scale = output->params.scale; info.output_zero = output->params.zero_point;
    if (info.input_scale != kInputScale || info.input_zero != kInputZero) return fail("input_quantization");
    if (info.output_scale != 1.f/256 || info.output_zero != -128) return fail("output_quantization");
    info.arena_used = interpreter.arena_used_bytes();
    if (!info.arena_used || info.arena_used > sizeof arena) return fail("arena_usage");
    engine = &interpreter;
    return true;
}

bool Relink_Predict(const RelinkFeatures& f, RelinkPrediction& p) {
    p = {};
    if (!engine) return false;
    float norm[6];
    const uint32_t start = tick();
    if (!Normalize(f, norm)) return fail("invalid_features");
    const uint32_t normalized = tick();
    Quantize(norm, input->data.int8);
    std::memcpy(p.input, input->data.int8, 6);
    const uint32_t before = tick();
    const TfLiteStatus result = engine->Invoke();
    const uint32_t after = tick();
    if (result != kTfLiteOk) return fail("Invoke");
    if (after == before) return fail("DWT_stopped");
    for (int i=0; i<3; ++i) {
        p.output[i] = output->data.int8[i];
        p.scores[i] = (p.output[i] - output->params.zero_point) * output->params.scale;
        if (p.output[i] > p.output[p.predicted_class]) p.predicted_class = i;
    }
    const uint32_t end = tick();
    // Unsigned differences cover one wrap per stage and per pipeline.
    p.cycles[NORMALIZE] = normalized-start;
    p.cycles[QUANTIZE] = before-normalized;
    p.cycles[INVOKE] = after-before;
    p.cycles[DECODE] = end-after;
    p.cycles[TOTAL] = end-start;
    p.inference_time_us = (uint64_t(p.cycles[INVOKE])*1000000 + info.clock/2)/info.clock;
    p.valid = true;
    info.error = nullptr;
    return true;
}
