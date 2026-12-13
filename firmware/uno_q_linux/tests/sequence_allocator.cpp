#include "SequenceAllocator.h"
#include <cassert>
#include <cstdio>
int main() {
  uint32_t durable=SequenceAllocator::kInitial, v=0, last=0;
  auto commit=[&](uint32_t x){durable=x;return true;};
  SequenceAllocator s; assert(s.begin(durable));
  assert(!s.take(v,[](uint32_t){return false;})); assert(v==0);
  assert(s.take(v,commit)); assert(v==SequenceAllocator::kInitial);last=v;
  for(int i=0;i<5000;++i){assert(s.take(v,commit));assert(v>last);last=v;}
  for(int reboot=0;reboot<100;++reboot){
    SequenceAllocator restarted;assert(restarted.begin(durable));
    assert(restarted.take(v,commit));assert(v>last);last=v;
  }
  // Commit succeeds but power fails before first packet: skip the block.
  uint32_t before=durable; durable+=SequenceAllocator::kBlock;
  SequenceAllocator after;assert(after.begin(durable));assert(after.take(v,commit));
  assert(v>=before+SequenceAllocator::kBlock);
  SequenceAllocator oldReservation;assert(oldReservation.begin(0x10002000u));
  assert(oldReservation.take(v,commit));assert(v==SequenceAllocator::kInitial);
  SequenceAllocator invalid;assert(!invalid.begin(0));assert(!invalid.begin(0x10000001u));
  SequenceAllocator exhausted;assert(exhausted.begin(SequenceAllocator::kCeiling));
  assert(!exhausted.take(v,commit));
  puts("PASS new recovery floor, old reservation advance, failed commit, restarts, power interruption, corruption and exhaustion");
}
