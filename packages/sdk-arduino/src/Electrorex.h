// Electrorex Arduino SDK - include this file from your sketch.
//
//   ElectrorexDevice      ESP8266 / ESP32 over Wi-Fi; its wallet is device.wallet. It can also
//                         give internet to another board, with giveInternetTo()
//   ElectrorexSerial      any board without internet (Arduino Uno, Nano, Mega, ...), joined by a
//                         cable to one of those, or by USB to a computer
//   ElectrorexEdgeSigner  ESP32 only: the board signs its own records (Level 2)
//
// SPDX-License-Identifier: MIT
#pragma once

#include "ElectrorexProtocol.h"
#include "ElectrorexSerial.h"
#include "ElectrorexTypes.h"

#if defined(ESP8266) || defined(ESP32)
#include "ElectrorexDevice.h"
#endif
#if defined(ESP32)
#include "ElectrorexEdgeSigner.h"
#endif
