#include "relink_uart.h"
#include "line.h"
#include "relink_benchmark.h"

namespace {
Feed feed;
WarningPolicy warnings;
bool reply_field{};
constexpr const char* identity = "\"source\":\"nxp_mcxn236\",\"model\":\"relink_v2\"";
}

void SetReplyField(bool enabled) { reply_field = enabled; }

void ReplyWrite(const char* p, size_t size) {
    ConsoleWrite(p, size);
    if (reply_field) FieldWrite(p, size);
}

void Error(const char* reason) {
    (Line() << "{\"valid\":false,\"error\":\"" << reason << "\"}").send();
}

void Info() {
    const auto& m = Relink_Info();
    if (!Relink_Init()) return Error(m.error);
    (Line() << "{" << identity << ",\"mode\":\"info\",\"target\":\"FRDM-MCXN236\",\"image\":\""
            << RELINK_IMAGE << "\",\"type\":\"INT8\",\"bytes\":" << m.bytes
            << ",\"schema\":" << m.schema << ",\"input_shape\":[1," << m.input_size
            << "],\"output_shape\":[1," << m.output_size << "],\"input_scale\":" << m.input_scale
            << ",\"input_zero\":" << m.input_zero << ",\"output_scale\":" << m.output_scale
            << ",\"output_zero\":" << m.output_zero << ",\"arena\":" << m.arena_bytes
            << ",\"used\":" << m.arena_used << ",\"clock_hz\":" << m.clock
            << ",\"timer\":\"DWT\",\"rf\":\"" << (!feed.seen ? "unavailable" : feed.stale ? "stale" : "fresh")
            << "\",\"tflm_init\":\"SUCCESS\"}").send();
}

void Report(const char* mode, const RelinkFeatures& f, const RelinkPrediction& p,
            int index, int delta, uint32_t seq) {
    Line l;
    float raw[6];
    f.unpack(raw);
    l << "{" << identity << ",\"mode\":\"" << mode << "\"";
    if (index >= 0) l << ",\"index\":" << index << ",\"max_delta\":" << delta;
    if (index == -2) l << ",\"feature_sequence\":" << seq;
    (l << ",\"raw\":").array(raw);
    (l << ",\"input\":").array(p.input);
    (l << ",\"output\":").array(p.output);
    (l << ",\"healthy_score\":" << p.scores[0] << ",\"degrading_score\":" << p.scores[1]
       << ",\"critical_score\":" << p.scores[2] << ",\"state\":\"" << kLabels[p.predicted_class]
       << "\",\"inference_us\":" << p.inference_time_us << ",\"cycles\":" << p.cycles[INVOKE]
       << ",\"valid\":true}").send();
}

// VCOM preview only. Replace this sink when an independent UNO Q port is verified.
static void WarningEvent(uint32_t seq, const RelinkPrediction& p, uint32_t ms) {
    (Line() << "{" << identity << ",\"event\":\"LINK_WARNING\",\"mode\":\"rf_test\",\"feature_sequence\":"
            << seq << ",\"predicted_state\":\"" << kLabels[p.predicted_class]
            << "\",\"failure_risk_score\":" << p.scores[1]+p.scores[2]
            << ",\"inference_us\":" << p.inference_time_us << ",\"uptime_ms\":" << ms << "}").send();
}

void PollFeed() {
    if (feed.expire(Millis())) Error("rf_stale");
}

void HandleFrame(std::string_view line, uint32_t received_ms) {
    Request req;
    const auto cmd = Parse(line, req);
    if (cmd == Command::Invalid) return Error("invalid_frame");
    if (!Relink_Init()) return Error(Relink_Info().error);
    if (cmd == Command::Info) return Info();
    if (cmd == Command::Selftest) return Selftest();
    if (cmd == Command::Bench) return Benchmark();
    if (cmd == Command::Outage) {
        if (!feed.fresh(req.sequence)) return Error("duplicate_or_old");
        if (Millis()-received_ms >= kStaleMs) return Error("rf_stale");
        feed.accept(req.sequence, received_ms);
        const char* state = req.per >= 1.0f ? "LINK_OUTAGE" : "INFERENCE_SKIPPED";
        (Line() << "{" << identity << ",\"mode\":\"outage_status\",\"event\":\"MEASUREMENT_UNAVAILABLE\",\"feature_sequence\":"
                << req.sequence << ",\"state\":\"" << state << "\",\"inference\":false,\"per\":"
                << req.per << ",\"retry_rate\":" << req.retry_rate << ",\"missing_mask\":"
                << req.missing_mask << ",\"valid\":true}").send();
        return;
    }
    bool rf = cmd == Command::RF;
    if (rf && !feed.fresh(req.sequence)) return Error("duplicate_or_old");
    if (rf && Millis()-received_ms >= kStaleMs) return Error("rf_stale");
    RelinkPrediction p;
    if (!Relink_Predict(req.features, p)) return Error(Relink_Info().error);
    if (!rf) return Report("serial_test", req.features, p);
    feed.accept(req.sequence, received_ms);
    Report("rf_test", req.features, p, -2, -1, req.sequence);
    const auto ms = Millis();
    if (ms-received_ms < kStaleMs && warnings.trigger(p, ms)) WarningEvent(req.sequence, p, ms);
}
