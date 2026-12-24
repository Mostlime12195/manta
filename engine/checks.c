// What a game compiled with runtime checks (clang's -fsanitize) calls when a
// check fails. Prints where and why. Using a null pointer stops the game,
// as it would on a computer; the other checks report and go on, once for each
// place in the code.

#include <emscripten/emscripten.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>

// clang's descriptions of a check. The layouts are clang's ABI.
typedef struct { const char *file; uint32_t line, column; } Location;
typedef struct { uint16_t kind, info; char name[]; } Type;
typedef struct { Location at; const Type *type; unsigned char logAlign, access; } TypeMismatch;
typedef struct { Location at; const Type *array, *index; } OutOfBounds;
typedef struct { Location at; const Type *type; } Overflow;
typedef struct { Location at; const Type *lhs, *rhs; } Shift;
typedef struct { Location at; } Unreachable;

extern void manta_stop(int code);

// Prints the start of the message, or returns 0 if this place already failed.
static int Report(Location *at)
{
    if (at->column == ~0u) return 0;
    fflush(stdout);
    fprintf(stderr, "%s:%u:%u: runtime error: ", (at->file != NULL)? at->file : "?", at->line, at->column);
    at->column = ~0u;
    return 1;
}

static void Stop(void)
{
    fflush(NULL);
    manta_stop(1);
}

static void TypeName(const Type *t, char *out, int size) { snprintf(out, size, "%s", t->name); }

static const char *accessNames[] = {
    "read", "write", "pointer to", "access to a member of", "call to a member of", "constructor call on",
    "downcast of", "downcast of", "upcast of", "cast to virtual base of", "pointer to", "pointer to"
};

static void Mismatch(TypeMismatch *d, uintptr_t p)
{
    char type[128];
    if (!Report(&d->at)) { if (p == 0) Stop(); return; }
    TypeName(d->type, type, sizeof(type));
    const char *access = accessNames[(d->access < 12)? d->access : 0];
    if (p == 0)
    {
        fprintf(stderr, "%s a null pointer (type %s)\n", access, type);
        Stop();
    }
    else fprintf(stderr, "%s memory that is too small for a value of type %s\n", access, type);
}

EMSCRIPTEN_KEEPALIVE void __ubsan_handle_type_mismatch_v1(TypeMismatch *d, uintptr_t p) { Mismatch(d, p); }
EMSCRIPTEN_KEEPALIVE void __ubsan_handle_type_mismatch_v1_abort(TypeMismatch *d, uintptr_t p) { Mismatch(d, p); Stop(); }

static void Bounds(OutOfBounds *d, uintptr_t value)
{
    if (!Report(&d->at)) return;
    char type[128];
    TypeName(d->array, type, sizeof(type));
    // An index up to 32 bits comes as a value; a larger one as a pointer to it.
    int bits = 1 << (d->index->info >> 1);
    long long index = (bits <= 32)? ((d->index->info & 1)? (long long)(int32_t)value : (long long)(uint32_t)value) : *(long long *)value;
    fprintf(stderr, "index %lld is outside the array (type %s)\n", index, type);
}

EMSCRIPTEN_KEEPALIVE void __ubsan_handle_out_of_bounds(OutOfBounds *d, uintptr_t i) { Bounds(d, i); }
EMSCRIPTEN_KEEPALIVE void __ubsan_handle_out_of_bounds_abort(OutOfBounds *d, uintptr_t i) { Bounds(d, i); Stop(); }

EMSCRIPTEN_KEEPALIVE void __ubsan_handle_divrem_overflow(Overflow *d, uintptr_t a, uintptr_t b)
{
    if (Report(&d->at)) fprintf(stderr, "division by zero\n");
    Stop();     // WebAssembly's own division would stop here without saying where
}
EMSCRIPTEN_KEEPALIVE void __ubsan_handle_divrem_overflow_abort(Overflow *d, uintptr_t a, uintptr_t b) { __ubsan_handle_divrem_overflow(d, a, b); }

EMSCRIPTEN_KEEPALIVE void __ubsan_handle_missing_return(Unreachable *d)
{
    if (Report(&d->at)) fprintf(stderr, "the function ended without returning a value\n");
    Stop();
}

EMSCRIPTEN_KEEPALIVE void __ubsan_handle_builtin_unreachable(Unreachable *d)
{
    if (Report(&d->at)) fprintf(stderr, "reached code that is marked as unreachable\n");
    Stop();
}

EMSCRIPTEN_KEEPALIVE void __ubsan_handle_vla_bound_not_positive(Overflow *d, uintptr_t n)
{
    if (Report(&d->at)) fprintf(stderr, "the array's size is not positive\n");
    Stop();
}
EMSCRIPTEN_KEEPALIVE void __ubsan_handle_vla_bound_not_positive_abort(Overflow *d, uintptr_t n) { __ubsan_handle_vla_bound_not_positive(d, n); }
