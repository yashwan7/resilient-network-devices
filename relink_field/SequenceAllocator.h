#pragma once
#include <stdint.h>

// Exclusive persisted high-water mark. Never emit a number until the entire
// containing block has been committed. A reboot skips any unspent reservation.
class SequenceAllocator {
 public:
  static constexpr uint32_t kPreviousFloor = 0x10000000u;
  static constexpr uint32_t kInitial = 0x11000000u;
  static constexpr uint32_t kBlock = 4096u;
  static constexpr uint32_t kCeiling = 0x7ffff000u;
  bool begin(uint32_t persisted) {
    if (persisted < kPreviousFloor || persisted > kCeiling ||
        (persisted >= kPreviousFloor && (persisted - kPreviousFloor) % kBlock)) return false;
    // The new floor exceeds every verified prior sequence reservation. Keep any
    // higher valid persisted boundary; otherwise advance to the new floor.
    next_ = limit_ = persisted < kInitial ? kInitial : persisted;
    initialized_ = true;
    return true;
  }
  template<class Commit> bool take(uint32_t& value, Commit commit) {
    if (!initialized_) return false;
    if (next_ == limit_) {
      if (limit_ > kCeiling - kBlock) return false;
      const uint32_t reserved = limit_ + kBlock;
      if (!commit(reserved)) return false;
      limit_ = reserved;
    }
    value = next_++;
    return true;
  }
 private:
  uint32_t next_{}, limit_{};
  bool initialized_{};
};
