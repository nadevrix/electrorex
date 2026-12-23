// The little of Arduino that the cable code uses, to test it on a computer.
#pragma once
#include <ctype.h>
#include <stddef.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#define PROGMEM
#define PSTR(text) (text)
#define PGM_P const char*
class __FlashStringHelper;
#define F(text) (reinterpret_cast<const __FlashStringHelper*>(text))
#define strncpy_P strncpy
#define strcmp_P strcmp
#define strncmp_P strncmp
#define strlen_P strlen

uint32_t millis();
uint32_t micros();
void yield();
inline int analogRead(int) { return 0; }
#ifndef A0
#define A0 0
#endif

class Print {
 public:
  virtual ~Print() {}
  virtual size_t write(uint8_t c) = 0;
  size_t write(const uint8_t* data, size_t n) {
    for (size_t i = 0; i < n; ++i) write(data[i]);
    return n;
  }
  size_t print(const char* text) { return write(reinterpret_cast<const uint8_t*>(text), strlen(text)); }
  size_t print(const __FlashStringHelper* text) { return print(reinterpret_cast<const char*>(text)); }
  size_t print(char c) { return write(static_cast<uint8_t>(c)); }
  size_t print(uint32_t n) {
    char text[12];
    snprintf(text, sizeof(text), "%lu", static_cast<unsigned long>(n));
    return print(text);
  }
};

class Stream : public Print {
 public:
  virtual int available() = 0;
  virtual int read() = 0;
};
