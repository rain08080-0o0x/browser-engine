#pragma once

#define BROWSER_ENGINE_IMPORT(name) __attribute__((import_module("engine"), import_name(#name)))

namespace engine {
namespace abi {
BROWSER_ENGINE_IMPORT(log) void log(const char*, int);
BROWSER_ENGINE_IMPORT(is_pressed) int is_pressed(const char*, int);
BROWSER_ENGINE_IMPORT(input_pressed) int input_pressed(const char*, int);
BROWSER_ENGINE_IMPORT(input_just_pressed) int input_just_pressed(const char*, int);
BROWSER_ENGINE_IMPORT(input_just_released) int input_just_released(const char*, int);
BROWSER_ENGINE_IMPORT(input_axis) double input_axis(const char*, int, int);
BROWSER_ENGINE_IMPORT(property_number) double property_number(const char*, int, double);
BROWSER_ENGINE_IMPORT(property_bool) int property_bool(const char*, int, int);
BROWSER_ENGINE_IMPORT(property_vector) double property_vector(const char*, int, int, double);
BROWSER_ENGINE_IMPORT(property_text) int property_text(const char*, int, char*, int);
BROWSER_ENGINE_IMPORT(event_text) int event_text(char*, int);
BROWSER_ENGINE_IMPORT(move) void move(double, double, double);
BROWSER_ENGINE_IMPORT(set_move_velocity) void set_move_velocity(double, double);
BROWSER_ENGINE_IMPORT(position) double position(int);
BROWSER_ENGINE_IMPORT(jump) void jump(double);
BROWSER_ENGINE_IMPORT(is_grounded) int is_grounded();
BROWSER_ENGINE_IMPORT(load_scene) void load_scene(const char*, int);
BROWSER_ENGINE_IMPORT(play_sound) void play_sound(const char*, int);
BROWSER_ENGINE_IMPORT(set_text) void set_text(const char*, int, const char*, int);
BROWSER_ENGINE_IMPORT(object_id) int object_id(char*, int);
BROWSER_ENGINE_IMPORT(object_position) double object_position(const char*, int, int);
BROWSER_ENGINE_IMPORT(set_object_position) void set_object_position(const char*, int, double, double, double);
BROWSER_ENGINE_IMPORT(move_object) void move_object(const char*, int, double, double, double);
BROWSER_ENGINE_IMPORT(spawn) int spawn(const char*, int, double, double, double, double, double, double,
                                       double, double, double, char*, int);
BROWSER_ENGINE_IMPORT(destroy) void destroy(const char*, int);
}

constexpr int length(const char* text) {
  int count = 0;
  while (text[count]) ++count;
  return count;
}
inline void log(const char* text) { abi::log(text, length(text)); }
inline bool isPressed(const char* key) { return abi::is_pressed(key, length(key)) != 0; }
namespace input {
inline bool pressed(const char* name) { return abi::input_pressed(name, length(name)) != 0; }
inline bool justPressed(const char* name) { return abi::input_just_pressed(name, length(name)) != 0; }
inline bool justReleased(const char* name) { return abi::input_just_released(name, length(name)) != 0; }
inline double axis(const char* name, int index) { return abi::input_axis(name, length(name), index); }
}

inline double number(const char* name, double fallback = 0) {
  return abi::property_number(name, length(name), fallback);
}
inline bool boolean(const char* name, bool fallback = false) {
  return abi::property_bool(name, length(name), fallback) != 0;
}
inline double vector(const char* name, int axis, double fallback = 0) {
  return abi::property_vector(name, length(name), axis, fallback);
}
inline int text(const char* name, char* output, int capacity) {
  return abi::property_text(name, length(name), output, capacity);
}
using abi::move;
using abi::position;
using abi::jump;
inline bool isGrounded() { return abi::is_grounded() != 0; }
inline void setMoveVelocity(double x, double z) { abi::set_move_velocity(x, z); }
inline void loadScene(const char* id) { abi::load_scene(id, length(id)); }
inline void playSound(const char* id) { abi::play_sound(id, length(id)); }
inline void setText(const char* id, const char* text) {
  abi::set_text(id, length(id), text, length(text));
}
}

#undef BROWSER_ENGINE_IMPORT

extern "C" {
[[clang::export_name("onStart")]] void onStart();
[[clang::export_name("onSpawn")]] void onSpawn();
[[clang::export_name("onUpdate")]] void onUpdate(double seconds);
[[clang::export_name("onTriggerEnter")]] void onTriggerEnter();
[[clang::export_name("onAction")]] void onAction();
[[clang::export_name("onDestroy")]] void onDestroy();
}
