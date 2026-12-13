#include "relink_test_vectors.h"
#include "relink_uart.h"
#include <cassert>
#include <cmath>
#include <cstdio>
#include <cstring>

int main() {
    for (auto& v : kGolden) {
        float norm[6]; int8_t q[6];
        assert(Normalize(v.raw, norm));
        assert(!memcmp(norm, v.norm, sizeof norm));
        Quantize(norm, q);
        assert(!memcmp(q, v.input, sizeof q));
    }
    for (int i=-128; i<127; ++i) assert(RoundClamp(i+.5f) == (i%2 ? i+1 : i));
    assert(RoundClamp(-1e9f) == -128 && RoundClamp(1e9f) == 127);
    float norm[6];
    for (auto f : {RelinkFeatures{NAN,0,0,0,0,0}, RelinkFeatures{0,0,0,0,INFINITY,0},
                   RelinkFeatures{0,0,-.1f,0,0,0}, RelinkFeatures{0,0,0,1.1f,0,0}})
        assert(!Normalize(f, norm));
    Frame f;
    f.push('R', 0xfffffffe);
    assert(!f.expire(0) && f.expire(250));
    assert(f.push('\n', 300) == Frame::Bad);
    for (unsigned i=0; i<128; ++i) f.push('A',i);
    assert(f.push('\r',128) == Frame::Bad);
    Feed link;
    link.accept(0xffffffff,0xfffffffe);
    assert(!link.fresh(0xffffffff) && link.fresh(0) && !link.fresh(1u << 31));
    assert(!link.expire(1497) && link.expire(1498) && !link.expire(1500));
    WarningPolicy w;
    RelinkPrediction p{};
    p.scores[1] = .75f;
    assert(!w.trigger(p,0));
    p.valid = true;
    assert(w.trigger(p,0) && !w.trigger(p,6000));
    p.scores[1] = .55f;
    assert(!w.trigger(p,6100) && w.active);
    p.scores[1] = .2f;
    assert(!w.trigger(p,6200) && !w.active);
    p.scores[1] = .8f;
    assert(w.trigger(p,6300));
    p.scores[1] = 0;
    assert(!w.trigger(p,6400));
    p.scores[1] = .9;
    assert(!w.trigger(p,6500) && w.trigger(p,11300));
    Request r;
    assert(Parse("PRED,-72,3.5,0.2,0.3,18,7", r) == Command::Pred);
    assert(Parse("RF,1042,-72,3.5,0.2,0.3,18,7", r) == Command::RF && r.sequence == 1042);
    assert(Parse("OUTAGE,1043,1,1,51", r) == Command::Outage && r.sequence == 1043 &&
           r.per == 1 && r.retry_rate == 1 && r.missing_mask == 51);
    for (auto s : {"PRED,,3,0,0,2,3","RF,-1,1,2,3,4,5,6","PRED,1,2,3,4,5,6,",
                   "PRED,NaN,0,0,0,0,0", "PRED,1,2,3,4,5", "RF,4294967296,1,2,3,4,5,6",
                   "OUTAGE,1,1,1,0", "OUTAGE,2,NaN,1,51", "OUTAGE,3,1,1,64"})
        assert(Parse(s,r) == Command::Invalid);
    printf("PASS %u normalized + int8 vectors, 255 halfway cases, validation, framing, sequence, warning policy\n", kCount);
}
