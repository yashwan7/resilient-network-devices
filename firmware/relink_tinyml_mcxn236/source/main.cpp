#include "board.h"
#include "clock_config.h"
#include "pin_mux.h"
#include "fsl_clock.h"
#include "fsl_lpflexcomm.h"
#include "fsl_lpuart.h"
#include "fsl_port.h"
#include "relink_uart.h"
#include <cstdio>
#include <cstdarg>

namespace {
volatile uint32_t uptime;
struct Byte { uint32_t ms; char value; };
constexpr unsigned ring_size = 256;
struct ReceivePort {
    Byte ring[ring_size]{};
    volatile unsigned head{}, tail{};
    volatile bool overrun{};
    Frame frame{};
};
ReceivePort console_rx, field_rx;
}

extern "C" void SysTick_Handler() { ++uptime; }
uint32_t Millis() { return uptime; }

static void ReceiveInterrupt(ReceivePort& port, LPUART_Type* uart) {
    const auto errors = LPUART_GetStatusFlags(uart) & (kLPUART_RxOverrunFlag |
        kLPUART_FramingErrorFlag | kLPUART_NoiseErrorFlag | kLPUART_ParityErrorFlag);
    if (errors) {
        port.overrun = true;
        LPUART_ClearStatusFlags(uart, errors);
    }
    for (unsigned i=0; i<16 && (LPUART_GetStatusFlags(uart) & kLPUART_RxDataRegFullFlag); ++i) {
        const char c = LPUART_ReadByte(uart);
        const unsigned next = (port.head+1)%ring_size;
        if (next == port.tail) { port.overrun = true; continue; }
        port.ring[port.head] = {uptime,c};
        __DMB();
        port.head = next;
    }
    __DSB();
}

extern "C" void LP_FLEXCOMM4_IRQHandler() { ReceiveInterrupt(console_rx,LPUART4); }
extern "C" void LP_FLEXCOMM2_IRQHandler() { ReceiveInterrupt(field_rx,LPUART2); }

void ConsoleWrite(const char* p, size_t size) {
    (void)LPUART_WriteBlocking(LPUART4, reinterpret_cast<const uint8_t*>(p), size);
}

void FieldWrite(const char* p, size_t size) {
    (void)LPUART_WriteBlocking(LPUART2, reinterpret_cast<const uint8_t*>(p), size);
}

extern "C" int DebugVsnprintf(char* dst, size_t n, const char* fmt, va_list args) {
    return vsnprintf(dst, n, fmt, args);
}

extern "C" void DebugLog(const char* fmt, va_list args) {
    char s[200];
    int n = DebugVsnprintf(s, sizeof s, fmt, args);
    if (n > 0) ConsoleWrite(s, size_t(n) < sizeof s ? size_t(n) : sizeof s - 1);
}

// SDK startup is compiled as C. Run the C++ init table once on entry to main.
extern "C" void __libc_init_array();
extern "C" void _init() {}
extern "C" void* _sbrk(int) { return reinterpret_cast<void*>(-1); }

static bool PollPort(ReceivePort& port, bool field) {
    bool worked = false;
    auto report = [field](const char* reason) {
        SetReplyField(field);
        Error(reason);
        SetReplyField(false);
    };
    if (port.overrun) {
        __disable_irq();
        port.tail = port.head;
        port.overrun = false;
        __enable_irq();
        port.frame.discard = true;
        report("rx_overrun");
        worked = true;
    }
    while (port.tail != port.head) {
        __DMB();
        const Byte b = port.ring[port.tail];
        port.tail = (port.tail+1)%ring_size;
        const auto result = port.frame.push(b.value,b.ms);
        if (result == Frame::Complete) {
            SetReplyField(field);
            HandleFrame(port.frame.data,b.ms);
            SetReplyField(false);
        }
        if (result == Frame::Bad) report("discarded_frame");
        worked = true;
    }
    if (port.frame.expire(Millis())) {
        report("frame_timeout");
        worked = true;
    }
    return worked;
}

int main() {
    __libc_init_array();
    BOARD_InitPins();
    BOARD_BootClockFRO12M();
    SystemCoreClockUpdate();

    // Keep LPUART4/MCU-Link VCOM for USB debug. Use the separate FC2 block on
    // the board's dedicated J5 UART pins for the Field ESP32.
    CLOCK_EnableClock(kCLOCK_Port4);
    const port_pin_config_t fc2_uart_pin = {
        kPORT_PullDisable, kPORT_LowPullResistor, kPORT_FastSlewRate,
        kPORT_PassiveFilterDisable, kPORT_OpenDrainDisable, kPORT_LowDriveStrength,
        kPORT_MuxAlt2, kPORT_InputBufferEnable, kPORT_InputNormal, kPORT_UnlockRegister
    };
    PORT_SetPinConfig(PORT4, 3U, &fc2_uart_pin); // P4_3 / J5-3 / LPUART2 RX
    PORT_SetPinConfig(PORT4, 2U, &fc2_uart_pin); // P4_2 / J5-4 / LPUART2 TX

    CLOCK_SetClkDiv(kCLOCK_DivFlexcom4Clk,1);
    CLOCK_AttachClk(BOARD_DEBUG_UART_CLK_ATTACH);
    static_assert(BOARD_DEBUG_UART_INSTANCE == 4 && BOARD_DEBUG_UART_BAUDRATE == 115200);
    if (LP_FLEXCOMM_Init(4u, LP_FLEXCOMM_PERIPH_LPUART) != kStatus_Success) return 1;
    lpuart_config_t cfg;
    LPUART_GetDefaultConfig(&cfg);
    cfg.baudRate_Bps = BOARD_DEBUG_UART_BAUDRATE;
    cfg.enableRx = cfg.enableTx = true;
    if (LPUART_Init(LPUART4, &cfg, BOARD_DEBUG_UART_CLK_FREQ) != kStatus_Success) return 1;

    CLOCK_SetClkDiv(kCLOCK_DivFlexcom2Clk,1u);
    CLOCK_AttachClk(kFRO12M_to_FLEXCOMM2);
    if (LP_FLEXCOMM_Init(2u, LP_FLEXCOMM_PERIPH_LPI2CAndLPUART) != kStatus_Success) return 1;
    lpuart_config_t field_cfg;
    LPUART_GetDefaultConfig(&field_cfg);
    field_cfg.baudRate_Bps = 115200;
    field_cfg.enableRx = field_cfg.enableTx = true;
    if (LPUART_Init(LPUART2, &field_cfg, 12000000u) != kStatus_Success) return 1;

    if (!SystemCoreClock || SysTick_Config(SystemCoreClock/1000)) { Error("clock"); return 1; }
    LPUART_EnableInterrupts(LPUART4, kLPUART_RxDataRegFullInterruptEnable | kLPUART_RxOverrunInterruptEnable);
    EnableIRQ(LP_FLEXCOMM4_IRQn);
    LPUART_EnableInterrupts(LPUART2, kLPUART_RxDataRegFullInterruptEnable | kLPUART_RxOverrunInterruptEnable);
    EnableIRQ(LP_FLEXCOMM2_IRQn);
    Info();
    constexpr char ready[] = "RELINK_READY\r\n";
    ConsoleWrite(ready, sizeof ready - 1);
    for (;;) {
        PollFeed();
        const bool worked = PollPort(field_rx,true) | PollPort(console_rx,false);
        if (!worked) __WFI();
    }
}
