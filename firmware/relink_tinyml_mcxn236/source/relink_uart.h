#pragma once
#include "relink_inference.h"
#include <cstddef>
#include <string_view>

constexpr uint32_t kFrameTimeout = 250, kStaleMs = 1500;
enum class Command { Info, Bench, Selftest, Pred, RF, Outage, Invalid };
struct Request {
    RelinkFeatures features{};
    uint32_t sequence{};
    float per{}, retry_rate{};
    uint8_t missing_mask{};
};
Command Parse(std::string_view line, Request& request);

struct Frame {
    char data[128]{};
    unsigned used{};
    uint32_t started{};
    bool discard{};
    enum Result { Pending, Complete, Bad };
    Result push(char c, uint32_t ms);
    bool expire(uint32_t ms);
};

struct Feed {
    bool seen{}, stale{};
    uint32_t last_seq{}, last_ms{};
    bool fresh(uint32_t seq) const;
    void accept(uint32_t seq, uint32_t ms);
    bool expire(uint32_t ms);
};

// Provisional advisory thresholds. Tune only after evaluation on real traces.
struct WarningPolicy {
    float high = .70f, low = .45f;
    uint32_t cooldown = 5000;
    bool active{}, issued{};
    uint32_t last_ms{};
    bool trigger(const RelinkPrediction&, uint32_t ms);
};

void ConsoleWrite(const char* p, size_t size);
void FieldWrite(const char* p, size_t size);
void ReplyWrite(const char* p, size_t size);
void SetReplyField(bool enabled);
uint32_t Millis();
void HandleFrame(std::string_view line, uint32_t received_ms);
void PollFeed();
void Error(const char* reason);
void Info();
