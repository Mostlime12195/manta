// What Manta adds to raylib so that desktop code runs in a browser unchanged.
// raylib's patched files (raylib/src) and engine/*.c include this. Games
// don't: they see plain raylib.
#ifndef MANTA_H
#define MANTA_H

#include <stdbool.h>

#ifdef __cplusplus
extern "C" {
#endif

// Waits for the browser to show the frame, then until targetSeconds have
// passed since the last one (0: no limit but the display's). Returns the
// time between the two frames in seconds.
double MantaFrameWait(double targetSeconds);

// Waits without blocking the page.
void MantaSleep(double seconds);

// The time the game has spent paused, in seconds.
double MantaPausedTime(void);

// The code to compile in place of `code`, for WebGL 2: desktop GLSL becomes
// GLSL ES. attempt 0 changes the version and what goes with it. attempt 1
// also turns whole numbers into floats where GLSL ES wants floats. NULL:
// nothing to change. The caller frees the result.
char *MantaTranslateShader(const char *code, int isFragment, int attempt);

// Draws triangles as lines. Returns false if the browser can't, so that the
// caller draws lines itself.
bool MantaPolygonMode(int mode);

// Gives uniforms the values that their declarations have. Called for each linked program
void MantaProgramLinked(unsigned int program);

#ifdef __cplusplus
}
#endif

#endif
