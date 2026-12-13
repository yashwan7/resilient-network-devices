#pragma once
#include <Arduino.h>
#include <mbedtls/md.h>
#include <ctype.h>
#include <stdlib.h>
#include <string.h>
#include "relink_delivery_secrets.h"

namespace RelinkDelivery {
static inline bool key(uint8_t out[32]) {
  for (int i=0;i<32;i++) {
    char b[3]={RELINK_DELIVERY_KEY_HEX[2*i],RELINK_DELIVERY_KEY_HEX[2*i+1],0};
    char *end=nullptr; long v=strtol(b,&end,16);
    if(!end||*end||v<0||v>255)return false;
    out[i]=(uint8_t)v;
  }
  return true;
}
static inline void hex(const uint8_t *in,size_t n,char *out) {
  static const char h[]="0123456789abcdef";
  for(size_t i=0;i<n;i++){out[2*i]=h[in[i]>>4];out[2*i+1]=h[in[i]&15];}
  out[2*n]=0;
}
static inline bool tag(const uint8_t *k,const char *msg,char out[65]) {
  uint8_t d[32];
  if(mbedtls_md_hmac(mbedtls_md_info_from_type(MBEDTLS_MD_SHA256),k,32,
      (const uint8_t*)msg,strlen(msg),d))return false;
  hex(d,32,out);return true;
}
static inline bool tag128(const uint8_t *k,const char *msg,char out[33]) {
  char full[65];if(!tag(k,msg,full))return false;memcpy(out,full,32);out[32]=0;return true;
}
}
