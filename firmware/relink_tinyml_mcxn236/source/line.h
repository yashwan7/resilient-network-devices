#pragma once
#include "relink_uart.h"
#include <charconv>
#include <cstring>
#include <cmath>

// Bounded JSON writer for fixed keys and internal strings. No UART input is echoed as text.
class Line {
    char data[1200];
    size_t n = 0;
    bool overflow = false;
public:
    Line& operator<<(const char* s) {
        size_t length = std::strlen(s);
        if (length > sizeof data-n) overflow = true;
        else { std::memcpy(data+n, s, length); n += length; }
        return *this;
    }
    // Nine significant decimal digits round-trip binary32. Avoid the double
    // formatting tables linked by libstdc++ floating-point to_chars on Arm.
    Line& operator<<(char* s) { return *this << static_cast<const char*>(s); }
    Line& operator<<(float value) {
        if (!std::isfinite(value)) { overflow = true; return *this; }
        if (!value) return *this << "0";
        if (value < 0) { *this << "-"; value = -value; }
        double d = value;
        int exp = 0;
        while (d >= 10) { d /= 10; ++exp; }
        while (d < 1) { d *= 10; --exp; }
        unsigned digits = unsigned(d * 100000000 + 0.5);
        if (digits == 1000000000) { digits /= 10; ++exp; }
        char buf[10]{};
        std::to_chars(buf,buf+9,digits);
        int len = 9;
        while (len > 1 && buf[len-1]=='0') buf[--len] = 0;
        const bool scientific = exp < -4 || exp >= 9;
        int point = scientific ? 1 : exp+1;
        if (point <= 0) {
            *this << "0.";
            for (int i=0; i>point; --i) *this << "0";
            *this << buf;
        } else if (point >= len) {
            *this << buf;
            for (int i=len; i<point; ++i) *this << "0";
        } else {
            char saved = buf[point];
            buf[point] = 0;
            *this << buf << ".";
            buf[point] = saved;
            *this << buf+point;
        }
        if (scientific) *this << "e" << exp;
        return *this;
    }
    template<typename T> Line& operator<<(T value) {
        auto r = std::to_chars(data+n, data+sizeof data, value);
        if (r.ec != std::errc{}) overflow = true;
        else n = r.ptr-data;
        return *this;
    }
    template<typename T, size_t N> Line& array(const T (&values)[N]) {
        *this << "[";
        for (size_t i=0; i<N; ++i) *this << (i ? "," : "") << values[i];
        return *this << "]";
    }
    void send() {
        *this << "\r\n";
        if (overflow) {
            constexpr char err[] = "{\"valid\":false,\"error\":\"tx_length\"}\r\n";
            ReplyWrite(err, sizeof(err)-1);
        } else ReplyWrite(data, n);
    }
};
