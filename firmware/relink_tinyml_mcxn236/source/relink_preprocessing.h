#pragma once
#include <cstdint>

struct RelinkFeatures {
    float rssi_dbm, rssi_std_db, per, retry_rate, rtt_ms, jitter_ms;
    void unpack(float (&v)[6]) const {
        v[0]=rssi_dbm; v[1]=rssi_std_db; v[2]=per;
        v[3]=retry_rate; v[4]=rtt_ms; v[5]=jitter_ms;
    }
};

constexpr float kInputScale = 0.04130634292960167f;
constexpr int kInputZero = -36;
bool Normalize(const RelinkFeatures&, float (&norm)[6]);
int8_t RoundClamp(float value);
void Quantize(const float (&norm)[6], int8_t* tensor);
