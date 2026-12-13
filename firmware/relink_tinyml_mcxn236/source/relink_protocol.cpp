#include "relink_uart.h"
#include <charconv>
#include <cmath>

Frame::Result Frame::push(char c, uint32_t now) {
    if (c == '\n' || c == '\r') {
        const Result r = discard ? Bad : (used ? Complete : Pending);
        data[used] = '\0';
        used = 0;
        discard = false;
        return r;
    }
    if (!used) started = now;
    if (used >= sizeof(data)-1 || c < ' ' || c > '~' || now-started >= kFrameTimeout) discard = true;
    if (!discard) data[used++] = c;
    return Pending;
}

bool Frame::expire(uint32_t ms) {
    if (discard || !used || ms-started < kFrameTimeout) return false;
    discard = true; // drain through newline so a trailing suffix cannot become a command
    return true;
}

template<typename T> static bool number(std::string_view s, T& v) {
    if (s.empty()) return false;
    const auto result = std::from_chars(s.data(), s.data()+s.size(), v);
    return result.ec == std::errc{} && result.ptr == s.data()+s.size();
}

Command Parse(std::string_view s, Request& req) {
    if (s == "INFO") return Command::Info;
    if (s == "BENCH") return Command::Bench;
    if (s == "SELFTEST") return Command::Selftest;
    auto field = [&s](auto& v) {
        const auto pos = s.find(',');
        if (pos == s.npos || !number(s.substr(0,pos), v)) return false;
        s.remove_prefix(pos+1);
        return true;
    };
    if (s.substr(0,7) == "OUTAGE,") {
        s.remove_prefix(7);
        if (!field(req.sequence) || !field(req.per) || !field(req.retry_rate) ||
            !number(s, req.missing_mask)) return Command::Invalid;
        if (!std::isfinite(req.per) || !std::isfinite(req.retry_rate) ||
            req.per < 0 || req.per > 1 || req.retry_rate < 0 || req.retry_rate > 1 ||
            req.missing_mask == 0 || req.missing_mask > 0x3f) return Command::Invalid;
        return Command::Outage;
    }
    const bool rf = s.substr(0,3) == "RF,";
    if (rf) {
        s.remove_prefix(3);
        if (!field(req.sequence)) return Command::Invalid;
    } else if (s.substr(0,5) == "PRED,") s.remove_prefix(5);
    else return Command::Invalid;
    float v[6];
    for (int i=0; i<5; ++i) if (!field(v[i])) return Command::Invalid;
    if (!number(s, v[5])) return Command::Invalid;
    req.features = {v[0], v[1], v[2], v[3], v[4], v[5]};
    for (float a : v) if (!std::isfinite(a)) return Command::Invalid;
    return rf ? Command::RF : Command::Pred;
}

bool Feed::fresh(uint32_t seq) const {
    const uint32_t delta = seq - last_seq;
    return !seen || (delta != 0 && delta < 0x80000000u);
}

void Feed::accept(uint32_t seq, uint32_t ms) {
    seen = true; stale = false; last_seq = seq; last_ms = ms;
}

bool Feed::expire(uint32_t ms) {
    if (!seen || stale || ms-last_ms < kStaleMs) return false;
    stale = true;
    return true;
}

bool WarningPolicy::trigger(const RelinkPrediction& p, uint32_t ms) {
    if (!p.valid) return false;
    const float risk = p.scores[1] + p.scores[2];
    if (risk <= low) active = false;
    if (active || risk < high || (issued && ms-last_ms < cooldown)) return false;
    active = issued = true;
    last_ms = ms;
    return true;
}
