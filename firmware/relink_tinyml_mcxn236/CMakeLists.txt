cmake_minimum_required(VERSION 3.20)
set(CMAKE_SYSTEM_NAME Generic)
set(CMAKE_TRY_COMPILE_TARGET_TYPE STATIC_LIBRARY)
project(relink C CXX)
set(CMAKE_CXX_STANDARD 17)
set(SDK "$ENV{HOME}/mcuxpresso/SDK_MCXN236" CACHE PATH "MCXN236 SDK")
set(TFLM "${CMAKE_CURRENT_SOURCE_DIR}/.deps/mcuxsdk-middleware-tensorflow-038f23d3b46a4a4fe94339c87a4d79ca38014130" CACHE PATH "NXP eIQ TFLM")
set(device "${SDK}/devices/MCXN236")
set(drivers "${device}/drivers")
set(board "${SDK}/boards/frdmmcxn236/demo_apps/hello_world")
set(lib "${TFLM}/lib/cm33/armgcc/libtflm.a")
file(SHA256 "${lib}" actual)
if(NOT actual STREQUAL "a1ca4043e43365dffff23602d9a3d8331daf4ac4bdfd453c1b3d9de17182868e")
  message(FATAL_ERROR "Unexpected CM33 eIQ library")
endif()
set(arch -mcpu=cortex-m33 -mthumb -mfpu=fpv5-sp-d16 -mfloat-abi=hard)
add_library(objects OBJECT
    source/main.cpp source/relink_model_data.cc source/relink_preprocessing.cpp
    source/relink_inference.cpp source/relink_benchmark.cpp source/relink_protocol.cpp
    ${device}/mcuxpresso/startup_mcxn236.c ${device}/system_MCXN236.c
    ${board}/clock_config.c ${board}/pin_mux.c
    ${drivers}/fsl_clock.c ${drivers}/fsl_common.c ${drivers}/fsl_common_arm.c
    ${drivers}/fsl_lpflexcomm.c ${drivers}/fsl_lpuart.c ${drivers}/fsl_reset.c ${drivers}/fsl_spc.c)
# Use the matching eIQ CMSIS-NN per-channel kernel with one requantization
# rounding, linked ahead of the default implementation in the archive.
set(fc "${TFLM}/third_party/cmsis_nn/Source/NNSupportFunctions/arm_nn_vec_mat_mult_t_per_ch_s8.c")
target_sources(objects PRIVATE "${fc}")
set_source_files_properties("${fc}" PROPERTIES COMPILE_DEFINITIONS CMSIS_NN_USE_SINGLE_ROUNDING COMPILE_OPTIONS "-O3")
add_compile_definitions(CPU_MCXN236VDF __MCUXPRESSO __USE_CMSIS TF_LITE_STATIC_MEMORY
    CMSIS_NN KERNELS_OPTIMIZED_FOR_SPEED UART_RETRY_TIMES=100000U
    LPFLEXCOMM_INIT_NOT_USED_IN_DRIVER=1)
include_directories(SYSTEM ${device} ${device}/periph1 ${drivers} ${board} ${SDK}/CMSIS/Core/Include
    ${TFLM} ${TFLM}/third_party/flatbuffers/include ${TFLM}/third_party/gemmlowp
    ${TFLM}/third_party/cmsis_nn ${TFLM}/third_party/cmsis_nn/Include)
set(flags ${arch} -Oz -flto -g1 -ffunction-sections -fdata-sections -ffp-contract=off
    $<$<COMPILE_LANGUAGE:CXX>:-fno-exceptions;-fno-rtti;-fno-threadsafe-statics;-fno-use-cxa-atexit;-Wall;-Wextra>)
target_compile_options(objects PRIVATE ${flags})
foreach(image sram mcuboot)
  if(image STREQUAL "sram")
    set(CODE_REGION RAM)
    set(LOAD_REGION "")
  else()
    set(CODE_REGION APP)
    set(LOAD_REGION "AT > APP")
  endif()
  configure_file(layout.ld.in ${image}.ld @ONLY)
  add_executable(${image} source/relink_uart.cpp)
  target_compile_definitions(${image} PRIVATE RELINK_IMAGE="${image}")
  target_compile_options(${image} PRIVATE ${flags})
  target_link_libraries(${image} PRIVATE objects "${lib}" m)
  target_link_options(${image} PRIVATE ${arch} -flto -nostartfiles --specs=nano.specs --specs=nosys.specs
       -Wl,-z,max-page-size=0x400 -Wl,--gc-sections -Wl,-Map=${image}.map -Wl,--print-memory-usage -T${image}.ld)
  set_target_properties(${image} PROPERTIES SUFFIX .elf LINK_DEPENDS "${CMAKE_CURRENT_BINARY_DIR}/${image}.ld")
  add_custom_command(TARGET ${image} POST_BUILD
      COMMAND ${CMAKE_OBJCOPY} -O binary ${image}.elf ${image}.raw.bin)
endforeach()
