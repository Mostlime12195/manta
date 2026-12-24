// Running a desktop program in a browser tab.
//
// The game's main() runs on a WebAssembly stack of its own (JSPI). When it
// has to wait (for the next frame, or in a sleep) the stack is set aside, the
// browser goes on, and the stack continues later. So `while
// (!WindowShouldClose())` needs no changes and costs nothing in between.

#define _GNU_SOURCE
#include "manta.h"

#include <emscripten/emscripten.h>
#include <emscripten/html5.h>
#include <errno.h>
#include <stdio.h>
#include <stdlib.h>
#include <time.h>
#include <unistd.h>

// library_manta.js. The two "wait" functions set the running stack aside.
extern double manta_wait_frame(double targetMs);
extern void manta_wait_ms(double ms);
extern void manta_wait_turn(void);
extern double manta_paused_ms(void);

// Whether the running code can be set aside: true in main(), false in code
// that the browser calls (an audio callback, a key event), which has to
// return first.
static bool canWait = false;

// When the page last got a turn (emscripten_get_now()).
static double lastTurn = 0;

double MantaFrameWait(double targetSeconds)
{
    if (!canWait) return targetSeconds;
    canWait = false;
    double ms = manta_wait_frame(targetSeconds*1000.0);
    canWait = true;
    lastTurn = emscripten_get_now();
    return ms/1000.0;
}

void MantaSleep(double seconds)
{
    if (seconds < 0) return;
    if (!canWait)
    {
        double end = emscripten_get_now() + seconds*1000.0;
        while (emscripten_get_now() < end) { }
        return;
    }
    canWait = false;
    manta_wait_ms(seconds*1000.0);
    canWait = true;
    lastTurn = emscripten_get_now();
}

double MantaPausedTime(void) { return manta_paused_ms()/1000.0; }

//----------------------------------------------------------------------------------
// Sleeping: libc's versions keep the CPU busy, which freezes the page
//----------------------------------------------------------------------------------
void emscripten_thread_sleep(double ms) { MantaSleep(ms/1000.0); }
void emscripten_sleep(unsigned int ms) { MantaSleep(ms/1000.0); }

//----------------------------------------------------------------------------------
// Loops that run for long
//----------------------------------------------------------------------------------
// The compiler puts a call to __manta_loop() at the start of each loop
// (toolchain/loop-guard.js), which counts down to this. A loop that never
// draws a frame then can't freeze the page: it gives the page a turn four
// times a second.
#define TICKS 20000

int __manta_ticks = TICKS;

void __manta_tick(void)
{
    __manta_ticks = TICKS;
    if (!canWait) return;
    double now = emscripten_get_now();
    if ((now - lastTurn) < 250.0) return;
    canWait = false;
    manta_wait_turn();
    canWait = true;
    lastTurn = emscripten_get_now();
}

//----------------------------------------------------------------------------------
// emscripten_set_main_loop(), for games that already have a web version
//----------------------------------------------------------------------------------
// Emscripten's own version calls the function from the browser, where
// EndDrawing() can't wait. Here it's a plain loop in main().
static em_callback_func loopFunc = NULL;
static em_arg_callback_func loopArgFunc = NULL;
static void *loopArg = NULL;
static int loopFps = 0;
static bool looping = false;
static bool drewFrame = false;

void MantaDrewFrame(void) { drewFrame = true; }

static void RunMainLoop(void)
{
    while (looping)
    {
        drewFrame = false;
        if (loopArgFunc != NULL) loopArgFunc(loopArg);
        else if (loopFunc != NULL) loopFunc();
        if (!drewFrame) MantaFrameWait((loopFps > 0)? 1.0/loopFps : 0.0);
    }
}

void emscripten_set_main_loop(em_callback_func func, int fps, bool simulateInfiniteLoop)
{
    loopFunc = func;
    loopArgFunc = NULL;
    loopFps = fps;
    looping = true;
    if (simulateInfiniteLoop) RunMainLoop();
}

void emscripten_set_main_loop_arg(em_arg_callback_func func, void *arg, int fps, bool simulateInfiniteLoop)
{
    loopArgFunc = func;
    loopArg = arg;
    loopFps = fps;
    looping = true;
    if (simulateInfiniteLoop) RunMainLoop();
}

void emscripten_cancel_main_loop(void) { looping = false; }

//----------------------------------------------------------------------------------
// Starting the game (player.js calls these)
//----------------------------------------------------------------------------------
static int Finish(int code)
{
    RunMainLoop();      // main() may have returned right after setting a main loop
    fflush(NULL);
    canWait = false;
    return code;
}

EMSCRIPTEN_KEEPALIVE int manta_run_main(int (*gameMain)(void))
{
    canWait = true;
    lastTurn = emscripten_get_now();
    return Finish(gameMain());
}

EMSCRIPTEN_KEEPALIVE int manta_run_main_args(int (*gameMain)(int, char **), int argc, char **argv)
{
    canWait = true;
    lastTurn = emscripten_get_now();
    return Finish(gameMain(argc, argv));
}

EMSCRIPTEN_KEEPALIVE void manta_flush(void) { fflush(NULL); }
