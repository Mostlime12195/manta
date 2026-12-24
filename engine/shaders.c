#include "manta.h"

extern char *manta_translate_shader(const char *code, int isFragment, int attempt);
extern void manta_set_uniforms(int program);
extern int manta_polygon_mode(int mode);

char *MantaTranslateShader(const char *code, int isFragment, int attempt) { return manta_translate_shader(code, isFragment, attempt); }
bool MantaPolygonMode(int mode) { return manta_polygon_mode(mode) != 0; }
void MantaProgramLinked(unsigned int program) { manta_set_uniforms((int)program); }
