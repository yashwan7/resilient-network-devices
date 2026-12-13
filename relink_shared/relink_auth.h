#pragma once
#include <Arduino.h>
#include <esp_system.h>
#include <mbedtls/md.h>
#include <stdlib.h>
#include <string.h>
#include <ctype.h>
#include "relink_secrets.h"
namespace RelinkAuth {
static inline bool key(uint8_t out[32]) { const char*s=RELINK_PSK_HEX; for(int i=0;i<32;i++){char b[3]={s[2*i],s[2*i+1],0};char*e=nullptr;long v=strtol(b,&e,16);if(!e||*e)return false;out[i]=(uint8_t)v;}return true; }
static inline void hex(const uint8_t*in,size_t n,char*out){static const char h[]="0123456789abcdef";for(size_t i=0;i<n;i++){out[2*i]=h[in[i]>>4];out[2*i+1]=h[in[i]&15];}out[2*n]=0;}
static inline bool unhex(const char*s,size_t n,uint8_t*out){for(size_t i=0;i<n;i++){int a=isdigit(s[2*i])?s[2*i]-'0':tolower(s[2*i])-'a'+10;int b=isdigit(s[2*i+1])?s[2*i+1]-'0':tolower(s[2*i+1])-'a'+10;if(a<0||a>15||b<0||b>15)return false;out[i]=(a<<4)|b;}return s[2*n]==0;}
static inline bool tag(const uint8_t*k,const char*m,char out[65]){uint8_t d[32];if(mbedtls_md_hmac(mbedtls_md_info_from_type(MBEDTLS_MD_SHA256),k,32,(const uint8_t*)m,strlen(m),d))return false;hex(d,32,out);return true;}
static inline bool verify(const uint8_t*k,const char*m,const char*g){char x[65];if(!tag(k,m,x)||strlen(g)!=64)return false;uint8_t d=0;for(int i=0;i<64;i++)d|=tolower(x[i])^tolower(g[i]);return d==0;}
static inline bool tag128(const uint8_t*k,const char*m,char out[33]){char full[65];if(!tag(k,m,full))return false;memcpy(out,full,32);out[32]=0;return true;}
static inline bool verify128(const uint8_t*k,const char*m,const char*g){char x[33];if(!tag128(k,m,x)||strlen(g)!=32)return false;uint8_t d=0;for(int i=0;i<32;i++)d|=tolower(x[i])^tolower(g[i]);return d==0;}
static inline void nonce(uint8_t*n){esp_fill_random(n,16);}
static inline void session(const uint8_t*k,const char*m,uint8_t*out){mbedtls_md_hmac(mbedtls_md_info_from_type(MBEDTLS_MD_SHA256),k,32,(const uint8_t*)m,strlen(m),out);}
}
