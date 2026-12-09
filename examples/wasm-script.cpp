// Compile for the Browser Engine Wasm ABI, with no C++ standard library.
extern "C" {
__attribute__((import_module("engine"), import_name("property_number")))
double property_number(const char* name, int length, double fallback);
__attribute__((import_module("engine"), import_name("property_text")))
int property_text(const char* name, int length, char* output, int capacity);
__attribute__((import_module("engine"), import_name("move")))
void move(double x, double y, double z);
__attribute__((import_module("engine"), import_name("log")))
void log_text(const char* text, int length);

__attribute__((export_name("onStart")))
void start() {
  char text[512];
  const int length = property_text("message", 7, text, sizeof(text));
  if (length > 0) log_text(text, length);
}

__attribute__((export_name("onUpdate")))
void update(double dt) {
  move(property_number("speed", 5, 0.0) * dt, 0, 0);
}
}
