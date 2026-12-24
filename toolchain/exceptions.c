// What C++ exceptions need besides the C++ library. Linked into C++ games.

#include <stdlib.h>
#include <string.h>

// The clang that runs in the browser is older than Emscripten's C++ library,
// and calls this function where newer versions call the library's own.
extern int __gxx_wasm_personality_v0(void *exception);

__attribute__((visibility("hidden"))) int _Unwind_CallPersonality(void *exception)
{
    return __gxx_wasm_personality_v0(exception);
}

// A throw that nothing catches leaves WebAssembly without a stack trace. So the
// linker sends each throw through here (--wrap), and the engine notes where it was.
extern int __real__Unwind_RaiseException(void *exception);
extern void manta_note_throw(void);

__attribute__((visibility("hidden"))) int __wrap__Unwind_RaiseException(void *exception)
{
    manta_note_throw();
    return __real__Unwind_RaiseException(exception);
}

// "std::runtime_error: no more enemies", for the console.
extern void *__thrown_object_from_unwind_exception(void *exception);
extern void __get_exception_message(void *thrown, char **type, char **message);

__attribute__((visibility("default"))) char *manta_exception_text(void *exception)
{
    char *type = NULL;
    char *message = NULL;
    __get_exception_message(__thrown_object_from_unwind_exception(exception), &type, &message);
    if (message == NULL) return type;
    char *text = malloc(strlen(type) + strlen(message) + 3);
    strcpy(text, type);
    strcat(text, ": ");
    strcat(text, message);
    return text;
}
